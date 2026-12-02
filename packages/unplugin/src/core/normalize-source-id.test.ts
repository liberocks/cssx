import { expect, it } from 'vitest';

import { normalizeSourceId } from './normalize-source-id';

it('strips query strings, normalizes relative separators, and preserves ordinary relative IDs', () => {
  expect(normalizeSourceId('./src\\components\\Button.tsx?mode=dev#view')).toBe('src/components/Button.tsx');
  expect(normalizeSourceId('src/Button.tsx')).toBe('src/Button.tsx');
});

it('normalizes virtual module IDs and supplies a name for anonymous virtual modules', () => {
  expect(normalizeSourceId('\0virtual:src/components/Button.tsx?transform')).toBe('<virtual>/Button.tsx');
  expect(normalizeSourceId('\0')).toBe('<virtual>/module');
});

it('converts Vite filesystem IDs with and without an extra leading slash', () => {
  expect(normalizeSourceId('/@fs//workspace/project/src/Button.tsx', '/workspace/project')).toBe('src/Button.tsx');
  expect(normalizeSourceId('/@fs/workspace/project/src/Button.tsx', '/workspace/project')).toBe('src/Button.tsx');
});

it('keeps project-relative POSIX paths and hides external absolute paths', () => {
  expect(normalizeSourceId('/workspace/project/src/Button.tsx', '/workspace/project')).toBe('src/Button.tsx');
  expect(normalizeSourceId('/workspace/project', '/workspace/project')).toBe('.');
  expect(normalizeSourceId('/private/secret/Button.tsx', '/workspace/project')).toBe('<external>/Button.tsx');
});

it('normalizes Windows paths relative to a Windows root and hides external paths', () => {
  expect(normalizeSourceId('C:\\repo\\src\\Button.tsx', 'C:\\repo')).toBe('src/Button.tsx');
  expect(normalizeSourceId('C:\\repo', 'C:\\repo')).toBe('.');
  expect(normalizeSourceId('D:\\private\\Button.tsx', 'C:\\repo')).toBe('<external>/Button.tsx');
  expect(normalizeSourceId('C:\\private\\Button.tsx', '/workspace/project')).toBe('<external>/Button.tsx');
});

it('normalizes file URLs and replaces malformed file URLs with an opaque external ID', () => {
  expect(normalizeSourceId('file:///workspace/project/src/Button.tsx', '/workspace/project')).toBe('src/Button.tsx');
  expect(normalizeSourceId('file://%invalid')).toBe('<external>/module');
});
