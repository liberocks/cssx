import { describe, expect, it } from 'vitest';

// @ts-expect-error The editor extension ships CommonJS without declaration files.
import {
  PROJECT_PROTOCOL_VERSION,
  createProjectSnapshot,
  describeProjectCandidate,
  projectEntries,
  resolveProjectCandidate,
  suggestProjectCandidate,
} from './project-resolver.js';

const source = `
@theme {
  --color-brand: #123456;
  --text-display-custom: 2rem;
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
  });

  it('describes compiler-resolved declarations and their theme token references', () => {
    const project = createProjectSnapshot(source);
    const description = describeProjectCandidate('data-open:brand-text', project);

    expect(description?.declarations).toContainEqual({ property: 'color', value: '#123456' });
    expect(description?.tokenReferences).toContain('--color-brand');
  });

  it('suggests a close project-aware utility while preserving its variant prefix', () => {
    const project = createProjectSnapshot(source);

    expect(suggestProjectCandidate('text-smm', project)).toBe('text-sm');
    expect(suggestProjectCandidate('tablet:text-smm', project)).toBe('tablet:text-sm');
    expect(suggestProjectCandidate('completely-unknown', project)).toBeUndefined();
    expect(suggestProjectCandidate('', project)).toBeUndefined();
  });

  it('retains a parse error and does not validate against a silently substituted theme', () => {
    const project = createProjectSnapshot('@utility invalid { color red; }');

    expect(project.theme).toBeUndefined();
    expect(project.error).toContain('CSSX @utility');
    expect(resolveProjectCandidate('p-4', project)).toMatchObject({ valid: false, error: project.error });
    expect(describeProjectCandidate('p-4', project)).toBeUndefined();
    expect(projectEntries('p-4', { protocolVersion: 99 })).toContainEqual(expect.objectContaining({ label: 'p-4' }));
  });
});
