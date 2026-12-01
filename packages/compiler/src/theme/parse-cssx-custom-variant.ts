import { candidateVariantOrder } from '../candidates/compare-candidate-variants';
import { parseSelector } from '../variants/parse-selector';
import { PSEUDO_CLASS_VARIANTS, PSEUDO_ELEMENT_VARIANTS } from '../variants/pseudo-variant-selectors';
import { cssxCustomVariantDiagnostic } from './cssx-custom-variant-diagnostic';
import type { CssxCustomVariant } from './theme-types';

/** Names whose compiler normalization or built-in selector behavior is fixed. */
const RESERVED_VARIANT_NAMES = new Set([
  ...candidateVariantOrder.keys(),
  ...Object.keys(PSEUDO_CLASS_VARIANTS),
  ...Object.keys(PSEUDO_ELEMENT_VARIANTS),
  'ltr',
  'rtl',
]);

/** Parsed custom variant and the source offset following its declaration. */
export interface ParsedCssxCustomVariant {
  readonly definition: CssxCustomVariant;
  readonly end: number;
}

/** Reads and validates one project-defined selector variant. */
export function parseCssxCustomVariant(source: string, directiveOffset: number): ParsedCssxCustomVariant {
  let index = skipTrivia(source, directiveOffset + '@custom-variant'.length, '<invalid>');
  const match = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*/.exec(source.slice(index));
  if (!match) {
    throw cssxCustomVariantDiagnostic(source, directiveOffset, '<invalid>', 'expected a lowercase static variant name');
  }
  const name = match[0];
  if (RESERVED_VARIANT_NAMES.has(name)) {
    throw cssxCustomVariantDiagnostic(
      source,
      directiveOffset,
      name,
      'built-in variant names cannot be redefined because their ordering and selector behavior are fixed',
    );
  }
  index += name.length;
  index = skipTrivia(source, index, name);
  if (source[index] !== '(') {
    throw cssxCustomVariantDiagnostic(source, index, name, 'expected "(" before the selector template');
  }

  const openingOffset = index;
  const closingOffset = readSelectorTemplateEnd(source, openingOffset, name, directiveOffset);
  const selector = source.slice(openingOffset + 1, closingOffset).trim();
  validateSelectorTemplate(source, selector, openingOffset + 1, name, directiveOffset);

  index = skipTrivia(source, closingOffset + 1, name);
  if (source[index] !== ';') {
    throw cssxCustomVariantDiagnostic(source, index, name, 'expected ";" after the selector template');
  }

  return {
    definition: Object.freeze({ name, selector, source: sourceLocation(source, directiveOffset) }),
    end: index + 1,
  };
}

/** Finds the matching outer parenthesis while preserving strings and attributes. */
function readSelectorTemplateEnd(source: string, openingOffset: number, name: string, directiveOffset: number): number {
  let parentheses = 1;
  let brackets = 0;
  let quote = '';
  let escaped = false;

  for (let index = openingOffset + 1; index < source.length; index++) {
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
        throw cssxCustomVariantDiagnostic(source, index, name, 'contains an unterminated comment');
      }
      index = end + 1;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '[') {
      brackets++;
      continue;
    }
    if (character === ']') {
      brackets--;
      if (brackets < 0) {
        throw cssxCustomVariantDiagnostic(source, index, name, 'contains an unmatched closing bracket');
      }
      continue;
    }
    if (brackets !== 0) {
      continue;
    }
    if (character === '(') {
      parentheses++;
    } else if (character === ')') {
      parentheses--;
      if (parentheses === 0) {
        return index;
      }
    } else if (character === '{' || character === '}' || character === ';' || character === '@') {
      throw cssxCustomVariantDiagnostic(source, index, name, 'contains unsupported selector syntax');
    }
  }

  const reason = quote
    ? 'contains an unterminated string'
    : brackets !== 0
      ? 'contains an unterminated attribute'
      : 'has an unterminated selector template';
  throw cssxCustomVariantDiagnostic(source, directiveOffset, name, reason);
}

/** Checks the intentionally small selector grammar before storing the template. */
function validateSelectorTemplate(
  source: string,
  selector: string,
  sourceOffset: number,
  name: string,
  directiveOffset: number,
): void {
  if (!selector) {
    throw cssxCustomVariantDiagnostic(source, directiveOffset, name, 'the selector template must not be empty');
  }

  let parsed;
  try {
    parsed = parseSelector(selector);
  } catch {
    throw cssxCustomVariantDiagnostic(source, sourceOffset, name, 'contains a malformed selector');
  }

  const nestingCount = parsed.nodes.filter((node) => node.type === 'nesting').length;
  if (nestingCount !== 1) {
    throw cssxCustomVariantDiagnostic(
      source,
      sourceOffset,
      name,
      'the selector template must contain exactly one real "&"',
    );
  }

  let parentheses = 0;
  let offset = sourceOffset;
  for (const node of parsed.nodes) {
    if (node.type === 'comment') {
      offset += node.value.length;
      continue;
    }
    if (node.type === 'attribute' || node.type === 'string') {
      if (/[\u0000-\u001f\u007f]/.test(node.value)) {
        throw cssxCustomVariantDiagnostic(source, offset, name, 'contains a control character');
      }
      offset += node.value.length;
      continue;
    }
    if (node.type === 'nesting') {
      offset++;
      continue;
    }

    for (let index = 0; index < node.value.length; index++) {
      const character = node.value[index]!;
      if (character === '\\') {
        if (index + 1 >= node.value.length || /[\r\n\f]/.test(node.value[index + 1]!)) {
          throw cssxCustomVariantDiagnostic(source, offset + index, name, 'contains an invalid escape');
        }
        index++;
        continue;
      }
      if (!/[\s\w\-.:#>+~*=|^$%,/()]/.test(character)) {
        throw cssxCustomVariantDiagnostic(source, offset + index, name, 'contains unsupported selector syntax');
      }
      if (character === ',') {
        throw cssxCustomVariantDiagnostic(source, offset + index, name, 'selector lists are not supported');
      }
      if (character === '(') {
        parentheses++;
      } else if (character === ')') {
        parentheses--;
        if (parentheses < 0) {
          throw cssxCustomVariantDiagnostic(source, offset + index, name, 'contains an unmatched closing parenthesis');
        }
      }
    }
    offset += node.value.length;
  }
  if (parentheses !== 0) {
    throw cssxCustomVariantDiagnostic(source, directiveOffset, name, 'contains an unbalanced functional selector');
  }
}

/** Skips CSS whitespace and comments between directive tokens. */
function skipTrivia(source: string, start: number, name: string): number {
  let index = start;
  while (index < source.length) {
    if (/\s/.test(source[index]!)) {
      index++;
      continue;
    }
    if (source.startsWith('/*', index)) {
      const end = source.indexOf('*/', index + 2);
      if (end === -1) {
        throw cssxCustomVariantDiagnostic(source, index, name, 'contains an unterminated comment');
      }
      index = end + 2;
      continue;
    }
    break;
  }
  return index;
}

/** Converts a source offset to one-based line and column numbers. */
function sourceLocation(source: string, offset: number): { readonly line: number; readonly column: number } {
  const prefix = source.slice(0, offset);
  const lineBreak = prefix.lastIndexOf('\n');
  return { line: prefix.split('\n').length, column: prefix.length - lineBreak };
}
