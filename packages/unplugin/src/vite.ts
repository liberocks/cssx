export { default } from './adapters/vite';
export type { CssxPluginOptions } from './core/options';
export {
  CSSX_VITE_CHUNK_MANIFEST_VERSION,
  collectCssxChunkPreloads,
  collectCssxChunkStylesheets,
  type CssxViteChunkManifest,
  type CssxViteChunkRecord,
} from './adapters/vite-chunk-manifest';
