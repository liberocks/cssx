import { describe, expect, it } from 'vitest';

import { parseTheme } from '../theme/parse-theme';
import { evaluateCssxPolicy } from './evaluate-cssx-policy';
import type { CssxPolicyCandidate, CssxPolicyOptions } from './policy-types';
import { validateCssxPolicy } from './validate-cssx-policy';

const theme = parseTheme(`
@theme {
  --color-brand: #123456;
  --spacing-card: 1.25rem;
}

@utility brand-surface {
  background-color: #123456;
}
`);

describe('evaluateCssxPolicy', () => {
  it('returns a stable empty report when policies are disabled', () => {
    const report = evaluateCssxPolicy({
      candidates: [{ candidate: 'bg-[#f00]' }, { candidate: 'p-[17px]' }],
      theme,
    });

    expect(report).toEqual({
      schemaVersion: 1,
      diagnostics: [],
      suppressions: [],
      summary: { errors: 0, warnings: 0, suppressions: 0 },
    });
  });

  it('distinguishes semantic tokens, direct token references, raw values, and named custom utilities', () => {
    const candidates: CssxPolicyCandidate[] = [
      { candidate: 'bg-brand', location: { source: 'src/Brand.tsx', line: 1, column: 5 } },
      { candidate: 'p-4' },
      { candidate: 'bg-[var(--color-brand)]' },
      { candidate: 'p-(--spacing-card)' },
      { candidate: 'brand-surface' },
      { candidate: 'hover:bg-[#123456]', location: { source: 'src/Card.tsx', line: 4, column: 9 } },
      { candidate: 'group-hover:p-[17px]', location: { source: 'src/Card.tsx', line: 4, column: 31 } },
      { candidate: 'grid-cols-[13rem_minmax(0,1fr)]', location: { source: 'src/Grid.tsx', line: 6, column: 18 } },
      { candidate: '[color:#123456]' },
    ];
    const policy: CssxPolicyOptions = {
      rules: { arbitraryColors: 'error', arbitrarySpacing: 'warn' },
    };

    const report = evaluateCssxPolicy({ candidates, policy, theme });

    expect(report.diagnostics).toEqual([
      {
        ruleId: 'cssx/arbitrary-colors',
        severity: 'error',
        candidate: 'hover:bg-[#123456]',
        message: 'Use a named color utility backed by a theme token or reference one declared theme token directly.',
        location: { source: 'src/Card.tsx', line: 4, column: 9 },
      },
      {
        ruleId: 'cssx/arbitrary-spacing',
        severity: 'warning',
        candidate: 'group-hover:p-[17px]',
        message:
          'Use a named spacing utility backed by a theme token or reference one declared spacing token directly.',
        location: { source: 'src/Card.tsx', line: 4, column: 31 },
      },
      {
        ruleId: 'cssx/arbitrary-spacing',
        severity: 'warning',
        candidate: 'grid-cols-[13rem_minmax(0,1fr)]',
        message:
          'Use a named spacing utility backed by a theme token or reference one declared spacing token directly.',
        location: { source: 'src/Grid.tsx', line: 6, column: 18 },
      },
      {
        ruleId: 'cssx/arbitrary-colors',
        severity: 'error',
        candidate: '[color:#123456]',
        message: 'Use a named color utility backed by a theme token or reference one declared theme token directly.',
      },
    ]);
    expect(report.summary).toEqual({ errors: 2, warnings: 2, suppressions: 0 });
  });

  it('evaluates arbitrary candidates when the theme has no custom utility registry', () => {
    const themeWithoutUtilityRegistry = { ...theme, utilities: undefined };

    const report = evaluateCssxPolicy({
      candidates: [{ candidate: 'bg-[#123456]' }],
      policy: { rules: { arbitraryColors: 'warn' } },
      theme: themeWithoutUtilityRegistry,
    });

    expect(report.diagnostics.map(({ candidate }) => candidate)).toEqual(['bg-[#123456]']);
  });

  it('enforces typography, z-index, and deprecation rules using resolved declarations', () => {
    const report = evaluateCssxPolicy({
      candidates: [
        { candidate: 'text-sm' },
        { candidate: 'text-lg' },
        { candidate: 'text-[15px]' },
        { candidate: 'z-10' },
        { candidate: 'hover:z-50' },
        { candidate: 'text-opacity-50' },
        { candidate: 'hover:text-opacity-50' },
      ],
      policy: {
        rules: {
          allowedTypography: { severity: 'error', allow: ['text-sm'] },
          allowedZIndex: { severity: 'warn', allow: ['z-10'] },
          deprecatedUtilities: { severity: 'warn', replacements: { 'text-opacity-50': 'text-black/50' } },
        },
      },
      theme,
    });

    expect(report.diagnostics.map(({ ruleId, candidate, replacement }) => [ruleId, candidate, replacement])).toEqual([
      ['cssx/allowed-typography', 'text-lg', undefined],
      ['cssx/allowed-typography', 'text-[15px]', undefined],
      ['cssx/allowed-z-index', 'hover:z-50', undefined],
      ['cssx/deprecated-utilities', 'text-opacity-50', 'text-black/50'],
      ['cssx/deprecated-utilities', 'hover:text-opacity-50', 'text-black/50'],
    ]);
    expect(report.summary).toEqual({ errors: 2, warnings: 3, suppressions: 0 });
    expect(JSON.stringify(report)).not.toContain('sourceText');
  });

  it('applies only an exact rule, utility, and file exception and records its reason', () => {
    const policy: CssxPolicyOptions = {
      rules: { arbitraryColors: 'error' },
      exceptions: [
        {
          ruleId: 'cssx/arbitrary-colors',
          candidate: 'bg-[#ff0000]',
          source: 'src/Legacy.tsx',
          reason: 'Legacy brand palette pending migration.',
        },
      ],
    };
    const report = evaluateCssxPolicy({
      candidates: [
        { candidate: 'bg-[#ff0000]', location: { source: 'src/Legacy.tsx', line: 2, column: 11 } },
        { candidate: 'bg-[#ff0000]', location: { source: 'src/Modern.tsx', line: 2, column: 11 } },
        { candidate: 'hover:bg-[#ff0000]', location: { source: 'src/Legacy.tsx', line: 2, column: 11 } },
        { candidate: 'p-[13px]', location: { source: 'src/Legacy.tsx', line: 2, column: 11 } },
        { candidate: 'bg-[#ff0000]' },
      ],
      policy,
      theme,
    });

    expect(report.suppressions).toEqual([
      {
        ruleId: 'cssx/arbitrary-colors',
        candidate: 'bg-[#ff0000]',
        source: 'src/Legacy.tsx',
        reason: 'Legacy brand palette pending migration.',
      },
    ]);
    expect(report.diagnostics.map(({ candidate }) => candidate)).toEqual([
      'bg-[#ff0000]',
      'hover:bg-[#ff0000]',
      'bg-[#ff0000]',
    ]);
    expect(report.summary).toEqual({ errors: 3, warnings: 0, suppressions: 1 });
  });

  it('does not report unsupported or malformed candidates a second time', () => {
    const report = evaluateCssxPolicy({
      candidates: [{ candidate: 'not-a-real-utility' }, { candidate: 'bg-[unsafe;value]' }, null as never],
      policy: { rules: { arbitraryColors: 'error' } },
      theme,
    });

    expect(report.diagnostics).toEqual([]);
  });

  it('accepts explicit off settings and validates every configuration boundary', () => {
    expect(
      evaluateCssxPolicy({
        candidates: [{ candidate: 'bg-[#fff]' }],
        policy: { rules: { arbitraryColors: 'off', arbitrarySpacing: 'off' } },
        theme,
      }).diagnostics,
    ).toEqual([]);
    expect(validateCssxPolicy({ rules: { arbitraryColors: 'warn' } })).toEqual([]);
    expect(
      validateCssxPolicy({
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
      }).length,
    ).toBeGreaterThan(10);
    expect(validateCssxPolicy(null)).toEqual([{ path: 'policy', message: 'must be an object.' }]);
    expect(validateCssxPolicy({ rules: null, exceptions: {} })).toHaveLength(2);
    expect(() =>
      evaluateCssxPolicy({ candidates: [], policy: { rules: { arbitraryColors: 'fatal' } } as never, theme }),
    ).toThrow('Invalid CSSX policy:');
  });
});
