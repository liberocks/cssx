import { resolve } from 'node:path';

import { configureCompilationAsset } from '../core/configure-compilation-asset';
import { developmentPluginOptions, isDevelopmentMode, type CssxPluginOptions } from '../core/options';
import { RULES_METADATA_KEY } from '../transforms/module-cssx-data';
import { moduleId } from '../transforms/module-id';
import type { NativeCompiler } from './native';
import { nativeBuildState } from './native-build-state';
import { compileCssxStylesheet, cssWithSourceMapComment } from './stylesheet';

/** Inputs needed to connect one native compiler to the shared CSSX asset pipeline. */
export interface ConfigureNativeCompilerOptions {
  /** Webpack- or Rspack-compatible compiler instance. */
  readonly compiler: NativeCompiler;
  /** Options shared with this native adapter instance. */
  readonly options: CssxPluginOptions;
  /** Relative CSS output path template. */
  readonly cssFileName: string;
  /** Whether to generate a CSS source map. */
  readonly sourceMap: boolean;
  /** Loads the current theme before CSS is compiled. */
  readonly getTheme: () => Promise<string | undefined>;
}

/**
 * Connects a Webpack or Rspack compiler to the common stylesheet emitter.
 *
 * @param input Compiler, adapter settings, output path, and theme loader.
 * @param input.compiler Webpack- or Rspack-compatible compiler instance.
 * @param input.options Options shared with this native adapter instance.
 * @param input.cssFileName Relative CSS output path template.
 * @param input.sourceMap Whether to generate a CSS source map.
 * @param input.getTheme Loads the current theme before CSS is compiled.
 * @returns Nothing. Registers the native compilation asset hook.
 */
export function configureNativeCompiler({
  compiler,
  options,
  cssFileName,
  sourceMap,
  getTheme,
}: ConfigureNativeCompilerOptions): void {
  const sharedNativeState = nativeBuildState(compiler.context, options);
  const development = isDevelopmentMode(options, {
    watchMode: compiler.watchMode,
    bundlerMode: compiler.options?.mode,
  });
  const compilationOptions = development ? developmentPluginOptions(options) : options;
  const compilationSourceMap = compilationOptions.sourceMap ?? sourceMap;
  let coordinatorStartup: Promise<() => void> | undefined;
  let developmentStylesheetFile: string | undefined;
  if (development) {
    let compilationRuns = 0;
    let previousBundleSignature: string | undefined;
    compiler.hooks?.done?.tap('@cssxio/unplugin', (stats) => {
      const connection = sharedNativeState.developmentHmr;
      if (!connection || stats.hasErrors()) {
        return;
      }
      const signature = JSON.stringify(
        [...sharedNativeState.transformedDataById]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([id, data]) => [id, data.cssOnlySignature]),
      );
      const previous = previousBundleSignature;
      previousBundleSignature = signature;
      if (previous !== undefined && previous !== signature) {
        void import('@cssxio/unplugin/internal/development-runtime').then(({ reloadDevelopmentBrowsers }) => {
          reloadDevelopmentBrowsers(connection);
        });
      }
    });
    compiler.hooks?.watchRun?.tap('@cssxio/unplugin', (watchingCompiler) => {
      compilationRuns++;
      for (const fileName of watchingCompiler.removedFiles ?? []) {
        sharedNativeState.transformedDataById.delete(moduleId(fileName));
      }
      if (process.env.NODE_ENV === 'test' || coordinatorStartup) {
        return;
      }
      const styleSheetFile = resolve(compiler.context, '.cssx/native.css');
      developmentStylesheetFile = styleSheetFile;
      let developmentHmr: typeof sharedNativeState.developmentHmr;
      let notifyRevision = 0;
      let notifyPending: Promise<void> | undefined;
      coordinatorStartup = import('@cssxio/unplugin/internal/development-runtime').then((runtime) => {
        developmentHmr = runtime.startNextDevelopmentServer(compiler.context, styleSheetFile);
        sharedNativeState.developmentHmr = developmentHmr;
        return runtime.startDevelopmentCoordinator(
          compiler.context,
          styleSheetFile,
          compilationOptions,
          developmentHmr,
        );
      });
      sharedNativeState.notifyDevelopmentStylesheet = async () => {
        await coordinatorStartup?.catch(() => undefined);
        if (!developmentHmr || compilationRuns <= 1 || sharedNativeState.developmentHmr !== developmentHmr) {
          return;
        }
        notifyRevision++;
        if (!notifyPending) {
          notifyPending = new Promise<void>((resolveNotify) => setImmediate(resolveNotify))
            .then(async () => {
              let publishedRevision = -1;
              do {
                publishedRevision = notifyRevision;
                const { getCachedProjectScanSourceModules } = await import('../transforms/project-scan');
                const sourceData = getCachedProjectScanSourceModules(compiler.context, compilationOptions);
                const stylesheet = await compileCssxStylesheet(
                  sourceData ?? [...sharedNativeState.transformedDataById.values()],
                  await getTheme(),
                  compilationOptions.layer,
                  compilationSourceMap,
                  compilationOptions.darkMode,
                  compilationOptions.preflight,
                  compiler.context,
                  compilationOptions.mode === 'development',
                );
                const css = cssWithSourceMapComment(stylesheet, 'generated.css');
                if (
                  developmentHmr &&
                  sharedNativeState.developmentHmr === developmentHmr &&
                  sharedNativeState.developmentStylesheet !== css
                ) {
                  const runtime = await import('@cssxio/unplugin/internal/development-runtime');
                  await runtime.publishNextDevelopmentStylesheet(developmentHmr, css);
                  sharedNativeState.developmentStylesheet = css;
                }
              } while (publishedRevision !== notifyRevision);
            })
            .catch((error: unknown) => {
              console.warn(
                `CSSX: native development stylesheet update failed: ${error instanceof Error ? error.message : String(error)}`,
              );
            })
            .finally(() => {
              notifyPending = undefined;
            });
        }
        return notifyPending;
      };
      void coordinatorStartup.catch((error: unknown) => {
        console.warn(`CSSX: native development coordinator failed: ${String(error)}`);
      });
    });
  }
  if (development) {
    compiler.hooks?.watchClose?.tap('@cssxio/unplugin', () => {
      void coordinatorStartup?.then(
        async (stop) => {
          stop();
          const runtime = await import('@cssxio/unplugin/internal/development-runtime');
          runtime.stopNextDevelopmentServer(compiler.context, developmentStylesheetFile);
          sharedNativeState.developmentHmr = undefined;
          sharedNativeState.developmentStylesheet = undefined;
        },
        async () => {
          const runtime = await import('@cssxio/unplugin/internal/development-runtime');
          runtime.stopNextDevelopmentServer(compiler.context, developmentStylesheetFile);
          sharedNativeState.developmentHmr = undefined;
          sharedNativeState.developmentStylesheet = undefined;
        },
      );
      sharedNativeState.notifyDevelopmentStylesheet = undefined;
    });
  }
  configureCompilationAsset(
    compiler,
    cssFileName,
    getTheme,
    compilationOptions.layer,
    compilationSourceMap,
    RULES_METADATA_KEY,
    sharedNativeState.transformedDataById,
    compilationOptions.darkMode,
    compilationOptions.preflight,
    !development && (options.stableClassNames || options.naming === 'source' || options.coordination === 'manifest')
      ? () =>
          import('../transforms/project-scan').then(({ scanProjectCssxSourceModules }) =>
            scanProjectCssxSourceModules(compiler.context, options),
          )
      : undefined,
    compilationOptions,
  );
}
