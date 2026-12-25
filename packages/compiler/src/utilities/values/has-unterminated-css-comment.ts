/**
 * Checks whether a CSS value has a comment opener without a matching terminator.
 *
 * @param value Decoded CSS value.
 * @returns Whether the value ends with an unterminated CSS comment.
 */
export function hasUnterminatedCssComment(value: string): boolean {
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < value.length; index++) {
    const character = value[index]!;
    if (quote) {
      if (character === '\\') {
        index++;
      } else if (character === quote) {
        quote = null;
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
    }
  }
  return false;
}
