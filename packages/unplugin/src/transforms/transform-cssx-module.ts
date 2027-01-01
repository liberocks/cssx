import type { transformAsync } from '@babel/core';
import type { ClassNameAllocator, CssxPolicyReport, CssxRule } from '@cssxio/compiler';

import { assertPluginOptions, effectiveClassNameOptions, type CssxPluginOptions } from '../core/options';
import type { CssxCandidateOrigin } from '../native/stylesheet';
import type { IncomingSourceMap } from '../source-map/source-map-from-context';
import { createClassNameAllocator } from './class-name-allocator';
import { resolveCssxBuildId, scopeClassNameAllocator } from './class-name-build-scope';

/** The result of transforming one source module. */
export interface TransformResult {
  /** JavaScript source after the CSSX transform. */
  readonly code: string;
  /** Compiled utility rules collected from this module. */
  readonly rules: readonly CssxRule[];
  /** Maps utility strings to generated class names. */
  readonly candidates: Readonly<Record<string, string>>;
  /** Maps composite classes to their winning atomic classes. */
  readonly composites: Readonly<Record<string, readonly string[]>>;
  /** Source utility order retained for static `sx()` compositions used by the inspector. */
  readonly compositionCandidates?: Readonly<Record<string, readonly string[]>>;
  /** Full source order for a development composition, separate from per-selector contributors. */
  readonly compositionTraces?: ReadonlyArray<{
    readonly classNames: readonly string[];
    readonly candidates: readonly string[];
  }>;
  /** Atomic classes required by compiled styles that survive to runtime. */
  readonly atomicClasses: readonly string[];
  /** Maps utility strings to their locations in the source module. */
  readonly origins: Readonly<Record<string, CssxCandidateOrigin>>;
  /** Source with CSSX utility literals removed, used to identify CSS-only edits. */
  readonly cssOnlySignature: string;
  /** Utilities in sx() strings that were preserved as class names without emitted CSS. */
  readonly diagnostics?: readonly { readonly utility: string; readonly line: number; readonly column: number }[];
  /** Machine-readable policy findings evaluated with the shared compiler rules. */
  readonly policyReport?: CssxPolicyReport;
  /** Complete CSS for a module handled by the restricted arbitrary-property compiler. */
  readonly precompiledCss?: string;
  /** Source map that continues a map supplied by an earlier transform. */
  readonly map?: NonNullable<Awaited<ReturnType<typeof transformAsync>>>['map'];
}

/** Controls optional per-module work while adapters collect development metadata. */
export interface TransformExecutionOptions {
  /** Skips utility CSS emission when a project or bundler compiles the stylesheet later. */
  readonly compileCss?: boolean;
  /** Forces the Babel path when an adapter needs metadata from synthetic source alongside real declarations. */
  readonly forceBabel?: boolean;
  /** Project root used to match exact source-scoped policy exceptions. */
  readonly policyRoot?: string;
}

/** Extensions of JavaScript, TypeScript, Astro, Vue, and Svelte modules handled by this transform. */
const SCRIPT_EXTENSIONS = new Set([
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.cjs',
  '.cjsx',
  '.cts',
  '.ctsx',
  '.mjs',
  '.mjsx',
  '.mts',
  '.mtsx',
  '.astro',
  '.vue',
  '.svelte',
]);
/** Published package subpath for the optional post-transform class-name mapper. */
const COMPACT_CLASS_NAME_MODULE = '@cssxio/unplugin/internal/compact-class-names';

/**
 * Transforms one source module that imports CSSX.
 *
 * @param code Source code to transform.
 * @param id The source module ID.
 * @param options Adapter options.
 * @param inputSourceMap An optional source map from an earlier transform.
 * @returns The transformed module, or null when the module does not use CSSX.
 */
export async function transformCssxModule(
  code: string,
  id: string,
  options: CssxPluginOptions & {
    readonly classNameAllocator?: ClassNameAllocator;
    readonly stableClassNames?: boolean;
    readonly stableClassNameFileName?: string;
  } = {},
  inputSourceMap?: IncomingSourceMap,
  transformOptions: TransformExecutionOptions = {},
): Promise<TransformResult | null> {
  assertPluginOptions(options);
  const buildId = options.mode === 'development' ? undefined : resolveCssxBuildId(options.buildId);
  const classNameAllocator = options.classNameAllocator ?? createClassNameAllocator(effectiveClassNameOptions(options));
  options = buildId
    ? { ...options, buildId, classNameAllocator: scopeClassNameAllocator(classNameAllocator, buildId) }
    : { ...options, classNameAllocator };
  const importSource = options.importSource ?? '@cssxio/cssx';
  const sourceId = id.split('?', 1).join('');
  if (!SCRIPT_EXTENSIONS.has(sourceId.slice(sourceId.lastIndexOf('.')))) {
    return null;
  }
  if (!code.includes(importSource)) {
    await reserveCompactClassNameTokensIfEnabled(code, options.compactClassNameLength);
    return null;
  }
  if (sourceId.endsWith('.astro')) {
    const { transformAstroSxModule } = await import('../adapters/transform-astro-sx');
    return compactTransformClassNamesIfEnabled(
      await transformAstroSxModule(code, id, options, transformCssxModule, transformOptions),
      options.compactClassNameLength,
    );
  }
  if (sourceId.endsWith('.vue')) {
    const { transformVueSfcModule } = await import('../adapters/transform-vue-sfc');
    return compactTransformClassNamesIfEnabled(
      await transformVueSfcModule(code, id, options, transformCssxModule, transformOptions),
      options.compactClassNameLength,
    );
  }
  if (sourceId.endsWith('.svelte')) {
    const { transformSvelteSfcModule } = await import('../adapters/transform-svelte-sfc');
    return compactTransformClassNamesIfEnabled(
      await transformSvelteSfcModule(code, id, options, transformCssxModule, transformOptions),
      options.compactClassNameLength,
      'svelte',
    );
  }
  if (
    !transformOptions.forceBabel &&
    !hasActivePolicy(options.policy) &&
    options.mode === 'development' &&
    transformOptions.compileCss === false
  ) {
    const { tryTransformNativeStaticSxModule } = await import('./try-transform-native-static-sx');
    const nativeTransform = await tryTransformNativeStaticSxModule(
      code,
      id,
      sourceId,
      { ...options, stableClassNames: false },
      inputSourceMap,
      transformOptions,
    );
    if (nativeTransform) {
      return compactTransformClassNamesIfEnabled(nativeTransform, options.compactClassNameLength);
    }
  }
  if (!transformOptions.forceBabel && options.mode !== 'development' && transformOptions.compileCss !== false) {
    if (hasActivePolicy(options.policy)) {
      const { transformBabelCssxModule } = await import('./transform-babel-cssx-module');
      return compactTransformClassNamesIfEnabled(
        await transformBabelCssxModule(code, sourceId, options, inputSourceMap, transformOptions),
        options.compactClassNameLength,
      );
    }
    const { tryTransformNativeStaticCreateModule } = await import('./try-transform-native-static-create');
    const nativeStaticCreateTransform = await tryTransformNativeStaticCreateModule(
      code,
      id,
      sourceId,
      options,
      inputSourceMap,
      transformOptions,
    );
    if (nativeStaticCreateTransform) {
      return compactTransformClassNamesIfEnabled(nativeStaticCreateTransform, options.compactClassNameLength);
    }
  }
  const { transformBabelCssxModule } = await import('./transform-babel-cssx-module');
  return compactTransformClassNamesIfEnabled(
    await transformBabelCssxModule(code, sourceId, options, inputSourceMap, transformOptions),
    options.compactClassNameLength,
  );
}

/** Loads the optional two-pass class-name mapper only for wrapped production builds. */
async function compactTransformClassNamesIfEnabled(
  result: TransformResult | null,
  compactClassNameLength?: number,
  sourceSyntax?: 'svelte',
): Promise<TransformResult | null> {
  const phase = process.env.CSSX_CLASS_NAME_PHASE;
  if (!result || !process.env.CSSX_CLASS_NAME_MAP || (phase !== 'discover' && phase !== 'emit')) {
    return result;
  }
  const { compactTransformClassNames } = await import(COMPACT_CLASS_NAME_MODULE);
  return compactTransformClassNames(result, compactClassNameLength, sourceSyntax);
}

/** Reserves static caller classes in pass-through modules during wrapped builds. */
async function reserveCompactClassNameTokensIfEnabled(code: string, compactClassNameLength?: number): Promise<void> {
  const phase = process.env.CSSX_CLASS_NAME_PHASE;
  if (!process.env.CSSX_CLASS_NAME_MAP || (phase !== 'discover' && phase !== 'emit')) {
    return;
  }
  const { reserveCompactClassNameTokens } = await import(COMPACT_CLASS_NAME_MODULE);
  await reserveCompactClassNameTokens(code, compactClassNameLength);
}

/** Indicates whether policy evaluation requires the non-native transform path. */
function hasActivePolicy(policy: CssxPluginOptions['policy']): boolean {
  const rules = policy?.rules;
  return Boolean(
    (rules?.arbitraryColors && rules.arbitraryColors !== 'off') ||
    (rules?.arbitrarySpacing && rules.arbitrarySpacing !== 'off') ||
    (rules?.allowedTypography && rules.allowedTypography.severity !== 'off') ||
    (rules?.allowedZIndex && rules.allowedZIndex.severity !== 'off') ||
    (rules?.deprecatedUtilities &&
      rules.deprecatedUtilities.severity !== 'off' &&
      Object.keys(rules.deprecatedUtilities.replacements).length > 0),
  );
}
