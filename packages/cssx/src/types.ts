/** A utility record created by the compiler. */
export type CompiledUtility = readonly [
  className: string | null,
  scope: string,
  group: string,
  ...conflicts: readonly string[],
];

/** A compiled style that `props` can merge. */
export interface CompiledStyle {
  /** Identifies an object that was produced by the CSSX compiler. */
  readonly $$css: 2;
  /** Composite class used when this style is applied on its own. */
  readonly c: string;
  /** Stores utility records used to merge this compiled style. */
  readonly _: readonly CompiledUtility[];
}

/** A value accepted by `props`. */
export type StyleInput = CompiledStyle | string | false | null | undefined | readonly StyleInput[];

/** One axis in a component recipe, keyed by a static option and its utility string. */
export type VariantAxisDefinition = Readonly<Record<string, string | null>>;

/** All named axes in a component recipe. */
export type VariantAxesDefinition = Readonly<Record<string, VariantAxisDefinition>>;

/** Converts boolean option keys to boolean input props while preserving string option keys. */
export type VariantAxisValue<Axis extends VariantAxisDefinition> = {
  [Key in keyof Axis]: Key extends 'true' | 'false' ? boolean : Key extends string ? Key : never;
}[keyof Axis];

/** The inferred values accepted for each axis. A null input explicitly suppresses its default. */
export type VariantSelection<Axes extends VariantAxesDefinition> = {
  readonly [Axis in keyof Axes]?: VariantAxisValue<Axes[Axis]> | null;
};

/** Scalar or array condition used to select a compound recipe style. */
export type VariantCompoundCondition<Axis extends VariantAxisDefinition> =
  VariantAxisValue<Axis> | readonly VariantAxisValue<Axis>[];

/** One conditional style appended after all individual axis styles. */
export type VariantCompoundVariant<Axes extends VariantAxesDefinition> = {
  readonly [Axis in keyof Axes]?: VariantCompoundCondition<Axes[Axis]>;
} & ({ readonly class: string; readonly className?: string } | { readonly class?: string; readonly className: string });

/** Static source configuration for a typed component recipe. */
export interface VariantRecipeDefinition<Axes extends VariantAxesDefinition = VariantAxesDefinition> {
  /** Utility strings applied before every selected axis. */
  readonly base?: string;
  /** Static utility branches keyed by axis and option. Use the `true`/`false` keys for boolean props. */
  readonly variants: Axes;
  /** Axis values selected when the caller omits a prop. */
  readonly defaultVariants?: VariantSelection<Axes>;
  /** Ordered conditional styles matched against the selected values and defaults. */
  readonly compoundVariants?: readonly VariantCompoundVariant<Axes>[];
}

/** Props inferred from a recipe's declared axis and option keys. */
export type VariantRecipeProps<Axes extends VariantAxesDefinition> = VariantSelection<Axes> & {
  /** An external class string appended after the recipe's base, axes, and compounds. */
  readonly class?: string;
  /** An external class string appended after `class`, matching CVA's input convention. */
  readonly className?: string;
};

/** Runtime output from a recipe, accepted directly by `cssx.props()`. */
export type VariantRecipeOutput = readonly StyleInput[];

/** A value accepted by `sx`. */
export type SxInput = string | false | null | undefined | readonly SxInput[];

/** A map of style names to compiled styles. */
export type StyleMap<T extends Readonly<Record<string, string>>> = {
  readonly [Key in keyof T]: CompiledStyle;
};
