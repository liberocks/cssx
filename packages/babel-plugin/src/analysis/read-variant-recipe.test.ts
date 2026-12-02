import { transformFromAstSync, transformSync } from '@babel/core';
import type { NodePath } from '@babel/core';
import * as types from '@babel/types';
import { expect, it } from 'vitest';

import { cssOnlySignature } from '../state/css-only-signature';
import { isVariantsCall } from './is-variants-call';
import { readVariantRecipe } from './read-variant-recipe';
import type { ParsedVariantRecipe } from './read-variant-recipe';

function read(source: string): {
  readonly recipe: ParsedVariantRecipe | undefined;
  readonly ranges: readonly { readonly start: number; readonly end: number }[];
} {
  let recipe: ParsedVariantRecipe | undefined;
  const ranges: { readonly start: number; readonly end: number }[] = [];
  transformSync(source, {
    babelrc: false,
    configFile: false,
    plugins: [
      () => ({
        visitor: {
          CallExpression(path: NodePath<types.CallExpression>) {
            if (isVariantsCall(path, types, '@cssxio/cssx')) {
              recipe = readVariantRecipe(path, types, (range) => ranges.push(range));
            }
          },
        },
      }),
    ],
  });
  return { recipe, ranges };
}

/** Runs recipe parsing against one hand-built AST, including Babel nodes without source locations. */
function readAst(call: types.CallExpression): readonly { readonly start: number; readonly end: number }[] {
  const ranges: { readonly start: number; readonly end: number }[] = [];
  const ast = types.file(types.program([types.expressionStatement(call)]));
  transformFromAstSync(ast, '', {
    babelrc: false,
    configFile: false,
    plugins: [
      () => ({
        visitor: {
          CallExpression(path: NodePath<types.CallExpression>) {
            if (types.isIdentifier(path.node.callee, { name: 'variants' })) {
              readVariantRecipe(path, types, (range) => ranges.push(range));
            }
          },
        },
      }),
    ],
  });
  return ranges;
}

it('reads static axes, defaults, boolean values, and ordered compound selectors', () => {
  const result = read(`
    import * as cssx from '@cssxio/cssx';
    const base = 'flex p-2';
    const defaultIntent = 'primary';
    const defaultDisabled = false;
    const button = cssx.variants({
      base,
      variants: {
        intent: { primary: 'bg-red-500', outline: null },
        disabled: { true: 'opacity-50', false: null },
      },
      defaultVariants: { intent: defaultIntent, disabled: defaultDisabled },
      compoundVariants: [
        { intent: ['primary', 'outline'], disabled: true, class: 'ring-1', className: 'font-semibold' },
      ],
    });
  `);

  expect(result.recipe).toEqual({
    styles: {
      'style-0': 'flex p-2',
      'style-1': 'bg-red-500',
      'style-2': 'opacity-50',
      'style-3': 'ring-1',
      'style-4': 'font-semibold',
    },
    base: 'style-0',
    variants: {
      intent: { primary: 'style-1', outline: null },
      disabled: { true: 'style-2', false: null },
    },
    defaultVariants: { intent: 'primary', disabled: false },
    compoundVariants: [
      {
        conditions: { intent: ['primary', 'outline'], disabled: true },
        class: 'style-3',
        className: 'style-4',
      },
    ],
  });
  expect(result.ranges).toHaveLength(5);
});

it('allows null defaults to disable a style axis', () => {
  const result = read(`
    import * as cssx from '@cssxio/cssx';
    cssx.variants({ variants: { intent: { primary: 'p-4' } }, defaultVariants: { intent: null } });
  `);

  expect(result.recipe?.defaultVariants).toEqual({ intent: null });
});

it('tracks the source literal behind a const utility alias for CSS-only edits', () => {
  const source = `
    import * as cssx from '@cssxio/cssx';
    const base = 'p-4';
    const button = cssx.variants({ base, variants: { intent: { primary: 'bg-blue-500' } } });
  `;
  const result = read(source);
  const literal = "'p-4'";
  const start = source.indexOf(literal);

  expect(result.ranges[0]).toEqual({ start, end: start + literal.length });

  const changedSource = source.replace('p-4', 'p-12');
  const changedResult = read(changedSource);
  expect(cssOnlySignature(changedSource, changedResult.ranges)).toBe(cssOnlySignature(source, result.ranges));
});

it('keeps a const alias reference in the CSS-only signature when the alias has other uses', () => {
  const source = `
    import * as cssx from '@cssxio/cssx';
    const base = 'p-4';
    console.log(base);
    const button = cssx.variants({ base, variants: { intent: { primary: 'bg-blue-500' } } });
  `;
  const result = read(source);
  const start = source.indexOf('base,');

  expect(result.ranges[0]).toEqual({ start, end: start + 'base'.length });
});

it('accepts a compound that uses only className', () => {
  const result = read(`
    import * as cssx from '@cssxio/cssx';
    cssx.variants({
      variants: { intent: { primary: 'p-4' } },
      compoundVariants: [
        { intent: 'primary', className: 'font-medium' },
        { intent: 'primary', class: 'ring-1' },
      ],
    });
  `);

  expect(result.recipe?.compoundVariants).toEqual([
    { conditions: { intent: 'primary' }, className: 'style-1' },
    { conditions: { intent: 'primary' }, class: 'style-2' },
  ]);
});

it('rejects non-static objects, unsupported recipe keys, and invalid static utilities', () => {
  for (const recipe of [
    'cssx.variants(recipe)',
    'cssx.variants({ ...base, variants: {} })',
    'cssx.variants({ [key]: "x", variants: {} })',
    'cssx.variants({ base: `dynamic-${value}`, variants: {} })',
    'cssx.variants({ base: "p-4" })',
    'cssx.variants({ variants: {} })',
    'cssx.variants({ variants: axes, extra: "x" })',
    'cssx.variants({ variants: { intent: options } })',
    'cssx.variants({ variants: axes })',
    'cssx.variants({ variants: { class: { primary: "p-4" } } })',
    'cssx.variants({ variants: { intent: { __proto__: "p-4" } } })',
    'cssx.variants({ variants: { intent: {} } })',
    'cssx.variants({ variants: { intent: { primary: "p-4" } }, defaultVariants: defaults })',
    'cssx.variants({ variants: { intent: { primary: "p-4", primary: "p-5" } } })',
    'cssx.variants({ variants: { intent: { primary: false } } })',
    'cssx.variants({ base: "p-4", variants: {}, defaultVariants: defaults })',
  ]) {
    expect(() => read(`import * as cssx from '@cssxio/cssx'; ${recipe};`), recipe).toThrow();
  }
});

it('rejects undeclared defaults and unsupported default values', () => {
  for (const defaults of ['{ missing: "primary" }', '{ intent: "ghost" }', '{ intent: 1 }', '{ intent: defaults }']) {
    expect(
      () =>
        read(
          `import * as cssx from '@cssxio/cssx'; cssx.variants({ variants: { intent: { primary: "p-4" } }, defaultVariants: ${defaults} });`,
        ),
      defaults,
    ).toThrow();
  }
  expect(() =>
    read(
      `import * as cssx from '@cssxio/cssx'; const numeric = 1; cssx.variants({ variants: { intent: { primary: "p-4" } }, defaultVariants: { intent: numeric } });`,
    ),
  ).toThrow('default for "intent" values must be string, boolean, or null literals');
});

it('rejects invalid compound shapes, axes, options, and class values', () => {
  for (const compounds of [
    'compoundVariants',
    '[null]',
    '[{ intent: "primary" }]',
    '[{ missing: "primary", class: "p-4" }]',
    '[{ intent: "ghost", class: "p-4" }]',
    '[{ intent: [], class: "p-4" }]',
    '[{ intent: [null], class: "p-4" }]',
    '[{ intent: "primary", class: classes }]',
    '[{ intent: "primary" }]',
    '[{ class: "p-4" }]',
    '[{ intent: [,"primary"], class: "p-4" }]',
    '[,]',
    '[{ intent: "primary", ...other, class: "p-4" }]',
  ]) {
    expect(
      () =>
        read(
          `import * as cssx from '@cssxio/cssx'; cssx.variants({ variants: { intent: { primary: "bg-red-500" } }, compoundVariants: ${compounds} });`,
        ),
      compounds,
    ).toThrow();
  }
});

it('rejects unsupported property key nodes', () => {
  const options = types.objectExpression([types.objectProperty(types.bigIntLiteral('1'), types.stringLiteral('p-4'))]);
  const call = types.callExpression(types.identifier('variants'), [
    types.objectExpression([
      types.objectProperty(
        types.identifier('variants'),
        types.objectExpression([types.objectProperty(types.identifier('intent'), options)]),
      ),
    ]),
  ]);

  expect(() => readAst(call)).toThrow('contains an unsupported property name');
});

it('reports sparse compound AST entries at the array source', () => {
  const call = types.callExpression(types.identifier('variants'), [
    types.objectExpression([
      types.objectProperty(
        types.identifier('variants'),
        types.objectExpression([
          types.objectProperty(
            types.identifier('intent'),
            types.objectExpression([types.objectProperty(types.identifier('primary'), types.stringLiteral('p-4'))]),
          ),
        ]),
      ),
      types.objectProperty(types.identifier('compoundVariants'), types.arrayExpression([null])),
    ]),
  ]);

  expect(() => readAst(call)).toThrow('cssx.variants() compound 0 must be an object');
});

it('does not record CSS-only source ranges when hand-built string nodes have no positions', () => {
  const style = types.stringLiteral('p-4');
  const call = types.callExpression(types.identifier('variants'), [
    types.objectExpression([
      types.objectProperty(
        types.identifier('variants'),
        types.objectExpression([
          types.objectProperty(
            types.identifier('intent'),
            types.objectExpression([types.objectProperty(types.identifier('primary'), style)]),
          ),
        ]),
      ),
    ]),
  ]);

  expect(readAst(call)).toEqual([]);
});
