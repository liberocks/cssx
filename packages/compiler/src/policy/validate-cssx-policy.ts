import { parseCandidate } from '../candidates/candidate';
import type { CssxPolicyOptions, CssxPolicyRuleId, CssxPolicyRuleKey } from './policy-types';

/** One invalid setting path and its actionable message. */
export interface CssxPolicyConfigIssue {
  /** JSON-style path to the invalid setting. */
  readonly path: string;
  /** Expected type or constraint. */
  readonly message: string;
}

const POLICY_RULE_IDS: Readonly<Record<CssxPolicyRuleKey, CssxPolicyRuleId>> = {
  arbitraryColors: 'cssx/arbitrary-colors',
  arbitrarySpacing: 'cssx/arbitrary-spacing',
  allowedTypography: 'cssx/allowed-typography',
  allowedZIndex: 'cssx/allowed-z-index',
  deprecatedUtilities: 'cssx/deprecated-utilities',
};
const VALID_RULE_IDS = new Set<CssxPolicyRuleId>(Object.values(POLICY_RULE_IDS));
const RULE_KEYS = new Set<string>(Object.keys(POLICY_RULE_IDS));

/** Validates a serializable policy without compiling user source. */
export function validateCssxPolicy(value: unknown): readonly CssxPolicyConfigIssue[] {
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
        if (!RULE_KEYS.has(key)) {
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
}

/** Throws one stable configuration error when a policy cannot be evaluated. */
export function assertCssxPolicy(value: unknown): asserts value is CssxPolicyOptions | undefined {
  if (value === undefined) {
    return;
  }
  const issues = validateCssxPolicy(value);
  if (issues.length > 0) {
    throw new Error(`Invalid CSSX policy: ${issues.map(({ path, message }) => `${path} ${message}`).join(' ')}`);
  }
}

/** Converts supported camel-case setting names to their stable diagnostic IDs. */
export function cssxPolicyRuleId(key: CssxPolicyRuleKey): CssxPolicyRuleId {
  return POLICY_RULE_IDS[key];
}

function validateSeverity(value: unknown, path: string, issues: CssxPolicyConfigIssue[]): void {
  if (value !== undefined && value !== 'off' && value !== 'warn' && value !== 'error') {
    issues.push({ path, message: 'must be "off", "warn", or "error".' });
  }
}

function validateAllowRule(value: unknown, path: string, issues: CssxPolicyConfigIssue[]): void {
  if (value === undefined) {
    return;
  }
  if (!isRecord(value)) {
    issues.push({ path, message: 'must be an object with severity and allow fields.' });
    return;
  }
  for (const key of Object.keys(value)) {
    if (key !== 'severity' && key !== 'allow') {
      issues.push({ path: `${path}.${key}`, message: 'is not a supported setting.' });
    }
  }
  if (value.severity === undefined) {
    issues.push({ path: `${path}.severity`, message: 'is required.' });
  }
  validateSeverity(value.severity, `${path}.severity`, issues);
  if (value.allow === undefined) {
    issues.push({ path: `${path}.allow`, message: 'is required.' });
  }
  validateUtilityList(value.allow, `${path}.allow`, issues);
}

function validateDeprecatedRule(value: unknown, path: string, issues: CssxPolicyConfigIssue[]): void {
  if (value === undefined) {
    return;
  }
  if (!isRecord(value)) {
    issues.push({ path, message: 'must be an object with severity and replacements fields.' });
    return;
  }
  for (const key of Object.keys(value)) {
    if (key !== 'severity' && key !== 'replacements') {
      issues.push({ path: `${path}.${key}`, message: 'is not a supported setting.' });
    }
  }
  if (value.severity === undefined) {
    issues.push({ path: `${path}.severity`, message: 'is required.' });
  }
  validateSeverity(value.severity, `${path}.severity`, issues);
  if (!isRecord(value.replacements)) {
    issues.push({ path: `${path}.replacements`, message: 'must map utility names to non-empty replacement guidance.' });
    return;
  }
  for (const [candidate, replacement] of Object.entries(value.replacements)) {
    if (!isPlainUtility(candidate)) {
      issues.push({ path: `${path}.replacements.${candidate}`, message: 'must be a utility name without variants.' });
    }
    if (typeof replacement !== 'string' || replacement.trim().length === 0) {
      issues.push({ path: `${path}.replacements.${candidate}`, message: 'must contain non-empty replacement guidance.' });
    }
  }
}

function validateUtilityList(value: unknown, path: string, issues: CssxPolicyConfigIssue[]): void {
  if (!Array.isArray(value)) {
    issues.push({ path, message: 'must be an array of utility names.' });
    return;
  }
  value.forEach((candidate, index) => {
    if (typeof candidate !== 'string' || !isPlainUtility(candidate)) {
      issues.push({ path: `${path}[${index}]`, message: 'must be a utility name without variants.' });
    }
  });
}

function validateException(value: unknown, index: number, issues: CssxPolicyConfigIssue[]): void {
  const path = `policy.exceptions[${index}]`;
  if (!isRecord(value)) {
    issues.push({ path, message: 'must be an object.' });
    return;
  }
  for (const key of Object.keys(value)) {
    if (key !== 'ruleId' && key !== 'candidate' && key !== 'source' && key !== 'reason') {
      issues.push({ path: `${path}.${key}`, message: 'is not a supported setting.' });
    }
  }
  if (typeof value.ruleId !== 'string' || !VALID_RULE_IDS.has(value.ruleId as CssxPolicyRuleId)) {
    issues.push({ path: `${path}.ruleId`, message: 'must be a supported cssx/... rule identifier.' });
  }
  if (typeof value.candidate !== 'string' || !isCandidate(value.candidate)) {
    issues.push({ path: `${path}.candidate`, message: 'must be a valid CSSX candidate.' });
  }
  if (typeof value.source !== 'string' || !isWorkspaceRelativeSource(value.source)) {
    issues.push({ path: `${path}.source`, message: 'must be an exact workspace-relative source path without wildcards.' });
  }
  if (typeof value.reason !== 'string' || value.reason.trim().length === 0) {
    issues.push({ path: `${path}.reason`, message: 'must explain why this exception is needed.' });
  }
}

function isPlainUtility(candidate: string): boolean {
  try {
    const parsed = parseCandidate(candidate);
    return parsed.variants.length === 0 && !parsed.important && !parsed.negative && parsed.utility === candidate;
  } catch {
    return false;
  }
}

function isCandidate(candidate: string): boolean {
  try {
    parseCandidate(candidate);
    return true;
  } catch {
    return false;
  }
}

function isWorkspaceRelativeSource(source: string): boolean {
  const normalized = source.replaceAll('\\', '/');
  return (
    normalized.length > 0 &&
    !normalized.startsWith('/') &&
    !/^[a-z]:\//i.test(normalized) &&
    !normalized.split('/').some((part) => part === '..' || part === '' || part === '.' || part.includes('*') || part.includes('?'))
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
