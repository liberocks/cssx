import { serializeCss } from '@cssxio/compiler';
import { expect, it, vi } from 'vitest';

import { transformBabelCssxModule } from './transform-babel-cssx-module';

it('transforms JavaScript and compiles the CSSX utility rules', async () => {
  const result = await transformBabelCssxModule(
    `import { sx } from '@cssxio/cssx';\nexport const className = sx('p-4');`,
    '/project/styles.ts',
    {},
  );

  expect(result.code).not.toContain('@cssxio/cssx');
  expect(serializeCss(result.rules)).toContain('padding:calc(0.25rem * 4)');
  expect(result.candidates).toHaveProperty('p-4');
  expect(result.map).toBeDefined();
});

it('returns transformed modules without stylesheet rules when no utilities are collected', async () => {
  const result = await transformBabelCssxModule(
    `import { sx } from '@cssxio/cssx';\nexport const className = sx('');`,
    '/project/empty.ts',
    {},
  );

  expect(result.candidates).toEqual({});
  expect(result.rules).toEqual([]);
});

it('preserves unknown sx utilities and returns production build diagnostics', async () => {
  const result = await transformBabelCssxModule(
    `import { sx } from '@cssxio/cssx'; export const className = sx('p-4 text-copy-body');`,
    '/project/styles.ts',
    {},
  );

  expect(result.code).toContain('text-copy-body');
  expect(result.diagnostics).toEqual([{ utility: 'text-copy-body', line: 0, column: expect.any(Number) }]);
  expect(serializeCss(result.rules)).toContain('padding:calc(0.25rem * 4)');
  expect(result.candidates).toHaveProperty('p-4');
  expect(result.candidates).not.toHaveProperty('text-copy-body');
});

it('collects development metadata without compiling per-module CSS and keeps style aliases stable', async () => {
  const options = {
    stableClassNames: true,
    stableClassNameFileName: 'src/styles.ts',
    className: { variant: 'random' as const },
  };
  const before = await transformBabelCssxModule(
    `import { sx } from '@cssxio/cssx'; export const className = sx('p-4');`,
    '/project/styles.ts',
    options,
    undefined,
    { compileCss: false },
  );
  const after = await transformBabelCssxModule(
    `import { sx } from '@cssxio/cssx'; export const className = sx('p-8');`,
    '/project/styles.ts',
    options,
    undefined,
    { compileCss: false },
  );

  expect(before.rules).toEqual([]);
  expect(after.rules).toEqual([]);
  expect(before.candidates).toHaveProperty('p-4');
  expect(after.candidates).toHaveProperty('p-8');
  expect(Object.keys(after.composites)).toEqual(Object.keys(before.composites));
});

it('evaluates deprecated unknown utilities from virtual modules without inventing a source path', async () => {
  const result = await transformBabelCssxModule(
    `import { sx } from '@cssxio/cssx'; export const className = sx('text-opacity-50');`,
    'virtual:cssx/Card.tsx',
    {
      policy: {
        rules: { deprecatedUtilities: { severity: 'warn', replacements: { 'text-opacity-50': 'text-black/50' } } },
      },
    },
    undefined,
    { policyRoot: '/project' },
  );

  expect(result.policyReport?.diagnostics).toMatchObject([
    {
      ruleId: 'cssx/deprecated-utilities',
      candidate: 'text-opacity-50',
      location: { line: 0 },
    },
  ]);
  expect(result.policyReport?.diagnostics[0]?.location).not.toHaveProperty('source');
});

it('omits source paths outside the configured project root from policy errors', async () => {
  await expect(
    transformBabelCssxModule(
      `import { sx } from '@cssxio/cssx'; export const className = sx('bg-[#ff0000]');`,
      '/outside/Card.tsx',
      { policy: { rules: { arbitraryColors: 'error' } } },
      undefined,
      { policyRoot: '/project' },
    ),
  ).rejects.toThrow(/CSSX policy rejected 1 candidate:\n  1:\d+: cssx\/arbitrary-colors/);
});

it('keeps source paths when Babel metadata has a candidate without an origin', async () => {
  const mockBabelPlugin = () => ({
    name: 'cssx-policy-origin-fixture',
    visitor: {},
    post(file: { metadata: Record<string, unknown> }) {
      file.metadata.cssx = {
        candidates: { 'bg-[#ffffff]': 'd1' },
        origins: {},
        composites: {},
        atomicClasses: [],
        cssOnlySignature: '',
        diagnostics: [],
      };
    },
  });
  vi.resetModules();
  vi.doMock('@cssxio/babel-plugin', () => ({ default: mockBabelPlugin }));
  try {
    const { transformBabelCssxModule: transformWithMockMetadata } = await import('./transform-babel-cssx-module');
    const result = await transformWithMockMetadata(
      `import { sx } from '@cssxio/cssx'; export const className = sx('bg-[#ffffff]');`,
      '/project/src/Card.tsx',
      { policy: { rules: { arbitraryColors: 'warn' } } },
      undefined,
      { policyRoot: '/project', compileCss: false },
    );

    expect(result.policyReport?.diagnostics[0]?.location).toEqual({ source: 'src/Card.tsx' });
  } finally {
    vi.doUnmock('@cssxio/babel-plugin');
    vi.resetModules();
  }
});
