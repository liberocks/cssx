import { compareReusableGroups } from './compare-reusable-groups';
import type { ReusableGroup } from './reusability';

/**
 * Selects transfer-positive groups automatically or raw-score groups within a manual budget.
 *
 * @param groups Reusable groups that may be selected.
 * @param totalAtomOccurrences Total winning atom occurrences across all styles.
 * @param budget Coverage budget as a number from 0 through 100 or `'auto'`.
 * @returns Groups selected by the transfer estimate or coverage budget.
 */
export function selectReusableGroups(
  groups: readonly ReusableGroup[],
  totalAtomOccurrences: number,
  budget: number | 'auto',
): readonly ReusableGroup[] {
  if (budget === 'auto') {
    return groups
      .filter((group) => estimateCompressedTransferGain(group) > 0)
      .sort(
        (left, right) =>
          estimateCompressedTransferGain(right) - estimateCompressedTransferGain(left) ||
          compareReusableGroups(left, right),
      );
  }
  const eligible = groups.filter(
    (group) => group.score > 0 || (group.atomicClasses.length === 1 && group.compositionIndexes.length >= 3),
  );
  const limit = Math.floor((totalAtomOccurrences * budget) / 100);
  const selected: ReusableGroup[] = [];
  let coverage = 0;
  for (const group of eligible) {
    if (coverage + group.coverage > limit) {
      continue;
    }
    selected.push(group);
    coverage += group.coverage;
  }
  return selected;
}

/**
 * Estimates savings across the runtime class record and rendered HTML.
 *
 * Each use saves the replaced class tokens in both representations. Each
 * emitted atom rule pays for one selector alias; this is a bounded token model
 * for Brotli-oriented selection, not a substitute for the artifact benchmarks.
 */
function estimateCompressedTransferGain(group: ReusableGroup): number {
  const atomCount = group.atomicClasses.length;
  const useCount = group.compositionIndexes.length;
  return 2 * useCount * (atomCount - 1) - atomCount;
}
