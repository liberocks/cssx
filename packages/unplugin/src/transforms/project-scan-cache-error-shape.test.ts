import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CssxPluginOptions } from '../core/options';
import { releaseProjectScan, scanProjectCssxSourceModules } from './project-scan';

const mocks = vi.hoisted(() => ({
  scanNativeStaticSxModule: vi.fn(),
  transformCssxModule: vi.fn(),
  writeProjectScanCache: vi.fn(),
}));

vi.mock('./native-static-sx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./native-static-sx')>();
  return { ...actual, scanNativeStaticSxModule: mocks.scanNativeStaticSxModule };
});

vi.mock('./transform', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./transform')>();
  return { ...actual, transformCssxModule: mocks.transformCssxModule };
});

vi.mock('./project-scan-cache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./project-scan-cache')>();
  return { ...actual, writeProjectScanCache: mocks.writeProjectScanCache };
});

describe('project scan cache write error reporting', () => {
  let root: string;
  const options: CssxPluginOptions = {
    mode: 'development',
    className: { variant: 'random' },
    sourceMap: false,
  };

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-cache-error-'));
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(join(root, 'src', 'component.tsx'), 'export const component = true;');
    mocks.scanNativeStaticSxModule.mockResolvedValue({ handled: false });
    mocks.transformCssxModule.mockResolvedValue({ candidates: { 'p-4': 'p-4' } });
    mocks.writeProjectScanCache.mockRejectedValue('simulated non-Error cache failure');
  });

  afterEach(async () => {
    releaseProjectScan(root, options);
    vi.restoreAllMocks();
    vi.clearAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it('reports non-Error cache write failures and returns completed scan results', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const modules = await scanProjectCssxSourceModules(root, options);

    expect(modules).toHaveLength(1);
    expect(warning).toHaveBeenCalledWith('CSSX: development cache write failed: simulated non-Error cache failure');
  });
});
