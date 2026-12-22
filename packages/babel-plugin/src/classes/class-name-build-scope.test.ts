import { createClassNameAllocator } from '@cssxio/compiler';
import { afterEach, expect, it, vi } from 'vitest';

import { resolveCssxBuildId, scopeClassName, scopeClassNameAllocator } from './class-name-build-scope';

afterEach(() => {
  vi.unstubAllEnvs();
});

it('prefers configured build IDs, reads the environment, and creates one process ID otherwise', () => {
  vi.stubEnv('CSSX_BUILD_ID', 'from-environment');
  expect(resolveCssxBuildId('configured')).toBe('configured');
  expect(resolveCssxBuildId()).toBe('from-environment');

  vi.unstubAllEnvs();
  vi.stubEnv('CSSX_BUILD_ID', undefined);
  Reflect.deleteProperty(globalThis, Symbol.for('@cssxio/cssx/production-build-id'));
  const generated = resolveCssxBuildId();
  expect(generated).toMatch(/^[A-Za-z0-9_-]{12}$/);
  expect(resolveCssxBuildId()).toBe(generated);
});

it('rejects an unsafe build ID', () => {
  expect(() => resolveCssxBuildId('unsafe/id')).toThrow('buildId must contain');
});

it('scopes allocated names, unwraps reservations, and rejects sharing across build IDs', () => {
  const allocator = createClassNameAllocator();
  allocator.reserve(['s0x']);
  const scoped = scopeClassNameAllocator(allocator, 'build');
  scoped.reserve(['s1x-bbuild', 'external']);

  expect(scopeClassName('s0x', 'build')).toBe('s0x-bbuild');
  expect(scoped.allocate(['style']).get('style')).toBe('s2x-bbuild');
  expect(scopeClassNameAllocator(scoped, 'build')).toBe(scoped);
  expect(() => scopeClassNameAllocator(scoped, 'other')).toThrow('different production build IDs');
});

it('does not mistake an authored class for a scoped reservation', () => {
  const reserved: string[] = [];
  const allocator = {
    allocate: () => new Map<string, string>(),
    reserve: (classNames: readonly string[]) => reserved.push(...classNames),
  };
  const scoped = scopeClassNameAllocator(allocator, 'lock');

  scoped.reserve(['inline-block']);

  expect(reserved).toEqual(['inline-block']);
});
