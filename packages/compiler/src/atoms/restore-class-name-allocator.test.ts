import { expect, it } from 'vitest';

import { COMPILER_ABI } from '../compiler/compiler-abi';
import { restoreClassNameAllocator } from './restore-class-name-allocator';
import { snapshotClassNameAllocator } from './snapshot-class-name-allocator';

it('rejects duplicate snapshot assignments', () => {
  expect(() =>
    restoreClassNameAllocator({
      version: 1,
      options: {},
      serialCounter: 0,
      assignments: [
        ['a', 's0x'],
        ['b', 's0x'],
      ],
      reserved: [],
    }),
  ).toThrow('duplicate or invalid assignments');
});

it.each([
  [null, 'unsupported or invalid format'],
  [{ version: 3, options: {}, serialCounter: 0, assignments: [], reserved: [] }, 'unsupported or invalid format'],
  [
    { version: 1, options: {}, serialCounter: Number.NaN, assignments: [], reserved: [] },
    'unsupported or invalid format',
  ],
  [{ version: 1, options: {}, serialCounter: -1, assignments: [], reserved: [] }, 'unsupported or invalid format'],
  [
    { version: 1, options: {}, serialCounter: 0, assignments: [[null, 's0x']], reserved: [] },
    'duplicate or invalid assignments',
  ],
  [
    { version: 1, options: {}, serialCounter: 0, assignments: [['a', null]], reserved: [] },
    'duplicate or invalid assignments',
  ],
  [
    { version: 1, options: {}, serialCounter: 0, assignments: [['a']], reserved: [] },
    'duplicate or invalid assignments',
  ],
  [
    { version: 1, options: {}, serialCounter: 0, assignments: [], reserved: [null] },
    'duplicate or invalid reserved names',
  ],
  [
    { version: 1, options: {}, serialCounter: 0, assignments: [['a', 's0x']], reserved: ['s0x'] },
    'duplicate or invalid reserved names',
  ],
  [
    {
      version: 2,
      compilerAbi: 'cssx-utility-compiler-v2',
      options: {},
      serialCounter: 0,
      assignments: [],
      reserved: [],
    },
    'incompatible compiler ABI',
  ],
  [{ version: 1, options: null, serialCounter: 0, assignments: [], reserved: [] }, 'unsupported or invalid format'],
  [{ version: 1, options: {}, serialCounter: 0, assignments: null, reserved: [] }, 'unsupported or invalid format'],
  [
    { version: 1, options: { unknown: true }, serialCounter: 0, assignments: [], reserved: [] },
    'unsupported naming options',
  ],
  [
    { version: 1, options: { variant: 'future' }, serialCounter: 0, assignments: [], reserved: [] },
    'invalid naming options',
  ],
  [
    {
      version: 1,
      options: {},
      serialCounter: 0,
      assignments: [
        ['a', 's0x'],
        ['a', 's1x'],
      ],
      reserved: [],
    },
    'duplicate or invalid assignments',
  ],
  [
    { version: 1, options: {}, serialCounter: 0, assignments: [['a', '']], reserved: [] },
    'duplicate or invalid assignments',
  ],
] as const)('rejects malformed allocator snapshots', (snapshot, message) => {
  expect(() => restoreClassNameAllocator(snapshot as never)).toThrow(message);
});

it('migrates a valid version 1 snapshot to the current compiler-aware format', () => {
  const restored = restoreClassNameAllocator({
    version: 1,
    options: {},
    serialCounter: 1,
    assignments: [['legacy-identity', 's0x']],
    reserved: [],
  });

  expect(restored.allocate(['legacy-identity', 'new-identity']).get('legacy-identity')).toBe('s0x');
  expect(snapshotClassNameAllocator(restored)).toMatchObject({ version: 2, compilerAbi: COMPILER_ABI });
});
