import type { CssxPluginOptions } from '../core/options';
import { moduleId, stableId } from '../core/options';
import { includePackageStyleModulesIfConfigured } from '../core/package-style-integration';
import { compileCssxStylesheet } from '../native/stylesheet';
import type { CssxSourceModule } from '../native/stylesheet-types';
import type { ModuleCssxData } from '../transforms/module-cssx-data';

/** Shared virtual stylesheet for global preflight and explicitly included package styles. */
const GLOBAL_STYLE_REQUEST = 'virtual:cssx-global.css';
/** Prefix for source-addressed virtual module stylesheets. */
const MODULE_STYLE_PREFIX = 'virtual:cssx-module-';

/** Mutable source-map fields accepted by the Rollup-compatible Vite load hook. */
interface ViteChunkSourceMap {
  readonly version: 3;
  readonly sources: string[];
  readonly names: string[];
  readonly mappings: string;
}

/** Inputs needed to serve virtual CSS modules attached to Vite's chunk graph. */
export interface ViteChunkStyleOptions {
  /** CSSX source records collected while Vite transforms the project. */
  readonly dataById: ReadonlyMap<string, ModuleCssxData>;
  /** CSSX build options shared with the Vite adapter. */
  readonly options: CssxPluginOptions;
  /** Project root used to resolve configured package style artifacts. */
  readonly projectRoot: () => string;
  /** Loads the active theme before a stylesheet is compiled. */
  readonly getTheme: () => Promise<string | undefined>;
}

/** Vite hooks and request helpers for per-module CSSX stylesheets. */
export interface ViteChunkStyleHooks {
  /** Resolves one registered virtual CSS import to Vite's internal module ID. */
  readonly resolveId: (id: string) => string | undefined;
  /** Compiles the registered source module as CSS for Vite's CSS chunker. */
  readonly load: (
    id: string,
  ) => Promise<string | { readonly code: string; readonly map?: ViteChunkSourceMap } | undefined>;
  /** Registers one source module and returns the specifier to add to its transformed code. */
  readonly requestFor: (sourceId: string) => string;
  /** Returns the shared global stylesheet specifier. */
  readonly globalRequest: string;
}

/** Creates virtual CSS modules that Vite can associate with static and dynamic JS chunks. */
export function createViteChunkStyleHooks(configuration: ViteChunkStyleOptions): ViteChunkStyleHooks {
  const sourceIdByRequest = new Map<string, string>();
  const sourceIdByVirtualId = new Map<string, string>();
  const globalVirtualId = `\0${GLOBAL_STYLE_REQUEST}`;

  /** Registers a source module and returns the import specifier used by Vite. */
  function requestFor(sourceId: string): string {
    const normalizedId = moduleId(sourceId);
    const request = `${MODULE_STYLE_PREFIX}${stableId(normalizedId)}.css`;
    const previousSourceId = sourceIdByRequest.get(request);
    if (previousSourceId !== undefined && previousSourceId !== normalizedId) {
      throw new Error(`CSSX Vite chunk stylesheet ID collision between "${previousSourceId}" and "${normalizedId}".`);
    }
    sourceIdByRequest.set(request, normalizedId);
    sourceIdByVirtualId.set(`\0${request}`, normalizedId);
    return request;
  }

  /** Resolves the shared global stylesheet and previously registered source styles. */
  function resolveId(id: string): string | undefined {
    if (id === GLOBAL_STYLE_REQUEST) {
      return globalVirtualId;
    }
    return sourceIdByRequest.has(id) ? `\0${id}` : undefined;
  }

  /** Compiles one virtual CSS module or leaves unrelated modules to other plugins. */
  async function load(
    id: string,
  ): Promise<string | { readonly code: string; readonly map?: ViteChunkSourceMap } | undefined> {
    const theme = await configuration.getTheme();
    const options = configuration.options;
    const sourceId = sourceIdByVirtualId.get(id);
    let data: readonly CssxSourceModule[];
    let preflight: boolean;
    if (id === globalVirtualId) {
      data = await includePackageStyleModulesIfConfigured(configuration.projectRoot(), options.packageStyles, []);
      preflight = options.preflight ?? true;
    } else if (sourceId !== undefined) {
      const moduleData = configuration.dataById.get(sourceId);
      if (!moduleData) {
        throw new Error(`CSSX Vite chunk stylesheet has no source data for "${sourceId}".`);
      }
      data = [moduleData];
      preflight = false;
    } else {
      return undefined;
    }

    const compiled = await compileCssxStylesheet(
      data,
      theme,
      options.layer,
      options.sourceMap,
      options.darkMode,
      preflight,
      configuration.projectRoot(),
    );
    if (compiled.map) {
      return {
        code: compiled.css,
        map: {
          version: compiled.map.version,
          sources: [...compiled.map.sources],
          names: [...compiled.map.names],
          mappings: compiled.map.mappings,
        },
      };
    }
    return compiled.css;
  }

  return { resolveId, load, requestFor, globalRequest: GLOBAL_STYLE_REQUEST };
}
