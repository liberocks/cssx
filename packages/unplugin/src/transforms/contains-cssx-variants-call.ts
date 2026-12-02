/** Detects recipe API source that must use the full CSSX compiler transform. */
export function containsCssxVariantsCall(source: string, importSource: string): boolean {
  if (!source.includes(importSource)) {
    return false;
  }
  return hasVariantsImportSpecifier(source) || /\.\s*variants\s*\(/.test(source) || /\bvariants\s*\(/.test(source);
}

/** Detects a named `variants` import without a backtracking-heavy whitespace expression. */
function hasVariantsImportSpecifier(source: string): boolean {
  let index = source.indexOf('variants');
  while (index !== -1) {
    const before = source[index - 1];
    const after = source[index + 'variants'.length];
    if (!isIdentifierCharacter(before) && !isIdentifierCharacter(after)) {
      let cursor = skipWhitespace(source, index + 'variants'.length);
      if (source.startsWith('as', cursor) && isWhitespace(source[cursor + 2])) {
        cursor = skipWhitespace(source, cursor + 2);
        if (!isIdentifierStart(source[cursor])) {
          index = source.indexOf('variants', index + 'variants'.length);
          continue;
        }
        cursor += 1;
        while (isIdentifierCharacter(source[cursor])) {
          cursor += 1;
        }
        cursor = skipWhitespace(source, cursor);
      }
      if (source[cursor] === ',' || source[cursor] === '}') {
        return true;
      }
    }
    index = source.indexOf('variants', index + 'variants'.length);
  }
  return false;
}

/** Advances past whitespace and returns the first non-whitespace index. */
function skipWhitespace(source: string, index: number): number {
  while (isWhitespace(source[index])) {
    index += 1;
  }
  return index;
}

/** Reports whether a character is whitespace. */
function isWhitespace(character: string | undefined): boolean {
  return character !== undefined && character.trim().length === 0;
}

/** Reports whether a character can begin an ASCII JavaScript identifier. */
function isIdentifierStart(character: string | undefined): boolean {
  if (character === undefined) {
    return false;
  }
  const code = character.charCodeAt(0);
  return code === 36 || code === 95 || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

/** Reports whether a character can continue an ASCII JavaScript identifier. */
function isIdentifierCharacter(character: string | undefined): boolean {
  if (character === undefined) {
    return false;
  }
  const code = character.charCodeAt(0);
  return (
    code === 36 ||
    code === 95 ||
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122)
  );
}
