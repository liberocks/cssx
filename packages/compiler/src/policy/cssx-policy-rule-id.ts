import type { CssxPolicyRuleId, CssxPolicyRuleKey } from './policy-types';

/** Converts supported camel-case setting names to their stable diagnostic IDs. */
export function cssxPolicyRuleId(key: CssxPolicyRuleKey): CssxPolicyRuleId {
  const ruleIds: Readonly<Record<CssxPolicyRuleKey, CssxPolicyRuleId>> = {
    arbitraryColors: 'cssx/arbitrary-colors',
    arbitrarySpacing: 'cssx/arbitrary-spacing',
    allowedTypography: 'cssx/allowed-typography',
    allowedZIndex: 'cssx/allowed-z-index',
    deprecatedUtilities: 'cssx/deprecated-utilities',
  };
  return ruleIds[key];
}
