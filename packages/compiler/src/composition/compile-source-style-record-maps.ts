import { packedAtomicClasses } from '../atoms/packed-atomic-classes';
import type { CompiledCandidate } from '../compiler/compile-candidates';
import type { StyleMapCandidates } from './collect-style-map-candidates';
import type { CompiledStyleRecordMaps } from './compiled-style-record-maps';
import { createStyleMapCompositionRecords } from './create-style-map-composition-records';
import { encodeSourceCandidate } from './encode-source-candidate';
import { sourceClassNameFor } from './source-class-name-for';
import { sourceClassesForComposition } from './source-classes-for-composition';

/** Keeps source names in class attributes while retaining each atom's conflict information. */
export function compileSourceStyleRecordMaps(
  candidatesByMap: StyleMapCandidates,
  compiledCandidates: ReadonlyMap<string, CompiledCandidate>,
): CompiledStyleRecordMaps {
  const classes: Record<string, string> = Object.create(null) as Record<string, string>;
  const symbols: Record<string, readonly string[]> = Object.create(null) as Record<string, readonly string[]>;
  for (const [candidate, compiled] of compiledCandidates) {
    const sourceClassName = sourceClassNameFor(candidate);
    // Multi-atom utilities need independent selectors so a later utility can replace
    // one declaration without restoring the other declarations from the source rule.
    const atomClasses =
      compiled.atoms.length > 1 && compiled.fallbackCss === undefined
        ? compiled.atoms.map((_, index) => `cssx-dev-atom-${encodeSourceCandidate(candidate)}-${index}`)
        : compiled.atoms.map(() => sourceClassName);
    classes[candidate] = atomClasses.join(' ') || sourceClassName;
    symbols[candidate] = atomClasses;
  }
  const { recordsByMap } = createStyleMapCompositionRecords(candidatesByMap, compiledCandidates, symbols);
  const composites = {};
  const styleMaps = Object.fromEntries(
    Object.entries(candidatesByMap).map(([mapName, candidates]) => {
      const styles = Object.fromEntries(
        Object.entries(recordsByMap[mapName]!).map(([name, records]) => [
          name,
          {
            $$css: 2 as const,
            c: sourceClassesForComposition(
              candidates[name]!,
              classes,
              compiledCandidates,
              packedAtomicClasses(records),
            ),
            _: records,
          },
        ]),
      );
      const classNames = Object.fromEntries(Object.entries(styles).map(([name, style]) => [name, style.c]));
      return [mapName, { styles, classes, candidates, classNames, composites }];
    }),
  );
  return { styleMaps, classes, composites };
}
