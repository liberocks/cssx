import type { LiveSourceCompositionState, SourceCompositionTrace } from './source-composition-types';

/** Keeps only traces that still contribute a selector after dead-style pruning. */
export function liveTraces(state: LiveSourceCompositionState): readonly SourceCompositionTrace[] {
  return state.traces.filter((trace) =>
    trace.classNames.some(
      (className) => state.liveComposites.has(className) || state.liveFallbackClasses.has(className),
    ),
  );
}
