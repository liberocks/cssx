import { createUnplugin } from 'unplugin';
import type { UnpluginFactory } from 'unplugin';

import type { ViteServerLike } from '../adapters/configure-vite-development-server';
import type { UniversalEsbuildHooks } from '../adapters/create-universal-esbuild-hooks';
import { createViteHotUpdateHandler } from '../adapters/create-vite-hot-update-handler';
import type { NextDevelopmentHmrConnection } from '../adapters/next-development-server';
import { configureNativeCompiler } from '../native/configure-native-compiler';
import type { NativeCompiler } from '../native/native';
import { createClassNameAllocator } from '../transforms/class-name-allocator';
import { hasCssxStyleData, type ModuleCssxData } from '../transforms/module-cssx-data';
import { createGenerateBundleHandler } from './create-generate-bundle-handler';
import {
  assertPluginOptions,
  developmentPluginOptions,
  effectiveClassNameOptions,
  isDevelopmentMode,
  loadTheme,
  moduleId,
  productionClassNameOptions,
  type CssxPluginOptions,
} from './options';

export {
  compileCssxStylesheet,
  type CssxCandidateOrigin,
  type CssxSourceModule,
  type CssxSourceMap,
  type CssxStylesheet,
} from '../native/stylesheet';
export { CSSX_PACKAGE_STYLE_FORMAT_VERSION, type CssxPackageStyleManifest } from '../transforms/package-style-contract';
export type { CssxPluginOptions } from './options';

/** Matches supported source extensions before an optional query without scanning query text. */
const SCRIPT_ID = /\.(?:[cm]?[jt]sx?|astro|vue|svelte|mdx?)(?=\?|$)/;

/**
 * Creates the CSSX adapter hooks consumed by Unplugin for one build tool.
 *
 * @param options CSSX adapter options.
 * @param meta Unplugin metadata that identifies the active build tool.
 * @returns The hooks and lifecycle handlers for that build tool.
 */
export const unpluginFactory: UnpluginFactory<CssxPluginOptions | undefined> = (options = {}, meta) => {
  assertPluginOptions(options);
  if (options.classNameAllocator && options.className) {
    throw new Error('CSSX classNameAllocator owns naming. Omit className when supplying a custom allocator.');
  }
  /** Relative CSS output path template used by this adapter instance. */
  const cssFileName = options.cssFileName ?? 'cssx.css';
  /** Whether the generated stylesheet includes a CSS source map. */
  const sourceMap = options.sourceMap ?? true;
  /** Transformed module data retained for Rollup-compatible output generation. */
  const rollupDataById = new Map<string, ModuleCssxData>();
  /** Serial namespace shared by every module transformed by this adapter instance. */
  const classNameAllocator =
    options.classNameAllocator ?? createClassNameAllocator(productionClassNameOptions(options));
  /** Deterministic utility selectors shared by development transforms. */
  const developmentClassNameAllocator =
    options.classNameAllocator ??
    createClassNameAllocator(effectiveClassNameOptions(developmentPluginOptions(options)));
  /** Transformed module data retained for the universal esbuild adapter. */
  const esbuildDataById = new Map<string, ModuleCssxData>();
  /** Active Vite development transport, source watcher, and prepared updates. */
  let viteDevelopmentRuntime:
    | {
        delete: (id: string) => void;
        isActive: () => boolean;
        isPrepared: (id: string, source: string) => boolean;
        notifyStyles: () => Promise<void>;
        onTransformed: (id: string, source: string) => void;
        updateCssOnlySource: (id: string, source?: string) => Promise<boolean>;
      }
    | undefined;
  /** Transform hook signature, imported as a type to keep its implementation lazy. */
  type TransformHandler = ReturnType<typeof import('./create-transform-handler').createTransformHandler>;
  /** Result shape returned by the lazy transform implementation. */
  type TransformHandlerOutput = Awaited<ReturnType<TransformHandler>>;
  /** Lazy transform implementation kept out of the public adapter entry chunk. */
  let transformHandlerStartup: Promise<TransformHandler> | undefined;
  /** Lazy Rollup watch runtime, loaded only for development watch builds. */
  let previousRollupSignature: string | undefined;
  let rollupRuntimeStartup:
    | Promise<{
        buildStart: () => void;
        buildEnd: () => void;
        closeWatcher: () => Promise<void>;
        getConnection: () => NextDevelopmentHmrConnection | undefined;
        delete: (id: string) => Promise<void>;
        onTransformed: (id: string) => void;
        updateCssOnlySource: (id: string) => Promise<void>;
        takePrepared: (
          id: string,
          source: string,
        ) => {
          readonly handled: boolean;
          readonly result?: TransformHandlerOutput;
        };
        notifyStyles: () => Promise<void>;
      }>
    | undefined;
  /** Root used to resolve Vite's configured theme path. */
  let themeRoot = process.cwd();
  /** Vite distinguishes its watch server from a production build during config resolution. */
  let viteCommand: 'build' | 'serve' | undefined;
  /** Vite server builds use the client manifest for CSS and should not import virtual CSS modules. */
  let viteSsrBuild = false;
  /** Vite chunk CSS hooks load only when chunk extraction is selected. */
  let viteChunkStylesStartup: Promise<import('../adapters/vite-chunk-styles').ViteChunkStyleHooks> | undefined;
  const getViteChunkStyles = () => {
    viteChunkStylesStartup ??= import('../adapters/vite-chunk-styles').then(({ createViteChunkStyleHooks }) =>
      createViteChunkStyleHooks({
        dataById: rollupDataById,
        options,
        projectRoot: () => themeRoot,
        getTheme,
      }),
    );
    return viteChunkStylesStartup;
  };
  /**
   * Loads the current inline or file-based theme before CSS is compiled.
   *
   * @returns A promise for the configured theme source, or undefined.
   */
  const getTheme = (): Promise<string | undefined> => loadTheme(options, themeRoot);
  let esbuildHooks: UniversalEsbuildHooks | undefined;
  let esbuildHooksStartup: Promise<UniversalEsbuildHooks> | undefined;
  const getEsbuildHooks = () => {
    esbuildHooksStartup ??= import('../adapters/create-universal-esbuild-hooks').then(
      ({ createUniversalEsbuildHooks }) => {
        esbuildHooks = createUniversalEsbuildHooks({
          options,
          cssFileName,
          sourceMap,
          dataById: esbuildDataById,
          getTheme,
        });
        return esbuildHooks;
      },
    );
    return esbuildHooksStartup;
  };
  const generateBundle = createGenerateBundleHandler({
    framework: meta.framework,
    options,
    cssFileName,
    sourceMap,
    rollupDataById,
    getTheme,
    getProjectRoot: () => themeRoot,
  });
  const viteGenerateBundle =
    options.cssExtraction === 'chunks'
      ? {
          order: 'post' as const,
          async handler(
            this: { emitFile: (asset: { type: 'asset'; fileName: string; source: string }) => unknown },
            _outputOptions: unknown,
            bundle: Readonly<Record<string, unknown>>,
          ) {
            const { createCssxViteChunkManifest } = await import('../adapters/vite-chunk-manifest');
            const fileName = 'cssx-chunks.json';
            if (Object.hasOwn(bundle, fileName)) {
              throw new Error(`CSSX Vite chunk manifest asset collision at "${fileName}".`);
            }
            const manifest = createCssxViteChunkManifest(
              bundle as Parameters<typeof createCssxViteChunkManifest>[0],
              themeRoot,
            );
            this.emitFile({
              type: 'asset',
              fileName,
              source: `${JSON.stringify(manifest, null, 2)}\n`,
            });
          },
        }
      : generateBundle;
  const notifyViteStyles = () => viteDevelopmentRuntime?.notifyStyles() ?? Promise.resolve();
  const notifyRollupStyles = () => rollupRuntimeStartup?.then((runtime) => runtime.notifyStyles()) ?? Promise.resolve();
  const getTransformHandler = () => {
    transformHandlerStartup ??= import('@cssxio/unplugin/internal/transform-runtime').then(
      ({ createTransformHandler }) =>
        createTransformHandler({
          framework: meta.framework,
          options,
          classNameAllocator,
          developmentClassNameAllocator,
          isViteDevServerActive: () => viteDevelopmentRuntime?.isActive() ?? false,
          rollupDataById,
          esbuildDataById,
          cssFileName,
          getEsbuildWorkingDirectory: () => esbuildHooks?.getWorkingDirectory() ?? process.cwd(),
          getPolicyRoot: () => themeRoot,
          notifyViteStyles,
          notifyDevelopmentStyles: notifyRollupStyles,
          getDevelopmentHmrConnection:
            meta.framework === 'esbuild'
              ? async () => (await getEsbuildHooks()).getDevelopmentHmrConnection()
              : () => rollupRuntimeStartup?.then((runtime) => runtime.getConnection()),
        }),
    );
    return transformHandlerStartup;
  };
  if (options.cssExtraction === 'chunks' && meta.framework !== 'vite') {
    throw new Error('CSSX cssExtraction: "chunks" is currently supported by the Vite adapter only.');
  }
  return {
    name: '@cssxio/unplugin',
    enforce: 'pre',
    transform: {
      filter: { id: SCRIPT_ID },
      handler: async function (code, id) {
        const transform = await getTransformHandler();
        const watchMode = (this as typeof this & { readonly meta?: { readonly watchMode?: boolean } }).meta?.watchMode;
        if (meta.framework === 'rollup' && watchMode && rollupRuntimeStartup) {
          const runtime = await rollupRuntimeStartup;
          const prepared = runtime.takePrepared(id, code);
          if (prepared.handled) {
            runtime.onTransformed(id);
            return prepared.result;
          }
        }
        const prepared = viteDevelopmentRuntime?.isPrepared(id, code) ?? false;
        const result = await transform.call({ ...this, skipViteStylesheetPush: prepared }, code, id);
        if (meta.framework === 'vite') {
          viteDevelopmentRuntime?.onTransformed(id, code);
        } else if (meta.framework === 'rollup' && watchMode && rollupRuntimeStartup) {
          const runtime = await rollupRuntimeStartup;
          runtime.onTransformed(id);
        }
        if (
          meta.framework === 'vite' &&
          options.cssExtraction === 'chunks' &&
          viteCommand === 'build' &&
          !viteSsrBuild &&
          result &&
          typeof result === 'object'
        ) {
          const data = rollupDataById.get(moduleId(id));
          if (data && hasCssxStyleData(data)) {
            const styles = await getViteChunkStyles();
            const cssImports = [styles.globalRequest, styles.requestFor(data.id)]
              .map((specifier) => `import ${JSON.stringify(specifier)};`)
              .join('\n');
            if (id.split('?', 1)[0]!.endsWith('.svelte')) {
              const { injectSvelteStyleImports } = await import('../adapters/transform-svelte-sfc');
              return { ...result, code: await injectSvelteStyleImports(result.code, cssImports.split('\n')) };
            }
            return { ...result, code: `${cssImports}\n${result.code}` };
          }
        }
        return result;
      },
    },
    async watchChange(id, change) {
      const normalizedId = moduleId(id);
      if (change.event === 'delete') {
        rollupDataById.delete(normalizedId);
        viteDevelopmentRuntime?.delete(normalizedId);
        await rollupRuntimeStartup?.then((runtime) => runtime.delete(normalizedId));
        if (meta.framework === 'vite') {
          await notifyViteStyles();
        } else {
          await notifyRollupStyles();
        }
        return;
      }
      if (meta.framework === 'rollup' && rollupRuntimeStartup && change.event === 'update' && SCRIPT_ID.test(id)) {
        await rollupRuntimeStartup.then((runtime) => runtime.updateCssOnlySource(id));
        return;
      }
      if (
        meta.framework !== 'vite' ||
        !viteDevelopmentRuntime?.isActive() ||
        change.event !== 'update' ||
        !SCRIPT_ID.test(id)
      ) {
        return;
      }
      await viteDevelopmentRuntime.updateCssOnlySource(id);
    },
    rollup: {
      generateBundle,
      buildStart() {
        const watchMode = this.meta.watchMode;
        if (isDevelopmentMode(options, { watchMode }) && watchMode && !rollupRuntimeStartup) {
          const developmentOptions = developmentPluginOptions(options);
          rollupRuntimeStartup = import('@cssxio/unplugin/internal/development-runtime').then((runtime) => {
            return runtime.createRollupDevelopmentRuntime({
              cssFileName,
              root: process.cwd(),
              dataById: rollupDataById,
              getTheme,
              options: developmentOptions,
              sourceMap: developmentOptions.sourceMap,
              transformSource: (source: string, id: string): Promise<TransformHandlerOutput> =>
                getTransformHandler().then((transform) =>
                  transform.call({ meta: { watchMode: true }, skipRollupStylesheetPush: true }, source, id),
                ),
            });
          });
        }
        if (watchMode && rollupRuntimeStartup) {
          void rollupRuntimeStartup
            .then((runtime) => runtime.buildStart())
            .catch((error: unknown) => {
              console.warn(`CSSX: Rollup development coordinator failed: ${String(error)}`);
            });
        }
      },
      async buildEnd() {
        await rollupRuntimeStartup?.then((runtime) => runtime.buildEnd());
      },
      async writeBundle() {
        const runtime = await rollupRuntimeStartup;
        const connection = runtime?.getConnection();
        if (!connection) {
          return;
        }
        const signature = JSON.stringify(
          [...rollupDataById]
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([id, data]) => [id, data.cssOnlySignature]),
        );
        const previous = previousRollupSignature;
        previousRollupSignature = signature;
        if (previous !== undefined && previous !== signature) {
          const { reloadDevelopmentBrowsers } = await import('@cssxio/unplugin/internal/development-runtime');
          reloadDevelopmentBrowsers(connection);
        }
      },
      async closeWatcher() {
        await rollupRuntimeStartup?.then(
          (runtime) => runtime.closeWatcher(),
          () => undefined,
        );
        rollupRuntimeStartup = undefined;
        previousRollupSignature = undefined;
      },
    },
    vite: {
      generateBundle: viteGenerateBundle,
      ...(options.cssExtraction === 'chunks'
        ? {
            resolveId: async (id: string) => (await getViteChunkStyles()).resolveId(id),
            load: async (id: string) => (await getViteChunkStyles()).load(id),
          }
        : {}),
      configResolved(config: { readonly command: 'build' | 'serve'; readonly root?: string }) {
        viteCommand = config.command;
        themeRoot = config.root ?? themeRoot;
        const build = (
          config as typeof config & {
            readonly build?: { readonly cssCodeSplit?: boolean; readonly ssr?: boolean | string };
          }
        ).build;
        viteSsrBuild = build?.ssr === true || typeof build?.ssr === 'string';
        if (
          config.command === 'build' &&
          !viteSsrBuild &&
          options.cssExtraction === 'chunks' &&
          build?.cssCodeSplit === false
        ) {
          throw new Error('CSSX cssExtraction: "chunks" requires Vite build.cssCodeSplit to be enabled.');
        }
      },
      async configureServer(server: ViteServerLike) {
        if (viteCommand === 'build' || options.mode === 'production' || process.env.NODE_ENV === 'production') {
          return;
        }
        const developmentOptions = developmentPluginOptions(options);
        const { createViteDevelopmentRuntime } = await import('@cssxio/unplugin/internal/development-runtime');
        themeRoot = server.config.root ?? process.cwd();
        viteDevelopmentRuntime = createViteDevelopmentRuntime(
          server,
          {
            cssFileName,
            root: themeRoot,
            sourceMap: developmentOptions.sourceMap,
            options: developmentOptions,
            rollupDataById,
            getTheme,
          },
          rollupDataById,
          (source, id) =>
            getTransformHandler().then((transform) =>
              transform.call({ meta: { watchMode: true }, skipViteStylesheetPush: true }, source, id),
            ),
        );
      },
      transformIndexHtml: {
        order: 'pre',
        async handler(_html, context) {
          if (
            !context.server ||
            viteCommand === 'build' ||
            options.mode === 'production' ||
            process.env.NODE_ENV === 'production'
          ) {
            return;
          }
          const { viteDevelopmentStylesheetHmr } = await import('@cssxio/unplugin/internal/development-runtime');
          return [
            {
              tag: 'script',
              attrs: { type: 'module', 'data-cssx-vite-hmr': true },
              children: viteDevelopmentStylesheetHmr(cssFileName),
              injectTo: 'body',
            },
          ];
        },
      },
      hotUpdate: {
        order: 'pre',
        handler: createViteHotUpdateHandler(
          rollupDataById,
          undefined,
          (id, source) => viteDevelopmentRuntime?.updateCssOnlySource(id, source) ?? Promise.resolve(false),
        ),
      },
    },
    ...(meta.framework === 'webpack'
      ? {
          webpack(compiler) {
            configureNativeCompiler({
              compiler: compiler as unknown as NativeCompiler,
              options,
              cssFileName,
              sourceMap,
              getTheme,
            });
          },
        }
      : {}),
    ...(meta.framework === 'rspack'
      ? {
          rspack(compiler) {
            configureNativeCompiler({
              compiler: compiler as unknown as NativeCompiler,
              options,
              cssFileName,
              sourceMap,
              getTheme,
            });
          },
        }
      : {}),
    ...(meta.framework === 'esbuild'
      ? {
          esbuild: {
            config(buildOptions) {
              buildOptions.metafile = true;
            },
            setup(build) {
              return getEsbuildHooks().then((hooks) => hooks.setup(build));
            },
          },
        }
      : {}),
  };
};

/** Universal adapter instance that exposes factories for every supported build tool. */
export const unplugin = /* #__PURE__ */ createUnplugin(unpluginFactory);

/**
 * Callable factory that creates the CSSX adapter for Vite.
 *
 * @param options CSSX adapter options.
 * @returns The Vite plugin.
 */
export const vite = unplugin.vite;
/**
 * Callable factory that creates the CSSX adapter for Rollup.
 *
 * @param options CSSX adapter options.
 * @returns The Rollup plugin.
 */
export const rollup = unplugin.rollup;
/**
 * Callable factory that creates the CSSX adapter for webpack.
 *
 * @param options CSSX adapter options.
 * @returns The webpack plugin.
 */
export const webpack = unplugin.webpack;
/**
 * Callable factory that creates the CSSX adapter for Rspack.
 *
 * @param options CSSX adapter options.
 * @returns The Rspack plugin.
 */
export const rspack = unplugin.rspack;
export default unplugin;
