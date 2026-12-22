import { packedAtomicClasses } from '../atoms/packed-atomic-classes';
import type { CompiledCandidate } from '../compiler/compile-candidates';
import type { StyleMapCandidates } from './collect-style-map-candidates';
import type { CompiledStyleRecordMaps } from './compiled-style-record-maps';
import { createStyleMapCompositionRecords } from './create-style-map-composition-records';

/** Keeps source names in class attributes while retaining each atom's conflict information. */
export function compileSourceStyleRecordMaps(
  candidatesByMap: StyleMapCandidates,
  compiledCandidates: ReadonlyMap<string, CompiledCandidate>,
): CompiledStyleRecordMaps {
  const classes = Object.fromEntries(
    [...compiledCandidates].map(([candidate]) => [
      candidate,
      // HTML splits class tokens at whitespace. Encode such candidates reversibly.
      /\s/u.test(candidate)
        ? `cssx-dev-${Array.from(candidate, (character) => character.codePointAt(0)!.toString(16)).join('-')}`
        : candidate,
    ]),
  );
  const symbols = Object.fromEntries(
    [...compiledCandidates].map(([candidate, compiled]) => [candidate, compiled.atoms.map(() => classes[candidate]!)]),
  );
  const { recordsByMap } = createStyleMapCompositionRecords(candidatesByMap, compiledCandidates, symbols);
  const composites = {};
  const styleMaps = Object.fromEntries(
    Object.entries(candidatesByMap).map(([mapName, candidates]) => {
      const styles = Object.fromEntries(
        Object.entries(recordsByMap[mapName]!).map(([name, records]) => [
          name,
          { $$css: 2 as const, c: [...new Set(packedAtomicClasses(records))].join(' '), _: records },
        ]),
      );
      const classNames = Object.fromEntries(Object.entries(styles).map(([name, style]) => [name, style.c]));
      return [mapName, { styles, classes, candidates, classNames, composites }];
    }),
  );
  return { styleMaps, classes, composites };
}
