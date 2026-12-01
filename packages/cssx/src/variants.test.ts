import { expect, it } from 'vitest';

import type { CompiledStyle, VariantRecipeDefinition, VariantRecipeOutput } from './types';
import { variants } from './variants';

const style = (className: string): CompiledStyle => ({
  $$css: 2,
  c: className,
  _: [[className, 's', className]],
});

type TestAxes = {
  readonly intent: { readonly primary: string; readonly outline: string };
  readonly disabled: { readonly true: string; readonly false: null };
};

it('selects defaults, boolean branches, compounds, and external class overrides in order', () => {
  const compiled = {
    base: style('base'),
    variants: {
      intent: { primary: style('primary'), outline: style('outline') },
      disabled: { true: style('disabled'), false: null },
    },
    defaultVariants: { intent: 'primary', disabled: false },
    compoundVariants: [
      { intent: 'outline', disabled: true, class: style('compound') },
      { intent: ['outline', 'primary'], className: style('compound-array') },
    ],
  } as unknown as VariantRecipeDefinition<TestAxes>;

  const recipe = variants(compiled);
  expect(recipe({})).toEqual([style('base'), style('primary'), style('compound-array')]);
  expect(
    recipe({
      intent: 'outline',
      disabled: true,
      class: 'external-class',
      className: 'external-class-name',
    }),
  ).toEqual([
    style('base'),
    style('outline'),
    style('disabled'),
    style('compound'),
    style('compound-array'),
    'external-class',
    'external-class-name',
  ] satisfies VariantRecipeOutput);
});

it('allows null to suppress an axis default and keeps unmatched compounds out', () => {
  const recipe = variants({
    base: style('base'),
    variants: { intent: { primary: style('primary') } },
    defaultVariants: { intent: 'primary' },
    compoundVariants: [{ intent: 'primary', class: style('compound') }],
  } as unknown as VariantRecipeDefinition<{ readonly intent: { readonly primary: string } }>);

  expect(recipe({ intent: null })).toEqual([style('base')]);
  expect(recipe({ intent: 'unknown' as never })).toEqual([style('base')]);
});

it('rejects an untransformed recipe before it can return uncompiled utility strings', () => {
  expect(() =>
    variants({
      base: 'p-4',
      variants: { intent: { primary: 'bg-blue-500' } },
    }),
  ).toThrow('cssx.variants() must be compiled before runtime use');
});

it('rejects a malformed transformed variants table', () => {
  expect(() => variants({ variants: [] } as unknown as VariantRecipeDefinition)).toThrow(
    'cssx.variants() must be compiled before runtime use (variants).',
  );
});

it('selects only one branch per axis when a recipe has many independent axes', () => {
  const axes = Object.fromEntries(
    Array.from({ length: 12 }, (_, index) => [
      `axis${index}`,
      { off: style(`off-${index}`), on: style(`on-${index}`) },
    ]),
  );
  const selection = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`axis${index}`, 'on']));
  const recipe = variants({ variants: axes } as unknown as VariantRecipeDefinition);

  expect(recipe(selection)).toHaveLength(12);
});
