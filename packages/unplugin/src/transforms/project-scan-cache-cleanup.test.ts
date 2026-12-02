import { createClassNameAllocator, snapshotClassNameAllocator } from '@cssxio/compiler';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createProjectScanCacheContext, writeProjectScanCache } from './project-scan-cache';

const { removeMock, renameMock } = vi.hoisted(() => ({
  removeMock: vi.fn(),
  renameMock: vi.fn(),
}));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    rm: removeMock,
    rename: renameMock,
  };
});

describe('project scan cache write cleanup', () => {
  let root: string;

  afterEach(() => {
    if (root) {
      rmSync(root, { recursive: true, force: true });
    }
    removeMock.mockReset();
    renameMock.mockReset();
  });

  it('preserves the atomic rename error when removing its temporary file also fails', async () => {
    root = mkdtempSync(join(tmpdir(), 'cssx-project-scan-cache-cleanup-'));
    const allocator = createClassNameAllocator({ variant: 'random' });
    const context = await createProjectScanCacheContext(
      root,
      { mode: 'development', className: { variant: 'random' } },
      snapshotClassNameAllocator(allocator).compilerAbi,
      false,
    );
    const renameError = new Error('atomic rename failed');
    renameMock.mockRejectedValue(renameError);
    removeMock.mockRejectedValue(new Error('temporary cleanup failed'));

    await expect(writeProjectScanCache(context!, root, allocator, new Map())).rejects.toBe(renameError);
    expect(renameMock).toHaveBeenCalledOnce();
    expect(removeMock).toHaveBeenCalledOnce();
  });
});
