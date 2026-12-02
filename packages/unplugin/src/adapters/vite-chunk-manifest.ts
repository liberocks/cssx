import { isAbsolute, relative, resolve, sep } from 'node:path';

import { moduleId } from '../core/options';

/** Version of the Vite chunk manifest emitted by CSSX. */
export const CSSX_VITE_CHUNK_MANIFEST_VERSION = 1;

/** CSS, imports, and source-module ownership recorded for one Vite JavaScript chunk. */
export interface CssxViteChunkRecord {
  /** Output JavaScript file name relative to Vite's build directory. */
  readonly file: string;
  /** Stylesheets Vite associates with this JavaScript chunk, in cascade order. */
  readonly css: readonly string[];
  /** Statically imported JavaScript chunk file names. */
  readonly imports: readonly string[];
  /** Dynamically imported JavaScript chunk file names. */
  readonly dynamicImports: readonly string[];
  /** Whether this JavaScript chunk is an HTML or configured build entry. */
  readonly isEntry?: boolean;
  /** Whether this JavaScript chunk is reached through a dynamic import. */
  readonly isDynamicEntry?: boolean;
}

/** Versioned source-module and stylesheet map produced by Vite chunk extraction. */
export interface CssxViteChunkManifest {
  /** Manifest format version. */
  readonly formatVersion: typeof CSSX_VITE_CHUNK_MANIFEST_VERSION;
  /** Vite JavaScript chunks indexed by output file name. */
  readonly chunks: Readonly<Record<string, CssxViteChunkRecord>>;
  /** Project-relative Vite module IDs mapped to their JavaScript chunks. */
  readonly modules: Readonly<Record<string, readonly string[]>>;
}

/** Minimal Vite-compatible JavaScript chunk metadata consumed by the manifest builder. */
export interface ViteChunkManifestOutput {
  /** Vite output item kind. */
  readonly type: string;
  /** JavaScript output filename. */
  readonly fileName?: string;
  /** JavaScript modules included in this output chunk. */
  readonly modules?: Readonly<Record<string, unknown>>;
  /** Static chunk dependencies. */
  readonly imports?: readonly string[];
  /** Dynamic chunk dependencies. */
  readonly dynamicImports?: readonly string[];
  /** Whether this output chunk is an entry. */
  readonly isEntry?: boolean;
  /** Whether this output chunk is a dynamic entry. */
  readonly isDynamicEntry?: boolean;
  /** Vite CSS asset metadata attached to the chunk. */
  readonly viteMetadata?: { readonly importedCss?: ReadonlySet<string> };
}

/** Builds the stable, source-addressable stylesheet map from Vite's completed output bundle. */
export function createCssxViteChunkManifest(
  bundle: Readonly<Record<string, ViteChunkManifestOutput>>,
  projectRoot: string,
): CssxViteChunkManifest {
  const chunks: Record<string, CssxViteChunkRecord> = Object.create(null) as Record<string, CssxViteChunkRecord>;
  const modules = new Map<string, Set<string>>();
  const outputs = Object.values(bundle)
    .filter((output) => output.type === 'chunk' && output.fileName)
    .sort((left, right) => compareCodePoints(left.fileName!, right.fileName!));

  for (const output of outputs) {
    const file = output.fileName!;
    chunks[file] = {
      file,
      css: [...(output.viteMetadata?.importedCss ?? [])],
      imports: [...(output.imports ?? [])],
      dynamicImports: [...(output.dynamicImports ?? [])],
      ...(output.isEntry ? { isEntry: true } : {}),
      ...(output.isDynamicEntry ? { isDynamicEntry: true } : {}),
    };
    for (const id of Object.keys(output.modules ?? {})) {
      const moduleKey = projectModuleKey(id, projectRoot);
      if (!moduleKey) {
        continue;
      }
      (modules.get(moduleKey) ?? addModuleChunk(modules, moduleKey)).add(file);
    }
  }

  const moduleChunks: Record<string, readonly string[]> = Object.create(null) as Record<string, readonly string[]>;
  for (const [moduleKey, files] of [...modules].sort(([left], [right]) => compareCodePoints(left, right))) {
    moduleChunks[moduleKey] = [...files].sort(compareCodePoints);
  }

  return { formatVersion: CSSX_VITE_CHUNK_MANIFEST_VERSION, chunks, modules: moduleChunks };
}

/** Resolves CSS for rendered SSR/SSG modules, traversing static imports dependency-first. */
export function collectCssxChunkStylesheets(
  manifest: CssxViteChunkManifest,
  sourceModuleIds: readonly string[],
): string[] {
  const stylesheets = new Set<string>();
  const visitedChunks = new Set<string>();

  /** Visits a chunk and its static dependencies once. */
  function visit(file: string): void {
    if (visitedChunks.has(file)) {
      return;
    }
    visitedChunks.add(file);
    const chunk = manifest.chunks[file];
    if (!chunk) {
      return;
    }
    for (const importedFile of chunk.imports) {
      visit(importedFile);
    }
    for (const stylesheet of chunk.css) {
      stylesheets.add(stylesheet);
    }
  }

  for (const sourceModuleId of sourceModuleIds) {
    for (const file of manifest.modules[sourceModuleId] ?? []) {
      visit(file);
    }
  }
  return [...stylesheets];
}

/** Resolves JS chunk preloads for rendered SSR/SSG modules and follows static imports only. */
export function collectCssxChunkPreloads(
  manifest: CssxViteChunkManifest,
  sourceModuleIds: readonly string[],
): string[] {
  const chunks = new Set<string>();
  const visitedChunks = new Set<string>();

  /** Visits a chunk and its static dependencies once. */
  function visit(file: string): void {
    if (visitedChunks.has(file)) {
      return;
    }
    visitedChunks.add(file);
    const chunk = manifest.chunks[file];
    if (!chunk) {
      return;
    }
    for (const importedFile of chunk.imports) {
      visit(importedFile);
    }
    chunks.add(chunk.file);
  }

  for (const sourceModuleId of sourceModuleIds) {
    for (const file of manifest.modules[sourceModuleId] ?? []) {
      visit(file);
    }
  }
  return [...chunks];
}

/** Converts a Vite module ID to the project-relative key shared with its SSR manifest. */
function projectModuleKey(id: string, projectRoot: string): string | undefined {
  const normalizedId = moduleId(id);
  if (!normalizedId || normalizedId.startsWith('\0') || normalizedId.startsWith('virtual:')) {
    return undefined;
  }
  const absoluteId = isAbsolute(normalizedId) ? resolve(normalizedId) : resolve(projectRoot, normalizedId);
  const relativeId = relative(resolve(projectRoot), absoluteId);
  if (relativeId === '..' || relativeId.startsWith(`..${sep}`) || resolve(projectRoot, relativeId) !== absoluteId) {
    return undefined;
  }
  return relativeId.split(sep).join('/');
}

/** Creates and returns a module-chunk set without relying on Map mutation defaults. */
function addModuleChunk(modules: Map<string, Set<string>>, moduleKey: string): Set<string> {
  const files = new Set<string>();
  modules.set(moduleKey, files);
  return files;
}

/** Compares strings by Unicode code point to keep manifest ordering locale-independent. */
function compareCodePoints(left: string, right: string): number {
  return Number(left > right) - Number(left < right);
}
