import { cssxCustomVariantDiagnostic } from './cssx-custom-variant-diagnostic';
import { cssxUtilityDiagnostic } from './cssx-utility-diagnostic';
import { extractThemeKeyframes } from './extract-theme-keyframes';
import { parseCssxCustomVariant } from './parse-cssx-custom-variant';
import { parseCssxUtility } from './parse-cssx-utility';
import { parseThemeDeclarations } from './parse-theme-declarations';
import { readCssxUtilityBlock } from './read-cssx-utility-block';
import { readThemeBalancedBlock } from './read-theme-balanced-block';
import { readThemeModifier } from './read-theme-modifier';
import { skipThemeWhitespaceAndComments } from './skip-theme-whitespace-and-comments';
import { DEFAULT_THEME } from './theme-defaults';
import { DEFAULT_KEYFRAMES } from './theme-keyframes';
import type { CssxCustomVariant, CssxTheme, CssxUtilityDefinition, ThemeOutputMode } from './theme-types';

/** Maximum accepted CSS source length for a theme. */
const MAX_THEME_LENGTH = 131_072;

/** Immutable default theme returned when no theme source is provided. */
const DEFAULT_CSSX_THEME: CssxTheme = Object.freeze({
  tokens: Object.freeze({ ...DEFAULT_THEME }),
  keyframes: Object.freeze({ ...DEFAULT_KEYFRAMES }),
  mode: 'inline',
  prefix: '',
  utilities: Object.freeze({}),
  customVariants: Object.freeze({}),
});

/**
 * Parses CSSX `@theme` blocks and combines them with the built-in theme.
 *
 * Parsing is deliberately narrow: only top-level theme blocks, utilities,
 * custom selector variants, declarations, namespace resets, and validated
 * keyframes are accepted. The result is frozen so every later compilation
 * phase reads one stable theme snapshot.
 *
 * @param source Optional CSSX theme source.
 * @returns Resolved immutable theme data.
 */
export function parseTheme(source = ''): CssxTheme {
  if (source.length > MAX_THEME_LENGTH) {
    throw new Error('CSSX theme input exceeds the 128 KiB limit.');
  }
  if (!source.trim()) {
    return DEFAULT_CSSX_THEME;
  }
  const tokens: Record<string, string> = { ...DEFAULT_THEME };
  const keyframes: Record<string, string> = { ...DEFAULT_KEYFRAMES };
  const utilities: Record<string, CssxUtilityDefinition> = Object.create(null) as Record<string, CssxUtilityDefinition>;
  const customVariants: Record<string, CssxCustomVariant> = Object.create(null) as Record<string, CssxCustomVariant>;
  let mode: ThemeOutputMode = 'inline';
  let prefix = '';
  let configuredOutput: string | undefined;

  let index = 0;
  while (index < source.length) {
    index = skipThemeWhitespaceAndComments(source, index);
    if (index >= source.length) {
      break;
    }
    const utilityEnd = index + '@utility'.length;
    if (source.startsWith('@utility', index) && (utilityEnd === source.length || /[\s{]/.test(source[utilityEnd]!))) {
      const directiveOffset = index;
      index += '@utility'.length;
      index = skipThemeWhitespaceAndComments(source, index);
      const nameMatch = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*/.exec(source.slice(index));
      if (!nameMatch || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(nameMatch[0])) {
        throw cssxUtilityDiagnostic(source, directiveOffset, '<invalid>', 'expected a lowercase static utility name');
      }
      const name = nameMatch[0];
      index += name.length;
      index = skipThemeWhitespaceAndComments(source, index);
      if (source[index] !== '{') {
        throw cssxUtilityDiagnostic(source, index, name, 'expected "{" after the utility name');
      }
      const block = readCssxUtilityBlock(source, index, source, name);
      const existing = utilities[name];
      if (existing) {
        throw cssxUtilityDiagnostic(
          source,
          directiveOffset,
          name,
          `is defined more than once; the first definition is at ${existing.source.line}:${existing.source.column}`,
        );
      }
      utilities[name] = parseCssxUtility(name, block.content, source, index + 1, directiveOffset);
      index = block.end;
      continue;
    }
    const customVariantEnd = index + '@custom-variant'.length;
    if (
      source.startsWith('@custom-variant', index) &&
      (customVariantEnd === source.length || /[\s(]/.test(source[customVariantEnd]!))
    ) {
      const parsed = parseCssxCustomVariant(source, index);
      const existing = customVariants[parsed.definition.name];
      if (existing) {
        throw new Error(
          `CSSX @custom-variant "${parsed.definition.name}" at ${parsed.definition.source.line}:${parsed.definition.source.column}: is defined more than once; the first definition is at ${existing.source.line}:${existing.source.column}.`,
        );
      }
      customVariants[parsed.definition.name] = parsed.definition;
      index = parsed.end;
      continue;
    }
    if (!source.startsWith('@theme', index)) {
      throw new Error('CSSX theme input only accepts @theme and @utility blocks and @custom-variant declarations.');
    }
    index += '@theme'.length;
    index = skipThemeWhitespaceAndComments(source, index);
    const modifier = readThemeModifier(source, index);
    if (modifier) {
      const output = `${modifier.mode}:${modifier.prefix}`;
      if (configuredOutput !== undefined && configuredOutput !== output) {
        throw new Error('CSSX theme blocks cannot use conflicting output modes or prefixes.');
      }
      configuredOutput = output;
      mode = modifier.mode;
      prefix = modifier.prefix;
      index = skipThemeWhitespaceAndComments(source, modifier.end);
    }
    if (source[index] !== '{') {
      throw new Error('Expected "{" after @theme.');
    }
    const block = readThemeBalancedBlock(source, index);
    const declarations = extractThemeKeyframes(block.content, keyframes);
    parseThemeDeclarations(declarations, tokens);
    index = block.end;
  }
  for (const definition of Object.values(customVariants)) {
    for (const tokenName of Object.keys(tokens)) {
      if (!tokenName.startsWith('--breakpoint-')) {
        continue;
      }
      const breakpointName = tokenName.slice('--breakpoint-'.length);
      if (definition.name === breakpointName || definition.name === `max-${breakpointName}`) {
        throw cssxCustomVariantDiagnostic(
          source,
          sourceOffset(source, definition.source),
          definition.name,
          'configured breakpoint names cannot be redefined',
        );
      }
    }
  }
  return Object.freeze({
    tokens: Object.freeze(tokens),
    keyframes: Object.freeze(keyframes),
    mode,
    prefix,
    utilities: Object.freeze(utilities),
    customVariants: Object.freeze(customVariants),
  });
}

/** Converts a stored one-based source location back to its character offset. */
function sourceOffset(source: string, location: { readonly line: number; readonly column: number }): number {
  let offset = 0;
  for (let line = 1; line < location.line; line++) {
    offset = source.indexOf('\n', offset) + 1;
  }
  return offset + location.column - 1;
}
