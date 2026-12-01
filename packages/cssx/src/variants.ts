import { isCompiledStyle } from './is-compiled-style';
import type {
  CompiledStyle,
  VariantAxesDefinition,
  VariantRecipeDefinition,
  VariantRecipeOutput,
  VariantRecipeProps,
} from './types';

/** Runtime shape emitted by the CSSX source transform. */
interface CompiledVariantRecipe<Axes extends VariantAxesDefinition> {
  readonly base?: CompiledStyle;
  readonly variants: Readonly<Record<string, Readonly<Record<string, CompiledStyle | null>>>>;
  readonly defaultVariants?: VariantRecipeDefinition<Axes>['defaultVariants'];
  readonly compoundVariants?: readonly Readonly<Record<string, unknown>>[];
}

/**
 * Defines a static, typed recipe whose selected compiled branches are composed with `props()`.
 *
 * @param definition Static base, axes, defaults, and compound style utilities.
 * @returns A selection function returning CSSX style inputs.
 * @throws When the source transform has not replaced static utility strings with compiled styles.
 */
export function variants<const Axes extends VariantAxesDefinition>(
  definition: VariantRecipeDefinition<Axes>,
): (selection?: VariantRecipeProps<Axes>) => VariantRecipeOutput {
  const compiled = definition as unknown as CompiledVariantRecipe<Axes>;

  /** Checks one generated branch before it can reach runtime composition. */
  function assertCompiledStyle(value: unknown, location: string): asserts value is CompiledStyle {
    if (!isCompiledStyle(value as never)) {
      throw new Error(`cssx.variants() must be compiled before runtime use (${location}).`);
    }
  }

  if (!compiled.variants || typeof compiled.variants !== 'object' || Array.isArray(compiled.variants)) {
    throw new Error('cssx.variants() must be compiled before runtime use (variants).');
  }
  if (compiled.base !== undefined) {
    assertCompiledStyle(compiled.base, 'base');
  }
  for (const [axis, options] of Object.entries(compiled.variants)) {
    for (const [value, style] of Object.entries(options)) {
      if (style !== null) {
        assertCompiledStyle(style, `variants.${axis}.${value}`);
      }
    }
  }
  for (let index = 0; index < (compiled.compoundVariants?.length ?? 0); index++) {
    const compound = compiled.compoundVariants![index]!;
    if (compound.class !== undefined) {
      assertCompiledStyle(compound.class, `compoundVariants.${index}.class`);
    }
    if (compound.className !== undefined) {
      assertCompiledStyle(compound.className, `compoundVariants.${index}.className`);
    }
  }

  return (selection = {}) => {
    const output: VariantRecipeOutput[number][] = [];
    if (compiled.base) {
      output.push(compiled.base);
    }

    const resolved: Record<string, string | boolean | null | undefined> = Object.create(null) as Record<
      string,
      string | boolean | null | undefined
    >;
    for (const [axis, options] of Object.entries(compiled.variants)) {
      const selected = selection[axis as keyof typeof selection] ?? compiled.defaultVariants?.[axis as keyof Axes];
      const explicit = selection[axis as keyof typeof selection];
      const value = explicit === null ? null : selected;
      resolved[axis] = value as string | boolean | null | undefined;
      if (value === null || value === undefined) {
        continue;
      }
      const style = options[String(value)];
      if (style) {
        output.push(style);
      }
    }

    for (const compound of compiled.compoundVariants ?? []) {
      const conditions = Object.entries(compound).filter(([key]) => key !== 'class' && key !== 'className');
      const matches = conditions.every(([axis, expected]) => {
        const value = resolved[axis];
        if (value === null || value === undefined) {
          return false;
        }
        const expectedValues = Array.isArray(expected) ? expected : [expected];
        return expectedValues.some((expectedValue) => String(expectedValue) === String(value));
      });
      if (!matches) {
        continue;
      }
      if (compound.class) {
        output.push(compound.class as CompiledStyle);
      }
      if (compound.className) {
        output.push(compound.className as CompiledStyle);
      }
    }

    if (typeof selection.class === 'string') {
      output.push(selection.class);
    }
    if (typeof selection.className === 'string') {
      output.push(selection.className);
    }
    return output;
  };
}
