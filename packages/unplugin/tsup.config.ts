import { defineConfig } from 'tsup';

export default defineConfig({
  external: ['magic-string', '@cssxio/unplugin/esbuild', '@cssxio/unplugin/internal/package-styles-runtime'],
  shims: true,
});
