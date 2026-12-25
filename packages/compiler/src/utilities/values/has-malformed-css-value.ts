/** URL function names in CSS source, including common escaped spellings. */
const CSS_URL_FUNCTION =
  /^(?:u|\\u|\\0{0,4}75(?:\r\n|[ \t\n\f\r])?)(?:r|\\r|\\0{0,4}72(?:\r\n|[ \t\n\f\r])?)(?:l|\\l|\\0{0,4}6c(?:\r\n|[ \t\n\f\r])?)\(/i;

/**
 * Checks whether a decoded corner-shape value has unsafe strings, comments, delimiters, or URL functions.
 *
 * @param value Decoded CSS value.
 * @returns Whether the value is structurally malformed.
 */
export function hasMalformedCssValue(value: string): boolean {
  let quote: '"' | "'" | null = null;
  const closers: (')' | ']')[] = [];
  for (let index = 0; index < value.length; index++) {
    const character = value[index]!;
    if (quote) {
      if (character === '\\') {
        if (index + 1 === value.length) {
          return true;
        }
        const escaped = value[++index]!;
        if (escaped === '\r') {
          if (value[index + 1] === '\n') {
            index++;
          }
        } else if (escaped !== '\n' && escaped !== '\f') {
          continue;
        }
        continue;
      }
      if (character === quote) {
        quote = null;
      } else if (character === '\n' || character === '\r' || character === '\f') {
        return true;
      }
      continue;
    }

    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '/' && value[index + 1] === '*') {
      const closeIndex = value.indexOf('*/', index + 2);
      if (closeIndex === -1) {
        return true;
      }
      index = closeIndex + 1;
      continue;
    }
    if (
      (character.toLowerCase() === 'u' || character === '\\') &&
      (index === 0 || !/[A-Za-z0-9_\u0080-\uFFFF-]/.test(value[index - 1]!)) &&
      CSS_URL_FUNCTION.test(value.slice(index))
    ) {
      return true;
    }
    if (character === '\\') {
      if (index + 1 === value.length || /[\n\r\f]/.test(value[index + 1]!)) {
        return true;
      }
      index++;
      continue;
    }
    if (character === '(') {
      closers.push(')');
    } else if (character === '[') {
      closers.push(']');
    } else if (character === ')' || character === ']') {
      if (closers.pop() !== character) {
        return true;
      }
    }
  }
  return quote !== null || closers.length !== 0;
}
