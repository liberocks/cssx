import { expect, it } from 'vitest';

import { cssxCustomVariantDiagnostic } from './cssx-custom-variant-diagnostic';

it('formats one-based source locations for custom variant errors', () => {
  expect(cssxCustomVariantDiagnostic('@custom-variant bad', 0, 'bad', 'invalid').message).toBe(
    'CSSX @custom-variant "bad" at 1:1: invalid.',
  );
  expect(cssxCustomVariantDiagnostic('\n  @custom-variant bad', 3, 'bad', 'invalid').message).toBe(
    'CSSX @custom-variant "bad" at 2:3: invalid.',
  );
});
