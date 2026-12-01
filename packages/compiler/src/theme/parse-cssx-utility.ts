import { cssxUtilityDiagnostic } from './cssx-utility-diagnostic';
import { readCssxUtilityBlock } from './read-cssx-utility-block';
import type { CssxUtilityDeclaration, CssxUtilityDefinition } from './theme-types';

/** The next top-level declaration or selector delimiter in one utility block. */
interface UtilityDelimiter {
  readonly index: number;
  readonly value: ';' | '{' | '}' | '';
}

/** Parses one static CSSX utility body using the intentionally limited CSS subset. */
export function parseCssxUtility(
  name: string,
  content: string,
  fullSource: string,
  contentOffset: number,
  directiveOffset: number,
): CssxUtilityDefinition {
  const declarations = parseUtilityRules(name, content, fullSource, contentOffset, '', true);
  if (declarations.length === 0) {
    throw cssxUtilityDiagnostic(
      fullSource,
      directiveOffset,
      name,
      'the definition must contain at least one declaration',
    );
  }
  return Object.freeze({
    name,
    declarations: Object.freeze(declarations),
    source: sourceLocation(fullSource, directiveOffset),
  });

  /** Parses declarations and, when allowed, one selector nesting level. */
  function parseUtilityRules(
    utilityName: string,
    source: string,
    sourceText: string,
    sourceOffset: number,
    selectorSuffix: string,
    allowNestedSelectors: boolean,
  ): CssxUtilityDeclaration[] {
    const parsedDeclarations: CssxUtilityDeclaration[] = [];
    let index = 0;
    while (index < source.length) {
      index = skipWhitespaceAndComments(source, index, sourceText, sourceOffset, utilityName);
      if (index >= source.length) {
        break;
      }
      const start = index;
      const delimiter = findDelimiter(source, start, sourceText, sourceOffset, utilityName);
      const statement = source.slice(start, delimiter.index);
      if (delimiter.value === '{') {
        if (!allowNestedSelectors) {
          throw cssxUtilityDiagnostic(
            sourceText,
            sourceOffset + delimiter.index,
            utilityName,
            'nested selectors can only be one level deep',
          );
        }
        const suffix = parseSelectorSuffix(statement, sourceText, sourceOffset + start, utilityName);
        const block = readCssxUtilityBlock(source, delimiter.index, sourceText, utilityName, sourceOffset);
        const nestedDeclarations = parseUtilityRules(
          utilityName,
          block.content,
          sourceText,
          sourceOffset + delimiter.index + 1,
          suffix,
          false,
        );
        if (nestedDeclarations.length === 0) {
          throw cssxUtilityDiagnostic(
            sourceText,
            sourceOffset + start,
            utilityName,
            'nested selector rules must contain a declaration',
          );
        }
        parsedDeclarations.push(...nestedDeclarations);
        index = block.end;
        continue;
      }
      if (delimiter.value === '}') {
        throw cssxUtilityDiagnostic(
          sourceText,
          sourceOffset + delimiter.index,
          utilityName,
          'contains an unexpected closing brace',
        );
      }
      if (statement.trim()) {
        parsedDeclarations.push(
          parseDeclaration(statement, sourceText, sourceOffset + start, selectorSuffix, utilityName),
        );
      }
      if (delimiter.value === ';') {
        index = delimiter.index + 1;
        continue;
      }
      break;
    }
    return parsedDeclarations;
  }

  /** Finds the next delimiter without treating quoted, bracketed, or functional text as structure. */
  function findDelimiter(
    source: string,
    start: number,
    sourceText: string,
    sourceOffset: number,
    utilityName: string,
  ): UtilityDelimiter {
    let parenthesisDepth = 0;
    let bracketDepth = 0;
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
          throw cssxUtilityDiagnostic(
            sourceText,
            sourceOffset + index,
            utilityName,
            'contains an unterminated comment',
          );
        }
        index = end + 1;
        continue;
      }
      if (character === '"' || character === "'") {
        quote = character;
        continue;
      }
      if (character === '(') {
        parenthesisDepth++;
        continue;
      }
      if (character === ')') {
        parenthesisDepth--;
        if (parenthesisDepth < 0) {
          throw cssxUtilityDiagnostic(
            sourceText,
            sourceOffset + index,
            utilityName,
            'contains an unmatched closing parenthesis',
          );
        }
        continue;
      }
      if (character === '[') {
        bracketDepth++;
        continue;
      }
      if (character === ']') {
        bracketDepth--;
        if (bracketDepth < 0) {
          throw cssxUtilityDiagnostic(
            sourceText,
            sourceOffset + index,
            utilityName,
            'contains an unmatched closing bracket',
          );
        }
        continue;
      }
      if (parenthesisDepth !== 0 || bracketDepth !== 0) {
        continue;
      }
      if (character === ';' || character === '{' || character === '}') {
        return { index, value: character };
      }
    }
    if (quote || escaped || parenthesisDepth !== 0 || bracketDepth !== 0) {
      throw cssxUtilityDiagnostic(
        sourceText,
        sourceOffset + start,
        utilityName,
        'contains an unterminated string or unbalanced value',
      );
    }
    return { index: source.length, value: '' };
  }

  /** Validates and freezes one declaration in a utility definition. */
  function parseDeclaration(
    statement: string,
    sourceText: string,
    sourceOffset: number,
    selectorSuffix: string,
    utilityName: string,
  ): CssxUtilityDeclaration {
    const separator = statement.indexOf(':');
    const property = separator === -1 ? '' : statement.slice(0, separator).trim();
    const value = separator === -1 ? '' : statement.slice(separator + 1).trim();
    if (!/^(?:--[a-z_][a-z0-9_-]*|-?[a-z][a-z0-9-]*)$/i.test(property) || !value) {
      throw cssxUtilityDiagnostic(
        sourceText,
        sourceOffset,
        utilityName,
        `contains an invalid declaration "${statement.trim()}"`,
      );
    }
    const normalizedProperty = property.startsWith('--') ? property : property.toLowerCase();
    return Object.freeze({
      property: normalizedProperty,
      value,
      ...(selectorSuffix ? { selectorSuffix } : {}),
    });
  }

  /** Validates one supported `&` selector and returns its suffix. */
  function parseSelectorSuffix(
    statement: string,
    sourceText: string,
    sourceOffset: number,
    utilityName: string,
  ): string {
    const selector = statement.trim();
    const occurrences = selector.match(/&/g)?.length ?? 0;
    if (
      occurrences !== 1 ||
      !selector.startsWith('&') ||
      /[{},;@\\]/.test(selector) ||
      !/^[&\s\w\-[\].:#"'>+~*()=|^$]+$/.test(selector)
    ) {
      throw cssxUtilityDiagnostic(
        sourceText,
        sourceOffset,
        utilityName,
        'nested selectors must start with one "&" and use the supported static selector syntax',
      );
    }
    return selector.slice(1);
  }

  /** Skips comments and whitespace between utility rules. */
  function skipWhitespaceAndComments(
    source: string,
    start: number,
    sourceText: string,
    sourceOffset: number,
    utilityName: string,
  ): number {
    let index = start;
    while (index < source.length) {
      if (/\s/.test(source[index]!)) {
        index++;
        continue;
      }
      if (source.startsWith('/*', index)) {
        const end = source.indexOf('*/', index + 2);
        if (end === -1) {
          throw cssxUtilityDiagnostic(
            sourceText,
            sourceOffset + index,
            utilityName,
            'contains an unterminated comment',
          );
        }
        index = end + 2;
        continue;
      }
      break;
    }
    return index;
  }

  /** Converts a character offset to a one-based source location. */
  function sourceLocation(source: string, offset: number): { readonly line: number; readonly column: number } {
    const prefix = source.slice(0, offset);
    const lineBreak = prefix.lastIndexOf('\n');
    return { line: prefix.split('\n').length, column: prefix.length - lineBreak };
  }
}
