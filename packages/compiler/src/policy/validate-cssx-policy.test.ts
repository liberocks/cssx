import { describe, expect, it } from 'vitest';

import { validateCssxPolicy } from './validate-cssx-policy';

describe('validateCssxPolicy', () => {
  it('accepts valid rule configurations and exact workspace-scoped exceptions', () => {
    expect(
      validateCssxPolicy({
        rules: {
          arbitraryColors: 'warn',
          arbitrarySpacing: 'off',
          allowedTypography: { severity: 'error', allow: ['text-sm'] },
          allowedZIndex: { severity: 'warn', allow: ['z-10'] },
          deprecatedUtilities: { severity: 'warn', replacements: { 'text-opacity-50': 'text-black/50' } },
        },
        exceptions: [
          {
            ruleId: 'cssx/arbitrary-colors',
            candidate: 'bg-[#ff0000]',
            source: 'src/Legacy.tsx',
            reason: 'Migration is scheduled.',
          },
        ],
      }),
    ).toEqual([]);
  });

  it('reports invalid values with stable paths', () => {
    const issues = validateCssxPolicy({
      extra: true,
      rules: {
        arbitraryColors: 'fatal',
        customRule: 'error',
        allowedTypography: { severity: 'warn', allow: ['hover:text-lg'] },
        allowedZIndex: { severity: 'warn', allow: 'z-10' },
        deprecatedUtilities: { severity: 'warn', replacements: { 'p-2': '' } },
      },
      exceptions: [
        null,
        { ruleId: 'unknown', candidate: 'p-2', source: '../src/App.tsx', reason: '' },
        { ruleId: 'cssx/arbitrary-colors', candidate: 'hover:bg-red-500', source: '/src/App.tsx', reason: 'x' },
        { ruleId: 'cssx/arbitrary-colors', candidate: 'bg-red-500', source: 'src/*.tsx', reason: 'x', extra: true },
      ],
    });

    expect(issues.length).toBeGreaterThan(10);
    expect(issues.map(({ path }) => path)).toContain('policy.rules.arbitraryColors');
    expect(issues.map(({ path }) => path)).toContain('policy.exceptions[3].source');
  });

  it('rejects invalid top-level and collection types', () => {
    expect(validateCssxPolicy(null)).toEqual([{ path: 'policy', message: 'must be an object.' }]);
    expect(validateCssxPolicy({ rules: null, exceptions: {} })).toEqual([
      { path: 'policy.rules', message: 'must be an object.' },
      { path: 'policy.exceptions', message: 'must be an array.' },
    ]);
  });

  it('reports missing and non-object rule settings and malformed candidate names', () => {
    const invalidAllowRules = validateCssxPolicy({
      rules: {
        allowedTypography: null,
        allowedZIndex: { extra: true, allow: ['z-10'] },
      },
    });
    expect(invalidAllowRules.map(({ path }) => path)).toEqual([
      'policy.rules.allowedTypography',
      'policy.rules.allowedZIndex.extra',
      'policy.rules.allowedZIndex.severity',
    ]);

    const missingAllowList = validateCssxPolicy({ rules: { allowedTypography: { severity: 'warn' } } });
    expect(missingAllowList.map(({ path }) => path)).toEqual([
      'policy.rules.allowedTypography.allow',
      'policy.rules.allowedTypography.allow',
    ]);

    expect(validateCssxPolicy({ rules: { deprecatedUtilities: null } })).toContainEqual({
      path: 'policy.rules.deprecatedUtilities',
      message: 'must be an object with severity and replacements fields.',
    });

    const invalidDeprecationRule = validateCssxPolicy({
      rules: {
        deprecatedUtilities: {
          extra: true,
          replacements: { 'hover:p-2': 'p-4', 'bg-[unsafe;value]': 'bg-brand' },
        },
      },
    });
    expect(invalidDeprecationRule.map(({ path }) => path)).toEqual([
      'policy.rules.deprecatedUtilities.extra',
      'policy.rules.deprecatedUtilities.severity',
      'policy.rules.deprecatedUtilities.replacements.hover:p-2',
      'policy.rules.deprecatedUtilities.replacements.bg-[unsafe;value]',
    ]);
    expect(
      validateCssxPolicy({ rules: { deprecatedUtilities: { severity: 'warn', replacements: null } } }),
    ).toContainEqual({
      path: 'policy.rules.deprecatedUtilities.replacements',
      message: 'must map utility names to non-empty replacement guidance.',
    });
  });

  it('rejects malformed exception candidates', () => {
    expect(
      validateCssxPolicy({
        exceptions: [
          {
            ruleId: 'cssx/arbitrary-colors',
            candidate: 'bg-[unsafe;value]',
            source: 'src/Card.tsx',
            reason: 'Malformed candidates must be rejected.',
          },
        ],
      }),
    ).toContainEqual({ path: 'policy.exceptions[0].candidate', message: 'must be a valid CSSX candidate.' });
  });
});
