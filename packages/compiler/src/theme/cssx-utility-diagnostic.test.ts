import { expect, it } from 'vitest';

import { cssxUtilityDiagnostic } from './cssx-utility-diagnostic';

it('reports a stable one-based line and column for utility errors', () => {
  expect(cssxUtilityDiagnostic('first\n  @utility demo {', 8, 'demo', 'invalid body').message).toBe(
    'CSSX @utility "demo" at 2:3: invalid body.',
  );
});
