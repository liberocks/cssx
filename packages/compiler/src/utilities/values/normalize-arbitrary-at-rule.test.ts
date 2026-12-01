import { describe, expect, it } from 'vitest';

import { normalizeArbitraryAtRule } from './normalize-arbitrary-at-rule';

describe('normalizeArbitraryAtRule', () => {
  it('normalizes media, supports, and container conditions', () => {
    expect(normalizeArbitraryAtRule('@media  (width >= 40rem) ')).toBe('@media (width >= 40rem)');
    expect(normalizeArbitraryAtRule('@supports (display:grid)')).toBe('@supports (display:grid)');
    expect(normalizeArbitraryAtRule('@container sidebar (width > 20rem)')).toBe('@container sidebar (width > 20rem)');
  });

  it('rejects missing kinds and empty conditions', () => {
    for (const value of ['@container', '@supports', '@media   ']) {
      expect(() => normalizeArbitraryAtRule(value), value).toThrow('Invalid CSSX arbitrary at-rule variant');
    }
  });
});
