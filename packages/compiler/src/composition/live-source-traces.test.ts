import { expect, it } from 'vitest';

import { liveTraces } from './live-source-traces';

it('keeps traces that reference a live composite or fallback selector', () => {
  const traces = [
    { classNames: ['live', 'dead'], candidates: ['p-4'] },
    { classNames: ['dead'], candidates: ['p-8'] },
    { classNames: ['fallback'], candidates: ['w-2'] },
  ];

  expect(
    liveTraces({
      traces,
      liveComposites: new Set(['live']),
      liveFallbackClasses: new Set(['fallback']),
    }),
  ).toEqual([traces[0], traces[2]]);
});
