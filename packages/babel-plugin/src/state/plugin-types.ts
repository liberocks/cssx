import type {
  ClassNameAllocator,
  ClassNameOptions,
  CompiledStyle,
  DarkMode,
  ReusabilityBudget,
} from '@cssxio/compiler';

/** Options that control how the CSSX compiler plugin finds and compiles calls. */
export interface CssxPluginOptions {
  /** Uses readable development output or optimized production output. */
  readonly mode?: 'development' | 'production';
  /** Module specifier that exports the CSSX runtime. */
  readonly importSource?: string;
  /** CSS text containing the theme used to compile utilities. */
  readonly theme?: string;
  /** Options that control generated class names. */
  readonly className?: ClassNameOptions;
  /** Shared production class-name scope for independently run build processes. */
  readonly buildId?: string;
  /** Shared allocator used by a bundler to name classes across source modules. */
  readonly classNameAllocator?: ClassNameAllocator;
  /** Controls how aggressively static styles share generated class fragments. */
  readonly reusabilityBudget?: ReusabilityBudget;
  /** Uses source-addressed composite names across independently transformed modules. */
  readonly stableClassNames?: boolean;
  /** Chooses source locations or CSSX call order as the stable composite identity. */
  readonly stableClassNameStrategy?: 'source-location' | 'module-order';
  /** Canonical source identifier used when deriving stable composite class names. */
  readonly stableClassNameFileName?: string;
  /** Controls how the `dark` variant is activated. */
  readonly darkMode?: DarkMode;
}

/** Per-file data collected while the plugin transforms one source module. */
export interface FileState {
  /** Whether this Babel file uses authored development class names. */
  readonly dev?: boolean;
  /** Allocator shared by all CSSX calls transformed in this source module. */
  readonly classNameAllocator: ClassNameAllocator;
  /** Compiled styles stored by the local variable that received a create call. */
  readonly styles: Map<string, Readonly<Record<string, CompiledStyle>>>;
  /** Source candidates stored by style key for each local styles variable. */
  readonly styleCandidates: Map<string, Readonly<Record<string, readonly string[]>>>;
  /** Composite class stored by style key for each local styles variable. */
  readonly styleClasses: Map<string, Readonly<Record<string, string>>>;
  /** Utility branches retained by a recipe binding that is reachable at runtime. */
  readonly variantRecipes: Map<
    string,
    { readonly candidates: readonly string[]; readonly classNames: readonly string[] }
  >;
  /** Generated class name for each source candidate seen in this module. */
  readonly classes: Map<string, string>;
  /** First source location recorded for each source candidate. */
  readonly candidateOrigins: Map<string, { readonly line: number; readonly column: number }>;
  /** Candidates that remain reachable from transformed source code. */
  readonly liveCandidates: Set<string>;
  /** Winning atomic classes keyed by every composite class seen in this module. */
  readonly composites: Map<string, readonly string[]>;
  /** Source utility order keyed by generated class for static `sx()` compositions. */
  readonly compositionCandidates: Map<string, readonly string[]>;
  /** Full candidate order retained separately from per-selector debug contributors. */
  readonly traces: { readonly classNames: readonly string[]; readonly candidates: readonly string[] }[];
  /** Composite classes that remain reachable from transformed source code. */
  readonly liveComposites: Set<string>;
  /** Atomic classes emitted directly or required by compiled runtime styles. */
  readonly liveFallbackClasses: Set<string>;
  /** Ranges containing CSSX utility strings, used to identify CSS-only edits. */
  readonly cssRanges: { readonly start: number; readonly end: number }[];
  /** Utilities accepted by sx() as plain class names because CSSX cannot compile them. */
  readonly diagnostics: { readonly utility: string; readonly line: number; readonly column: number }[];
  /** Next stable source-module call-site identity used by development transforms. */
  stableClassNameOrdinal?: number;
}
