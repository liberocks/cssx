import { describe, expect, it } from 'vitest';

import { assertCssxPolicy } from './assert-cssx-policy';

describe('assertCssxPolicy', () => {
  it('accepts an omitted or valid policy', () => {
    expect(() => assertCssxPolicy(undefined)).not.toThrow();
    expect(() => assertCssxPolicy({ rules: { arbitraryColors: 'warn' } })).not.toThrow();
  });

  it('throws a stable message for invalid configuration', () => {
    expect(() => assertCssxPolicy({ rules: { arbitraryColors: 'fatal' } })).toThrow(
      'Invalid CSSX policy: policy.rules.arbitraryColors must be "off", "warn", or "error".',
    );
  });
});
