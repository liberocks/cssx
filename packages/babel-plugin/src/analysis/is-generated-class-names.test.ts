import type { ClassNameAllocator } from '@cssxio/compiler';
import { expect, it } from 'vitest';

import { scopeClassNameAllocator } from '../classes/class-name-build-scope';
import { isGeneratedClassNames } from './is-generated-class-names';

it('recognizes one or more serialized CSSX class names only', () => {
  expect(isGeneratedClassNames('s0x')).toBe(true);
  expect(isGeneratedClassNames('s0x sAb9x')).toBe(true);
  expect(isGeneratedClassNames('s0x-bbuild-1')).toBe(true);
  expect(isGeneratedClassNames('d3h3h3vijbq5okx')).toBe(true);
  expect(isGeneratedClassNames('d3h3h3vijbq5okx s0x')).toBe(true);
  expect(isGeneratedClassNames('')).toBe(false);
  expect(isGeneratedClassNames('s0x other')).toBe(false);
  expect(isGeneratedClassNames('text-copy-body', 'build-1')).toBe(false);
  expect(isGeneratedClassNames('app_foo-bother', 'build-1')).toBe(false);
  expect(isGeneratedClassNames('app_foo-bbuild-1', 'build-1')).toBe(false);
  expect(isGeneratedClassNames('inline-block', 'lock')).toBe(false);
  expect(isGeneratedClassNames('duration')).toBe(false);
});

it('recognizes a custom allocator name only after the allocator emits it', () => {
  const allocator: ClassNameAllocator = {
    allocate: () => new Map([['style', 'app_foo']]),
    reserve: () => undefined,
  };
  const scopedAllocator = scopeClassNameAllocator(allocator, 'build-1');
  const className = scopedAllocator.allocate(['style']).get('style')!;

  expect(isGeneratedClassNames(className, 'build-1', scopedAllocator)).toBe(true);
  expect(isGeneratedClassNames('app_foo-bbuild-1', 'build-1')).toBe(false);
});
