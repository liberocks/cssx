import type { SourceCompositionState } from './source-composition-types';

/** Records per-selector source contributors and, in development, the full source order. */
export function recordComposition(
  className: string,
  candidates: readonly string[],
  state: SourceCompositionState,
  composite = false,
): void {
  const classNames = composite && !state.dev ? [className] : className.split(/\s+/).filter(Boolean);
  for (const generatedClass of classNames) {
    const contributors = state.dev
      ? candidates.filter((candidate) =>
          (state.classes.get(candidate) ?? candidate).split(/\s+/).includes(generatedClass),
        )
      : candidates;
    if (contributors.length) {
      state.compositionCandidates.set(generatedClass, contributors);
    }
  }
  if (state.dev && classNames.length && candidates.length) {
    state.traces.push({ classNames, candidates });
  }
}
