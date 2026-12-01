import { satisfies, valid, validRange } from 'semver';

import { parseTheme } from '../theme/theme';
import type { CssxUtilityDeclaration } from '../theme/theme-types';

/** Semantic version of the declarative extension contract accepted by this compiler. */
export const CSSX_EXTENSION_API_VERSION = '1.0.0';

/** A required companion extension and the compatible versions accepted by this extension. */
export interface CssxExtensionDependency {
  readonly name: string;
  readonly version: string;
}

/** One named project utility contributed by a declarative extension. */
export interface CssxExtensionUtility {
  readonly name: string;
  readonly declarations: readonly CssxUtilityDeclaration[];
}

/** One custom selector variant contributed by a declarative extension. */
export interface CssxExtensionVariant {
  readonly name: string;
  readonly selector: string;
}

/** Versioned, data-only extension manifest. It contains no executable hooks. */
export interface CssxExtension {
  readonly schemaVersion: 1;
  /** Package name used for diagnostics and dependency matching. */
  readonly name: string;
  /** Exact semantic version of this extension package. */
  readonly version: string;
  /** SemVer range of the CSSX extension API this package supports. */
  readonly cssxApi: string;
  /** Other registered extensions required by this extension. */
  readonly dependencies?: readonly CssxExtensionDependency[];
  /** Static utilities expressed through the CSSX `@utility` contract. */
  readonly utilities?: readonly CssxExtensionUtility[];
  /** Static variants expressed through the CSSX `@custom-variant` contract. */
  readonly variants?: readonly CssxExtensionVariant[];
}

/** A normalized extension set and its deterministic CSS theme contribution. */
export interface CssxExtensionResolution {
  readonly extensions: readonly NormalizedCssxExtension[];
  readonly theme: string;
}

/** Record used while validating untrusted JSON-compatible manifest values. */
type DataRecord = Record<string, unknown>;

/** Internal representation with omitted optional manifest arrays normalized to empty arrays. */
type NormalizedCssxExtension = CssxExtension & {
  readonly dependencies: readonly CssxExtensionDependency[];
  readonly utilities: readonly CssxExtensionUtility[];
  readonly variants: readonly CssxExtensionVariant[];
};

/** Validates and freezes a manifest when an extension package defines its public data export. */
export function defineCssxExtension(extension: CssxExtension): CssxExtension {
  const normalized = normalizeExtension(extension);
  validateExtensionTheme(normalized);
  return normalized;
}

/** Validates, dependency-orders, and serializes explicitly registered extensions. */
export function resolveCssxExtensions(extensions: readonly CssxExtension[]): CssxExtensionResolution {
  if (!Array.isArray(extensions)) {
    throw new Error('CSSX extensions must be an array of versioned extension manifests.');
  }

  const normalized = extensions.map(normalizeExtension);
  const byName = new Map<string, NormalizedCssxExtension>();
  for (const extension of normalized) {
    const existing = byName.get(extension.name);
    if (existing) {
      throw new Error(
        `CSSX extension "${extension.name}" is registered more than once (${existing.version} and ${extension.version}).`,
      );
    }
    byName.set(extension.name, extension);
    validateExtensionTheme(extension);
  }

  for (const extension of normalized) {
    for (const dependency of extension.dependencies) {
      const registered = byName.get(dependency.name);
      if (!registered) {
        throw new Error(
          `CSSX extension "${extension.name}" requires "${dependency.name}" (${dependency.version}); register that extension too.`,
        );
      }
      if (!satisfies(registered.version, dependency.version)) {
        throw new Error(
          `CSSX extension "${extension.name}" requires "${dependency.name}" ${dependency.version}, but ${registered.version} is registered.`,
        );
      }
    }
  }

  const remaining = new Map(byName);
  const ordered: NormalizedCssxExtension[] = [];
  while (remaining.size > 0) {
    const ready = [...remaining.values()]
      .filter((extension) => extension.dependencies.every((dependency) => !remaining.has(dependency.name)))
      .sort((left, right) => compareText(left.name, right.name));
    if (ready.length === 0) {
      throw new Error(`CSSX extension dependency cycle: ${[...remaining.keys()].sort(compareText).join(', ')}.`);
    }
    for (const extension of ready) {
      ordered.push(extension);
      remaining.delete(extension.name);
    }
  }

  const utilities = new Map<string, string>();
  const variants = new Map<string, string>();
  for (const extension of ordered) {
    for (const utility of extension.utilities) {
      const previous = utilities.get(utility.name);
      if (previous) {
        throw new Error(
          `CSSX extensions "${previous}" and "${extension.name}" both define utility "${utility.name}". Rename one utility to resolve the conflict.`,
        );
      }
      utilities.set(utility.name, extension.name);
    }
    for (const variant of extension.variants) {
      const previous = variants.get(variant.name);
      if (previous) {
        throw new Error(
          `CSSX extensions "${previous}" and "${extension.name}" both define variant "${variant.name}". Rename one variant to resolve the conflict.`,
        );
      }
      variants.set(variant.name, extension.name);
    }
  }

  const frozenExtensions = Object.freeze(ordered);
  return Object.freeze({
    extensions: frozenExtensions,
    theme: frozenExtensions.map(serializeCssxExtensionTheme).filter(Boolean).join('\n'),
  });
}

/** Merges an explicit extension set into project theme text and identifies definition conflicts by origin. */
export function mergeCssxExtensionTheme(
  themeSource: string | undefined,
  extensions: readonly CssxExtension[] | undefined,
): string {
  const source = themeSource ?? '';
  if (!extensions?.length) {
    return source;
  }

  const baseTheme = parseTheme(source);
  const resolution = resolveCssxExtensions(extensions);
  const utilityOrigins = new Map(Object.keys(baseTheme.utilities!).map((name) => [name, 'project theme']));
  const variantOrigins = new Map(Object.keys(baseTheme.customVariants!).map((name) => [name, 'project theme']));

  for (const extension of resolution.extensions) {
    for (const utility of extension.utilities) {
      const origin = utilityOrigins.get(utility.name);
      if (origin) {
        throw new Error(
          `CSSX extension "${extension.name}" conflicts with ${origin}: utility "${utility.name}" is already defined. Rename the extension utility.`,
        );
      }
      utilityOrigins.set(utility.name, `extension "${extension.name}"`);
    }
    for (const variant of extension.variants) {
      const origin = variantOrigins.get(variant.name);
      if (origin) {
        throw new Error(
          `CSSX extension "${extension.name}" conflicts with ${origin}: variant "${variant.name}" is already defined. Rename the extension variant.`,
        );
      }
      variantOrigins.set(variant.name, `extension "${extension.name}"`);
    }
  }

  const combined = [source.trimEnd(), resolution.theme].filter(Boolean).join('\n');
  try {
    parseTheme(combined);
  } catch (error) {
    throw new Error(`CSSX extension theme could not be combined: ${errorMessage(error)}`);
  }
  return combined;
}

/** Validates one external value and creates a deterministic immutable manifest copy. */
function normalizeExtension(value: unknown): NormalizedCssxExtension {
  const input = record(value, 'CSSX extension');
  onlyKeys(
    input,
    ['schemaVersion', 'name', 'version', 'cssxApi', 'dependencies', 'utilities', 'variants'],
    'CSSX extension',
  );
  if (input.schemaVersion !== 1) {
    throw new Error('CSSX extension schemaVersion must be 1.');
  }

  const name = requiredString(input.name, 'CSSX extension name');
  if (!isPackageName(name)) {
    throw new Error(`CSSX extension name "${name}" must be a lowercase npm package name.`);
  }
  const version = requiredString(input.version, `CSSX extension "${name}" version`);
  if (valid(version) !== version) {
    throw new Error(`CSSX extension "${name}" version "${version}" must be an exact SemVer version.`);
  }
  const cssxApi = requiredString(input.cssxApi, `CSSX extension "${name}" cssxApi`);
  if (validRange(cssxApi) === null) {
    throw new Error(`CSSX extension "${name}" cssxApi "${cssxApi}" must be a valid SemVer range.`);
  }
  if (!satisfies(CSSX_EXTENSION_API_VERSION, cssxApi)) {
    throw new Error(
      `CSSX extension "${name}" supports CSSX extension API "${cssxApi}", but this compiler provides ${CSSX_EXTENSION_API_VERSION}. Update the extension's cssxApi range.`,
    );
  }

  const dependencies = normalizeDependencies(input.dependencies, name);
  const utilities = normalizeUtilities(input.utilities, name);
  const variants = normalizeVariants(input.variants, name);
  if (utilities.length === 0 && variants.length === 0) {
    throw new Error(`CSSX extension "${name}" must define at least one utility or variant.`);
  }

  return Object.freeze({
    schemaVersion: 1,
    name,
    version,
    cssxApi,
    dependencies: Object.freeze(dependencies),
    utilities: Object.freeze(utilities),
    variants: Object.freeze(variants),
  });
}

/** Validates and sorts the dependency declarations in a manifest. */
function normalizeDependencies(value: unknown, extensionName: string): CssxExtensionDependency[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error(`CSSX extension "${extensionName}" dependencies must be an array.`);
  }
  const seen = new Set<string>();
  return value
    .map((item) => {
      const dependency = record(item, `CSSX extension "${extensionName}" dependency`);
      onlyKeys(dependency, ['name', 'version'], `CSSX extension "${extensionName}" dependency`);
      const name = requiredString(dependency.name, `CSSX extension "${extensionName}" dependency name`);
      if (!isPackageName(name)) {
        throw new Error(
          `CSSX extension "${extensionName}" dependency name "${name}" must be a lowercase npm package name.`,
        );
      }
      if (name === extensionName) {
        throw new Error(`CSSX extension "${extensionName}" cannot depend on itself.`);
      }
      if (seen.has(name)) {
        throw new Error(`CSSX extension "${extensionName}" lists dependency "${name}" more than once.`);
      }
      seen.add(name);
      const version = requiredString(
        dependency.version,
        `CSSX extension "${extensionName}" dependency "${name}" version`,
      );
      if (validRange(version) === null) {
        throw new Error(
          `CSSX extension "${extensionName}" dependency "${name}" version "${version}" must be a valid SemVer range.`,
        );
      }
      return Object.freeze({ name, version });
    })
    .sort((left, right) => compareText(left.name, right.name));
}

/** Validates and sorts the utility declarations in a manifest. */
function normalizeUtilities(value: unknown, extensionName: string): CssxExtensionUtility[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error(`CSSX extension "${extensionName}" utilities must be an array.`);
  }
  const seen = new Set<string>();
  return value
    .map((item) => {
      const utility = record(item, `CSSX extension "${extensionName}" utility`);
      onlyKeys(utility, ['name', 'declarations'], `CSSX extension "${extensionName}" utility`);
      const name = requiredString(utility.name, `CSSX extension "${extensionName}" utility name`);
      if (!isCssxDefinitionName(name)) {
        throw new Error(`CSSX extension "${extensionName}" utility name "${name}" must be lowercase and static.`);
      }
      if (seen.has(name)) {
        throw new Error(`CSSX extension "${extensionName}" defines utility "${name}" more than once.`);
      }
      seen.add(name);
      if (!Array.isArray(utility.declarations) || utility.declarations.length === 0) {
        throw new Error(`CSSX extension "${extensionName}" utility "${name}" must contain declarations.`);
      }
      const declarations = utility.declarations.map((entry) => normalizeDeclaration(entry, extensionName, name));
      return Object.freeze({ name, declarations: Object.freeze(declarations) });
    })
    .sort((left, right) => compareText(left.name, right.name));
}

/** Validates one static CSS declaration and optional nested selector suffix. */
function normalizeDeclaration(value: unknown, extensionName: string, utilityName: string): CssxUtilityDeclaration {
  const declaration = record(value, `CSSX extension "${extensionName}" utility "${utilityName}" declaration`);
  onlyKeys(declaration, ['property', 'value', 'selectorSuffix'], `CSSX extension "${extensionName}" declaration`);
  const property = requiredString(declaration.property, `CSSX extension "${extensionName}" property`);
  if (!/^(?:--[a-z_][a-z0-9_-]*|-?[a-z][a-z0-9-]*)$/i.test(property)) {
    throw new Error(
      `CSSX extension "${extensionName}" has invalid CSS property "${property}" in utility "${utilityName}".`,
    );
  }
  const rawValue = requiredString(declaration.value, `CSSX extension "${extensionName}" property "${property}" value`);
  const cssValue = rawValue.trim();
  if (!cssValue || /[\u0000-\u001f\u007f;{}]/.test(cssValue)) {
    throw new Error(
      `CSSX extension "${extensionName}" has an invalid CSS value for "${property}" in utility "${utilityName}".`,
    );
  }
  const normalizedProperty = property.startsWith('--') ? property : property.toLowerCase();
  const selectorSuffix = declaration.selectorSuffix;
  if (selectorSuffix === undefined) {
    return Object.freeze({ property: normalizedProperty, value: cssValue });
  }
  if (
    typeof selectorSuffix !== 'string' ||
    /[\u0000-\u001f\u007f{},;@\\]/.test(selectorSuffix) ||
    selectorSuffix.startsWith('&')
  ) {
    throw new Error(
      `CSSX extension "${extensionName}" has an invalid nested selector suffix in utility "${utilityName}".`,
    );
  }
  return Object.freeze({ property: normalizedProperty, value: cssValue, selectorSuffix: selectorSuffix.trim() });
}

/** Validates and sorts the custom selector variants in a manifest. */
function normalizeVariants(value: unknown, extensionName: string): CssxExtensionVariant[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error(`CSSX extension "${extensionName}" variants must be an array.`);
  }
  const seen = new Set<string>();
  return value
    .map((item) => {
      const variant = record(item, `CSSX extension "${extensionName}" variant`);
      onlyKeys(variant, ['name', 'selector'], `CSSX extension "${extensionName}" variant`);
      const name = requiredString(variant.name, `CSSX extension "${extensionName}" variant name`);
      if (!isCssxDefinitionName(name)) {
        throw new Error(`CSSX extension "${extensionName}" variant name "${name}" must be lowercase and static.`);
      }
      if (seen.has(name)) {
        throw new Error(`CSSX extension "${extensionName}" defines variant "${name}" more than once.`);
      }
      seen.add(name);
      const selector = requiredString(variant.selector, `CSSX extension "${extensionName}" variant "${name}" selector`);
      if (!selector.trim() || /[\u0000-\u001f\u007f;{}]/.test(selector)) {
        throw new Error(`CSSX extension "${extensionName}" has an invalid selector for variant "${name}".`);
      }
      return Object.freeze({ name, selector: selector.trim() });
    })
    .sort((left, right) => compareText(left.name, right.name));
}

/** Ensures compiler parsing preserves only the definitions declared by this extension. */
function validateExtensionTheme(extension: NormalizedCssxExtension): void {
  const source = serializeCssxExtensionTheme(extension);
  let parsed;
  try {
    parsed = parseTheme(source);
  } catch (error) {
    throw extensionError(extension, errorMessage(error));
  }

  const defaultTheme = parseTheme();
  if (
    parsed.mode !== defaultTheme.mode ||
    parsed.prefix !== defaultTheme.prefix ||
    !sameEntries(parsed.tokens, defaultTheme.tokens) ||
    !sameEntries(parsed.keyframes, defaultTheme.keyframes)
  ) {
    throw extensionError(extension, 'may only declare static utilities and custom variants.');
  }

  const expectedUtilities = extension.utilities.map(({ name }) => name).sort(compareText);
  const actualUtilities = Object.keys(parsed.utilities!).sort(compareText);
  if (!sameStrings(actualUtilities, expectedUtilities)) {
    throw extensionError(extension, 'utility declarations must stay inside their declared utility names.');
  }
  for (const utility of extension.utilities) {
    const expected = utility.declarations.map(({ property, value, selectorSuffix }) => ({
      property,
      value,
      ...(selectorSuffix ? { selectorSuffix } : {}),
    }));
    const actual = parsed.utilities![utility.name]?.declarations.map(({ property, value, selectorSuffix }) => ({
      property,
      value,
      ...(selectorSuffix ? { selectorSuffix } : {}),
    }));
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw extensionError(
        extension,
        `utility "${utility.name}" contains syntax outside its declared static declarations.`,
      );
    }
  }

  const expectedVariants = extension.variants.map(({ name }) => name).sort(compareText);
  const actualVariants = Object.keys(parsed.customVariants!).sort(compareText);
  if (!sameStrings(actualVariants, expectedVariants)) {
    throw extensionError(extension, 'variant declarations must stay inside their declared variant names.');
  }
  for (const variant of extension.variants) {
    if (parsed.customVariants![variant.name]?.selector !== variant.selector) {
      throw extensionError(extension, `variant "${variant.name}" did not preserve its declared selector.`);
    }
  }
}

/** Serializes normalized manifest entries using the compiler's existing theme syntax. */
function serializeCssxExtensionTheme(extension: NormalizedCssxExtension): string {
  const sections: string[] = [];
  for (const utility of extension.utilities) {
    const body: string[] = [];
    for (let index = 0; index < utility.declarations.length;) {
      const declaration = utility.declarations[index]!;
      if (!declaration.selectorSuffix) {
        body.push(`${declaration.property}: ${declaration.value};`);
        index += 1;
        continue;
      }
      const suffix = declaration.selectorSuffix;
      const nested: string[] = [];
      while (utility.declarations[index]?.selectorSuffix === suffix) {
        const nestedDeclaration = utility.declarations[index]!;
        nested.push(`${nestedDeclaration.property}: ${nestedDeclaration.value};`);
        index += 1;
      }
      body.push(`&${suffix} { ${nested.join(' ')} }`);
    }
    sections.push(`@utility ${utility.name} { ${body.join(' ')} }`);
  }
  for (const variant of extension.variants) {
    sections.push(`@custom-variant ${variant.name} (${variant.selector});`);
  }
  return sections.join('\n');
}

/** Narrows a manifest value to a non-null object record. */
function record(value: unknown, description: string): DataRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${description} must be an object.`);
  }
  return value as DataRecord;
}

/** Rejects fields that are outside the selected extension schema version. */
function onlyKeys(value: DataRecord, allowed: readonly string[], description: string): void {
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));
  if (unknown) {
    throw new Error(`${description} has unsupported field "${unknown}".`);
  }
}

/** Reads a required non-empty string from an external manifest value. */
function requiredString(value: unknown, description: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${description} must be a non-empty string.`);
  }
  return value.trim();
}

/** Checks the package-name syntax accepted for extension identifiers. */
function isPackageName(value: string): boolean {
  return /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(value);
}

/** Checks the static, lowercase name syntax accepted by CSSX definitions. */
function isCssxDefinitionName(value: string): boolean {
  return /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value);
}

/** Compares string records without relying on insertion order. */
function sameEntries(left: Readonly<Record<string, string>>, right: Readonly<Record<string, string>>): boolean {
  return JSON.stringify(sortedEntries(left)) === JSON.stringify(sortedEntries(right));
}

/** Returns string record entries in stable key order for comparison. */
function sortedEntries(value: Readonly<Record<string, string>>): [string, string][] {
  return Object.keys(value)
    .sort(compareText)
    .map((key) => [key, value[key]!]);
}

/** Compares already-normalized string lists in order. */
function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Sorts strings using locale-independent code-unit ordering. */
function compareText(left: string, right: string): number {
  return left < right ? -1 : 1;
}

/** Adds extension identity to a validation or parser error. */
function extensionError(extension: CssxExtension, message: string): Error {
  return new Error(`CSSX extension "${extension.name}" v${extension.version}: ${message}`);
}

/** Converts thrown values to a concise diagnostic string. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
