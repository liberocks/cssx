import type { CssxTheme } from '../theme/theme';
import { classifyUtilityGroup } from '../utilities/registry/classify-utility-group';
import { utilityFallback } from '../utilities/registry/fallback';
import { DIRECTIONAL_CONFLICTS } from '../utilities/registry/semantics-directional-conflicts';
import { structuralUtilityName } from '../utilities/registry/structural-utility-name';
import type { UtilitySemantics } from '../utilities/registry/utility-semantics';
import { candidateScope } from './candidate';
import type { parseCandidate } from './candidate';

/**
 * Maps an already parsed utility to CSSX-owned semantic write domains.
 *
 * @param candidate Parsed static utility string.
 * @returns Semantic write data, or null when CSSX does not support the utility.
 */
export function classifyParsedCandidate(
  candidate: ReturnType<typeof parseCandidate>,
  theme?: CssxTheme,
): UtilitySemantics | null {
  const utility = candidate.utility;
  const group = classifyUtilityGroup(utility);
  const customUtility = theme?.utilities?.[utility];
  if (customUtility) {
    if (group && structuralUtilityName(group)) {
      throw new Error(
        `CSSX @utility "${utility}" at ${customUtility.source.line}:${customUtility.source.column}: structural utility names cannot be redefined.`,
      );
    }
    const customGroup = `custom:${utility}`;
    return { scope: candidateScope(candidate), group: customGroup, conflicts: [customGroup] };
  }
  if (
    group &&
    structuralUtilityName(group) &&
    (candidate.variants.length > 0 || candidate.important || candidate.negative)
  ) {
    return null;
  }
  const fallback = group ? undefined : utilityFallback(candidate.raw);
  if (!group && !fallback) {
    return null;
  }
  return {
    scope: candidateScope(candidate),
    group: group ?? fallback!.group,
    conflicts: group
      ? structuralUtilityName(group)
        ? [group]
        : (DIRECTIONAL_CONFLICTS[group] ?? [group])
      : [fallback!.group],
  };
}
