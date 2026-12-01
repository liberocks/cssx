import { expect, it } from 'vitest';

import { formatCssxPolicyErrors } from './format-cssx-policy-errors';

it('formats singular errors with exact source coordinates and a zero column fallback', () => {
  expect(
    formatCssxPolicyErrors([
      {
        ruleId: 'cssx/arbitrary-colors',
        severity: 'error',
        candidate: 'bg-[#f00]',
        message: 'Use a theme color.',
        location: { source: 'src/Card.tsx', line: 0 },
      },
    ]),
  ).toBe(
    'CSSX policy rejected 1 candidate:\n  src/Card.tsx:1:1: cssx/arbitrary-colors "bg-[#f00]": Use a theme color.',
  );
});

it('formats plural errors without unavailable source coordinates', () => {
  expect(
    formatCssxPolicyErrors([
      {
        ruleId: 'cssx/arbitrary-colors',
        severity: 'error',
        candidate: 'bg-[#f00]',
        message: 'Use a theme color.',
      },
      {
        ruleId: 'cssx/arbitrary-spacing',
        severity: 'error',
        candidate: 'p-[17px]',
        message: 'Use a spacing token.',
        location: {},
      },
    ]),
  ).toBe(
    'CSSX policy rejected 2 candidates:\n  cssx/arbitrary-colors "bg-[#f00]": Use a theme color.\n  cssx/arbitrary-spacing "p-[17px]": Use a spacing token.',
  );
});
