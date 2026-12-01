import { transformSync } from '@babel/core';
import type { NodePath } from '@babel/core';
import * as types from '@babel/types';
import { expect, it } from 'vitest';

import { isVariantsCall } from './is-variants-call';
import { readVariantRecipe } from './read-variant-recipe';
import type { ParsedVariantRecipe } from './read-variant-recipe';

function read(source: string): {
  readonly recipe: ParsedVariantRecipe | undefined;
  readonly ranges: readonly unknown[];
} {
  let recipe: ParsedVariantRecipe | undefined;
  const ranges: unknown[] = [];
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

it('rejects non-static objects, unsupported recipe keys, and invalid static utilities', () => {
  for (const recipe of [
    'cssx.variants(recipe)',
    'cssx.variants({ ...base, variants: {} })',
    'cssx.variants({ [key]: "x", variants: {} })',
    'cssx.variants({ base: `dynamic-${value}`, variants: {} })',
    'cssx.variants({ variants: {} })',
    'cssx.variants({ variants: axes, extra: "x" })',
    'cssx.variants({ variants: { intent: options } })',
    'cssx.variants({ variants: { class: { primary: "p-4" } } })',
    'cssx.variants({ variants: { intent: { __proto__: "p-4" } } })',
    'cssx.variants({ variants: { intent: { primary: false } } })',
    'cssx.variants({ base: "p-4", variants: {}, defaultVariants: defaults })',
  ]) {
    expect(() => read(`import * as cssx from '@cssxio/cssx'; ${recipe};`), recipe).toThrow();
  }
});

it('rejects undeclared defaults and unsupported default values', () => {
  for (const defaults of ['{ missing: "primary" }', '{ intent: "ghost" }', '{ intent: 1 }']) {
    expect(
      () =>
        read(
          `import * as cssx from '@cssxio/cssx'; cssx.variants({ variants: { intent: { primary: "p-4" } }, defaultVariants: ${defaults} });`,
        ),
      defaults,
    ).toThrow();
  }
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
