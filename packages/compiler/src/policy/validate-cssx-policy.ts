import { parseCandidate } from '../candidates/candidate';
import type { CssxPolicyRuleId } from './policy-types';

/** One invalid setting path and its actionable message. */
export interface CssxPolicyConfigIssue {
  /** JSON-style path to the invalid setting. */
  readonly path: string;
  /** Expected type or constraint. */
  readonly message: string;
}

/** Validates a serializable policy without compiling user source. */
export function validateCssxPolicy(value: unknown): readonly CssxPolicyConfigIssue[] {
  const ruleIds = new Set<CssxPolicyRuleId>([
    'cssx/arbitrary-colors',
    'cssx/arbitrary-spacing',
    'cssx/allowed-typography',
    'cssx/allowed-z-index',
    'cssx/deprecated-utilities',
  ]);
  const ruleKeys = new Set<string>([
    'arbitraryColors',
    'arbitrarySpacing',
    'allowedTypography',
    'allowedZIndex',
    'deprecatedUtilities',
  ]);
  const issues: CssxPolicyConfigIssue[] = [];
  if (!isRecord(value)) {
    return [{ path: 'policy', message: 'must be an object.' }];
  }
  for (const key of Object.keys(value)) {
    if (key !== 'rules' && key !== 'exceptions') {
      issues.push({ path: `policy.${key}`, message: 'is not a supported setting.' });
    }
  }
  if (value.rules !== undefined) {
    if (!isRecord(value.rules)) {
      issues.push({ path: 'policy.rules', message: 'must be an object.' });
    } else {
      for (const key of Object.keys(value.rules)) {
        if (!ruleKeys.has(key)) {
          issues.push({ path: `policy.rules.${key}`, message: 'is not a supported rule.' });
        }
      }
      validateSeverity(value.rules.arbitraryColors, 'policy.rules.arbitraryColors', issues);
      validateSeverity(value.rules.arbitrarySpacing, 'policy.rules.arbitrarySpacing', issues);
      validateAllowRule(value.rules.allowedTypography, 'policy.rules.allowedTypography', issues);
      validateAllowRule(value.rules.allowedZIndex, 'policy.rules.allowedZIndex', issues);
      validateDeprecatedRule(value.rules.deprecatedUtilities, 'policy.rules.deprecatedUtilities', issues);
    }
  }
  if (value.exceptions !== undefined) {
    if (!Array.isArray(value.exceptions)) {
      issues.push({ path: 'policy.exceptions', message: 'must be an array.' });
    } else {
      value.exceptions.forEach((exception: unknown, index: number) => validateException(exception, index, issues));
    }
  }
  return issues;

  /** Narrows a non-null, non-array object to a string-keyed record. */
  function isRecord(input: unknown): input is Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
  }

  /** Adds an issue when a severity is outside the supported values. */
  function validateSeverity(input: unknown, path: string, findings: CssxPolicyConfigIssue[]): void {
    if (input !== undefined && input !== 'off' && input !== 'warn' && input !== 'error') {
      findings.push({ path, message: 'must be "off", "warn", or "error".' });
    }
  }

  /** Validates a rule that accepts an allowlist of utility names. */
  function validateAllowRule(input: unknown, path: string, findings: CssxPolicyConfigIssue[]): void {
    if (input === undefined) {
      return;
    }
    if (!isRecord(input)) {
      findings.push({ path, message: 'must be an object with severity and allow fields.' });
      return;
    }
    for (const key of Object.keys(input)) {
      if (key !== 'severity' && key !== 'allow') {
        findings.push({ path: `${path}.${key}`, message: 'is not a supported setting.' });
      }
    }
    if (input.severity === undefined) {
      findings.push({ path: `${path}.severity`, message: 'is required.' });
    }
    validateSeverity(input.severity, `${path}.severity`, findings);
    if (input.allow === undefined) {
      findings.push({ path: `${path}.allow`, message: 'is required.' });
    }
    validateUtilityList(input.allow, `${path}.allow`, findings);
  }

  /** Validates a rule that maps deprecated utility names to replacements. */
  function validateDeprecatedRule(input: unknown, path: string, findings: CssxPolicyConfigIssue[]): void {
    if (input === undefined) {
      return;
    }
    if (!isRecord(input)) {
      findings.push({ path, message: 'must be an object with severity and replacements fields.' });
      return;
    }
    for (const key of Object.keys(input)) {
      if (key !== 'severity' && key !== 'replacements') {
        findings.push({ path: `${path}.${key}`, message: 'is not a supported setting.' });
      }
    }
    if (input.severity === undefined) {
      findings.push({ path: `${path}.severity`, message: 'is required.' });
    }
    validateSeverity(input.severity, `${path}.severity`, findings);
    if (!isRecord(input.replacements)) {
      findings.push({
        path: `${path}.replacements`,
        message: 'must map utility names to non-empty replacement guidance.',
      });
      return;
    }
    for (const [candidate, replacement] of Object.entries(input.replacements)) {
      if (!isPlainUtility(candidate)) {
        findings.push({
          path: `${path}.replacements.${candidate}`,
          message: 'must be a utility name without variants.',
        });
      }
      if (typeof replacement !== 'string' || replacement.trim().length === 0) {
        findings.push({
          path: `${path}.replacements.${candidate}`,
          message: 'must contain non-empty replacement guidance.',
        });
      }
    }
  }

  /** Validates each entry in a utility allowlist. */
  function validateUtilityList(input: unknown, path: string, findings: CssxPolicyConfigIssue[]): void {
    if (!Array.isArray(input)) {
      findings.push({ path, message: 'must be an array of utility names.' });
      return;
    }
    input.forEach((candidate, index) => {
      if (typeof candidate !== 'string' || !isPlainUtility(candidate)) {
        findings.push({ path: `${path}[${index}]`, message: 'must be a utility name without variants.' });
      }
    });
  }

  /** Validates one exact, source-scoped policy exception. */
  function validateException(input: unknown, index: number, findings: CssxPolicyConfigIssue[]): void {
    const path = `policy.exceptions[${index}]`;
    if (!isRecord(input)) {
      findings.push({ path, message: 'must be an object.' });
      return;
    }
    for (const key of Object.keys(input)) {
      if (key !== 'ruleId' && key !== 'candidate' && key !== 'source' && key !== 'reason') {
        findings.push({ path: `${path}.${key}`, message: 'is not a supported setting.' });
      }
    }
    if (typeof input.ruleId !== 'string' || !ruleIds.has(input.ruleId as CssxPolicyRuleId)) {
      findings.push({ path: `${path}.ruleId`, message: 'must be a supported cssx/... rule identifier.' });
    }
    if (typeof input.candidate !== 'string' || !isCandidate(input.candidate)) {
      findings.push({ path: `${path}.candidate`, message: 'must be a valid CSSX candidate.' });
    }
    if (typeof input.source !== 'string' || !isWorkspaceRelativeSource(input.source)) {
      findings.push({
        path: `${path}.source`,
        message: 'must be an exact workspace-relative source path without wildcards.',
      });
    }
    if (typeof input.reason !== 'string' || input.reason.trim().length === 0) {
      findings.push({ path: `${path}.reason`, message: 'must explain why this exception is needed.' });
    }
  }

  /** Checks that a string is one plain utility without variants or modifiers. */
  function isPlainUtility(candidate: string): boolean {
    try {
      const parsed = parseCandidate(candidate);
      return parsed.variants.length === 0 && !parsed.important && !parsed.negative && parsed.utility === candidate;
    } catch {
      return false;
    }
  }

  /** Checks candidate syntax without requiring the utility to be supported. */
  function isCandidate(candidate: string): boolean {
    try {
      parseCandidate(candidate);
      return true;
    } catch {
      return false;
    }
  }

  /** Rejects absolute, escaping, wildcard, and empty source path segments. */
  function isWorkspaceRelativeSource(source: string): boolean {
    const normalized = source.replaceAll('\\', '/');
    return (
      normalized.length > 0 &&
      !normalized.startsWith('/') &&
      !/^[a-z]:\//i.test(normalized) &&
      !normalized
        .split('/')
        .some((part) => part === '..' || part === '' || part === '.' || part.includes('*') || part.includes('?'))
    );
  }
}
