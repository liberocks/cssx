import { serializeCss } from '@cssxio/compiler';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { transformCssxModule } from './transform-cssx-module';

beforeEach(() => {
  vi.stubEnv('CSSX_DISABLE_NATIVE_COMPILER', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

it('compiles CSSX source into transformed JavaScript and utility rules', async () => {
  const result = await transformCssxModule(
    `import { sx } from '@cssxio/cssx';\nexport const className = sx('p-4');`,
    '/project/styles.ts',
  );

  expect(result?.code).not.toContain('@cssxio/cssx');
  expect(serializeCss(result?.rules ?? [])).toContain('padding:calc(0.25rem * 4)');
  expect(result?.candidates).toHaveProperty('p-4');
});

it.each(['serial', 'hash', 'source'] as const)(
  'changes %s production class names for each build and keeps each stylesheet in sync',
  async (naming) => {
    const source = `import { sx } from '@cssxio/cssx'; export const className = sx('p-4 bg-blue-500');`;
    const first = await transformCssxModule(source, '/project/styles.ts', {
      mode: 'production',
      naming,
      buildId: 'release-one',
      sourceMap: false,
    });
    const second = await transformCssxModule(source, '/project/styles.ts', {
      mode: 'production',
      naming,
      buildId: 'release-two',
      sourceMap: false,
    });

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first?.code).toContain('-brelease-one');
    expect(second?.code).toContain('-brelease-two');
    expect(first?.code).not.toBe(second?.code);
    expect(serializeCss(first?.rules ?? [])).toContain('-brelease-one');
    expect(serializeCss(second?.rules ?? [])).toContain('-brelease-two');
    expect(serializeCss(first?.rules ?? []).replaceAll('-brelease-one', '-bBUILD')).toBe(
      serializeCss(second?.rules ?? []).replaceAll('-brelease-two', '-bBUILD'),
    );
  },
);

it('evaluates policy rules for static candidates inside nested expressions and retains a machine report', async () => {
  const result = await transformCssxModule(
    `import { sx } from '@cssxio/cssx';\nexport const className = sx(enabled ? 'bg-[#ff0000]' : 'bg-[#0000ff]');`,
    '/project/src/Card.tsx',
    { mode: 'production', policy: { rules: { arbitraryColors: 'warn' } } },
    undefined,
    { policyRoot: '/project' },
  );

  expect(result?.policyReport).toMatchObject({
    schemaVersion: 1,
    diagnostics: [
      { ruleId: 'cssx/arbitrary-colors', severity: 'warning', candidate: 'bg-[#ff0000]' },
      { ruleId: 'cssx/arbitrary-colors', severity: 'warning', candidate: 'bg-[#0000ff]' },
    ],
    summary: { errors: 0, warnings: 2, suppressions: 0 },
  });
  expect(result?.policyReport?.diagnostics.every(({ location }) => location?.source === 'src/Card.tsx')).toBe(true);
});

it('fails the source transform on configured policy errors and applies only the exact file exception', async () => {
  const code = `import { sx } from '@cssxio/cssx';\nexport const className = sx('bg-[#ff0000]');`;
  const policy = {
    rules: { arbitraryColors: 'error' as const },
    exceptions: [
      {
        ruleId: 'cssx/arbitrary-colors' as const,
        candidate: 'bg-[#ff0000]',
        source: 'src/Legacy.tsx',
        reason: 'Legacy palette is being migrated.',
      },
    ],
  };

  await expect(
    transformCssxModule(code, '/project/src/Card.tsx', { mode: 'production', policy }, undefined, {
      policyRoot: '/project',
    }),
  ).rejects.toThrow('CSSX policy rejected 1 candidate');

  const legacy = await transformCssxModule(code, '/project/src/Legacy.tsx', { mode: 'production', policy }, undefined, {
    policyRoot: '/project',
  });
  expect(legacy?.policyReport?.diagnostics).toEqual([]);
  expect(legacy?.policyReport?.suppressions).toEqual([
    {
      ruleId: 'cssx/arbitrary-colors',
      candidate: 'bg-[#ff0000]',
      source: 'src/Legacy.tsx',
      reason: 'Legacy palette is being migrated.',
    },
  ]);
});

it('reports deprecated utilities that the active compiler no longer emits', async () => {
  const result = await transformCssxModule(
    `import { sx } from '@cssxio/cssx'; export const className = sx('text-opacity-50');`,
    '/project/src/Legacy.tsx',
    {
      mode: 'production',
      policy: {
        rules: {
          deprecatedUtilities: { severity: 'warn', replacements: { 'text-opacity-50': 'text-black/50' } },
        },
      },
    },
    undefined,
    { policyRoot: '/project' },
  );

  expect(result?.diagnostics).toEqual([{ utility: 'text-opacity-50', line: 0, column: expect.any(Number) }]);
  expect(result?.policyReport?.diagnostics).toMatchObject([
    {
      ruleId: 'cssx/deprecated-utilities',
      severity: 'warning',
      candidate: 'text-opacity-50',
      replacement: 'text-black/50',
    },
  ]);
});

it.each([
  {
    candidate: 'text-lg',
    policy: { rules: { allowedTypography: { severity: 'error' as const, allow: [] } } },
    ruleId: 'cssx/allowed-typography',
  },
  {
    candidate: 'z-50',
    policy: { rules: { allowedZIndex: { severity: 'error' as const, allow: [] } } },
    ruleId: 'cssx/allowed-z-index',
  },
])('fails the build for configured $ruleId policy errors', async ({ candidate, policy, ruleId }) => {
  await expect(
    transformCssxModule(
      `import { sx } from '@cssxio/cssx'; export const className = sx('${candidate}');`,
      '/project/src/Card.tsx',
      { mode: 'production', policy },
      undefined,
      { policyRoot: '/project' },
    ),
  ).rejects.toThrow(ruleId);
});

it('extracts every static recipe branch and preserves dynamic selection for runtime', async () => {
  const result = await transformCssxModule(
    `import { variants, props } from '@cssxio/cssx';
const button = variants({
  base: 'inline-flex',
  variants: {
    intent: { primary: 'bg-blue-600', outline: 'border' },
    disabled: { true: 'opacity-50', false: null },
  },
  defaultVariants: { intent: 'primary', disabled: false },
  compoundVariants: [{ intent: 'outline', disabled: true, class: 'ring-1' }],
});
export const className = props(button({ intent: 'outline', disabled: true })).className;`,
    '/project/Button.tsx',
    { mode: 'production' },
  );

  expect(result?.code).toContain('button({');
  expect(result?.code).toContain('variants({');
  expect(result?.candidates).toHaveProperty('bg-blue-600');
  expect(result?.candidates).toHaveProperty('border');
  expect(result?.candidates).toHaveProperty('opacity-50');
  expect(result?.candidates).toHaveProperty('ring-1');
  expect(serializeCss(result?.rules ?? [])).toContain('opacity:');
});

it('extracts CSSX styles passed to Effect UI HTML class builders', async () => {
  const result = await transformCssxModule(
    `import * as cssx from '@cssxio/cssx';
const styles = cssx.create({ root: 'p-4 bg-slate-950', active: 'scale-105' });
export const view = (h, active) => h.main.class(cssx.props(styles.root, active && styles.active).className);`,
    '/project/EffectUi.ts',
  );

  expect(result?.code).toContain('h.main.class(cssx.props(styles.root, active && styles.active).className)');
  expect(result?.candidates).toHaveProperty('p-4');
  expect(result?.candidates).toHaveProperty('bg-slate-950');
  expect(result?.candidates).toHaveProperty('scale-105');
  expect(serializeCss(result?.rules ?? [])).toContain('background-color:');
  expect(serializeCss(result?.rules ?? [])).toContain('--cssx-scale-x:1.05');
});

it('skips unsupported source files and modules without a CSSX import', async () => {
  await expect(transformCssxModule('const className = "p-4";', '/project/styles.ts')).resolves.toBeNull();
  await expect(
    transformCssxModule(`import { sx } from '@cssxio/cssx';\nsx('p-4');`, '/project/styles.txt'),
  ).resolves.toBeNull();
});

it('returns a successful native static sx transform before the Babel fallback', async () => {
  const nativeTransform = {
    code: 'export const className = "d1";',
    rules: [],
    candidates: { 'p-4': 'd1' },
    composites: {},
    atomicClasses: ['d1'],
    origins: {},
    cssOnlySignature: '',
  };
  const tryTransformNativeStaticSxModule = vi.fn().mockResolvedValue(nativeTransform);
  vi.resetModules();
  vi.doMock('./try-transform-native-static-sx', () => ({ tryTransformNativeStaticSxModule }));
  try {
    const { transformCssxModule: transformWithNative } = await import('./transform-cssx-module');
    const result = await transformWithNative(
      `import { sx } from '@cssxio/cssx'; export const className = sx('p-4');`,
      '/project/styles.ts',
      {
        mode: 'development',
        stableClassNames: true,
        stableClassNameStrategy: 'module-order',
        policy: { rules: { arbitraryColors: 'off' } },
      },
      undefined,
      { compileCss: false },
    );

    expect(result).toBe(nativeTransform);
    expect(tryTransformNativeStaticSxModule).toHaveBeenCalledOnce();
  } finally {
    vi.doUnmock('./try-transform-native-static-sx');
    vi.resetModules();
  }
});

it('uses the native production create/props path when the addon is available', async () => {
  const source =
    "import { create, props } from '@cssxio/cssx'; const styles = create({ root: 'p-4' }); export const value = props(styles.root);";
  const createStart = source.indexOf('create(');
  const propsStart = source.indexOf('props(');
  const calls = [
    {
      entryPoint: 'create',
      start: createStart,
      end: source.indexOf(');', createStart) + 1,
      startUtf16: createStart,
      endUtf16: source.indexOf(');', createStart) + 1,
      line: 1,
      column: 0,
      staticSx: false,
      staticCreate: true,
      staticProps: false,
      fastTransformSafe: true,
      utilities: [],
      styles: [{ name: 'root', utilities: 'p-4' }],
      styleNames: [],
    },
    {
      entryPoint: 'props',
      start: propsStart,
      end: source.indexOf(');', propsStart) + 1,
      startUtf16: propsStart,
      endUtf16: source.indexOf(');', propsStart) + 1,
      line: 1,
      column: 0,
      staticSx: false,
      staticCreate: false,
      staticProps: true,
      fastTransformSafe: true,
      utilities: [],
      styles: [],
      styleNames: ['root'],
    },
  ];
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.stubEnv('CSSX_DISABLE_NATIVE_COMPILER', '');
  vi.stubEnv('CSSX_NATIVE_COMPILER_PATH', '/mock/cssx-native.node');
  const dlopen = vi.spyOn(process, 'dlopen').mockImplementation((module) => {
    (module as { exports: unknown }).exports = { findCssxCalls: () => calls };
  });
  try {
    const { transformCssxModule: transformWithNative } = await import('./transform-cssx-module');
    const result = await transformWithNative(source, '/project/styles.ts', {
      mode: 'production',
      sourceMap: false,
    });

    expect(result?.code).toContain('className');
    expect(result?.candidates).toHaveProperty('p-4');
    expect(dlopen).toHaveBeenCalledOnce();
  } finally {
    dlopen.mockRestore();
    vi.unstubAllEnvs();
  }
});
