/**
 * Checks whether a decoded CSS value has unbalanced strings, comments, or parentheses.
 *
 * @param value Decoded CSS value.
 * @returns Whether the value is structurally malformed.
 */
export function hasMalformedCssValue(value: string): boolean {
  let quote: '"' | "'" | null = null;
  let parentheses = 0;
  for (let index = 0; index < value.length; index++) {
    const character = value[index]!;
    if (quote) {
      if (character === '\\') {
        if (index + 1 === value.length) {
          return true;
        }
        index++;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }

    if (character === '\\') {
      if (index + 1 === value.length) {
        return true;
      }
      index++;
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
    if (character === '(') {
      parentheses++;
    } else if (character === ')') {
      parentheses--;
      if (parentheses < 0) {
        return true;
      }
    }
  }
  return quote !== null || parentheses !== 0;
}
