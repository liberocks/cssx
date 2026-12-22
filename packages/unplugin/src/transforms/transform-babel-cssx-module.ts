import { transformAsync } from '@babel/core';
import cssxBabelPlugin from '@cssxio/babel-plugin';
import {
  compileSourceUtilities,
  compileUtilities,
  createSelectorAliases,
  evaluateCssxPolicy,
  parseTheme,
} from '@cssxio/compiler';
import type { ClassNameAllocator } from '@cssxio/compiler';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import { compiledCssRule } from '../core/compiled-css-rule';
import { loadTheme, type CssxPluginOptions } from '../core/options';
import { sourceSignature } from '../core/source-signature';
import { wrapCssLayer } from '../core/wrap-css-layer';
import type { CssxCandidateOrigin } from '../native/stylesheet';
import type { IncomingSourceMap } from '../source-map/source-map-from-context';
import { formatCssxPolicyErrors } from './format-cssx-policy-errors';
import type { TransformResult } from './transform-cssx-module';

/** CSSX metadata written by the Babel transform. */
interface CssxMetadata {
  /** Maps utility strings to generated class names. */
  readonly candidates: Readonly<Record<string, string>>;
  /** Maps utility strings to their locations in the source module. */
  readonly origins: Readonly<Record<string, CssxCandidateOrigin>>;
  /** Maps composite classes to their winning atomic classes. */
  readonly composites: Readonly<Record<string, readonly string[]>>;
  /** Source utility order retained for static `sx()` compositions. */
  readonly compositionCandidates?: Readonly<Record<string, readonly string[]>>;
  /** Full source order for a development composition, separate from per-selector contributors. */
  readonly traces?: ReadonlyArray<{
    readonly classNames: readonly string[];
    readonly candidates: readonly string[];
  }>;
  /** Atomic classes required by compiled styles that survive to runtime. */
  readonly atomicClasses: readonly string[];
  /** Source with CSSX utility literals removed. */
  readonly cssOnlySignature: string;
  /** Utilities in sx() strings preserved without emitted CSS. */
  readonly diagnostics: readonly { readonly utility: string; readonly line: number; readonly column: number }[];
}

/**
 * Transforms a JavaScript-like source module through Babel and compiles its CSSX rules.
 *
 * @param code Source text that imports CSSX.
 * @param sourceId Filename passed to Babel for parsing and source-map generation.
 * @param options Validated CSSX adapter options.
 * @param inputSourceMap Optional map from the preceding transform.
 * @returns Transformed code, utility rules, candidate metadata, and a composed source map.
 */
export async function transformBabelCssxModule(
  code: string,
  sourceId: string,
  options: CssxPluginOptions & {
    readonly classNameAllocator?: ClassNameAllocator;
    readonly stableClassNames?: boolean;
    readonly stableClassNameFileName?: string;
  },
  inputSourceMap?: IncomingSourceMap,
  transformOptions: { readonly compileCss?: boolean; readonly policyRoot?: string } = {},
): Promise<TransformResult> {
  const importSource = options.importSource ?? '@cssxio/cssx';
  const theme = await loadTheme(options);
  const transformed = (await transformAsync(code, {
    babelrc: false,
    configFile: false,
    filename: sourceId,
    parserOpts: { plugins: ['jsx', 'typescript'] },
    plugins: [
      [
        cssxBabelPlugin,
        {
          importSource,
          mode: options.mode ?? 'production',
          buildId: options.buildId,
          classNameAllocator: options.classNameAllocator,
          theme,
          reusabilityBudget: options.reusabilityBudget,
          stableClassNames: options.stableClassNames,
          stableClassNameStrategy: options.stableClassNameStrategy,
          stableClassNameFileName: options.stableClassNameFileName,
          darkMode: options.darkMode,
        },
      ],
    ],
    sourceMaps: true,
    ...(inputSourceMap ? { inputSourceMap } : {}),
  }))!;
  const metadata = transformed.metadata as unknown as { readonly cssx: CssxMetadata };
  const {
    candidates,
    origins,
    composites,
    compositionCandidates,
    traces: compositionTraces,
    atomicClasses,
    cssOnlySignature,
    diagnostics,
  } = metadata.cssx;
  const candidateNames = Object.keys(candidates);
  const policySource = policySourcePath(sourceId, transformOptions.policyRoot ?? process.cwd());
  const policyReport = options.policy
    ? evaluateCssxPolicy({
        candidates: [
          ...candidateNames.map((candidate) => {
            const origin = origins[candidate];
            return {
              candidate,
              location: {
                ...(policySource ? { source: policySource } : {}),
                ...(origin ? { line: origin.line, column: origin.column } : {}),
              },
            };
          }),
          ...diagnostics.map(({ utility, line, column }) => ({
            candidate: utility,
            location: {
              ...(policySource ? { source: policySource } : {}),
              line,
              column,
            },
          })),
        ],
        policy: options.policy,
        theme: parseTheme(theme),
      })
    : undefined;
  const policyErrors = policyReport?.diagnostics.filter(({ severity }) => severity === 'error') ?? [];
  if (policyErrors.length > 0) {
    throw new Error(formatCssxPolicyErrors(policyErrors));
  }
  const utilityCss =
    transformOptions.compileCss === false || candidateNames.length === 0
      ? ''
      : options.mode === 'development'
        ? (
            await compileSourceUtilities(
              candidateNames,
              theme,
              { darkMode: options.darkMode },
              Object.fromEntries(
                Object.entries(candidates).filter(([candidate, classNames]) => candidate !== classNames),
              ),
            )
          ).css
        : (
            await compileUtilities(
              candidateNames,
              (candidate) => candidates[candidate]!,
              theme,
              createSelectorAliases(composites),
              new Set(atomicClasses),
              { darkMode: options.darkMode },
            )
          ).css;

  return {
    code: transformed.code!,
    rules: utilityCss ? [compiledCssRule(wrapCssLayer(utilityCss, options.layer))] : [],
    candidates,
    composites,
    compositionCandidates,
    compositionTraces,
    atomicClasses,
    origins,
    cssOnlySignature: options.mode === 'development' ? sourceSignature(transformed.code!) : cssOnlySignature,
    diagnostics,
    ...(policyReport ? { policyReport } : {}),
    map: transformed.map!,
  };
}

/** Returns a workspace-relative path suitable for exact policy exceptions. */
function policySourcePath(sourceId: string, root: string): string | undefined {
  if (sourceId.startsWith('\0') || sourceId.startsWith('virtual:')) {
    return undefined;
  }
  const sourcePath = resolve(sourceId);
  const relativePath = relative(resolve(root), sourcePath);
  if (!relativePath || relativePath === '..' || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) {
    return undefined;
  }
  return relativePath.split(sep).join('/');
}
