import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';

import type { CssxSourceModule } from '../native/stylesheet-types';

/** Version of the published CSSX package style manifest contract. */
export const CSSX_PACKAGE_STYLE_FORMAT_VERSION = 1;

/** Data-only description of CSSX styles published by one package. */
export interface CssxPackageStyleManifest {
  readonly formatVersion: number;
  readonly package: { readonly name: string; readonly version: string };
  /** CSS class prefix used when compiling this package's artifacts. Must end in `-`. */
  readonly namespace: string;
  /** Package-owned default token values. The application theme may override these. */
  readonly tokens: Readonly<Record<string, string>>;
  /** Other packages whose styles must load before this package's styles. */
  readonly styleDependencies: readonly string[];
  /** Generated class names mapped to SHA-256 hashes of their normalized declarations. */
  readonly classes: Readonly<Record<string, string>>;
  /** Exported recipe names mapped to the generated classes they can return. */
  readonly recipes: Readonly<Record<string, readonly string[]>>;
  /** CSS files, relative to the package root, in package-local cascade order. */
  readonly styles: readonly string[];
}

/** Custom package.json pointer to the CSSX style manifest. */
interface CssxPackageDeclaration {
  readonly manifest: string;
}

/** Minimal package.json shape read by the package artifact loader. */
interface PackageManifestJson {
  readonly name?: unknown;
  readonly version?: unknown;
  readonly cssx?: unknown;
}

/** Validated package metadata ready for dependency ordering and CSS collection. */
interface ResolvedPackage {
  readonly root: string;
  readonly packageJson: PackageManifestJson & { readonly name: string; readonly version: string };
  readonly styleManifest: CssxPackageStyleManifest;
}

/** Maximum JSON size accepted for a package manifest or package.json. */
const MAX_PACKAGE_STYLE_MANIFEST_BYTES = 1_048_576;
/** Maximum size accepted for one published CSS artifact. */
const MAX_PACKAGE_STYLE_FILE_BYTES = 16_777_216;
/** Supported npm package name syntax for CSSX package references. */
const PACKAGE_NAME_PATTERN = /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/;
/** Required prefix shape for isolated package-generated class names. */
const NAMESPACE_PATTERN = /^[a-z][a-z0-9_-]{0,62}-$/;
/** Allowed CSSX-generated class-name syntax recorded in a manifest. */
const GENERATED_CLASS_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*$/;
/** CSS custom-property syntax used by token contracts. */
const TOKEN_PATTERN = /^--[a-zA-Z0-9_-]+$/;
/** Lowercase SHA-256 encoding used for generated class declaration signatures. */
const SHA256_PATTERN = /^[a-f0-9]{64}$/;

/**
 * Loads CSS artifacts from explicitly selected published packages and their
 * declared CSSX style dependencies. Only package.json, JSON manifests, and CSS
 * files are read; package JavaScript is never imported or evaluated.
 *
 * @param projectRoot Consumer project root used for package resolution.
 * @param packageNames Packages selected by `packageStyles`.
 * @returns Ordered, validated stylesheet modules ready for CSSX compilation.
 */
export async function loadCssxPackageStyleModules(
  projectRoot: string,
  packageNames: readonly string[] = [],
): Promise<readonly CssxSourceModule[]> {
  if (packageNames.length === 0) {
    return [];
  }
  const ordered: ResolvedPackage[] = [];
  const packageByName = new Map<string, ResolvedPackage>();
  const visitState = new Map<string, 'visiting' | 'visited'>();
  const tokens = new Map<string, { readonly value: string; readonly packageName: string }>();
  const classes = new Map<string, { readonly signature: string; readonly packageName: string }>();
  const namespaceOwners = new Map<string, string>();

  const visit = async (packageName: string, fromDirectory: string): Promise<void> => {
    if (!PACKAGE_NAME_PATTERN.test(packageName)) {
      throw new Error(`CSSX packageStyles: "${packageName}" is not a package name.`);
    }
    if (visitState.get(packageName) === 'visiting') {
      throw new Error(`CSSX packageStyles: style dependency cycle includes "${packageName}".`);
    }

    const resolved = await readResolvedPackage(fromDirectory, packageName);
    const existing = packageByName.get(packageName);
    if (existing) {
      if (existing.packageJson.version !== resolved.packageJson.version) {
        throw new Error(
          `CSSX packageStyles: package version skew for "${packageName}" (${existing.packageJson.version} and ${resolved.packageJson.version}).`,
        );
      }
      return;
    }
    const manifest = resolved.styleManifest;
    visitState.set(packageName, 'visiting');
    for (const dependency of manifest.styleDependencies) {
      await visit(dependency, resolved.root);
    }

    for (const [tokenName, tokenValue] of Object.entries(manifest.tokens)) {
      const previous = tokens.get(tokenName);
      if (previous && previous.value !== tokenValue) {
        throw new Error(
          `CSSX packageStyles: conflicting token "${tokenName}" is declared by "${previous.packageName}" and "${packageName}".`,
        );
      }
      tokens.set(tokenName, { value: tokenValue, packageName });
    }
    for (const [className, signature] of Object.entries(manifest.classes)) {
      const previous = classes.get(className);
      if (previous && previous.signature !== signature) {
        throw new Error(
          `CSSX packageStyles: generated class collision for ".${className}" between "${previous.packageName}" and "${packageName}".`,
        );
      }
      classes.set(className, { signature, packageName });
    }
    const namespaceOwner = namespaceOwners.get(manifest.namespace);
    if (namespaceOwner && namespaceOwner !== packageName) {
      throw new Error(
        `CSSX packageStyles: packages "${namespaceOwner}" and "${packageName}" use the same class namespace "${manifest.namespace}".`,
      );
    }
    namespaceOwners.set(manifest.namespace, packageName);
    packageByName.set(packageName, resolved);
    visitState.set(packageName, 'visited');
    ordered.push(resolved);
  };

  for (const packageName of packageNames) {
    await visit(packageName, projectRoot);
  }

  const emittedCss = new Set<string>();
  const modules: CssxSourceModule[] = [];
  for (const [index, resolved] of ordered.entries()) {
    const cssParts: string[] = [];
    for (const stylePath of resolved.styleManifest.styles) {
      const declaredPath = packageFilePath(
        resolved.root,
        stylePath,
        `CSSX packageStyles (${resolved.packageJson.name})`,
      );
      const fileName = await realpath(declaredPath);
      assertPackagePath(resolved.root, fileName, `CSSX style file "${stylePath}" in "${resolved.packageJson.name}"`);
      const size = (await stat(fileName)).size;
      if (size > MAX_PACKAGE_STYLE_FILE_BYTES) {
        throw new Error(`CSSX packageStyles: "${fileName}" exceeds the 16 MiB style file limit.`);
      }
      const css = await readFile(fileName, 'utf8');
      if (css.trim()) {
        cssParts.push(css);
      }
    }
    const packageCss = cssParts.join('\n');
    for (const className of Object.keys(resolved.styleManifest.classes)) {
      if (!new RegExp(`\\.${className}(?![A-Za-z0-9_-])`).test(packageCss)) {
        throw new Error(
          `CSSX packageStyles: manifest class ".${className}" is missing from the styles of "${resolved.packageJson.name}".`,
        );
      }
    }
    const css = cssParts
      .filter((part) => {
        if (emittedCss.has(part)) {
          return false;
        }
        emittedCss.add(part);
        return true;
      })
      .join('\n');
    modules.push({
      id: `package:${String(index).padStart(6, '0')}:${resolved.packageJson.name}@${resolved.packageJson.version}`,
      candidates: Object.create(null) as Record<string, string>,
      packageThemeTokens: resolved.styleManifest.tokens,
      packageClassSignatures: resolved.styleManifest.classes,
      ...(css ? { precompiledCss: css } : {}),
    });
  }
  return modules;
}

/** Resolves one package manifest and checks its declared package identity. */
async function readResolvedPackage(fromDirectory: string, packageName: string): Promise<ResolvedPackage> {
  const packageJsonPath = await resolvePackageJson(fromDirectory, packageName);
  const packageJson = parsePackageJson(await readJson(packageJsonPath, `package.json for "${packageName}"`));
  if (packageJson.name !== packageName) {
    throw new Error(
      `CSSX packageStyles: package "${packageName}" resolved to package "${packageJson.name}" at "${packageJsonPath}".`,
    );
  }
  const root = dirname(packageJsonPath);
  const declaration = parseCssxPackageDeclaration(packageJson.cssx, packageName);
  const declaredManifestPath = packageFilePath(root, declaration.manifest, `CSSX manifest for "${packageName}"`);
  const manifestPath = await realpath(declaredManifestPath);
  assertPackagePath(root, manifestPath, `CSSX manifest for "${packageName}"`);
  const manifest = parseStyleManifest(
    await readJson(manifestPath, `CSSX style manifest for "${packageName}"`),
    packageName,
  );
  if (manifest.package.name !== packageJson.name || manifest.package.version !== packageJson.version) {
    throw new Error(
      `CSSX packageStyles: manifest identity ${manifest.package.name}@${manifest.package.version} does not match package.json ${packageJson.name}@${packageJson.version}.`,
    );
  }
  return { root, packageJson, styleManifest: manifest };
}

/** Finds a package.json using Node-style parent node_modules lookup without executing code. */
async function resolvePackageJson(fromDirectory: string, packageName: string): Promise<string> {
  let directory = resolve(fromDirectory);
  while (true) {
    const candidate = resolve(directory, 'node_modules', packageName, 'package.json');
    try {
      return await realpath(candidate);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && (error as NodeJS.ErrnoException).code !== 'ENOTDIR') {
        throw error;
      }
    }
    const parent = dirname(directory);
    if (parent === directory) {
      break;
    }
    directory = parent;
  }
  throw new Error(`CSSX packageStyles: package "${packageName}" was not found from "${fromDirectory}".`);
}

/** Reads a size-bounded JSON file and reports a labeled parse error. */
async function readJson(fileName: string, label: string): Promise<unknown> {
  const size = (await stat(fileName)).size;
  if (size > MAX_PACKAGE_STYLE_MANIFEST_BYTES) {
    throw new Error(`CSSX packageStyles: ${label} exceeds the 1 MiB manifest limit.`);
  }
  try {
    return JSON.parse(await readFile(fileName, 'utf8')) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(`CSSX packageStyles: ${label} is not valid JSON.`, { cause: error });
    }
    throw error;
  }
}

/** Checks the minimum package.json identity fields required by the artifact contract. */
function parsePackageJson(value: unknown): PackageManifestJson & { readonly name: string; readonly version: string } {
  if (!isRecord(value) || typeof value.name !== 'string' || typeof value.version !== 'string') {
    throw new Error('CSSX packageStyles: package.json must declare string "name" and "version" fields.');
  }
  return { ...value, name: value.name, version: value.version };
}

/** Validates the CSSX manifest pointer in a published package.json. */
function parseCssxPackageDeclaration(value: unknown, packageName: string): CssxPackageDeclaration {
  if (!isRecord(value) || typeof value.manifest !== 'string' || !value.manifest.trim()) {
    throw new Error(`CSSX packageStyles: package "${packageName}" must declare "cssx.manifest" in package.json.`);
  }
  return { manifest: value.manifest };
}

/** Validates a versioned package style manifest and its recipe references. */
function parseStyleManifest(value: unknown, expectedPackageName: string): CssxPackageStyleManifest {
  if (!isRecord(value)) {
    throw new Error(`CSSX packageStyles: manifest for "${expectedPackageName}" must be a JSON object.`);
  }
  if (value.formatVersion !== CSSX_PACKAGE_STYLE_FORMAT_VERSION) {
    throw new Error(
      `CSSX packageStyles: manifest for "${expectedPackageName}" uses unsupported format ${String(value.formatVersion)}; supported format is ${CSSX_PACKAGE_STYLE_FORMAT_VERSION}.`,
    );
  }
  if (
    !isRecord(value.package) ||
    value.package.name !== expectedPackageName ||
    typeof value.package.version !== 'string'
  ) {
    throw new Error(`CSSX packageStyles: manifest for "${expectedPackageName}" has invalid package identity.`);
  }
  if (typeof value.namespace !== 'string' || !NAMESPACE_PATTERN.test(value.namespace)) {
    throw new Error(
      `CSSX packageStyles: manifest for "${expectedPackageName}" must declare a lowercase namespace ending in "-".`,
    );
  }
  const styleDependencies = readStringArray(value.styleDependencies, 'styleDependencies', expectedPackageName);
  if (styleDependencies.some((name) => !PACKAGE_NAME_PATTERN.test(name))) {
    throw new Error(`CSSX packageStyles: manifest for "${expectedPackageName}" has an invalid style dependency name.`);
  }
  const styles = readStringArray(value.styles, 'styles', expectedPackageName);
  if (styles.length === 0) {
    throw new Error(`CSSX packageStyles: manifest for "${expectedPackageName}" must declare at least one style file.`);
  }
  if (styles.some((stylePath) => extname(stylePath) !== '.css')) {
    throw new Error(`CSSX packageStyles: style files in "${expectedPackageName}" must use the .css extension.`);
  }
  const tokens = readStringRecord(value.tokens, TOKEN_PATTERN, 'tokens', 'token', expectedPackageName);
  const classes = readStringRecord(value.classes, GENERATED_CLASS_PATTERN, 'classes', 'class', expectedPackageName);
  for (const [className, signature] of Object.entries(classes)) {
    if (!className.startsWith(value.namespace) || !SHA256_PATTERN.test(signature)) {
      throw new Error(
        `CSSX packageStyles: class ".${className}" in "${expectedPackageName}" must use namespace "${value.namespace}" and have a SHA-256 signature.`,
      );
    }
  }
  if (!isRecord(value.recipes)) {
    throw new Error(`CSSX packageStyles: manifest for "${expectedPackageName}" must declare a recipes object.`);
  }
  const recipes: Record<string, readonly string[]> = Object.create(null) as Record<string, readonly string[]>;
  for (const [recipeName, recipeClasses] of Object.entries(value.recipes)) {
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(recipeName) || !Array.isArray(recipeClasses)) {
      throw new Error(`CSSX packageStyles: manifest for "${expectedPackageName}" has an invalid recipe entry.`);
    }
    const names = readStringArray(recipeClasses, `recipe "${recipeName}" classes`, expectedPackageName);
    if (names.some((className) => !(className in classes))) {
      throw new Error(
        `CSSX packageStyles: recipe "${recipeName}" in "${expectedPackageName}" references an undeclared generated class.`,
      );
    }
    recipes[recipeName] = names;
  }
  const packageIdentity = value.package as { readonly name: string; readonly version: string };
  return {
    formatVersion: CSSX_PACKAGE_STYLE_FORMAT_VERSION,
    package: { name: expectedPackageName, version: packageIdentity.version },
    namespace: value.namespace,
    tokens,
    styleDependencies,
    classes,
    recipes,
    styles,
  };
}

/** Reads a manifest field whose entries must be non-empty strings. */
function readStringArray(value: unknown, field: string, packageName: string): readonly string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string' || !entry.trim())) {
    throw new Error(`CSSX packageStyles: "${field}" in "${packageName}" must be an array of non-empty strings.`);
  }
  return value as string[];
}

/** Reads a manifest object whose keys and values must match a field contract. */
function readStringRecord(
  value: unknown,
  keyPattern: RegExp,
  field: string,
  label: string,
  packageName: string,
): Readonly<Record<string, string>> {
  if (!isRecord(value)) {
    throw new Error(`CSSX packageStyles: "${field}" in "${packageName}" must be an object.`);
  }
  for (const [key, entry] of Object.entries(value)) {
    if (!keyPattern.test(key) || typeof entry !== 'string' || !entry.trim()) {
      throw new Error(`CSSX packageStyles: invalid ${label} entry "${key}" in "${packageName}".`);
    }
  }
  return value as Record<string, string>;
}

/** Resolves a manifest path and rejects lexical traversal outside the package. */
function packageFilePath(packageRoot: string, relativePath: string, label: string): string {
  if (!relativePath.trim() || isAbsolute(relativePath)) {
    throw new Error(`${label} must use a non-empty package-relative path.`);
  }
  const fileName = resolve(packageRoot, relativePath);
  const pathFromRoot = relative(packageRoot, fileName);
  if (pathFromRoot === '' || pathFromRoot === '..' || pathFromRoot.startsWith(`..${sep}`)) {
    throw new Error(`${label} path "${relativePath}" escapes the package root.`);
  }
  return fileName;
}

/** Rejects symlinked package files that resolve outside their package root. */
function assertPackagePath(packageRoot: string, fileName: string, label: string): void {
  const pathFromRoot = relative(packageRoot, fileName);
  if (pathFromRoot === '' || pathFromRoot === '..' || pathFromRoot.startsWith(`..${sep}`)) {
    throw new Error(`${label} resolves outside the package root.`);
  }
}

/** Narrows parsed JSON objects while excluding arrays and null. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
