export * from './unplugin-factory-runtime.js';
export { default } from './unplugin-factory-runtime.js';
export {
  transformCssxModule,
  type IncomingSourceMap,
  type TransformResult,
} from '@cssxio/unplugin/internal/transform-runtime';
export { default as esbuild } from '@cssxio/unplugin/esbuild';
export { lookupCssxDebugFragment } from './core/debug-report-lookup';
export type { CssxPluginOptions } from './core/options';
export type {
  CssxDebugConflict,
  CssxDebugContributor,
  CssxDebugDeclaration,
  CssxDebugFragment,
  CssxDebugReport,
} from './core/create-debug-report';
