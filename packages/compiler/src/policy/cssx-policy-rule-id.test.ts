import { describe, expect, it } from 'vitest';

import { cssxPolicyRuleId } from './cssx-policy-rule-id';

describe('cssxPolicyRuleId', () => {
  it('returns the stable diagnostic ID for every supported rule', () => {
    expect(cssxPolicyRuleId('arbitraryColors')).toBe('cssx/arbitrary-colors');
    expect(cssxPolicyRuleId('arbitrarySpacing')).toBe('cssx/arbitrary-spacing');
    expect(cssxPolicyRuleId('allowedTypography')).toBe('cssx/allowed-typography');
    expect(cssxPolicyRuleId('allowedZIndex')).toBe('cssx/allowed-z-index');
    expect(cssxPolicyRuleId('deprecatedUtilities')).toBe('cssx/deprecated-utilities');
  });
});
