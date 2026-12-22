import { describeUtilityRecipe, parseTheme } from '@cssxio/compiler';
import { expect, it } from 'vitest';

import type { CssxSourceModule } from '../native/stylesheet-types';
import { createCssxDebugReport, traceComposition } from './create-debug-report';
import { lookupCssxDebugFragment } from './debug-report-lookup';

const modules: readonly CssxSourceModule[] = [
  {
    id: 'src/card.tsx',
    candidates: { 'p-4': 's1x', 'text-white': 's2x' },
    composites: { s3x: ['s1x', 's2x'] },
    atomicClasses: ['s1x', 's2x', 's3x'],
    origins: {
      'p-4': { line: 4, column: 9 },
      'text-white': { line: 4, column: 14 },
    },
  },
];

it('reports effective hash naming, source utilities, locations, selector coverage, and shared coordination', () => {
  const report = createCssxDebugReport(modules, '.s1x{padding:1rem}.s2x{color:white}.s3x{padding:1rem;color:white}', {
    className: { variant: 'random' },
    coordination: 'manifest',
    manifestPath: '.cssx/classes.json',
  });

  expect(report.naming).toEqual({ mode: 'hash', reason: 'className.variant option' });
  expect(report.version).toBe(2);
  expect(report.inspector.version).toBe(1);
  expect(report.coordination).toEqual({ mode: 'manifest', manifestPath: '.cssx/classes.json' });
  expect(report.serverClientMappings).toEqual({ status: 'manifest-shared', conflicts: [] });
  expect(report.classes).toContainEqual({
    className: 's3x',
    module: 'src/card.tsx',
    utilities: ['p-4', 'text-white'],
    line: 5,
    column: 10,
    selectorFound: true,
  });
  expect(lookupCssxDebugFragment(report, 's3x')?.declarations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        candidate: 'p-4',
        property: 'padding',
        value: 'calc(0.25rem * 4)',
        outcome: 'emitted',
      }),
      expect.objectContaining({ candidate: 'text-white', property: 'color', value: '#fff', outcome: 'emitted' }),
    ]),
  );
});

it('marks missing selectors and conflicting in-process utility mappings for investigation', () => {
  const report = createCssxDebugReport(
    [modules[0]!, { ...modules[0]!, id: 'src/other.tsx', candidates: { 'p-4': 's9x' } }],
    '.s1x{padding:1rem}',
    {},
  );

  expect(report.classes.find((item) => item.className === 's3x')?.selectorFound).toBe(false);
  expect(report.serverClientMappings).toEqual({ status: 'mismatch', conflicts: ['p-4'] });
});

it('reports mapping conflicts even when compiler processes share a manifest', () => {
  const report = createCssxDebugReport(
    [modules[0]!, { ...modules[0]!, id: 'src/other.tsx', candidates: { 'p-4': 's9x' } }],
    '.s1x{padding:1rem}.s9x{padding:1rem}',
    { coordination: 'manifest', manifestPath: '.cssx/classes.json' },
  );

  expect(report.serverClientMappings).toEqual({ status: 'mismatch', conflicts: ['p-4'] });
});

it('reports source naming, absent origins, empty composites, and orphaned atomic classes', () => {
  const report = createCssxDebugReport(
    [
      {
        id: 'src/empty.tsx',
        candidates: { 'p-4': 's1x' },
        composites: { s2x: [], s3x: ['unmatched'] },
        atomicClasses: ['orphan'],
      },
    ],
    '.s1x{padding:1rem}',
    { stableClassNames: true },
  );

  expect(report.naming).toEqual({
    mode: 'source',
    reason: 'stableClassNames compatibility option selects source-addressed composites',
  });
  expect(report.serverClientMappings).toEqual({ status: 'consistent-in-process', conflicts: [] });
  expect(report.coordination).toEqual({ mode: 'memory' });
  expect(report.classes).toContainEqual({
    className: 's3x',
    module: 'src/empty.tsx',
    utilities: [],
    line: 1,
    column: 1,
    selectorFound: false,
  });
  expect(report.classes.find((entry) => entry.className === 'orphan')).toMatchObject({
    utilities: [],
    selectorFound: false,
  });
});

it('explains explicit and default serial naming and composite locations without origins', () => {
  const module: CssxSourceModule = {
    id: 'src/no-origins.tsx',
    candidates: { 'p-4': 's1x' },
    composites: { s2x: ['s1x'] },
    atomicClasses: ['s1x', 's2x'],
  };
  const explicit = createCssxDebugReport([module], '.s2x{padding:1rem}', { naming: 'serial' });
  const fallback = createCssxDebugReport([module], '.s2x{padding:1rem}', {});

  expect(explicit.naming).toEqual({ mode: 'serial', reason: 'explicit naming option' });
  expect(fallback.naming).toEqual({ mode: 'serial', reason: 'default serial naming' });
  expect(explicit.classes.find((entry) => entry.className === 's2x')).toMatchObject({ line: 1, column: 1 });
});

it('reports authored utility naming for development mode', () => {
  const report = createCssxDebugReport(modules, '.p-4{padding:1rem}', { mode: 'development', naming: 'serial' });

  expect(report.naming).toEqual({ mode: 'source', reason: 'development emits authored utility names' });
});

it('defaults missing atomic class lists to an empty list', () => {
  const report = createCssxDebugReport(
    [{ id: 'src/card.tsx', candidates: { 'p-4': 's0x' } }],
    '.s0x{padding:1rem}',
    {},
  );

  expect(report.classes).toEqual([
    {
      className: 's0x',
      module: 'src/card.tsx',
      utilities: ['p-4'],
      line: 1,
      column: 1,
      selectorFound: true,
    },
  ]);
});

it('preserves the first module and merges utilities when atomic and composite names overlap', () => {
  const report = createCssxDebugReport(
    [
      {
        id: 'src/first.tsx',
        candidates: { 'p-4': 's1x' },
        atomicClasses: ['s1x'],
        origins: { 'p-4': { line: 2, column: 3 } },
      },
      {
        id: 'src/second.tsx',
        candidates: { 'text-white': 's2x' },
        composites: { s1x: ['s2x'] },
        atomicClasses: ['s1x', 's2x'],
        origins: { 'text-white': { line: 7, column: 5 } },
      },
    ],
    '.s1x{padding:1rem;color:white}',
    {},
  );

  expect(report.classes.find((entry) => entry.className === 's1x')).toEqual({
    className: 's1x',
    module: 'src/first.tsx',
    utilities: ['p-4', 'text-white'],
    line: 3,
    column: 4,
    selectorFound: true,
  });
});

it('maps shared fragments to every source expression and reports compiler-resolved composition conflicts', () => {
  const report = createCssxDebugReport(
    [
      {
        id: 'src/first.tsx',
        candidates: { 'p-4': 's1x' },
        origins: { 'p-4': { line: 4, column: 9 } },
      },
      {
        id: 'packages/ui/card.tsx',
        candidates: { 'p-4': 's1x', 'p-8': 's2x' },
        composites: { s3x: ['s2x'] },
        compositionCandidates: { s3x: ['p-4', 'p-8'] },
        origins: {
          'p-4': { line: 2, column: 5 },
          'p-8': { line: 2, column: 10 },
        },
      },
    ],
    '.s1x{padding:1rem}.s2x{padding:2rem}.s3x{padding:2rem}',
    {},
  );

  const shared = lookupCssxDebugFragment(report, 's1x');
  expect(shared?.contributors).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ source: 'src/first.tsx', candidate: 'p-4' }),
      expect.objectContaining({ source: 'packages/ui/card.tsx', candidate: 'p-4' }),
    ]),
  );
  expect(shared?.contributors.every(({ source }) => !source.startsWith('/'))).toBe(true);

  const composite = lookupCssxDebugFragment(report, 's3x');
  expect(composite?.conflicts).toEqual([
    expect.objectContaining({
      supersededCandidate: 'p-4',
      winningCandidate: 'p-8',
      supersededGroup: 'p',
      winningGroup: 'p',
      reason: 'later-cssx-utility-clears-group',
    }),
  ]);
  expect(composite?.declarations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ candidate: 'p-4', property: 'padding', outcome: 'superseded' }),
      expect.objectContaining({ candidate: 'p-8', property: 'padding', outcome: 'emitted' }),
    ]),
  );
  expect(JSON.stringify(report)).not.toContain(process.cwd());
});

it('omits inspector metadata from ordinary stylesheet output unless the debug report is requested', async () => {
  const { compileCssxStylesheet } = await import('../transforms/compile-cssx-stylesheet');
  const stylesheet = await compileCssxStylesheet(
    [
      {
        id: `${process.cwd()}/src/production.tsx`,
        candidates: { 'p-4': 's1x' },
        origins: { 'p-4': { line: 0, column: 0 } },
      },
    ],
    undefined,
    undefined,
    true,
    undefined,
    false,
  );

  expect(Object.keys(stylesheet).sort()).toEqual(['css', 'map']);
  expect(JSON.stringify(stylesheet)).not.toContain(process.cwd());
});

it('follows a recipe composite across source modules and package boundaries', () => {
  const report = createCssxDebugReport(
    [
      {
        id: 'packages/ui/button.tsx',
        candidates: { 'p-4': 's1x' },
        composites: { buttonRecipe: ['s1x'] },
        compositionCandidates: { buttonRecipe: ['p-4'] },
        origins: { 'p-4': { line: 10, column: 12 } },
      },
      {
        id: 'src/page.tsx',
        candidates: { 'text-white': 's2x' },
        composites: { pageStyle: ['s1x', 's2x'] },
        compositionCandidates: { pageStyle: ['p-4', 'text-white'] },
        origins: { 'text-white': { line: 3, column: 15 } },
      },
    ],
    '.s1x{padding:1rem}.s2x{color:#fff}.buttonRecipe{padding:1rem}.pageStyle{padding:1rem;color:#fff}',
    {},
  );

  expect(lookupCssxDebugFragment(report, 'buttonRecipe')?.contributors).toContainEqual({
    candidate: 'p-4',
    source: 'packages/ui/button.tsx',
    line: 11,
    column: 13,
  });
  expect(lookupCssxDebugFragment(report, 'pageStyle')?.contributors).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ candidate: 'p-4', source: 'packages/ui/button.tsx' }),
      expect.objectContaining({ candidate: 'text-white', source: 'src/page.tsx' }),
    ]),
  );
  expect(lookupCssxDebugFragment(report, 'pageStyle')?.declarations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ candidate: 'p-4', property: 'padding', value: 'calc(0.25rem * 4)' }),
      expect.objectContaining({ candidate: 'text-white', property: 'color', value: '#fff' }),
    ]),
  );
});

it('covers recorded, inferred, unresolved, variant, custom, and multi-atom inspector metadata', () => {
  const source: CssxSourceModule = {
    id: 'src/inspector-branches.tsx',
    candidates: {
      'p-4': 'padding-first',
      'p-8': 'padding-winner',
      'hover:p-4': 'hover-padding',
      'sm:p-4': 'responsive-padding',
      container: 'container-utility',
      'view-transition-name-none': 'supported-utility',
      group: 'empty-utility',
      'text-base': 'single-font-class',
      'not-a-cssx-utility': 'invalid-utility',
      'text-white': 'same-origin-white',
      'bg-white': 'same-origin-background',
    },
    composites: {
      inferredComposite: ['padding-first', 'padding-winner'],
      noInferredCandidates: ['unmatched-atomic-class'],
      recordedComposite: ['padding-first', 'padding-winner', 'container-utility'],
      emptyRecordedComposite: [],
      multiAtomComposite: ['single-font-class'],
      invalidComposite: ['invalid-utility'],
    },
    compositionCandidates: {
      recordedComposite: ['p-4', 'p-8', 'hover:p-4', 'sm:p-4', 'container'],
      emptyRecordedComposite: [],
      multiAtomComposite: ['text-base'],
      invalidComposite: ['not-a-cssx-utility'],
      unseenBuiltin: ['m-2'],
      unseenCustom: ['scrollbar-hidden'],
      unseenUnknown: ['never-a-utility'],
      knownUtilityWithoutComposite: ['p-4'],
      sameOriginComposite: ['text-white', 'bg-white'],
    },
    atomicClasses: ['escaped.class+name', 'padding-first', 'padding-winner', 'hover-padding', 'container-utility'],
    origins: {
      'p-4': { line: 2, column: 3 },
      'p-8': { line: 2, column: 8 },
      'hover:p-4': { line: 2, column: 13 },
      'sm:p-4': { line: 2, column: 18 },
      'text-white': { line: 6, column: 4 },
      'bg-white': { line: 6, column: 4 },
    },
  };
  const report = createCssxDebugReport(
    [
      source,
      {
        id: 'src/composition-only.tsx',
        candidates: { 'p-4': 'other-padding', 'p-8': 'other-padding-winner' },
        compositionCandidates: {
          compositionOnly: ['p-4', 'p-8'],
          emptyWithoutMetadata: [],
        },
      },
    ],
    '.padding-first{padding:1rem}.padding-winner{padding:2rem}.responsive-padding{padding:1rem}.escaped.class+name{display:block}',
    {
      theme: '@utility scrollbar-hidden { scrollbar-width: none; &::-webkit-scrollbar { display: none; } }',
    },
  );

  expect(report.classes.map(({ className }) => className)).toContain('unseenBuiltin');
  expect(lookupCssxDebugFragment(report, 'recordedComposite')?.conflicts).toEqual(
    expect.arrayContaining([expect.objectContaining({ supersededCandidate: 'p-4', winningCandidate: 'p-8' })]),
  );
  expect(lookupCssxDebugFragment(report, 'recordedComposite')?.declarations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ candidate: 'p-4', outcome: 'superseded', scope: '' }),
      expect.objectContaining({ candidate: 'p-8', outcome: 'emitted', scope: '' }),
      expect.objectContaining({ candidate: 'hover:p-4', scope: 'hover' }),
      expect.objectContaining({ candidate: 'sm:p-4', scope: 'sm' }),
    ]),
  );
  expect(lookupCssxDebugFragment(report, 'inferredComposite')?.declarations).toEqual(
    expect.arrayContaining([expect.objectContaining({ candidate: 'p-8', outcome: 'emitted' })]),
  );
  expect(lookupCssxDebugFragment(report, 'unseenBuiltin')?.contributors).toEqual([
    expect.objectContaining({ candidate: 'm-2', source: 'src/inspector-branches.tsx' }),
  ]);
  expect(lookupCssxDebugFragment(report, 'unseenCustom')?.declarations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ property: 'scrollbar-width', scope: 'base', outcome: 'emitted' }),
      expect.objectContaining({ selectorSuffix: '::-webkit-scrollbar', scope: 'base' }),
    ]),
  );
  expect(lookupCssxDebugFragment(report, 'container-utility')?.declarations).toEqual(
    expect.arrayContaining([expect.objectContaining({ atRule: '@media (width >= 40rem)' })]),
  );
  expect(lookupCssxDebugFragment(report, 'multiAtomComposite')?.declarations).toEqual(
    expect.arrayContaining([expect.objectContaining({ className: 'multiAtomComposite', property: 'line-height' })]),
  );
  expect(lookupCssxDebugFragment(report, 'unseenUnknown')?.contributors).toHaveLength(1);
  expect(lookupCssxDebugFragment(report, 'escaped.class+name')?.selectorFound).toBe(true);
  expect(lookupCssxDebugFragment(report, 'noInferredCandidates')?.declarations).toEqual([]);
  expect(lookupCssxDebugFragment(report, 'knownUtilityWithoutComposite')?.contributors).toHaveLength(2);
  expect(lookupCssxDebugFragment(report, 'not-present')).toBeUndefined();
  expect(
    lookupCssxDebugFragment({ ...report, version: 1 } as unknown as typeof report, 'padding-first'),
  ).toBeUndefined();
});

it('preserves the first compiler blocker when later writes share a conflict group', () => {
  const theme = parseTheme();
  const laterRecipe = describeUtilityRecipe('p-4', theme);
  const earlierRecipe = describeUtilityRecipe('p-8', theme);
  const customRecipes = new Map([
    [
      'p-4',
      {
        ...laterRecipe,
        writes: [{ group: 'later-write', conflicts: ['later-write', 'shared-write'] }],
      },
    ],
    [
      'p-8',
      {
        ...earlierRecipe,
        writes: [{ group: 'earlier-write', conflicts: ['shared-write'] }],
      },
    ],
  ]);
  const result = traceComposition(
    ['p-4', 'p-8'],
    (candidate) => customRecipes.get(candidate),
    (candidate) => [candidate],
  );

  expect(result.conflicts).toEqual([]);
  expect(result.outcomeByAtom.get('p-4\0' + 0)).toBe('emitted');
  expect(result.outcomeByAtom.get('p-8\0' + 0)).toBe('emitted');
});

it('uses full source composition traces while keeping selector contributors local', () => {
  const report = createCssxDebugReport(
    [
      {
        id: 'src/dev.tsx',
        candidates: { 'p-2': 'p-2', 'p-4': 'p-4' },
        compositionCandidates: { 'p-4': ['p-4'] },
        compositionTraces: [{ classNames: ['p-4'], candidates: ['p-2', 'p-4'] }],
      },
    ],
    '.p-2{padding:calc(0.25rem * 2)}.p-4{padding:calc(0.25rem * 4)}',
    { mode: 'development' },
  );

  expect(lookupCssxDebugFragment(report, 'p-4')?.conflicts).toEqual([
    expect.objectContaining({ supersededCandidate: 'p-2', winningCandidate: 'p-4' }),
  ]);
  expect(lookupCssxDebugFragment(report, 'p-4')?.declarations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ candidate: 'p-2', outcome: 'superseded' }),
      expect.objectContaining({ candidate: 'p-4', outcome: 'emitted' }),
    ]),
  );
});

it('traces multi-atom helpers and creates trace-only selector entries', () => {
  const report = createCssxDebugReport(
    [
      {
        id: 'src/a-composition.tsx',
        candidates: {},
        compositionTraces: [{ classNames: ['p-4', 'missing-selector'], candidates: ['p-4'] }],
        origins: { 'p-4': { line: 8, column: 3 } },
      },
      {
        id: 'src/b-composition.tsx',
        candidates: {},
        compositionTraces: [{ classNames: ['p-8'], candidates: ['p-8'] }],
      },
      {
        id: 'src/atom-helpers.tsx',
        candidates: {
          'size-4': 'size-width size-height',
          'px-4': 'px-left px-right',
          'px-2': 'px-2',
          'm-2': 'm-2-helper',
          'not-a-cssx-utility': 'not-a-cssx-utility',
          'p-4': 'p-4',
          'p-8': 'p-8',
        },
        compositionTraces: [
          {
            classNames: ['px-2', 'size-height', 'm-2-helper', 'not-a-cssx-utility', 'missing-selector'],
            candidates: ['size-4', 'px-4', 'px-2', 'm-2', 'not-a-cssx-utility'],
          },
        ],
      },
    ],
    '.p-4{padding:1rem}.p-8{padding:2rem}.size-width{width:1rem}.size-height{height:1rem}.px-2{padding-left:0.5rem;padding-right:0.5rem}',
    { mode: 'development' },
  );

  expect(lookupCssxDebugFragment(report, 'px-2')?.conflicts).toEqual(
    expect.arrayContaining([expect.objectContaining({ supersededCandidate: 'px-4', winningCandidate: 'px-2' })]),
  );
  expect(lookupCssxDebugFragment(report, 'px-2')?.declarations).toEqual(
    expect.arrayContaining([expect.objectContaining({ candidate: 'px-4', outcome: 'superseded' })]),
  );
  expect(lookupCssxDebugFragment(report, 'm-2-helper')?.declarations.length).toBeGreaterThan(1);
  expect(report.classes.find(({ className }) => className === 'p-4')?.line).toBe(9);
  expect(report.classes.find(({ className }) => className === 'p-8')?.line).toBe(1);
});
