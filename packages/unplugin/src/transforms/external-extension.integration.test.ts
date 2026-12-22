import { createClassNameAllocator, snapshotClassNameAllocator } from '@cssxio/compiler';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

import { scrollbarExtension } from '../../../../tests/fixtures/external-cssx-extension/index.mjs';
import { loadTheme } from '../core/load-theme';
import { compileCssxStylesheet } from '../native/stylesheet';
import type { CssxSourceModule } from '../native/stylesheet-types';
import { withClassNameManifest } from '../native/with-class-name-manifest';
import { createProjectScanCacheContext } from './project-scan-cache';
import { transformCssxModule } from './transform-cssx-module';

it('consumes a public external extension package in deterministic transforms, CSS, and cache metadata', async () => {
  const roots = await Promise.all([
    mkdtemp(join(tmpdir(), 'cssx-extension-build-a-')),
    mkdtemp(join(tmpdir(), 'cssx-extension-build-b-')),
  ]);
  try {
    const build = async (root: string) => {
      const manifestPath = join(root, '.cssx', 'class-names.json');
      const output = await withClassNameManifest(manifestPath, { variant: 'random' }, async (allocator) => {
        const options = {
          mode: 'production' as const,
          extensions: [scrollbarExtension],
          classNameAllocator: allocator,
          sourceMap: false,
        } as const;
        const transformed = await transformCssxModule(
          "import { sx } from '@cssxio/cssx'; export const className = sx('scrollbar-open:scrollbar-hidden');",
          join(root, 'src', 'widget.tsx'),
          options,
          undefined,
          { compileCss: false },
        );
        if (!transformed) {
          throw new Error('Expected the external extension source to be transformed.');
        }
        const theme = await loadTheme({ extensions: [scrollbarExtension] }, root);
        const module: CssxSourceModule = {
          id: 'src/widget.tsx',
          candidates: transformed.candidates,
          composites: transformed.composites,
          atomicClasses: transformed.atomicClasses,
        };
        const stylesheet = await compileCssxStylesheet([module], theme, undefined, false, undefined, false);
        const cache = await createProjectScanCacheContext(
          root,
          { ...options, mode: 'development' },
          snapshotClassNameAllocator(allocator).compilerAbi,
          false,
        );
        return {
          candidates: transformed.candidates,
          composites: transformed.composites,
          atomicClasses: transformed.atomicClasses,
          css: stylesheet.css,
          cacheFingerprint: cache?.fingerprint,
        };
      });
      return { ...output, classManifest: JSON.parse(await readFile(manifestPath, 'utf8')) };
    };

    const first = await build(roots[0]!);
    const second = await build(roots[1]!);
    const { cacheFingerprint: firstFingerprint, ...firstOutput } = first;
    const { cacheFingerprint: secondFingerprint, ...secondOutput } = second;
    expect(secondOutput).toEqual(firstOutput);
    expect(first.candidates['scrollbar-open:scrollbar-hidden']).toBeDefined();
    expect(first.classManifest.version).toBe(2);
    expect(first.classManifest.assignments.length).toBeGreaterThan(0);
    expect(first.css).toContain('[data-scrollbar="open"]');
    expect(first.css).toContain('scrollbar-width:none');
    expect(first.css).toContain('::-webkit-scrollbar');
    expect(firstFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(secondFingerprint).toMatch(/^[a-f0-9]{64}$/);
    const allocator = createClassNameAllocator({ variant: 'random' });
    const sameRootCache = await createProjectScanCacheContext(
      roots[0]!,
      { mode: 'development', sourceMap: false, extensions: [scrollbarExtension] },
      snapshotClassNameAllocator(allocator).compilerAbi,
      false,
    );
    const changedExtension = {
      ...scrollbarExtension,
      utilities: [
        {
          name: 'scrollbar-hidden',
          declarations: [{ property: 'scrollbar-width', value: 'thin' }],
        },
      ],
    };
    const changedCache = await createProjectScanCacheContext(
      roots[0]!,
      { mode: 'development', sourceMap: false, extensions: [changedExtension] },
      snapshotClassNameAllocator(allocator).compilerAbi,
      false,
    );
    expect(sameRootCache?.fingerprint).toBe(firstFingerprint);
    expect(changedCache?.fingerprint).not.toBe(firstFingerprint);
  } finally {
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  }
});
