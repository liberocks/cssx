/** One source composition and the selectors it rendered. */
export interface SourceCompositionTrace {
  readonly classNames: readonly string[];
  readonly candidates: readonly string[];
}

/** Mutable source-composition metadata collected by a compiler integration. */
export interface SourceCompositionState {
  readonly classes: ReadonlyMap<string, string>;
  readonly compositionCandidates: Map<string, readonly string[]>;
  readonly traces: SourceCompositionTrace[];
  readonly dev?: boolean;
}

/** Source traces and live-selector sets used to prune dead compositions. */
export interface LiveSourceCompositionState {
  readonly traces: readonly SourceCompositionTrace[];
  readonly liveComposites: ReadonlySet<string>;
  readonly liveFallbackClasses: ReadonlySet<string>;
}
