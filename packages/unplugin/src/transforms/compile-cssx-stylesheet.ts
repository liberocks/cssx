import { parseTheme, serializeThemeTokens, type DarkMode } from '@cssxio/compiler';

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
 * @param sourceRoot Root used to resolve relative source map paths.
 * @param sourceClassNames Whether the transform emitted authored class names.
 * @returns The generated CSS and its source map when source locations exist.
 */
export async function compileCssxStylesheet(
  data: readonly CssxSourceModule[],
  theme?: string,
  layer?: string,
  sourceMap = true,
  darkMode?: DarkMode,
  preflight = true,
  sourceRoot = process.cwd(),
  sourceClassNames = false,
): Promise<CssxStylesheet> {
  const precompiledCss = collectPrecompiledCss(data);
  const packageThemeTokens = collectPackageThemeTokens(data);
  validatePackageClassCollisions(data);
  const parsedTheme = parseTheme(theme);
  validatePackageTheme(packageThemeTokens, parsedTheme);
  const inlinePackageTokens =
    parsedTheme.mode === 'inline' ? serializePackageThemeTokens(packageThemeTokens, parsedTheme.tokens) : '';
  const precompiled =
    !sourceMap &&
    packageThemeTokens.size === 0 &&
    data.filter(hasStyleData).length <= 1 &&
    data.every(isPrecompiledOrEmpty);
  if (precompiled) {
    const preflightCss = preflight ? CSSX_PREFLIGHT : '';
    const content = [preflightCss, precompiledCss].filter(Boolean).join('');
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
  const origins = new Map<string, CssxSourceOrigin[]>();
  for (const module of [...data].sort((left, right) => left.id.localeCompare(right.id))) {
    for (const [candidate, className] of Object.entries(module.candidates)) {
      if (!(candidate in candidates)) {
        candidates[candidate] = className;
      } else if (candidates[candidate] !== className) {
        const primaryClasses = candidates[candidate]!.split(/\s+/).filter(Boolean);
        const moduleClasses = className.split(/\s+/).filter(Boolean);
        if (primaryClasses.length === moduleClasses.length) {
          for (let index = 0; index < primaryClasses.length; index++) {
            const primaryClass = primaryClasses[index]!;
            const moduleClass = moduleClasses[index]!;
            if (primaryClass !== moduleClass) {
              (candidateAliases[primaryClass] ??= new Set()).add(moduleClass);
            }
          }
        } else if (primaryClasses.length === 1) {
          // A one-class reference can cover every declaration that another module represents with multiple atoms.
          for (const moduleClass of moduleClasses) {
            if (primaryClasses[0] !== moduleClass) {
              (candidateAliases[primaryClasses[0]!] ??= new Set()).add(moduleClass);
            }
          }
        } else if (moduleClasses.length === 1) {
          // A single alternate selector must receive every declaration emitted for the primary atom list.
          for (const primaryClass of primaryClasses) {
            if (primaryClass !== moduleClasses[0]) {
              (candidateAliases[primaryClass] ??= new Set()).add(moduleClasses[0]!);
            }
          }
        }
      }
      if (module.id) {
        const origin = module.origins?.[candidate];
        const candidateOrigins = origins.get(candidate) ?? [];
        const sourceOrigin = { id: module.id, line: origin?.line ?? 0, column: origin?.column ?? 0 };
        if (
          !candidateOrigins.some(
            (item) =>
              item.id === sourceOrigin.id && item.line === sourceOrigin.line && item.column === sourceOrigin.column,
          )
        ) {
          candidateOrigins.push(sourceOrigin);
        }
        origins.set(candidate, candidateOrigins);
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
    const themeTokens = serializeThemeTokens(parsedTheme, precompiledCss);
    const content = [preflightCss, precompiledCss, themeTokens, inlinePackageTokens].filter(Boolean).join('');
    const css = content && layer ? `@layer ${layer}{${content}}` : content;
    return { css };
  }
  const { compileSourceUtilities, compileUtilities, createSelectorAliases, serializeCss } =
    await import('@cssxio/compiler');
  const compositeSelectorAliases = createSelectorAliases(composites);
  const selectorAliases: Record<string, readonly string[]> = { ...compositeSelectorAliases };
  for (const [className, aliases] of Object.entries(candidateAliases)) {
    const includedAliases = new Set<string>();
    const pendingAliases = [...aliases];
    while (pendingAliases.length > 0) {
      const alias = pendingAliases.pop()!;
      if (includedAliases.has(alias)) {
        continue;
      }
      includedAliases.add(alias);
      for (const composite of compositeSelectorAliases[alias] ?? []) {
        includedAliases.add(composite);
      }
      pendingAliases.push(...(candidateAliases[alias] ?? []));
    }
    selectorAliases[className] = [...new Set([...(selectorAliases[className] ?? []), ...includedAliases])].sort();
  }
  const compiled = sourceClassNames
    ? await compileSourceUtilities(
        names,
        theme,
        { darkMode },
        Object.fromEntries(
          Object.entries(candidates).filter(([candidate, name]) => candidate !== name && /\s/u.test(candidate)),
        ),
      )
    : await compileUtilities(
        names,
        (candidate) => candidates[candidate]!,
        theme,
        selectorAliases,
        hasAtomicClassMetadata ? atomicClasses : undefined,
        { darkMode },
      );
  const compilerTokens = serializeThemeTokens(parsedTheme, compiled.css);
  const allReferencedTokens = serializeThemeTokens(parsedTheme, `${compiled.css}${precompiledCss}`);
  const compilerResources = compiled.prefixCss.slice(compilerTokens.length);
  const prefixCss = `${allReferencedTokens}${inlinePackageTokens}${compilerResources}`;
  const compiledUtilityCss = compiled.css.slice(compiled.prefixCss.length);
  const completeUtilityCss = `${prefixCss}${compiledUtilityCss}`;
  const utilityCss =
    !sourceMap && loadNativeAnalyzer()
      ? serializeCss([{ className: '', css: completeUtilityCss }])
      : completeUtilityCss;
  const layerPrefix = layer ? `@layer ${layer}{` : '';
  const css = `${layerPrefix}${preflightCss}${precompiledCss}${utilityCss}${layerPrefix ? '}' : ''}`;
  const map = sourceMap
    ? createCssSourceMap(
        `${layerPrefix}${preflightCss}${precompiledCss}${prefixCss}`,
        compiled.entries,
        origins,
        sourceRoot,
      )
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

/** Joins package and native-precompiled CSS in stable module order without duplicate artifacts. */
function collectPrecompiledCss(data: readonly CssxSourceModule[]): string {
  const seen = new Set<string>();
  return [...data]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((module) => module.precompiledCss)
    .filter(isString)
    .filter((css) => {
      if (seen.has(css)) {
        return false;
      }
      seen.add(css);
      return true;
    })
    .join('\n');
}

/** Combines package token requirements and rejects incompatible package defaults. */
function collectPackageThemeTokens(data: readonly CssxSourceModule[]): Map<string, string> {
  const tokens = new Map<string, { readonly value: string; readonly moduleId: string }>();
  for (const module of data) {
    for (const [name, value] of Object.entries(module.packageThemeTokens ?? {})) {
      const previous = tokens.get(name);
      if (previous && previous.value !== value) {
        throw new Error(
          `CSSX packageStyles: conflicting token "${name}" is declared by "${previous.moduleId}" and "${module.id}".`,
        );
      }
      tokens.set(name, { value, moduleId: module.id });
    }
  }
  return new Map([...tokens].map(([name, token]) => [name, token.value]));
}

/** Rejects generated selectors that overlap classes provided by published packages. */
function validatePackageClassCollisions(data: readonly CssxSourceModule[]): void {
  const packageClasses = new Map<string, { readonly signature: string; readonly moduleId: string }>();
  for (const module of data) {
    for (const [className, signature] of Object.entries(module.packageClassSignatures ?? {})) {
      const previous = packageClasses.get(className);
      if (previous && previous.signature !== signature) {
        throw new Error(
          `CSSX packageStyles: generated class collision for ".${className}" between "${previous.moduleId}" and "${module.id}".`,
        );
      }
      packageClasses.set(className, { signature, moduleId: module.id });
    }
  }
  if (packageClasses.size === 0) {
    return;
  }
  for (const module of data) {
    const sourceClasses = [
      ...Object.values(module.candidates).flatMap((classNames) => classNames.split(/\s+/).filter(Boolean)),
      ...Object.keys(module.composites ?? {}),
      ...(module.atomicClasses ?? []),
    ];
    for (const className of sourceClasses) {
      const packageClass = packageClasses.get(className);
      if (packageClass && packageClass.moduleId !== module.id) {
        throw new Error(
          `CSSX packageStyles: source module "${module.id}" collides with package class ".${className}" from "${packageClass.moduleId}".`,
        );
      }
    }
  }
}

/** Ensures the consumer theme declares every token required by package CSS artifacts. */
function validatePackageTheme(tokens: ReadonlyMap<string, string>, theme: ReturnType<typeof parseTheme>): void {
  if (tokens.size === 0) {
    return;
  }
  if (theme.prefix) {
    throw new Error('CSSX packageStyles: prefixed consumer themes are not supported by package artifacts.');
  }
  for (const tokenName of tokens.keys()) {
    if (!(tokenName in theme.tokens)) {
      throw new Error(`CSSX packageStyles: consumer theme is missing required token "${tokenName}".`);
    }
  }
}

/** Emits inline-mode package variables from the resolved consumer theme. */
function serializePackageThemeTokens(
  tokens: ReadonlyMap<string, string>,
  themeTokens: Readonly<Record<string, string>>,
): string {
  if (tokens.size === 0) {
    return '';
  }
  const declarations = [...tokens.keys()].sort().map((name) => `${name}:${themeTokens[name]!}`);
  return `:root{${declarations.join(';')}}`;
}

/** Narrows optional CSS strings for joining. */
function isString(value: string | undefined): value is string {
  return value !== undefined;
}
