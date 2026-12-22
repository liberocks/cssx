import type { DarkMode } from '@cssxio/compiler';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import type { NativeCompiler } from '../native/native-types';
import { compileCssxStylesheet, cssSourceMap, cssWithSourceMapComment } from '../native/stylesheet';
import type { CssxSourceModule } from '../native/stylesheet-types';
import { mergeCssxSourceModules } from '../transforms/merge-cssx-source-modules';
import { sourceDataFromModule } from '../transforms/source-data-from-module';
import { resolveCssFileName } from './options';
import type { CssxPluginOptions } from './options';
import { includePackageStyleModulesIfConfigured } from './package-style-integration';

/**
 * Emits the final stylesheet and source map through a native compiler lifecycle.
 *
 * @param compiler Native compiler that owns the compilation lifecycle.
 * @param cssFileName Relative CSS output path template.
 * @param getTheme Function that loads the current theme before CSS compilation.
 * @param layer Optional CSS layer that wraps generated CSS.
 * @param sourceMap Whether to generate a CSS source map.
 * @param metadataKey Key used to read transformed module data.
 * @param transformedDataById Transformed source data retained outside native loader metadata.
 * @param darkMode Controls how the `dark` variant is activated.
 * @param preflight Whether to add the browser baseline before utility rules.
 * @param projectSourceData Optional complete project scan used to recover cross-process records.
 * @returns Nothing after registering the compilation asset handler.
 */
export function configureCompilationAsset(
  compiler: NativeCompiler,
  cssFileName: string,
  getTheme: () => Promise<string | undefined>,
  layer: string | undefined,
  sourceMap: boolean,
  metadataKey: string,
  transformedDataById?: ReadonlyMap<string, CssxSourceModule>,
  darkMode?: DarkMode,
  preflight = true,
  projectSourceData?: (() => Promise<readonly CssxSourceModule[]>) | undefined,
  pluginOptions?: CssxPluginOptions,
  onDevelopmentStylesheet?: (css: string) => Promise<void> | void,
): void {
  // Next writes server compiler assets beneath `.next/server`, where browsers
  // cannot load them. Its client compiler emits the public stylesheet, using
  // the shared transformed records to include server component rules.
  const compilerName = compiler.name ?? compiler.options?.name;
  if (compilerName === 'server' || compilerName === 'edge-server') {
    return;
  }
  compiler.hooks.thisCompilation.tap('@cssxio/unplugin', (compilation) => {
    compilation.hooks.processAssets.tapPromise(
      {
        name: '@cssxio/unplugin',
        stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONS,
      },
      async () => {
        const root = compiler.context ?? process.cwd();
        const collectedData = projectSourceData
          ? await projectSourceData()
          : mergeCssxSourceModules(
              [...compilation.modules]
                .map((module) => sourceDataFromModule(module, metadataKey))
                .filter((data): data is CssxSourceModule => data !== undefined),
              transformedDataById?.values() ?? [],
            );
        const sourceData = await includePackageStyleModulesIfConfigured(
          root,
          pluginOptions?.packageStyles,
          collectedData,
        );
        const resolvedTheme = await getTheme();
        const compiled = await compileCssxStylesheet(
          sourceData,
          resolvedTheme,
          layer,
          sourceMap,
          darkMode,
          preflight,
          root,
          pluginOptions?.mode === 'development',
        );
        if (pluginOptions?.debug) {
          const debugReportModule = '@cssxio/unplugin/internal/debug-report';
          const { createCssxDebugReport } = (await import(debugReportModule)) as typeof import('./create-debug-report');
          const report = createCssxDebugReport(
            sourceData,
            compiled.css,
            { ...pluginOptions, theme: resolvedTheme },
            root,
          );
          if (pluginOptions.debug === true) {
            console.info(
              `CSSX: ${report.naming.mode} naming; ${report.classes.filter((item) => item.selectorFound).length}/${report.classes.length} generated classes have selectors; compiler mappings ${report.serverClientMappings.status}${report.serverClientMappings.conflicts.length ? ` (${report.serverClientMappings.conflicts.length} utility conflicts)` : ''}.`,
            );
          } else {
            const reportPath = resolve(root, pluginOptions.debug.reportFile);
            await mkdir(dirname(reportPath), { recursive: true });
            await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
          }
        }
        if (!compiled.css) {
          await onDevelopmentStylesheet?.(cssWithSourceMapComment(compiled, cssFileName));
          return;
        }
        const finalCssFileName = resolveCssFileName(cssFileName, compiled.css);
        const completeCss = cssWithSourceMapComment(compiled, finalCssFileName);
        if (compilation.getAsset?.(finalCssFileName)) {
          throw new Error(`CSSX CSS asset collision at "${finalCssFileName}".`);
        }
        await onDevelopmentStylesheet?.(completeCss);
        compilation.emitAsset(finalCssFileName, new compiler.webpack.sources.RawSource(completeCss));
        if (compiled.map) {
          const mapFileName = `${finalCssFileName}.map`;
          if (compilation.getAsset?.(mapFileName)) {
            throw new Error(`CSSX CSS map asset collision at "${mapFileName}".`);
          }
          compilation.emitAsset(
            mapFileName,
            new compiler.webpack.sources.RawSource(cssSourceMap(compiled.map, finalCssFileName)),
          );
        }
      },
    );
  });
}
