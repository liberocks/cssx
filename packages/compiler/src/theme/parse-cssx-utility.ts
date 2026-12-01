import type { CssxUtilityDeclaration, CssxUtilityDefinition, CssxUtilitySourceLocation } from './theme-types';

interface UtilityBlock {
  readonly content: string;
  readonly end: number;
}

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
    throw utilityError(fullSource, directiveOffset, name, 'the definition must contain at least one declaration');
  }
  return Object.freeze({
    name,
    declarations: Object.freeze(declarations),
    source: sourceLocation(fullSource, directiveOffset),
  });
}

/** Reads a CSS block while ignoring braces inside strings, comments, and functions. */
export function readCssxUtilityBlock(source: string, start: number, fullSource: string, name: string): UtilityBlock {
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
        throw utilityError(fullSource, index, name, 'contains an unterminated comment');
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
  throw utilityError(fullSource, start, name, 'has an unterminated block');
}

/** Produces the same stable, source-located format for every utility parser error. */
export function cssxUtilityDiagnostic(source: string, offset: number, name: string, message: string): Error {
  return utilityError(source, offset, name, message);
}

function parseUtilityRules(
  name: string,
  source: string,
  fullSource: string,
  sourceOffset: number,
  selectorSuffix: string,
  allowNestedSelectors: boolean,
): CssxUtilityDeclaration[] {
  const declarations: CssxUtilityDeclaration[] = [];
  let index = 0;
  while (index < source.length) {
    index = skipWhitespaceAndComments(source, index, fullSource, sourceOffset, name);
    if (index >= source.length) {
      break;
    }
    const start = index;
    const delimiter = findDelimiter(source, start, fullSource, sourceOffset, name);
    const statement = source.slice(start, delimiter.index);
    if (delimiter.value === '{') {
      if (!allowNestedSelectors) {
        throw utilityError(
          fullSource,
          sourceOffset + delimiter.index,
          name,
          'nested selectors can only be one level deep',
        );
      }
      const suffix = parseSelectorSuffix(statement, fullSource, sourceOffset + start, name);
      const block = readCssxUtilityBlock(source, delimiter.index, fullSource, name);
      const nestedDeclarations = parseUtilityRules(
        name,
        block.content,
        fullSource,
        sourceOffset + delimiter.index + 1,
        suffix,
        false,
      );
      if (nestedDeclarations.length === 0) {
        throw utilityError(fullSource, sourceOffset + start, name, 'nested selector rules must contain a declaration');
      }
      declarations.push(...nestedDeclarations);
      index = block.end;
      continue;
    }
    if (delimiter.value === '}') {
      throw utilityError(fullSource, sourceOffset + delimiter.index, name, 'contains an unexpected closing brace');
    }
    if (statement.trim()) {
      declarations.push(parseDeclaration(statement, fullSource, sourceOffset + start, selectorSuffix, name));
    }
    if (delimiter.value === ';') {
      index = delimiter.index + 1;
      continue;
    }
    break;
  }
  return declarations;
}

function findDelimiter(
  source: string,
  start: number,
  fullSource: string,
  sourceOffset: number,
  name: string,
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
        throw utilityError(fullSource, sourceOffset + index, name, 'contains an unterminated comment');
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
        throw utilityError(fullSource, sourceOffset + index, name, 'contains an unmatched closing parenthesis');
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
        throw utilityError(fullSource, sourceOffset + index, name, 'contains an unmatched closing bracket');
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
    throw utilityError(fullSource, sourceOffset + start, name, 'contains an unterminated string or unbalanced value');
  }
  return { index: source.length, value: '' };
}

function parseDeclaration(
  statement: string,
  fullSource: string,
  sourceOffset: number,
  selectorSuffix: string,
  name: string,
): CssxUtilityDeclaration {
  const separator = statement.indexOf(':');
  const property = separator === -1 ? '' : statement.slice(0, separator).trim();
  const value = separator === -1 ? '' : statement.slice(separator + 1).trim();
  if (!/^(?:--[a-z_][a-z0-9_-]*|-?[a-z][a-z0-9-]*)$/i.test(property) || !value) {
    throw utilityError(fullSource, sourceOffset, name, `contains an invalid declaration "${statement.trim()}"`);
  }
  const normalizedProperty = property.startsWith('--') ? property : property.toLowerCase();
  return Object.freeze({
    property: normalizedProperty,
    value,
    ...(selectorSuffix ? { selectorSuffix } : {}),
  });
}

function parseSelectorSuffix(statement: string, fullSource: string, sourceOffset: number, name: string): string {
  const selector = statement.trim();
  const occurrences = selector.match(/&/g)?.length ?? 0;
  if (
    occurrences !== 1 ||
    !selector.startsWith('&') ||
    /[{};@\\]/.test(selector) ||
    !/^[&\s\w\-[\].:#"'>+~*(),=|^$]+$/.test(selector)
  ) {
    throw utilityError(
      fullSource,
      sourceOffset,
      name,
      'nested selectors must start with one "&" and use the supported static selector syntax',
    );
  }
  return selector.slice(1);
}

function skipWhitespaceAndComments(
  source: string,
  start: number,
  fullSource: string,
  sourceOffset: number,
  name: string,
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
        throw utilityError(fullSource, sourceOffset + index, name, 'contains an unterminated comment');
      }
      index = end + 2;
      continue;
    }
    break;
  }
  return index;
}

function sourceLocation(source: string, offset: number): CssxUtilitySourceLocation {
  const prefix = source.slice(0, offset);
  const lineBreak = prefix.lastIndexOf('\n');
  return { line: prefix.split('\n').length, column: prefix.length - lineBreak };
}

function utilityError(source: string, offset: number, name: string, message: string): Error {
  const location = sourceLocation(source, offset);
  return new Error(`CSSX @utility "${name}" at ${location.line}:${location.column}: ${message}.`);
}
