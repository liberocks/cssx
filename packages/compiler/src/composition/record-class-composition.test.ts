import { expect, it } from 'vitest';

import { recordComposition } from './record-class-composition';
import type { SourceCompositionState } from './source-composition-types';

it('records token-specific development contributors and the full source trace', () => {
  const state: SourceCompositionState = {
    classes: new Map([
      ['size-4', 'size-4 atom-size-height atom-size-width'],
      ['p-4', 'p-4 atom-padding'],
    ]),
    compositionCandidates: new Map(),
    traces: [],
    dev: true,
  };

  recordComposition('size-4 atom-size-width p-4', ['size-4', 'p-4'], state);

  expect(Object.fromEntries(state.compositionCandidates)).toEqual({
    'size-4': ['size-4'],
    'atom-size-width': ['size-4'],
    'p-4': ['p-4'],
  });
  expect(state.traces).toEqual([{ classNames: ['size-4', 'atom-size-width', 'p-4'], candidates: ['size-4', 'p-4'] }]);
});

it('keeps production contributor mapping without emitting development traces', () => {
  const state: SourceCompositionState = {
    classes: new Map(),
    compositionCandidates: new Map(),
    traces: [],
    dev: false,
  };

  recordComposition('compiled-one compiled-two', ['p-2', 'p-4'], state);

  expect(Object.fromEntries(state.compositionCandidates)).toEqual({
    'compiled-one': ['p-2', 'p-4'],
    'compiled-two': ['p-2', 'p-4'],
  });
  expect(state.traces).toEqual([]);
});

it('retains a production composite class as one metadata key', () => {
  const state: SourceCompositionState = {
    classes: new Map(),
    compositionCandidates: new Map(),
    traces: [],
    dev: false,
  };

  recordComposition('compiled-one compiled-two', ['p-2'], state, true);

  expect(Object.fromEntries(state.compositionCandidates)).toEqual({ 'compiled-one compiled-two': ['p-2'] });
});

it('falls back to the authored token when class metadata is missing', () => {
  const state: SourceCompositionState = {
    classes: new Map(),
    compositionCandidates: new Map(),
    traces: [],
    dev: true,
  };

  recordComposition('p-4', ['p-4'], state);

  expect(Object.fromEntries(state.compositionCandidates)).toEqual({ 'p-4': ['p-4'] });
});

it('omits empty composition mappings and traces', () => {
  const state: SourceCompositionState = {
    classes: new Map(),
    compositionCandidates: new Map(),
    traces: [],
    dev: true,
  };

  recordComposition('p-4', [], state);

  expect(state.compositionCandidates.size).toBe(0);
  expect(state.traces).toEqual([]);
});
