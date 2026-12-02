import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

import cssx from './vite';
import { collectCssxChunkStylesheets, type CssxViteChunkManifest } from './vite-chunk-manifest';

interface ViteManifestChunk {
  readonly file: string;
  readonly src?: string;
  readonly css?: readonly string[];
  readonly imports?: readonly string[];
  readonly dynamicImports?: readonly string[];
  readonly isEntry?: boolean;
  readonly isDynamicEntry?: boolean;
}

describe('Vite CSSX chunk extraction', () => {
  it('attaches source and lazy CSS to their own Vite manifest chunks', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-vite-chunk-styles-'));
    try {
      await mkdir(join(root, 'src'));
      await writeFile(
        join(root, 'index.html'),
        '<!doctype html><html><body><main id="app"></main><script type="module" src="/src/main.ts"></script></body></html>',
      );
      await writeFile(
        join(root, 'src/main.ts'),
        [
          "import { sx } from '@cssxio/cssx';",
          "document.querySelector('#app')!.className = sx('p-4 text-blue-500');",
          "void import('./lazy');",
        ].join('\n'),
      );
      await writeFile(
        join(root, 'src/lazy.ts'),
        ["import { sx } from '@cssxio/cssx';", "export const lazyClass = sx('bg-fuchsia-500 text-white');"].join('\n'),
      );

      await build({
        configFile: false,
        root,
        plugins: [cssx({ mode: 'production', cssExtraction: 'chunks', sourceMap: false, preflight: false })],
        build: {
          outDir: 'dist',
          emptyOutDir: true,
          manifest: true,
          cssCodeSplit: true,
          rollupOptions: { input: join(root, 'index.html'), external: ['@cssxio/cssx'] },
        },
      });

      const outputDirectory = join(root, 'dist');
      const cssxManifest = JSON.parse(
        await readFile(join(outputDirectory, 'cssx-chunks.json'), 'utf8'),
      ) as CssxViteChunkManifest;
      const manifest = JSON.parse(await readFile(join(outputDirectory, '.vite/manifest.json'), 'utf8')) as Record<
        string,
        ViteManifestChunk
      >;
      const entry = manifest['index.html'];
      const lazy = Object.entries(manifest).find(
        ([key, chunk]) => (key === 'src/lazy.ts' || chunk.src?.endsWith('/src/lazy.ts')) && chunk.isDynamicEntry,
      )?.[1];
      expect(entry?.css?.length).toBeGreaterThan(0);
      expect(lazy?.css?.length).toBeGreaterThan(0);
      expect(entry?.dynamicImports).toContain('src/lazy.ts');
      expect(cssxManifest.formatVersion).toBe(1);
      const entryCssxStyles = collectCssxChunkStylesheets(cssxManifest, ['src/main.ts']);
      const lazyCssxStyles = collectCssxChunkStylesheets(cssxManifest, ['src/lazy.ts']);

      const entryCssFiles = new Set(entry?.css ?? []);
      expect((lazy?.css ?? []).some((file) => entryCssFiles.has(file))).toBe(false);
      expect(entryCssxStyles.length).toBeGreaterThan(0);
      expect(lazyCssxStyles.length).toBeGreaterThan(0);
      expect(lazyCssxStyles.some((file) => !entryCssxStyles.includes(file))).toBe(true);
      const entryCss = await Promise.all(
        [...entryCssFiles].map((file) => readFile(join(outputDirectory, file), 'utf8')),
      );
      const lazyCss = await Promise.all((lazy?.css ?? []).map((file) => readFile(join(outputDirectory, file), 'utf8')));
      expect(entryCss.join('\n')).toContain('padding:1rem');
      expect(entryCss.join('\n')).not.toContain('background-color:oklch(');
      expect(lazyCss.join('\n')).toContain('background-color:oklch(');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
