import cssx from '@cssxio/unplugin/vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const buildTarget = process.env.CSSX_HYBRID_BUILD ?? 'client';
const isServerBuild = buildTarget.startsWith('server');
const chunkStyles = buildTarget === 'client';
const referenceMode = buildTarget.includes('reference-') ? buildTarget.split('reference-')[1] : 'auto';
const reusabilityBudget: number | 'auto' =
  referenceMode === 'composite' ? 0 : referenceMode === 'atomic' ? 100 : 'auto';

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
      cssExtraction: chunkStyles ? 'chunks' : 'bundle',
      reusabilityBudget,
      sourceMap: false,
      themeFile: resolve(import.meta.dirname, 'utility-theme.css'),
    }),
    react(),
  ],
  build: {
    outDir: `../dist/hybrid/${buildTarget}`,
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
