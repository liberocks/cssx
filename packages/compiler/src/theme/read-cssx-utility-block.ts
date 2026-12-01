import { cssxUtilityDiagnostic } from './cssx-utility-diagnostic';

/** Content and the closing offset for one nested CSS utility block. */
export interface CssxUtilityBlock {
  readonly content: string;
  readonly end: number;
}

/** Reads a CSS block while ignoring braces inside strings and comments. */
export function readCssxUtilityBlock(
  source: string,
  start: number,
  fullSource: string,
  name: string,
  sourceOffset = 0,
): CssxUtilityBlock {
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = start; index < source.length; index++) {
    const character = source[index]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (quote) {
      if (character === quote) {
        quote = '';
      }
      continue;
    }
    if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2);
      if (end === -1) {
        throw cssxUtilityDiagnostic(fullSource, sourceOffset + index, name, 'contains an unterminated comment');
      }
      index = end + 1;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '{') {
      depth++;
      continue;
    }
    if (character === '}') {
      depth--;
      if (depth === 0) {
        return { content: source.slice(start + 1, index), end: index + 1 };
      }
    }
  }
  throw cssxUtilityDiagnostic(fullSource, sourceOffset + start, name, 'has an unterminated block');
}
