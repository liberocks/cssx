import type { CssxPolicyOptions } from './policy-types';
import { validateCssxPolicy } from './validate-cssx-policy';

/** Validates and asserts the public policy type for consumers. */
export function assertCssxPolicy(value: unknown): asserts value is CssxPolicyOptions | undefined {
  if (value === undefined) {
    return;
  }
  const issues = validateCssxPolicy(value);
  if (issues.length > 0) {
    throw new Error(`Invalid CSSX policy: ${issues.map(({ path, message }) => `${path} ${message}`).join(' ')}`);
  }
}
