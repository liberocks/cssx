import type { CssxPolicyDiagnostic } from '@cssxio/compiler';

/** Formats policy errors with source locations when the evaluator has them. */
export function formatCssxPolicyErrors(policyErrors: readonly CssxPolicyDiagnostic[]): string {
  const details = policyErrors
    .map(({ candidate, location, message, ruleId }) => {
      const source = location?.source ? `${location.source}:` : '';
      const coordinates = location?.line !== undefined ? `${location.line + 1}:${(location.column ?? 0) + 1}: ` : '';
      return `  ${source}${coordinates}${ruleId} "${candidate}": ${message}`;
    })
    .join('\n');
  return `CSSX policy rejected ${policyErrors.length} candidate${policyErrors.length === 1 ? '' : 's'}:\n${details}`;
}
