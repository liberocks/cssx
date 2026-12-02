import { compositeIdentity } from './composite-identity';
import type { ReusableGroup } from './reusability';

/**
 * Orders reusable fragments deterministically by the existing score policy.
 *
 * @param left First reusable group to compare.
 * @param right Second reusable group to compare.
 * @returns Negative, zero, or positive when `left` sorts before, with, or after `right`.
 */
export function compareReusableGroups(left: ReusableGroup, right: ReusableGroup): number {
  const scoreDifference = right.score - left.score;
  if (scoreDifference !== 0) {
    return scoreDifference;
  }
  const coverageDifference = right.coverage - left.coverage;
  if (coverageDifference !== 0) {
    return coverageDifference;
  }
  const leftIdentity = compositeIdentity(left.atomicClasses);
  const rightIdentity = compositeIdentity(right.atomicClasses);
  return leftIdentity < rightIdentity ? -1 : leftIdentity > rightIdentity ? 1 : 0;
}
