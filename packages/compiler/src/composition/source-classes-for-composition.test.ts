import { expect, it } from 'vitest';

import { compileCandidates } from '../compiler/compile-candidates';
import { parseTheme } from '../theme/theme';
import { sourceClassesForComposition } from './source-classes-for-composition';

it('keeps authored names whose helper atoms survive composition', () => {
  const compiledCandidates = compileCandidates(['size-4', 'w-2'], parseTheme());

  expect(
    sourceClassesForComposition(
      ['size-4', 'w-2'],
      { 'size-4': 'size-width size-height', 'w-2': 'w-2' },
      compiledCandidates,
      ['size-height', 'w-2'],
    ),
  ).toBe('size-4 w-2 size-height');
});
