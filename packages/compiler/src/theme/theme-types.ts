/** Resolved theme data used while compiling utilities. */
export interface CssxTheme {
  /** Token values, including default values and user overrides. */
  readonly tokens: Readonly<Record<string, string>>;
  /** Complete keyframe rules keyed by animation name. */
  readonly keyframes: Readonly<Record<string, string>>;
  /** Controls whether utility values are inlined or emitted as variables. */
  readonly mode: ThemeOutputMode;
  /** Optional variable prefix used by reference output. */
  readonly prefix: string;
  /** Project-defined static utilities parsed from the CSS theme source. */
  readonly utilities?: Readonly<Record<string, CssxUtilityDefinition>>;
  /** Project-defined selector variants parsed from the CSS theme source. */
  readonly customVariants?: Readonly<Record<string, CssxCustomVariant>>;
}

/** A source location used in CSSX utility-definition diagnostics. */
export interface CssxUtilitySourceLocation {
  /** One-based source line. */
  readonly line: number;
  /** One-based source column. */
  readonly column: number;
}

/** One declaration in a project-defined static utility. */
export interface CssxUtilityDeclaration {
  /** CSS property name, normalized to lowercase except custom properties. */
  readonly property: string;
  /** Literal CSS value from the utility definition. */
  readonly value: string;
  /** Selector suffix from a supported nested rule such as `&::-webkit-scrollbar`. */
  readonly selectorSuffix?: string;
}

/** A static `@utility name { ... }` definition with its declaration source. */
export interface CssxUtilityDefinition {
  /** Static utility name used as the CSSX candidate. */
  readonly name: string;
  /** Flattened root and nested-selector declarations in source order. */
  readonly declarations: readonly CssxUtilityDeclaration[];
  /** Location of the `@utility` directive for duplicate-name diagnostics. */
  readonly source: CssxUtilitySourceLocation;
}

/** A static `@custom-variant name (&selector)` definition. */
export interface CssxCustomVariant {
  /** Static variant name used before a utility candidate. */
  readonly name: string;
  /** One selector template containing exactly one real `&` nesting marker. */
  readonly selector: string;
  /** Location of the directive for duplicate-name diagnostics. */
  readonly source: CssxUtilitySourceLocation;
}

/** Controls how resolved theme tokens appear in generated CSS. */
export type ThemeOutputMode = 'inline' | 'reference' | 'static';
