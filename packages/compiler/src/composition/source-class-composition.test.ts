import { expect, it } from 'vitest';

import { composeSource } from './source-class-composition';
import type { SourceCompositionState } from './source-composition-types';

it('preserves authored classes and only emits packed helper atoms', () => {
  const state: SourceCompositionState = {
    classes: new Map([
      ['size-4', 'atom-size'],
      ['p-4', 'p-4'],
    ]),
    compositionCandidates: new Map([
      ['atom-size', ['size-4']],
      ['p-4', ['p-4']],
      ['atom-size-wide', ['size-4']],
    ]),
    traces: [],
    dev: true,
  };
  const result = composeSource(
    [
      {
        $$css: 2,
        c: 'atom-size p-4',
        _: [
          ['atom-size', 'size', 'size'],
          ['p-4', 'padding', 'padding'],
        ],
      },
      { $$css: 2, c: 'atom-size-wide', _: [['atom-size-wide', 'size', 'size']] },
    ],
    state,
  );

  expect(result).toBe('p-4 atom-size-wide');
  expect(state.traces).toEqual([{ classNames: ['p-4', 'atom-size-wide'], candidates: ['size-4', 'p-4'] }]);
});
