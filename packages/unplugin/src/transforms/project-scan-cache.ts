import { restoreClassNameAllocator, snapshotClassNameAllocator } from '@cssxio/compiler';
import type { ClassNameAllocator, ClassNameAllocatorSnapshotV2 } from '@cssxio/compiler';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

import type { CssxPluginOptions } from '../core/options';
import { sourceSignature } from '../core/source-signature';
import type { CssxSourceModule } from '../native/stylesheet-types';

/** Increment this when the persisted source-module record format changes. */
export const PROJECT_SCAN_CACHE_FORMAT_VERSION = 1;

/** One source file's content address and CSSX-only metadata. */
export interface ProjectScanCacheEntry {
  readonly sourceHash: string;
  readonly module: Omit<CssxSourceModule, 'id'> | null;
}

/** Cache context for one project root, compiler ABI, configuration, and runtime target. */
export interface ProjectScanCacheContext {
  readonly fileName: string;
  readonly fingerprint: string;
  readonly compilerAbi: string;
  readonly compilerVersion: string;
  readonly target: string;
  readonly enabled: boolean;
}

/** Validated cache state loaded from disk. */
export interface LoadedProjectScanCache {
  readonly allocator: ClassNameAllocator;
  readonly entries: ReadonlyMap<string, ProjectScanCacheEntry>;
}

/** JSON representation stored for one project and compiler configuration. */
interface SerializedProjectScanCache {
  readonly formatVersion: number;
  readonly fingerprint: string;
  readonly compilerAbi: string;
  readonly compilerVersion: string;
  readonly target: string;
  readonly allocator: ClassNameAllocatorSnapshotV2;
  readonly entries: readonly {
    readonly path: string;
    readonly key: string;
    readonly sourceHash: string;
    readonly module: Omit<CssxSourceModule, 'id'> | null;
  }[];
  readonly checksum: string;
}

/** Bounds cache file reads and writes before parsing or replacing the snapshot. */
const MAX_PROJECT_SCAN_CACHE_BYTES = 64 * 1024 * 1024;

/**
 * Creates the content-addressed context used by the development source scanner.
 * Theme and MDX extension bytes join the serializable options in the fingerprint.
 *
 * @param root Canonical project root.
 * @param options CSSX transform options.
 * @param compilerAbi ABI reported by the current built-in class-name allocator.
 * @param hasMdxSources Whether the source snapshot contains MDX files.
 * @returns A stable file path and validity fingerprint, or undefined when caching is unsafe.
 */
export async function createProjectScanCacheContext(
  root: string,
  options: CssxPluginOptions,
  compilerAbi: string,
  hasMdxSources: boolean,
): Promise<ProjectScanCacheContext | undefined> {
  if (options.mode !== 'development') {
    return undefined;
  }
  const compilerVersion = await resolvePackageVersion(createRequire(import.meta.url), '@cssxio/compiler');

  const normalizedOptions = { ...options };
  delete normalizedOptions.classNameAllocator;
  delete normalizedOptions.coordination;
  delete normalizedOptions.manifestPath;
  delete normalizedOptions.persistentCache;
  delete normalizedOptions.cacheDirectory;
  let themeSourceHash: string | undefined;
  if (options.themeFile) {
    try {
      themeSourceHash = sourceSignature(await readFile(resolve(root, options.themeFile), 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
      themeSourceHash = 'missing';
    }
  }

  const mdxExtensionHash = hasMdxSources ? await hashMdxExtensions(root, options) : undefined;
  const target = [
    process.platform,
    process.arch,
    `node-${process.versions.node}`,
    `napi-${process.versions.napi}`,
    process.env.CSSX_DISABLE_NATIVE_COMPILER === '1' ? 'javascript' : 'optional-native',
  ].join(':');
  const canonicalOptions = stableJson(normalizedOptions);
  if (canonicalOptions === undefined) {
    return undefined;
  }
  const fingerprint = hashJson({
    formatVersion: PROJECT_SCAN_CACHE_FORMAT_VERSION,
    root,
    compilerAbi,
    compilerVersion,
    target,
    options: canonicalOptions,
    themeSourceHash,
    mdxExtensionHash,
  });
  const directory = options.cacheDirectory
    ? resolve(root, options.cacheDirectory)
    : resolve(root, 'node_modules/.cache/cssx/project-scan');
  return {
    fileName: resolve(directory, `${fingerprint}.json`),
    fingerprint,
    compilerAbi,
    compilerVersion,
    target,
    enabled: options.persistentCache !== false && options.coordination !== 'manifest' && !options.classNameAllocator,
  };
}

/** Loads a whole validated cache snapshot. Any corrupt or incompatible file becomes a safe miss.
 * @param context Cache file and compatibility fingerprint.
 * @param root Canonical project root used for relative file entries.
 * @param allowedSourceRoots Project roots that may contain sources, including external source roots.
 */
export async function readProjectScanCache(
  context: ProjectScanCacheContext,
  root: string,
  allowedSourceRoots: readonly string[] = [root],
): Promise<LoadedProjectScanCache | undefined> {
  try {
    if ((await stat(context.fileName)).size > MAX_PROJECT_SCAN_CACHE_BYTES) {
      return undefined;
    }
    const parsed: unknown = JSON.parse(await readFile(context.fileName, 'utf8'));
    if (!isSerializedCache(parsed, context)) {
      return undefined;
    }
    const { checksum, ...payload } = parsed;
    if (checksum !== hashJson(payload)) {
      return undefined;
    }
    const allocator = restoreClassNameAllocator(parsed.allocator);
    const entries = new Map<string, ProjectScanCacheEntry>();
    for (const entry of parsed.entries) {
      if (!isCacheEntry(entry, root, allowedSourceRoots)) {
        return undefined;
      }
      const fileName = resolve(root, entry.path.split('/').join(sep));
      if (entry.key !== moduleCacheKey(context.fingerprint, entry.path, entry.sourceHash) || entries.has(fileName)) {
        return undefined;
      }
      entries.set(fileName, { sourceHash: entry.sourceHash, module: entry.module });
    }
    return { allocator, entries };
  } catch {
    return undefined;
  }
}

/** Atomically writes cache metadata after the scanner has completed successfully. */
export async function writeProjectScanCache(
  context: ProjectScanCacheContext,
  root: string,
  allocator: ClassNameAllocator,
  entries: ReadonlyMap<string, ProjectScanCacheEntry>,
): Promise<void> {
  const allocatorSnapshot = snapshotClassNameAllocator(allocator);
  if (allocatorSnapshot.compilerAbi !== context.compilerAbi) {
    return;
  }
  const rows = [...entries]
    .map(([fileName, entry]) => {
      const path = relative(root, fileName).split(sep).join('/');
      return {
        path,
        key: moduleCacheKey(context.fingerprint, path, entry.sourceHash),
        sourceHash: entry.sourceHash,
        module: entry.module,
      };
    })
    .sort((left, right) => left.path.localeCompare(right.path));
  const payload = {
    formatVersion: PROJECT_SCAN_CACHE_FORMAT_VERSION,
    fingerprint: context.fingerprint,
    compilerAbi: context.compilerAbi,
    compilerVersion: context.compilerVersion,
    target: context.target,
    allocator: allocatorSnapshot,
    entries: rows,
  };
  const serialized = JSON.stringify({ ...payload, checksum: hashJson(payload) } satisfies SerializedProjectScanCache);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_PROJECT_SCAN_CACHE_BYTES) {
    return;
  }
  const temporaryFile = `${context.fileName}.${process.pid}.${randomUUID()}.tmp`;
  await mkdir(dirname(context.fileName), { recursive: true });
  try {
    await writeFile(temporaryFile, serialized, { encoding: 'utf8', flag: 'wx' });
    await rename(temporaryFile, context.fileName);
  } catch (error) {
    await rm(temporaryFile, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** Returns a content address for one source record. */
function moduleCacheKey(fingerprint: string, path: string, sourceHash: string): string {
  return hashJson([PROJECT_SCAN_CACHE_FORMAT_VERSION, fingerprint, path, sourceHash]);
}

/** Fingerprints the MDX compiler and configured extension entry files. */
async function hashMdxExtensions(root: string, options: CssxPluginOptions): Promise<string> {
  const require = createRequire(resolve(root, 'package.json'));
  const extensions = new Set<string>(['@mdx-js/mdx']);
  for (const plugin of [
    ...(options.mdx?.remarkPlugins ?? []),
    ...(options.mdx?.rehypePlugins ?? []),
    ...(options.mdx?.recmaPlugins ?? []),
  ]) {
    extensions.add(typeof plugin === 'string' ? plugin : plugin[0]);
  }
  const files: [string, string][] = [];
  for (const extension of [...extensions].sort()) {
    try {
      const resolved = require.resolve(extension);
      files.push([extension, sourceSignature(await readFile(resolved, 'utf8'))]);
    } catch (error) {
      files.push([extension, `unavailable:${mdxExtensionErrorCode(error)}`]);
    }
  }
  return hashJson(files);
}

/** Returns a stable code for an unavailable MDX dependency.
 * @internal
 */
export function mdxExtensionErrorCode(error: unknown): string {
  return (error as NodeJS.ErrnoException).code ?? 'unknown';
}

/** Reads a dependency's installed version without relying on package.json export access.
 * @internal
 */
export async function resolvePackageVersion(require: NodeRequire, packageName: string): Promise<string> {
  try {
    let directory = dirname(require.resolve(packageName));
    for (let level = 0; level < 6; level++) {
      try {
        const metadata = JSON.parse(await readFile(resolve(directory, 'package.json'), 'utf8')) as {
          readonly name?: unknown;
          readonly version?: unknown;
        };
        if (metadata.name === packageName && typeof metadata.version === 'string') {
          return metadata.version;
        }
      } catch {
        // Continue toward the package root when an entry directory has no package manifest.
      }
      directory = dirname(directory);
    }
  } catch {
    return 'unavailable';
  }
  return 'unknown';
}

/** Verifies the outer snapshot version, target, ABI, and checksum field before reading rows. */
function isSerializedCache(value: unknown, context: ProjectScanCacheContext): value is SerializedProjectScanCache {
  if (!isRecord(value)) {
    return false;
  }
  return (
    value.formatVersion === PROJECT_SCAN_CACHE_FORMAT_VERSION &&
    value.fingerprint === context.fingerprint &&
    value.compilerAbi === context.compilerAbi &&
    value.compilerVersion === context.compilerVersion &&
    value.target === context.target &&
    isRecord(value.allocator) &&
    value.allocator.version === 2 &&
    value.allocator.compilerAbi === context.compilerAbi &&
    Array.isArray(value.entries) &&
    typeof value.checksum === 'string'
  );
}

/** Verifies one source-row key and its JSON-safe CSSX metadata. */
function isCacheEntry(
  value: unknown,
  root: string,
  allowedSourceRoots: readonly string[],
): value is SerializedProjectScanCache['entries'][number] {
  if (!isRecord(value) || typeof value.path !== 'string' || typeof value.key !== 'string') {
    return false;
  }
  if (value.path.length === 0 || isAbsolute(value.path) || value.path.includes('\\') || !isDigest(value.sourceHash)) {
    return false;
  }
  const fileName = resolve(root, value.path.split('/').join(sep));
  if (
    !allowedSourceRoots.some((allowedRoot) => {
      const pathFromRoot = relative(allowedRoot, fileName);
      return (
        pathFromRoot === '' ||
        (!pathFromRoot.startsWith(`..${sep}`) && pathFromRoot !== '..' && !isAbsolute(pathFromRoot))
      );
    })
  ) {
    return false;
  }
  return value.module === null || isSourceModuleMetadata(value.module);
}

/** Checks that a persisted source record contains only supported metadata fields. */
function isSourceModuleMetadata(value: unknown): value is Omit<CssxSourceModule, 'id'> {
  if (!isRecord(value) || !isStringRecord(value.candidates)) {
    return false;
  }
  if (value.composites !== undefined) {
    if (!isRecord(value.composites)) {
      return false;
    }
    for (const names of Object.values(value.composites)) {
      if (!Array.isArray(names) || !names.every((name) => typeof name === 'string')) {
        return false;
      }
    }
  }
  if (
    value.atomicClasses !== undefined &&
    (!Array.isArray(value.atomicClasses) || !value.atomicClasses.every(isNonEmptyString))
  ) {
    return false;
  }
  if (value.precompiledCss !== undefined && typeof value.precompiledCss !== 'string') {
    return false;
  }
  if (value.origins !== undefined) {
    if (!isRecord(value.origins)) {
      return false;
    }
    for (const origin of Object.values(value.origins)) {
      if (
        !isRecord(origin) ||
        !Number.isSafeInteger(origin.line) ||
        (origin.line as number) < 0 ||
        !Number.isSafeInteger(origin.column) ||
        (origin.column as number) < 0
      ) {
        return false;
      }
    }
  }
  return true;
}

/** Checks that every own value in a record is a string. */
function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string');
}

/** Narrows a non-null, non-array object to a JSON record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Checks for a non-empty string value. */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** Checks for a lowercase SHA-256 digest. */
function isDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

/** Produces the SHA-256 digest of a JSON-safe value.
 * @internal
 */
export function hashJson(value: unknown): string {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new Error('CSSX project cache values must be JSON serializable.');
  }
  return createHash('sha256').update(serialized).digest('hex');
}

/** Stable JSON encoding for options containing only JSON values. */
function stableJson(value: unknown): string | undefined {
  try {
    const normalized = normalizeJson(value);
    return normalized === undefined ? undefined : JSON.stringify(normalized);
  } catch {
    return undefined;
  }
}

/** Sorts object keys and rejects values that cannot be represented safely in JSON. */
function normalizeJson(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (Array.isArray(value)) {
    const items = value.map(normalizeJson);
    return items.some((item) => item === undefined) ? undefined : items;
  }
  if (typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      return undefined;
    }
    const normalized: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const rawEntry = (value as Record<string, unknown>)[key];
      if (rawEntry === undefined) {
        continue;
      }
      const entry = normalizeJson(rawEntry);
      if (entry === undefined) {
        return undefined;
      }
      normalized[key] = entry;
    }
    return normalized;
  }
  return undefined;
}
