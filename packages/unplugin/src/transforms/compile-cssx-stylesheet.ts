import type { DarkMode } from '@cssxio/compiler';

import { CSSX_PREFLIGHT } from '../core/preflight';
import type { CssxSourceModule, CssxSourceOrigin, CssxStylesheet } from '../native/stylesheet-types';
import { createCssSourceMap } from '../source-map/create-css-source-map';
import { loadNativeAnalyzer } from './load-native-analyzer';

/**
 * Builds one stylesheet from source module data.
 *
 * @param data CSSX data from source modules.
 * @param theme Optional CSS theme input.
 * @param layer Optional CSS layer for the output.
 * @param sourceMap Whether to generate a CSS source map.
 * @param darkMode Controls how the `dark` variant is activated.
 * @param preflight Whether to add the browser baseline before utility rules.
 * @returns The generated CSS and its source map when source locations exist.
 */
export async function compileCssxStylesheet(
  data: readonly CssxSourceModule[],
  theme?: string,
  layer?: string,
  sourceMap = true,
  darkMode?: DarkMode,
  preflight = true,
): Promise<CssxStylesheet> {
  const precompiled = !sourceMap && data.filter(hasStyleData).length <= 1 && data.every(isPrecompiledOrEmpty);
  if (precompiled) {
    const rules = [...new Set(data.map((module) => module.precompiledCss).filter(isString))].sort().join('');
    const preflightCss = preflight ? CSSX_PREFLIGHT : '';
    const content = `${preflightCss}${rules}`;
    if (!content) {
      return { css: '' };
    }
    const layerPrefix = layer ? `@layer ${layer}{` : '';
    return { css: `${layerPrefix}${content}${layerPrefix ? '}' : ''}` };
  }

  const candidates: Record<string, string> = Object.create(null) as Record<string, string>;
  const candidateAliases: Record<string, Set<string>> = Object.create(null) as Record<string, Set<string>>;
  const composites: Record<string, readonly string[]> = Object.create(null) as Record<string, readonly string[]>;
  const atomicClasses = new Set<string>();
  let hasAtomicClassMetadata = true;
  const origins = new Map<string, CssxSourceOrigin>();
  for (const module of [...data].sort((left, right) => left.id.localeCompare(right.id))) {
    for (const [candidate, className] of Object.entries(module.candidates)) {
      if (!(candidate in candidates)) {
        candidates[candidate] = className;
      } else if (candidates[candidate] !== className) {
        const primaryClasses = candidates[candidate]!.split(/\s+/).filter(Boolean);
        const moduleClasses = className.split(/\s+/).filter(Boolean);
        if (primaryClasses.length !== moduleClasses.length) {
          throw new Error(`CSSX candidate class collision for "${candidate}".`);
        }
        for (let index = 0; index < primaryClasses.length; index++) {
          const primaryClass = primaryClasses[index]!;
          const moduleClass = moduleClasses[index]!;
          if (primaryClass !== moduleClass) {
            (candidateAliases[primaryClass] ??= new Set()).add(moduleClass);
          }
        }
      }
      if (module.id && !origins.has(candidate)) {
        const origin = module.origins?.[candidate];
        origins.set(candidate, { id: module.id, line: origin?.line ?? 0, column: origin?.column ?? 0 });
      }
    }
    for (const [className, atomicClasses] of Object.entries(module.composites ?? {})) {
      const existing = composites[className];
      if (existing && existing.join(' ') !== atomicClasses.join(' ')) {
        throw new Error(`CSSX composite class collision for "${className}".`);
      }
      composites[className] = atomicClasses;
    }
    if (module.atomicClasses === undefined) {
      hasAtomicClassMetadata = false;
    }
    for (const atomicClass of module.atomicClasses ?? []) {
      atomicClasses.add(atomicClass);
    }
  }
  const names = Object.keys(candidates).sort();
  const preflightCss = preflight ? CSSX_PREFLIGHT : '';
  if (names.length === 0) {
    const css = preflightCss && layer ? `@layer ${layer}{${preflightCss}}` : preflightCss;
    return { css };
  }
  const { compileUtilities, createSelectorAliases, serializeCss } = await import('@cssxio/compiler');
  const selectorAliases: Record<string, readonly string[]> = { ...createSelectorAliases(composites) };
  for (const [className, aliases] of Object.entries(candidateAliases)) {
    selectorAliases[className] = [...new Set([...(selectorAliases[className] ?? []), ...aliases])].sort();
  }
  const compiled = await compileUtilities(
    names,
    (candidate) => candidates[candidate]!,
    theme,
    selectorAliases,
    hasAtomicClassMetadata ? atomicClasses : undefined,
    { darkMode },
  );
  const utilityCss =
    !sourceMap && loadNativeAnalyzer() ? serializeCss([{ className: '', css: compiled.css }]) : compiled.css;
  const layerPrefix = layer ? `@layer ${layer}{` : '';
  const css = `${layerPrefix}${preflightCss}${utilityCss}${layerPrefix ? '}' : ''}`;
  const map = sourceMap
    ? createCssSourceMap(`${layerPrefix}${preflightCss}${compiled.prefixCss}`, compiled.entries, origins)
    : undefined;
  return { css, ...(map ? { map } : {}) };
}

/** Checks whether a source module already has all CSS needed by the stylesheet. */
function isPrecompiledOrEmpty(module: CssxSourceModule): boolean {
  return (
    typeof module.precompiledCss === 'string' ||
    (Object.keys(module.candidates).length === 0 && Object.keys(module.composites ?? {}).length === 0)
  );
}

/** Checks whether a source module contributes candidates or composites. */
function hasStyleData(module: CssxSourceModule): boolean {
  return Object.keys(module.candidates).length > 0 || Object.keys(module.composites ?? {}).length > 0;
}

/** Narrows optional CSS strings for joining. */
function isString(value: string | undefined): value is string {
  return value !== undefined;
}
