import { parseCandidate } from '../candidates/candidate';
import type { ParsedCandidate } from '../candidates/candidate-types';
import { describeUtilityRecipe } from '../utilities/registry/describe-utility-recipe';
import type { UtilityRecipe } from '../utilities/registry/utility-recipe-types';
import type {
  CssxPolicyDiagnostic,
  CssxPolicyException,
  CssxPolicyLocation,
  CssxPolicyOptions,
  CssxPolicyReport,
  CssxPolicyRuleId,
  CssxPolicyRuleKey,
  CssxPolicySeverity,
  EvaluateCssxPolicyOptions,
} from './policy-types';
import { assertCssxPolicy, cssxPolicyRuleId } from './validate-cssx-policy';

const COLOR_PROPERTY = /(?:^|-)color$|^(?:fill|stroke)$/;
const SPACING_PROPERTY =
  /^(?:margin|padding)(?:-|$)|^(?:gap|row-gap|column-gap)$|^(?:inset|inset-block|inset-inline)(?:-|$)|^(?:top|right|bottom|left|start|end|block-start|block-end|inline-start|inline-end)$|^(?:width|height|min-width|max-width|min-height|max-height|inline-size|block-size|min-inline-size|max-inline-size|min-block-size|max-block-size)$|^scroll-(?:margin|padding)(?:-|$)$/;
const TYPOGRAPHY_PROPERTIES = new Set([
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'font-stretch',
  'font-kerning',
  'font-optical-sizing',
  'font-variation-settings',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration-color',
  'text-decoration-line',
  'text-decoration-style',
  'text-decoration-thickness',
  'text-indent',
  'text-overflow',
  'text-transform',
  'text-wrap',
  'white-space',
  'word-break',
  'overflow-wrap',
  'hyphens',
]);

/** Evaluates optional policies against compiler-parsed candidates and resolved declarations. */
export function evaluateCssxPolicy(options: EvaluateCssxPolicyOptions): CssxPolicyReport {
  const policy = options.policy ?? {};
  assertCssxPolicy(policy);
  const diagnostics: CssxPolicyDiagnostic[] = [];
  const suppressions: CssxPolicyReport['suppressions'][number][] = [];

  for (const input of options.candidates) {
    if (!input || typeof input.candidate !== 'string') {
      continue;
    }
    let parsed: ParsedCandidate;
    let recipe: UtilityRecipe;
    try {
      parsed = parseCandidate(input.candidate);
      recipe = describeUtilityRecipe(input.candidate, options.theme);
    } catch {
      // Existing compiler validation owns malformed and unsupported candidates.
      continue;
    }
    const declarations = recipe.atoms.flatMap((atom) => atom);
    const isCustomUtility = Object.hasOwn(options.theme.utilities ?? {}, parsed.utility);
    const arbitrary = parsed.utility.includes('[') || /\([^)]*\)$/.test(parsed.utility);
    const rules = policy.rules;

    if (!isCustomUtility && arbitrary && rules?.arbitraryColors && rules.arbitraryColors !== 'off') {
      if (
        declarations.some(
          ({ property, value }) => COLOR_PROPERTY.test(property) && !isDeclaredTokenReference(value, options.theme.tokens),
        )
      ) {
        addFinding(
          'arbitraryColors',
          input.candidate,
          'Use a named color utility backed by a theme token or reference one declared theme token directly.',
        );
      }
    }

    if (!isCustomUtility && arbitrary && rules?.arbitrarySpacing && rules.arbitrarySpacing !== 'off') {
      if (
        declarations.some(
          ({ property, value }) =>
            SPACING_PROPERTY.test(property) && !isDeclaredTokenReference(value, options.theme.tokens),
        )
      ) {
        addFinding(
          'arbitrarySpacing',
          input.candidate,
          'Use a named spacing utility backed by a theme token or reference one declared spacing token directly.',
        );
      }
    }

    if (!isCustomUtility && rules?.allowedTypography && rules.allowedTypography.severity !== 'off') {
      if (
        declarations.some(({ property }) => TYPOGRAPHY_PROPERTIES.has(property)) &&
        !rules.allowedTypography.allow.includes(parsed.utility)
      ) {
        addFinding(
          'allowedTypography',
          input.candidate,
          `Add "${parsed.utility}" to the typography allowlist or replace it with an approved utility.`,
        );
      }
    }

    if (!isCustomUtility && rules?.allowedZIndex && rules.allowedZIndex.severity !== 'off') {
      if (
        declarations.some(({ property }) => property === 'z-index') &&
        !rules.allowedZIndex.allow.includes(parsed.utility)
      ) {
        addFinding(
          'allowedZIndex',
          input.candidate,
          `Add "${parsed.utility}" to the z-index allowlist or replace it with an approved utility.`,
        );
      }
    }

    const replacement = rules?.deprecatedUtilities?.replacements[parsed.utility];
    if (replacement && rules.deprecatedUtilities?.severity !== 'off') {
      addFinding(
        'deprecatedUtilities',
        input.candidate,
        `Replace deprecated utility "${parsed.utility}" with ${JSON.stringify(replacement)}.`,
        replacement,
      );
    }

    function addFinding(
      key: 'arbitraryColors' | 'arbitrarySpacing' | 'allowedTypography' | 'allowedZIndex' | 'deprecatedUtilities',
      candidate: string,
      message: string,
      replacement?: string,
    ) {
      const ruleId = cssxPolicyRuleId(key);
      const severity = ruleSeverity(rules, key);
      if (severity === 'off' || !severity) {
        return;
      }
      const exception = matchingException(policy.exceptions, ruleId, candidate, input.location);
      if (exception) {
        suppressions.push({
          ruleId,
          candidate,
          source: normalizeSource(exception.source),
          reason: exception.reason,
        });
        return;
      }
      diagnostics.push({
        ruleId,
        severity: severity === 'error' ? 'error' : 'warning',
        candidate,
        message,
        ...(input.location ? { location: input.location } : {}),
        ...(replacement ? { replacement } : {}),
      });
    }
  }

  const errors = diagnostics.filter(({ severity }) => severity === 'error').length;
  const warnings = diagnostics.length - errors;
  return {
    schemaVersion: 1,
    diagnostics,
    suppressions,
    summary: { errors, warnings, suppressions: suppressions.length },
  };
}

function ruleSeverity(
  rules: CssxPolicyOptions['rules'],
  key: CssxPolicyRuleKey,
): CssxPolicySeverity | undefined {
  const configured = rules?.[key];
  return typeof configured === 'string' ? configured : configured?.severity;
}

function matchingException(
  exceptions: readonly CssxPolicyException[] | undefined,
  ruleId: CssxPolicyRuleId,
  candidate: string,
  location: CssxPolicyLocation | undefined,
): CssxPolicyException | undefined {
  const source = location?.source;
  if (!source) {
    return undefined;
  }
  const normalizedSource = normalizeSource(source);
  return exceptions?.find(
    (exception) =>
      exception.ruleId === ruleId &&
      exception.candidate === candidate &&
      normalizeSource(exception.source) === normalizedSource,
  );
}

function normalizeSource(source: string): string {
  return source.replaceAll('\\', '/').replace(/^\.\//, '');
}

function isDeclaredTokenReference(value: string, tokens: Readonly<Record<string, string>>): boolean {
  const normalized = value.replace(/\s*!important\s*$/i, '').trim();
  const match = /^var\(\s*(--[\w-]+)\s*\)$/.exec(normalized);
  return match !== null && Object.hasOwn(tokens, match[1]!);
}
