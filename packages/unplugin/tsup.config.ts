import { defineConfig } from 'tsup';

export default defineConfig({
  external: [
    'magic-string',
    'svelte/compiler',
    '@cssxio/unplugin/esbuild',
    '@cssxio/unplugin/internal/package-styles-runtime',
  ],
  shims: true,
});
