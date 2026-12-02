import { describe, expect, it } from 'vitest';

import {
  CSSX_VITE_CHUNK_MANIFEST_VERSION,
  collectCssxChunkPreloads,
  collectCssxChunkStylesheets,
  createCssxViteChunkManifest,
} from './vite-chunk-manifest';

describe('Vite CSSX chunk manifest', () => {
  it('maps project modules and stylesheet references to output chunks deterministically', () => {
    const manifest = createCssxViteChunkManifest(
      {
        lazy: {
          type: 'chunk',
          fileName: 'assets/lazy.js',
          modules: { '/project/src/Lazy.tsx': {}, '\0virtual:cssx-module-a.css': {}, '/outside/pkg.js': {} },
          imports: ['assets/shared.js'],
          dynamicImports: [],
          isDynamicEntry: true,
          viteMetadata: { importedCss: new Set(['assets/lazy.css']) },
        },
        shared: {
          type: 'chunk',
          fileName: 'assets/shared.js',
          modules: { '/project/src/Shared.tsx?direct': {} },
          imports: [],
          dynamicImports: [],
          viteMetadata: { importedCss: new Set(['assets/shared.css']) },
        },
        main: {
          type: 'chunk',
          fileName: 'assets/main.js',
          modules: { '/project/src/main.ts': {} },
          imports: ['assets/shared.js'],
          dynamicImports: ['assets/lazy.js'],
          isEntry: true,
          viteMetadata: { importedCss: new Set(['assets/main.css']) },
        },
        ignored: { type: 'asset', fileName: 'assets/logo.svg' },
        missingName: { type: 'chunk', modules: { '/project/src/missing.ts': {} } },
      },
      '/project',
    );

    expect(manifest).toEqual({
      formatVersion: CSSX_VITE_CHUNK_MANIFEST_VERSION,
      chunks: {
        'assets/lazy.js': {
          file: 'assets/lazy.js',
          css: ['assets/lazy.css'],
          imports: ['assets/shared.js'],
          dynamicImports: [],
          isDynamicEntry: true,
        },
        'assets/main.js': {
          file: 'assets/main.js',
          css: ['assets/main.css'],
          imports: ['assets/shared.js'],
          dynamicImports: ['assets/lazy.js'],
          isEntry: true,
        },
        'assets/shared.js': {
          file: 'assets/shared.js',
          css: ['assets/shared.css'],
          imports: [],
          dynamicImports: [],
        },
      },
      modules: {
        'src/Lazy.tsx': ['assets/lazy.js'],
        'src/Shared.tsx': ['assets/shared.js'],
        'src/main.ts': ['assets/main.js'],
      },
    });
  });

  it('handles missing Vite metadata and ignores modules outside the project root', () => {
    const manifest = createCssxViteChunkManifest(
      {
        relative: {
          type: 'chunk',
          fileName: 'assets/relative.js',
          modules: { 'src/relative.ts': {}, '/outside/package.js': {} },
        },
        empty: { type: 'chunk', fileName: 'assets/empty.js' },
      },
      '/project',
    );

    expect(manifest.chunks['assets/relative.js']).toEqual({
      file: 'assets/relative.js',
      css: [],
      imports: [],
      dynamicImports: [],
    });
    expect(manifest.modules).toEqual({ 'src/relative.ts': ['assets/relative.js'] });
  });

  it('collects ordered styles for SSR/SSG modules, follows static imports, and deduplicates shared assets', () => {
    const manifest = createCssxViteChunkManifest(
      {
        main: {
          type: 'chunk',
          fileName: 'main.js',
          modules: { '/project/main.ts': {} },
          imports: ['shared.js'],
          dynamicImports: ['lazy.js'],
          viteMetadata: { importedCss: new Set(['main.css', 'shared.css']) },
        },
        lazy: {
          type: 'chunk',
          fileName: 'lazy.js',
          modules: { '/project/lazy.ts': {} },
          imports: ['shared.js', 'missing.js'],
          dynamicImports: [],
          viteMetadata: { importedCss: new Set(['lazy.css', 'shared.css']) },
        },
        shared: {
          type: 'chunk',
          fileName: 'shared.js',
          modules: { '/project/shared.ts': {} },
          imports: [],
          dynamicImports: [],
          viteMetadata: { importedCss: new Set(['shared.css']) },
        },
      },
      '/project',
    );

    expect(collectCssxChunkStylesheets(manifest, ['main.ts', 'shared.ts'])).toEqual(['shared.css', 'main.css']);
    expect(collectCssxChunkStylesheets(manifest, ['lazy.ts'])).toEqual(['shared.css', 'lazy.css']);
    expect(collectCssxChunkStylesheets(manifest, ['unknown.ts'])).toEqual([]);
    expect(collectCssxChunkPreloads(manifest, ['main.ts', 'lazy.ts'])).toEqual(['shared.js', 'main.js', 'lazy.js']);
    expect(collectCssxChunkPreloads(manifest, ['unknown.ts'])).toEqual([]);
  });
});
