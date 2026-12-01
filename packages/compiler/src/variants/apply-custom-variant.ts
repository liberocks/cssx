import type { CssxTheme } from '../theme/theme';
import { replaceNestingSelectors } from './selector';
import type { VariantRenderState } from './variant-render-state';

/**
 * Applies a project-defined selector variant, including its group and peer forms.
 *
 * Exact custom definitions take precedence over built-in variants. If no exact
 * definition exists, `group-<name>` and `peer-<name>` use a registered `<name>`
 * definition as a structural state selector.
 *
 * @param variant Variant candidate to apply.
 * @param theme Theme containing project-defined custom variants.
 * @param state Mutable selectors and suffix for the candidate.
 * @returns Whether a custom variant was found and applied.
 */
export function applyCustomVariant(variant: string, theme: CssxTheme, state: VariantRenderState): boolean {
  const customVariants = theme.customVariants ?? {};
  const exact = customVariants[variant];
  if (exact) {
    state.selectors = state.selectors.map((selector) =>
      replaceTemplate(exact.selector, `${selector}${state.selectorSuffix}`),
    );
    state.selectorSuffix = '';
    return true;
  }

  const structural = resolveStructuralVariant(variant, customVariants);
  if (!structural) {
    return false;
  }

  const marker = structural.relationship === 'group' ? '.group' : '.peer';
  const markerSelector = replaceTemplate(structural.definition.selector, marker);
  const combinator = structural.relationship === 'group' ? ' ' : ' ~ ';
  state.selectors = state.selectors.map(
    (selector) => `:where(${markerSelector})${combinator}${selector}${state.selectorSuffix}`,
  );
  state.selectorSuffix = '';
  return true;
}

/** Finds a registered state selector behind a group or peer prefix. */
function resolveStructuralVariant(
  variant: string,
  customVariants: NonNullable<CssxTheme['customVariants']>,
): {
  readonly definition: NonNullable<CssxTheme['customVariants']>[string];
  readonly relationship: 'group' | 'peer';
} | null {
  if (variant.startsWith('group-') && customVariants[variant.slice('group-'.length)]) {
    return { definition: customVariants[variant.slice('group-'.length)]!, relationship: 'group' };
  }
  if (variant.startsWith('peer-') && customVariants[variant.slice('peer-'.length)]) {
    return { definition: customVariants[variant.slice('peer-'.length)]!, relationship: 'peer' };
  }
  return null;
}

/** Substitutes the one validated nesting marker with a class selector. */
function replaceTemplate(template: string, selector: string): string {
  const replaced = replaceNestingSelectors(template, selector);
  if (replaced === null) {
    throw new Error('CSSX custom variant has no validated nesting marker.');
  }
  return replaced;
}
