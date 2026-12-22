import { packedAtomicClasses } from '../atoms/packed-atomic-classes';
import type { CompiledStyle } from '../shared/compiled-style';
import { recordComposition } from './record-class-composition';
import type { SourceCompositionState } from './source-composition-types';

/** Preserves authored classes while retaining only helper atoms that survived composition. */
export function composeSource(styles: readonly CompiledStyle[], state: SourceCompositionState): string {
  const packedClasses = [...new Set(packedAtomicClasses(styles.flatMap((style) => style._)))];
  const packed = new Set(packedClasses);
  const candidates = [
    ...new Set(
      styles.flatMap((style) =>
        style.c.split(/\s+/).flatMap((className) => state.compositionCandidates.get(className) ?? []),
      ),
    ),
  ];
  const authoredNames = candidates.filter((candidate) => {
    const generatedClasses = (state.classes.get(candidate) ?? candidate).split(/\s+/);
    return (
      !/\s/u.test(candidate) &&
      !generatedClasses.includes(candidate) &&
      generatedClasses.some((generatedClass) => packed.has(generatedClass))
    );
  });
  const className = [...new Set([...authoredNames, ...packedClasses])].join(' ');
  recordComposition(className, candidates, state);
  return className;
}
