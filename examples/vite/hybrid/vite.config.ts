import cssx from '@cssxio/unplugin/vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const isServerBuild = process.env.CSSX_HYBRID_BUILD === 'server';

const theme = `
@theme reference {
  --color-brand: #67e8f9;
}
`;

export default defineConfig({
  base: 'http://127.0.0.1:4320/',
  configFile: false,
  root: import.meta.dirname,
  plugins: [
    cssx({
      cssFileName: 'assets/cssx.[hash].css',
      naming: 'hash',
      coordination: 'manifest',
      manifestPath: resolve(import.meta.dirname, '../dist/hybrid/classnames.json'),
      mode: 'production',
      sourceMap: false,
      theme,
    }),
    react(),
  ],
  build: {
    outDir: isServerBuild ? '../dist/hybrid/server' : '../dist/hybrid/client',
    emptyOutDir: true,
    manifest: !isServerBuild,
    ssrManifest: !isServerBuild,
    rollupOptions: isServerBuild
      ? undefined
      : {
          input: `${import.meta.dirname}/index.html`,
        },
  },
  ssr: {
    noExternal: ['@cssxio/cssx'],
  },
});
