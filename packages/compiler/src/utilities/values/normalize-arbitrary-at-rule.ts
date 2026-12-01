import { resolveArbitraryCssValue } from '../../shared/resolve-arbitrary-css-value';

/**
 * Validates and normalizes a supported arbitrary media, supports, or container rule.
 *
 * @param value Arbitrary at-rule text without brackets.
 * @returns Normalized at-rule.
 * @throws When the rule type or condition is missing.
 */
export function normalizeArbitraryAtRule(value: string): string {
  const match = /^@(supports|media|container)\s*(.*)$/.exec(value);
  const kind = match?.[1];
  const condition = match?.[2]?.trim();
  if (!kind || !condition) {
    throw new Error(`Invalid CSSX arbitrary at-rule variant "[${value}]".`);
  }
  return `@${kind} ${resolveArbitraryCssValue(`[${condition}]`)}`;
}
