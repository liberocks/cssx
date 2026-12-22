import type { CompiledCandidate } from '../compiler/compile-candidates';

/** Keeps authored tokens visible while returning only helper atoms that survived composition. */
export function sourceClassesForComposition(
  candidates: readonly string[],
  classes: Readonly<Record<string, string>>,
  compiledCandidates: ReadonlyMap<string, CompiledCandidate>,
  packedClasses: readonly string[],
): string {
  const packed = new Set(packedClasses);
  const sourceClasses = candidates.filter((candidate) => {
    const compiled = compiledCandidates.get(candidate)!;
    return (
      compiled.atoms.length > 0 &&
      !/\s/u.test(candidate) &&
      classes[candidate]!.split(/\s+/).some((className) => packed.has(className))
    );
  });
  return [...new Set([...sourceClasses, ...packedClasses])].join(' ');
}
