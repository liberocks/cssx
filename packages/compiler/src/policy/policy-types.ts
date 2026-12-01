import type { CssxTheme } from '../theme/theme';

/** Severity selected for one CSSX policy rule. */
export type CssxPolicySeverity = 'off' | 'warn' | 'error';

/** Stable identifiers used by policy diagnostics and narrow exceptions. */
export type CssxPolicyRuleId =
  | 'cssx/arbitrary-colors'
  | 'cssx/arbitrary-spacing'
  | 'cssx/allowed-typography'
  | 'cssx/allowed-z-index'
  | 'cssx/deprecated-utilities';

/** Rule identifiers available in the serializable policy configuration. */
export type CssxPolicyRuleKey =
  | 'arbitraryColors'
  | 'arbitrarySpacing'
  | 'allowedTypography'
  | 'allowedZIndex'
  | 'deprecatedUtilities';

/** Allowlist used by a rule that constrains named utility candidates. */
export interface CssxPolicyAllowRule {
  /** Diagnostic severity. */
  readonly severity: CssxPolicySeverity;
  /** Utility names allowed by the design system, without variants. */
  readonly allow: readonly string[];
}

/** Utility names that should report a deprecation and their replacements. */
export interface CssxPolicyDeprecatedRule {
  /** Diagnostic severity. */
  readonly severity: CssxPolicySeverity;
  /** Maps deprecated utility names, without variants, to replacement guidance. */
  readonly replacements: Readonly<Record<string, string>>;
}

/** Shared policy configuration consumed by the compiler, editor, and CLI. */
export interface CssxPolicyOptions {
  /** Optional rules. Omitting a rule, or using `off`, preserves existing behavior. */
  readonly rules?: {
    /** Report arbitrary declarations that resolve to CSS color properties. */
    readonly arbitraryColors?: CssxPolicySeverity;
    /** Report arbitrary declarations that resolve to layout spacing or size properties. */
    readonly arbitrarySpacing?: CssxPolicySeverity;
    /** Require typography utility names to appear in the design-system allowlist. */
    readonly allowedTypography?: CssxPolicyAllowRule;
    /** Require z-index utility names to appear in the design-system allowlist. */
    readonly allowedZIndex?: CssxPolicyAllowRule;
    /** Report deprecated utility names and show their configured replacement. */
    readonly deprecatedUtilities?: CssxPolicyDeprecatedRule;
  };
  /** Narrow, auditable suppressions for one rule, utility, and workspace-relative source file. */
  readonly exceptions?: readonly CssxPolicyException[];
}

/** One exact exception. Wildcards, absolute paths, and unscoped suppressions are not supported. */
export interface CssxPolicyException {
  /** Rule suppressed by this exception. */
  readonly ruleId: CssxPolicyRuleId;
  /** Exact CSSX candidate as written, including any variants. */
  readonly candidate: string;
  /** Exact workspace-relative source path using forward slashes. */
  readonly source: string;
  /** Human-readable reason retained in machine-readable reports. */
  readonly reason: string;
}

/** Zero-based source coordinates and an optional workspace-relative source path. */
export interface CssxPolicyLocation {
  /** Source path relative to the project root. */
  readonly source?: string;
  /** Zero-based start line. */
  readonly line?: number;
  /** Zero-based start column. */
  readonly column?: number;
  /** Zero-based end line. */
  readonly endLine?: number;
  /** Zero-based end column. */
  readonly endColumn?: number;
}

/** One static utility candidate at a source location. */
export interface CssxPolicyCandidate {
  /** Complete CSSX candidate, including any variants. */
  readonly candidate: string;
  /** Source coordinates used in diagnostics and file-scoped exceptions. */
  readonly location?: CssxPolicyLocation;
}

/** One stable, serializable policy finding. */
export interface CssxPolicyDiagnostic {
  /** Stable `cssx/...` rule identifier. */
  readonly ruleId: CssxPolicyRuleId;
  /** Diagnostic severity after policy configuration. */
  readonly severity: 'warning' | 'error';
  /** Utility candidate that caused the finding. */
  readonly candidate: string;
  /** Human-readable explanation and remediation. */
  readonly message: string;
  /** Source path and coordinates when supplied by the caller. */
  readonly location?: CssxPolicyLocation;
  /** Replacement text for deprecation findings when configured. */
  readonly replacement?: string;
}

/** Auditable record that an exact policy exception suppressed a finding. */
export interface CssxPolicySuppression {
  /** Rule suppressed by the exception. */
  readonly ruleId: CssxPolicyRuleId;
  /** Utility candidate suppressed by the exception. */
  readonly candidate: string;
  /** Workspace-relative source file matched by the exception. */
  readonly source: string;
  /** Reason supplied alongside the exception. */
  readonly reason: string;
}

/** Deterministic machine-readable result returned by policy evaluation. */
export interface CssxPolicyReport {
  /** Version of this JSON report contract. */
  readonly schemaVersion: 1;
  /** Findings ordered by input candidate and policy rule. */
  readonly diagnostics: readonly CssxPolicyDiagnostic[];
  /** Exact scoped exceptions that suppressed findings. */
  readonly suppressions: readonly CssxPolicySuppression[];
  /** Counts convenient for build tools and CI. */
  readonly summary: { readonly errors: number; readonly warnings: number; readonly suppressions: number };
}

/** Input for one shared policy evaluation. */
export interface EvaluateCssxPolicyOptions {
  /** Candidates extracted by the compiler, editor, or CLI. */
  readonly candidates: readonly CssxPolicyCandidate[];
  /** Parsed CSSX theme used to resolve each candidate. */
  readonly theme: CssxTheme;
  /** Policy rules; an empty configuration emits no diagnostics. */
  readonly policy?: CssxPolicyOptions;
}
