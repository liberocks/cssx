import { transformSync } from '@babel/core';
import { expect, it } from 'vitest';

import cssxBabelPlugin from '../index';

function transform(source: string, options: Record<string, unknown> = {}) {
  return transformSync(source, {
    babelrc: false,
    configFile: false,
    filename: '/project/Button.tsx',
    plugins: [[cssxBabelPlugin, options]],
  });
}

it('compiles every reusable recipe branch once and retains branches of a referenced recipe', () => {
  const result = transform(`
    import * as cssx from '@cssxio/cssx';
    const button = cssx.variants({
      base: 'inline-flex',
      variants: {
        intent: { primary: 'bg-blue-600', outline: 'border' },
        disabled: { true: 'opacity-50', false: null },
      },
      defaultVariants: { intent: 'primary', disabled: false },
      compoundVariants: [{ intent: 'outline', disabled: true, class: 'ring-1' }],
    });
    export const className = cssx.props(button({ intent: 'outline', disabled: true })).className;
  `);

  expect(result?.code).toContain('cssx.variants({');
  expect(result?.code).toContain('button({');
  expect(result?.code).not.toContain('bg-blue-600');
  const metadata = result?.metadata as { readonly cssx?: { readonly candidates: Record<string, string> } } | undefined;
  expect(Object.keys(metadata?.cssx?.candidates ?? {}).sort()).toEqual(
    ['bg-blue-600', 'border', 'inline-flex', 'opacity-50', 'ring-1'].sort(),
  );
});

it('does not emit recipe candidates when the recipe binding is unused', () => {
  const result = transform(`
    import { variants } from '@cssxio/cssx';
    const unused = variants({ base: 'p-4', variants: { intent: { primary: 'bg-red-500' } } });
  `);

  const metadata = result?.metadata as { readonly cssx?: { readonly candidates: Record<string, string> } } | undefined;
  expect(metadata?.cssx?.candidates).toEqual({});
});

it('requires recipes to be module scoped and rejects computed API access', () => {
  expect(() =>
    transform(`import { variants } from '@cssxio/cssx'; function make() { return variants({ variants: {} }); }`),
  ).toThrow('cssx.variants() must be declared at module scope');
  expect(() => transform(`import * as cssx from '@cssxio/cssx'; cssx['variants']({ variants: {} });`)).toThrow(
    'CSSX API calls must use dot notation',
  );
});

it('reports utility compilation failures at the recipe call site', () => {
  expect(() =>
    transform(`
      import { variants } from '@cssxio/cssx';
      const button = variants({ variants: { intent: { primary: 'definitely-invalid' } } });
      export { button };
    `),
  ).toThrow('cannot classify utility');
});

it('emits a linear style inventory for many independent axes instead of every combination', () => {
  const variants = Object.fromEntries(
    Array.from({ length: 12 }, (_, index) => [
      `axis${index}`,
      { off: `w-[${index + 1}px]`, on: `w-[${index + 13}px]` },
    ]),
  );
  const result = transform(
    `import { variants } from '@cssxio/cssx'; export const recipe = variants(${JSON.stringify({ variants })});`,
  );
  const metadata = result?.metadata as { readonly cssx?: { readonly candidates: Record<string, string> } } | undefined;

  expect(Object.keys(metadata?.cssx?.candidates ?? {})).toHaveLength(24);
  expect((result?.code ?? '').length).toBeLessThan(30_000);
});
