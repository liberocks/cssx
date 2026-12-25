import type { UtilityDeclaration } from '../registry/utility-types';
import { hasUnterminatedCssComment } from '../values/has-unterminated-css-comment';
import { resolveArbitraryCssValue } from '../values/utility-resolvers';

/** Maps the CSSX position abbreviations to the physical corner longhands. */
const CORNER_PROPERTIES = {
  tl: 'corner-top-left-shape',
  tr: 'corner-top-right-shape',
  bl: 'corner-bottom-left-shape',
  br: 'corner-bottom-right-shape',
} as const;

/** Fixed common values for the corner-shape value type. */
const SHAPE_KEYWORDS = new Set(['round', 'scoop', 'bevel', 'notch', 'square', 'squircle']);
/** CSS-wide values accepted by every corner-shape property. */
const CSS_WIDE_KEYWORDS = new Set(['inherit', 'initial', 'revert', 'revert-layer', 'unset']);

/**
 * Compiles a corner-shape shorthand or physical corner shape utility.
 *
 * @param utility Utility name without variants.
 * @param negative Whether the utility has a negative modifier.
 * @returns The declaration, or null when the utility is unsupported.
 */
export function compileCornerShapeUtility(utility: string, negative: boolean): UtilityDeclaration | null {
  if (negative) {
    return null;
  }

  const match = /^corner-(?:(tl|tr|bl|br)-)?([\s\S]+)$/.exec(utility);
  if (!match) {
    return null;
  }

  const position = match[1] as keyof typeof CORNER_PROPERTIES | undefined;
  const rawValue = match[2]!;
  const property = position ? CORNER_PROPERTIES[position] : 'corner-shape';
  const isBracketed = rawValue.startsWith('[') && rawValue.endsWith(']');
  const isVariableShorthand = rawValue.startsWith('(') && rawValue.endsWith(')');

  if (isBracketed || isVariableShorthand) {
    if (/^\(\s*\)$/.test(rawValue)) {
      return null;
    }

    const value = resolveArbitraryCssValue(rawValue);
    if (!value.trim() || /[{};]/.test(value) || hasUnterminatedCssComment(value)) {
      return null;
    }

    return { property, value };
  }

  if (SHAPE_KEYWORDS.has(rawValue) || CSS_WIDE_KEYWORDS.has(rawValue)) {
    return { property, value: rawValue };
  }

  return null;
}
