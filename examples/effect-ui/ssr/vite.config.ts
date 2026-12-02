import cssx from '@cssxio/unplugin/vite';
import { plugin as effectSsr } from '@effect/ui/html/HtmlServerVite';
import { markdown } from '@effect/ui/html/MarkdownVite';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const root = import.meta.dirname;
const output = resolve(root, '../dist/effect-ssr');
const staticOrigin = 'http://127.0.0.1:4322';
const serverOrigin = 'http://127.0.0.1:4321';

export default defineConfig({
  root,
  base: `${staticOrigin}/`,
  plugins: [
    cssx({
      cssFileName: 'cssx.css',
      theme: '@theme reference { --color-brand: #2c4f7c; }',
    }),
    markdown(),
    effectSsr({
      entry: '/entry.server.ts',
      origin: serverOrigin,
      serverOutDir: resolve(output, 'server'),
    }),
  ],
  build: {
    outDir: resolve(output, 'client'),
    emptyOutDir: true,
  },
});
