import { transformFromAstSync, transformSync } from '@babel/core';
import * as types from '@babel/types';
import * as compiler from '@cssxio/compiler';
import { expect, it, vi } from 'vitest';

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
      compoundVariants: [
        { intent: 'outline', disabled: true, class: 'ring-1', className: 'font-semibold' },
        { intent: 'primary', className: 'underline' },
        { intent: 'primary', class: 'outline-none' },
      ],
    });
    export const className = cssx.props(button({ intent: 'outline', disabled: true })).className;
  `);

  expect(result?.code).toContain('cssx.variants({');
  expect(result?.code).toContain('button({');
  expect(result?.code).not.toContain('bg-blue-600');
  const metadata = result?.metadata as { readonly cssx?: { readonly candidates: Record<string, string> } } | undefined;
  expect(Object.keys(metadata?.cssx?.candidates ?? {}).sort()).toEqual(
    [
      'bg-blue-600',
      'border',
      'font-semibold',
      'inline-flex',
      'opacity-50',
      'outline-none',
      'ring-1',
      'underline',
    ].sort(),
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

it('reports a useful diagnostic when the compiler throws a non-Error value', () => {
  const compile = vi.spyOn(compiler, 'compileStyleRecords').mockImplementation(() => {
    throw { kind: 'synthetic compiler failure' };
  });

  try {
    expect(() =>
      transform(`import { variants } from '@cssxio/cssx'; variants({ variants: { intent: { primary: 'p-4' } } });`),
    ).toThrow('Unable to compile CSSX variant recipe styles.');
  } finally {
    compile.mockRestore();
  }
});

it('uses stable anchors for named and inline recipes in both development strategies', () => {
  const named = transform(
    `import { variants } from '@cssxio/cssx'; const button = variants({ variants: { intent: { primary: 'font-bold' } } }); export { button };`,
    { stableClassNames: true },
  );
  const inline = `import { variants, props } from '@cssxio/cssx'; export const className = props(variants({ variants: { intent: { primary: 'font-bold' } } })).className;`;
  const sourceLocation = transform(inline, { stableClassNames: true });
  const moduleOrder = transform(inline, { stableClassNames: true, stableClassNameStrategy: 'module-order' });

  expect(named?.code).toContain('variants({');
  expect(sourceLocation?.code).toContain('variants({');
  expect(moduleOrder?.code).toContain('variants({');
  expect(moduleOrder?.metadata).toBeDefined();
});

it('records authored class compositions for development variant recipes', () => {
  const result = transform(
    `import { variants } from '@cssxio/cssx'; export const button = variants({ base: 'p-4', variants: { size: { compact: 'px-2' } } });`,
    { mode: 'development' },
  );
  const metadata = result?.metadata as
    { readonly cssx?: { readonly traces: readonly { readonly candidates: readonly string[] }[] } } | undefined;

  expect(metadata?.cssx?.traces).toEqual(expect.arrayContaining([expect.objectContaining({ candidates: ['p-4'] })]));
});

it('uses zero-valued source coordinates when a transformed AST has no locations', () => {
  const call = types.callExpression(types.identifier('variants'), [
    types.objectExpression([
      types.objectProperty(
        types.identifier('variants'),
        types.objectExpression([
          types.objectProperty(
            types.identifier('intent'),
            types.objectExpression([
              types.objectProperty(types.identifier('primary'), types.stringLiteral('font-bold')),
            ]),
          ),
        ]),
      ),
    ]),
  ]);
  const ast = types.file(
    types.program([
      types.importDeclaration(
        [types.importSpecifier(types.identifier('variants'), types.identifier('variants'))],
        types.stringLiteral('@cssxio/cssx'),
      ),
      types.expressionStatement(call),
    ]),
  );
  const result = transformFromAstSync(ast, '', {
    babelrc: false,
    configFile: false,
    filename: '/project/Button.tsx',
    plugins: [[cssxBabelPlugin, { stableClassNames: true }]],
  });

  expect(result?.code).toContain('variants({');
  expect(result?.metadata).toBeDefined();
});

it('tracks candidates for recipes used inline inside props()', () => {
  const result = transform(
    `import { variants, props } from '@cssxio/cssx'; export const className = props(variants({ variants: { intent: { primary: 'font-bold' } } })).className;`,
  );
  const metadata = result?.metadata as { readonly cssx?: { readonly candidates: Record<string, string> } } | undefined;

  expect(metadata?.cssx?.candidates).toHaveProperty('font-bold');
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
