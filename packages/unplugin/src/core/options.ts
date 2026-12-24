import type { ClassNameOptions, CssxExtension, CssxPolicyOptions, DarkMode, ReusabilityBudget } from '@cssxio/compiler';

import type { CssxNextMdxOptions } from '../adapters/next-mdx';

export { assertPluginOptions } from './assert-plugin-options';
export { loadTheme } from './load-theme';
export { moduleId } from '../transforms/module-id';
export { resolveCssFileName } from '../transforms/resolve-css-file-name';
export { resolveEsbuildAssetPath } from '../transforms/resolve-esbuild-asset-path';
export { stableId } from './stable-id';
export { viteCssPath } from '../adapters/vite-css-path';

/** Resolves independently selected naming format onto compiler allocator options. */
export function effectiveClassNameOptions(options: CssxPluginOptions): ClassNameOptions {
  const variant = options.naming === 'hash' ? 'random' : options.naming === 'serial' ? 'serial' : undefined;
  if (variant && options.className?.variant && options.className.variant !== variant) {
    throw new Error(
      `CSSX naming: "${options.naming}" conflicts with className.variant: "${options.className.variant}".`,
    );
  }
  return { ...options.className, ...(variant ? { variant } : {}) };
}

/** Shortens default production serial names while preserving configured and persisted names. */
export function productionClassNameOptions(options: CssxPluginOptions): ClassNameOptions {
  const effective = effectiveClassNameOptions(options);
  if (
    options.className !== undefined ||
    options.naming !== undefined ||
    options.coordination === 'manifest' ||
    options.stableClassNames === true
  ) {
    return effective;
  }
  return { ...effective, suffix: '' };
}

/** Selects the unoptimized settings used for warm development transforms. */
export function developmentPluginOptions(
  options: CssxPluginOptions,
): CssxPluginOptions & { readonly sourceMap: boolean } {
  return {
    ...options,
    mode: 'development',
    sourceMap: options.sourceMap ?? false,
    naming: undefined,
    stableClassNames: false,
    stableClassNameStrategy: undefined,
    reusabilityBudget: 0,
    className: { ...options.className, variant: 'random' },
    classNameAllocator: undefined,
    coordination: 'memory',
    manifestPath: undefined,
  };
}

/** Resolves an explicit mode before inferring development from the active build. */
export function isDevelopmentMode(
  options: CssxPluginOptions,
  signals: { readonly watchMode?: boolean; readonly bundlerMode?: string; readonly viteDevServer?: boolean } = {},
): boolean {
  if (options.mode !== undefined) {
    return options.mode === 'development';
  }
  return (
    process.env.NODE_ENV === 'development' ||
    signals.watchMode === true ||
    signals.bundlerMode === 'development' ||
    signals.viteDevServer === true
  );
}

/** Options for a CSSX bundler adapter. */
export interface CssxPluginOptions {
  /** Selects development HMR output or optimized production output explicitly. */
  readonly mode?: 'development' | 'production';
  /** Module specifier that identifies source files using the CSSX runtime. */
  readonly importSource?: string;
  /** Relative output path for extracted CSS. The default is `cssx.css`. */
  readonly cssFileName?: string;
  /** Vite production CSS output: one project stylesheet or CSS attached to JS chunks. */
  readonly cssExtraction?: 'bundle' | 'chunks';
  /** Whether to generate a CSS source map. The default is `true`. */
  readonly sourceMap?: boolean;
  /** CSSX `@theme` source applied while transforming and compiling CSS. */
  readonly theme?: string;
  /** Path to a CSSX `@theme` file. Cannot be used with `theme`. */
  readonly themeFile?: string;
  /** Explicit, serializable extension manifests. The plugin never discovers or loads extensions itself. */
  readonly extensions?: readonly CssxExtension[];
  /** Optional CSS layer that wraps the generated CSS. */
  readonly layer?: string;
  /** Controls how aggressively static styles share generated class fragments. */
  readonly reusabilityBudget?: ReusabilityBudget;
  /** Options that control generated class names. */
  readonly className?: ClassNameOptions;
  /** Length of randomized production classes emitted by `cssx-build`; defaults to 3. */
  readonly compactClassNameLength?: number;
  /** Shared production class-name scope for independently run build processes. */
  readonly buildId?: string;
  /** Allocator shared across transforms in this process. Cannot be serialized. */
  readonly classNameAllocator?: import('@cssxio/compiler').ClassNameAllocator;
  /** Generated composite naming strategy. Defaults to allocated serial names. */
  readonly naming?: 'serial' | 'hash' | 'source';
  /** How independent compiler processes coordinate allocations. */
  readonly coordination?: 'memory' | 'manifest';
  /** Persisted allocator state path used by manifest coordination. */
  readonly manifestPath?: string;
  /** Serializable remark, rehype, and recma plugin names for Next.js MDX. */
  readonly mdx?: CssxNextMdxOptions;
  /** Additional project-relative or absolute source roots included by Next.js preparation. */
  readonly sourceRoots?: readonly string[];
  /** Published packages whose validated CSSX style artifacts join the extracted stylesheet. */
  readonly packageStyles?: readonly string[];
  /** Enables the development-only on-disk project-scan cache. Defaults to `true`. */
  readonly persistentCache?: boolean;
  /** Directory for the development project-scan cache; defaults below `node_modules/.cache/cssx`. */
  readonly cacheDirectory?: string;
  /** Writes an output diagnostic report; `true` prints the summary only. */
  readonly debug?: boolean | { readonly reportFile: string };
  /** Uses source-addressed composite class names across independent compiler processes. */
  readonly stableClassNames?: boolean;
  /** Selects development composite identities independent of utility literal lengths. */
  readonly stableClassNameStrategy?: 'source-location' | 'module-order';
  /** Activates `dark` variants with a media query, `[data-theme=dark]`, or a `.dark` class. */
  readonly darkMode?: DarkMode;
  /** Adds browser baseline rules before generated utilities. Defaults to `true`. */
  readonly preflight?: boolean;
  /** Enforces the shared compiler policy during each source transform. Omit to preserve prior behavior. */
  readonly policy?: CssxPolicyOptions;
}
