import { describe, expect, it } from 'vitest';

// @ts-expect-error The editor extension ships CommonJS without declaration files.
import * as projectResolver from './project-resolver.js';

const {
  PROJECT_PROTOCOL_VERSION,
  createProjectSnapshot,
  describeProjectCandidate,
  evaluateProjectPolicy,
  failureMessage,
  projectEntries,
  resolveProjectCandidate,
  suggestProjectCandidate,
} = projectResolver;

const source = `
@theme {
  --color-brand: #123456;
  --text-display-custom: 2rem;
  --duration-quick: 120ms;
  --ease-smooth: ease-in;
  --breakpoint-tablet: 50rem;
}
@utility brand-text { color: var(--color-brand); }
@custom-variant data-open (&:where([data-state="open"]));
`;

describe('project resolver protocol', () => {
  it('uses the compiler theme parser and resolver for project tokens, utilities, and variants', () => {
    const project = createProjectSnapshot(source, { sourceUri: 'file:///shop/theme.css' });

    expect(project).toMatchObject({
      protocolVersion: PROJECT_PROTOCOL_VERSION,
      sourceUri: 'file:///shop/theme.css',
      error: undefined,
    });
    expect(resolveProjectCandidate('data-open:brand-text', project)).toEqual({ valid: true });
    expect(resolveProjectCandidate('tablet:text-display-custom', project)).toEqual({ valid: true });
    expect(resolveProjectCandidate('max-tablet:duration-quick', project)).toEqual({ valid: true });
    expect(resolveProjectCandidate('tablet:unknown', project).valid).toBe(false);
    expect(projectEntries('bg-brand', project)).toContainEqual({ label: 'bg-brand', detail: 'Project theme color' });
    expect(projectEntries('text-display-custom', project)).toContainEqual({
      label: 'text-display-custom',
      detail: 'Project theme token',
    });
    expect(projectEntries('brand-text', project)).toContainEqual({
      label: 'brand-text',
      detail: 'Project-defined CSSX utility',
    });
    expect(projectEntries('data-open:', project)).toContainEqual({
      label: 'data-open:',
      detail: 'Project-defined CSSX variant',
    });
    expect(projectEntries('tablet:', project)).toContainEqual({
      label: 'tablet:',
      detail: 'Project theme breakpoint',
    });
    expect(projectEntries('max-tablet:', project)).toContainEqual({
      label: 'max-tablet:',
      detail: 'Project theme breakpoint',
    });
    expect(projectEntries('duration-quick', project)).toContainEqual({
      label: 'duration-quick',
      detail: 'Project theme token',
    });
    expect(projectEntries('ease-smooth', project)).toContainEqual({
      label: 'ease-smooth',
      detail: 'Project theme token',
    });
  });

  it('describes compiler-resolved declarations and their theme token references', () => {
    const project = createProjectSnapshot(source);
    const description = describeProjectCandidate('data-open:brand-text', project);

    expect(description?.declarations).toContainEqual({ property: 'color', value: '#123456' });
    expect(description?.tokenReferences).toContain('--color-brand');
    expect(
      describeProjectCandidate('brand-text', project, () => {
        throw new Error('recipe description failed');
      }),
    ).toBeUndefined();
  });

  it('uses the shared policy evaluator and rejects invalid project policy before candidate analysis', () => {
    const project = createProjectSnapshot(source, {
      policy: { rules: { arbitraryColors: 'error' } },
    });
    const report = evaluateProjectPolicy(
      [{ candidate: 'bg-[#ffffff]', location: { source: 'src/Card.tsx', line: 2, column: 4 } }],
      project,
    );

    expect(report?.diagnostics).toMatchObject([
      {
        ruleId: 'cssx/arbitrary-colors',
        severity: 'error',
        location: { source: 'src/Card.tsx', line: 2, column: 4 },
      },
    ]);
    const invalid = createProjectSnapshot(source, { policy: { rules: { arbitraryColors: 'fatal' } } });
    expect(invalid.policyError).toContain('policy.rules.arbitraryColors');
    expect(evaluateProjectPolicy([{ candidate: 'p-4' }], invalid)).toBeUndefined();
  });

  it('uses the shared policy evaluator and rejects invalid project policy before candidate analysis', () => {
    const project = createProjectSnapshot(source, {
      policy: { rules: { arbitraryColors: 'error' } },
    });
    const report = evaluateProjectPolicy(
      [{ candidate: 'bg-[#ffffff]', location: { source: 'src/Card.tsx', line: 2, column: 4 } }],
      project,
    );

    expect(report?.diagnostics).toMatchObject([
      {
        ruleId: 'cssx/arbitrary-colors',
        severity: 'error',
        location: { source: 'src/Card.tsx', line: 2, column: 4 },
      },
    ]);
    const invalid = createProjectSnapshot(source, { policy: { rules: { arbitraryColors: 'fatal' } } });
    expect(invalid.policyError).toContain('policy.rules.arbitraryColors');
    expect(evaluateProjectPolicy([{ candidate: 'p-4' }], invalid)).toBeUndefined();
  });

  it('suggests a close project-aware utility while preserving its variant prefix', () => {
    const project = createProjectSnapshot(source);

    expect(suggestProjectCandidate('text-smm', project)).toBe('text-sm');
    expect(suggestProjectCandidate('tablet:text-smm', project)).toBe('tablet:text-sm');
    expect(suggestProjectCandidate('xext-sm', project)).toBe('text-sm');
    expect(suggestProjectCandidate('completely-unknown', project)).toBeUndefined();
    expect(suggestProjectCandidate('completely-unknown', project)).toBeUndefined();
    expect(suggestProjectCandidate('', project)).toBeUndefined();
    expect(suggestProjectCandidate('x'.repeat(81), project)).toBeUndefined();
    expect(suggestProjectCandidate('text-smm', null)).toBe('text-sm');
    expect(suggestProjectCandidate('a', project)).toBeUndefined();
    expect(
      suggestProjectCandidate('rounded-3x', {
        ...project,
        entries: [{ label: 'rounded-3xl', detail: 'unsupported catalog entry' }],
      }),
    ).toBeUndefined();
  });

  it('retains a parse error and does not validate against a silently substituted theme', () => {
    const project = createProjectSnapshot('@utility invalid { color red; }');

    expect(project.theme).toBeUndefined();
    expect(project.error).toContain('CSSX @utility');
    expect(resolveProjectCandidate('p-4', project)).toMatchObject({ valid: false, error: project.error });
    expect(describeProjectCandidate('p-4', project)).toBeUndefined();
    expect(projectEntries('p-4', { protocolVersion: 99 })).toContainEqual(expect.objectContaining({ label: 'p-4' }));
    expect(resolveProjectCandidate('p-4', { protocolVersion: 99 })).toMatchObject({
      valid: false,
      error: 'CSSX project theme is unavailable.',
    });
  });

  it('preserves supplied load errors and normalizes non-Error failures', () => {
    const project = createProjectSnapshot('', { error: 'theme file is unavailable' });

    expect(project).toMatchObject({ error: 'theme file is unavailable', theme: undefined });
    expect(resolveProjectCandidate('p-4', project)).toMatchObject({
      valid: false,
      error: 'theme file is unavailable',
    });
    expect(failureMessage('plain failure')).toBe('plain failure');
  });
});
