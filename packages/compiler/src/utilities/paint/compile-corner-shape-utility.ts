import type { UtilityDeclaration } from '../registry/utility-types';
import { hasMalformedCssValue } from '../values/has-malformed-css-value';
import { resolveArbitraryCssValue } from '../values/utility-resolvers';

/** URL names accepted after CSS escaping and comment removal. */
const CSS_URL_FUNCTION =
  /(?:^|[^A-Za-z0-9_-])(?:u|\\u|\\0{0,4}75(?:\r\n|[ \t\n\f\r])?)(?:r|\\r|\\0{0,4}72(?:\r\n|[ \t\n\f\r])?)(?:l|\\l|\\0{0,4}6c(?:\r\n|[ \t\n\f\r])?)\(/i;

/** Maps the CSSX position abbreviations to the physical corner longhands. */
const CORNER_PROPERTIES = {
  tl: 'corner-top-left-shape',
  tr: 'corner-top-right-shape',
  bl: 'corner-bottom-left-shape',
  br: 'corner-bottom-right-shape',
} as const;

/** Common shape keywords and CSS-wide values accepted by corner-shape. */
const CORNER_VALUES = new Set([
  'round',
  'scoop',
  'bevel',
  'notch',
  'square',
  'squircle',
  'inherit',
  'initial',
  'revert',
  'revert-layer',
  'unset',
]);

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
    if (
      !value.trim() ||
      /[{};]/.test(value) ||
      hasMalformedCssValue(value) ||
      CSS_URL_FUNCTION.test(value.replace(/\/\*[\s\S]*?\*\//g, ''))
    ) {
      return null;
    }

    return { property, value };
  }

  if (CORNER_VALUES.has(rawValue)) {
    return { property, value: rawValue };
  }

  return null;
}
