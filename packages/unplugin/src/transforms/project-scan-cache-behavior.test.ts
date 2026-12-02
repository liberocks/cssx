import { createClassNameAllocator, snapshotClassNameAllocator } from '@cssxio/compiler';
import type { FSWatcher } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { canonicalPathSync } from '../core/canonical-path';
import type { CssxPluginOptions } from '../core/options';
import {
  getCachedProjectScanSourceModules,
  releaseProjectScan,
  scanProjectCssxSourceModules,
  updateProjectScanModule,
  watchProjectCssxSourceModules,
} from './project-scan';
import { createProjectScanCacheContext, readProjectScanCache } from './project-scan-cache';

const mocks = vi.hoisted(() => ({
  scanNativeStaticSxModule: vi.fn(),
  transformCssxModule: vi.fn(),
  watch: vi.fn(),
}));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, watch: mocks.watch };
});

vi.mock('./native-static-sx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./native-static-sx')>();
  return { ...actual, scanNativeStaticSxModule: mocks.scanNativeStaticSxModule };
});

vi.mock('./transform', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./transform')>();
  return { ...actual, transformCssxModule: mocks.transformCssxModule };
});

const cacheModule = {
  candidates: { 'p-4': 'p-4' },
  composites: { sx0: ['p-4'] },
  atomicClasses: ['p-4'],
  origins: { 'p-4': { line: 1, column: 0 } },
  precompiledCss: '.sx0{padding:1rem}',
};

describe('project scan persistent cache metadata shapes', () => {
  let root: string;
  const options: CssxPluginOptions = {
    mode: 'development',
    className: { variant: 'random' },
    sourceMap: false,
    preflight: false,
  };

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-cache-shapes-'));
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(join(root, 'src', 'component.tsx'), 'export const component = true;');
    vi.clearAllMocks();
    mocks.scanNativeStaticSxModule.mockResolvedValue({ handled: false });
    mocks.transformCssxModule.mockResolvedValue(cacheModule);
  });

  afterEach(async () => {
    releaseProjectScan(root, options);
    vi.restoreAllMocks();
    vi.clearAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it('preserves precompiled CSS from a regular project scan and incremental update', async () => {
    const sourceFile = join(root, 'src', 'component.tsx');
    const canonicalRoot = canonicalPathSync(root);
    const canonicalSourceFile = canonicalPathSync(sourceFile);
    const modules = await scanProjectCssxSourceModules(root, options);
    expect(modules[0]?.precompiledCss).toBe(cacheModule.precompiledCss);

    await writeFile(sourceFile, 'export const component = false;');
    await expect(updateProjectScanModule(root, sourceFile, options, cacheModule as never)).resolves.toBe(true);
    expect(getCachedProjectScanSourceModules(root, options)?.[0]?.precompiledCss).toBe(cacheModule.precompiledCss);

    const context = await createProjectScanCacheContext(
      canonicalRoot,
      options,
      snapshotClassNameAllocator(createClassNameAllocator({ variant: 'random' })).compilerAbi,
      false,
    );
    const cached = await readProjectScanCache(context!, canonicalRoot);
    expect(cached?.entries.get(canonicalSourceFile)?.module?.precompiledCss).toBe(cacheModule.precompiledCss);
  });

  it('persists modules that contain only required CSSX metadata', async () => {
    const minimalModule = { candidates: { 'p-4': 'p-4' } };
    mocks.transformCssxModule.mockResolvedValueOnce(minimalModule);
    const modules = await scanProjectCssxSourceModules(root, options);
    expect(modules[0]?.id).toBe(canonicalPathSync(join(root, 'src', 'component.tsx')));
    expect(modules[0]?.candidates).toEqual(minimalModule.candidates);
    expect(modules[0]).not.toHaveProperty('precompiledCss');

    const context = await createProjectScanCacheContext(
      canonicalPathSync(root),
      options,
      snapshotClassNameAllocator(createClassNameAllocator({ variant: 'random' })).compilerAbi,
      false,
    );
    const cached = await readProjectScanCache(context!, canonicalPathSync(root));
    expect(cached?.entries.get(canonicalPathSync(join(root, 'src', 'component.tsx')))?.module).toEqual(minimalModule);
  });

  it('preserves precompiled CSS in a manifest-coordinated scan and accepts a custom allocator', async () => {
    const manifestOptions: CssxPluginOptions = {
      ...options,
      coordination: 'manifest',
      manifestPath: join(root, '.cssx', 'classnames.json'),
    };
    const manifestModules = await scanProjectCssxSourceModules(root, manifestOptions);
    expect(manifestModules[0]?.precompiledCss).toBe(cacheModule.precompiledCss);
    expect(await readFile(manifestOptions.manifestPath!, 'utf8')).toContain('compilerAbi');

    const customAllocatorOptions: CssxPluginOptions = {
      ...options,
      classNameAllocator: createClassNameAllocator({ variant: 'random' }),
    };
    const customModules = await scanProjectCssxSourceModules(root, customAllocatorOptions);
    expect(customModules[0]?.precompiledCss).toBe(cacheModule.precompiledCss);
    releaseProjectScan(root, customAllocatorOptions);
  });

  it('writes watcher updates containing precompiled CSS without a full project rescan', async () => {
    const sourceFile = join(root, 'src', 'component.tsx');
    const watcherCallbacks: Array<(event: string, fileName: Buffer | string | null) => void> = [];
    mocks.watch.mockImplementation(((
      _directory: string,
      callback: (event: string, fileName: Buffer | string | null) => void,
    ) => {
      watcherCallbacks.push(callback);
      return { on: vi.fn(), unref: vi.fn(), close: vi.fn() } as unknown as FSWatcher;
    }) as never);
    await scanProjectCssxSourceModules(root, options);
    const onUpdate = vi.fn();
    const stop = await watchProjectCssxSourceModules(root, options, onUpdate);
    try {
      await writeFile(sourceFile, 'export const component = "updated";');
      watcherCallbacks.forEach((callback) => callback('change', 'component.tsx'));
      await vi.waitFor(() => expect(onUpdate).toHaveBeenCalledOnce(), { timeout: 3000 });
      expect(onUpdate.mock.calls[0]?.[0]?.[0]?.precompiledCss).toBe(cacheModule.precompiledCss);
    } finally {
      stop();
    }
  });

  it('keeps successful scans when persistent cache writes fail', async () => {
    const failingOptions: CssxPluginOptions = { ...options, cacheDirectory: '.cache' };
    const context = await createProjectScanCacheContext(
      canonicalPathSync(root),
      failingOptions,
      snapshotClassNameAllocator(createClassNameAllocator({ variant: 'random' })).compilerAbi,
      false,
    );
    await mkdir(context!.fileName, { recursive: true });
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const modules = await scanProjectCssxSourceModules(root, failingOptions);

    expect(modules).toHaveLength(1);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('CSSX: development cache write failed:'));
  });
});
