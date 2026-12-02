import type { CssxTheme } from '../theme/theme';
import { normalizeArbitraryAtRule } from '../utilities/values/normalize-arbitrary-at-rule';
import { resolveArbitraryCssValue } from '../utilities/values/utility-resolvers';
import { applyResponsiveConditionVariant } from './apply-responsive-condition-variant';
import type { VariantOptions } from './apply-variants';
import { resolveViewTransitionVariant } from './resolve-view-transition-variant';
import type { VariantRenderState } from './variant-render-state';

/**
 * Applies a media, supports, or breakpoint variant to the active render state.
 *
 * @param variant Variant name to apply.
 * @param theme Active theme for breakpoint tokens.
 * @param options Options that affect condition variant rendering.
 * @param state Mutable selectors and at-rules for this candidate.
 * @returns Whether this helper recognized and applied the variant.
 * @throws When an arbitrary responsive variant is invalid.
 */
export function applyConditionVariant(
  variant: string,
  theme: CssxTheme,
  options: VariantOptions,
  state: VariantRenderState,
): boolean {
  if (variant.startsWith('[') && variant.endsWith(']')) {
    const arbitraryVariant = variant.slice(1, -1);
    if (
      !arbitraryVariant.startsWith('@supports') &&
      !arbitraryVariant.startsWith('@media') &&
      !arbitraryVariant.startsWith('@container')
    ) {
      return false;
    }
    state.atRules.push(normalizeArbitraryAtRule(arbitraryVariant));
  } else if (variant === 'dark') {
    if (options.darkMode && options.darkMode !== 'media') {
      const darkSelector = options.darkMode === 'class' ? '.dark' : '[data-theme=dark]';
      state.selectors = state.selectors.map((selector) => `${selector}:where(${darkSelector}, ${darkSelector} *)`);
    } else {
      state.atRules.push('@media (prefers-color-scheme: dark)');
    }
  } else if (variant === 'motion-safe') {
    state.atRules.push('@media (prefers-reduced-motion: no-preference)');
  } else if (variant === 'motion-reduce') {
    state.atRules.push('@media (prefers-reduced-motion: reduce)');
  } else if (variant === 'starting') {
    state.atRules.push('@starting-style');
  } else if (resolveViewTransitionVariant(variant)) {
    const pseudoElement = resolveViewTransitionVariant(variant)!;
    state.selectors = state.selectors.map((selector) => `${selector}${pseudoElement}`);
    state.atRules.push('@supports (view-transition-name: none)');
  } else if (variant === 'print') {
    state.atRules.push('@media print');
  } else if (variant.startsWith('supports-[') && variant.endsWith(']')) {
    const condition = resolveArbitraryCssValue(`[${variant.slice(10, -1)}]`);
    state.atRules.push(`@supports (${condition.replace(/:\s*/, ': ')})`);
  } else if (variant.startsWith('not-supports-[') && variant.endsWith(']')) {
    const condition = resolveArbitraryCssValue(`[${variant.slice(14, -1)}]`);
    state.atRules.push(`@supports not (${condition.replace(/:\s*/, ': ')})`);
  } else {
    return applyResponsiveConditionVariant(variant, theme, state);
  }
  return true;
}
