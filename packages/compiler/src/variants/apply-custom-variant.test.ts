import { expect, it } from 'vitest';

import { parseTheme } from '../theme/theme';
import type { CssxTheme } from '../theme/theme';
import { applyCustomVariant } from './apply-custom-variant';
import type { VariantRenderState } from './variant-render-state';

const theme = parseTheme(`
  @custom-variant data-open (&:where([data-state="open"]));
`);

/** Creates an isolated selector state for custom-variant assertions. */
function createState(selector = '.x'): VariantRenderState {
  return { selectors: [selector], selectorSuffix: '', atRules: [], requiresPseudoContent: false };
}

it('substitutes one custom selector marker without changing selector specificity', () => {
  const state = createState();

  expect(applyCustomVariant('data-open', theme, state)).toBe(true);
  expect(state.selectors).toEqual(['.x:where([data-state="open"])']);
});

it('applies custom state variants through group and peer markers without changing marker classes', () => {
  const group = createState();
  const peer = createState();

  expect(applyCustomVariant('group-data-open', theme, group)).toBe(true);
  expect(group.selectors).toEqual([':where(.group:where([data-state="open"])) .x']);
  expect(applyCustomVariant('peer-data-open', theme, peer)).toBe(true);
  expect(peer.selectors).toEqual([':where(.peer:where([data-state="open"])) ~ .x']);
});

it('preserves pseudo-element suffixes on the candidate when applying custom relationships', () => {
  const state = createState();
  state.selectorSuffix = '::before';

  expect(applyCustomVariant('group-data-open', theme, state)).toBe(true);
  expect(state.selectors).toEqual([':where(.group:where([data-state="open"])) .x::before']);
  expect(state.selectorSuffix).toBe('');
});

it('returns false when no exact or structural custom definition exists', () => {
  expect(applyCustomVariant('missing', theme, createState())).toBe(false);
  expect(applyCustomVariant('group-missing', theme, createState())).toBe(false);

  const themeWithoutCustomVariants: CssxTheme = {
    tokens: theme.tokens,
    keyframes: theme.keyframes,
    mode: theme.mode,
    prefix: theme.prefix,
  };
  expect(applyCustomVariant('missing', themeWithoutCustomVariants, createState())).toBe(false);
});

it('rejects an invalid selector from a directly constructed theme object', () => {
  const invalidTheme = {
    ...theme,
    customVariants: {
      broken: { name: 'broken', selector: '.no-nesting-marker', source: { line: 1, column: 1 } },
    },
  };

  expect(() => applyCustomVariant('broken', invalidTheme, createState())).toThrow(
    'CSSX custom variant has no validated nesting marker.',
  );
});
