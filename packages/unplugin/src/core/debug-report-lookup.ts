import type { CssxDebugFragment, CssxDebugReport } from './create-debug-report';

/** Looks up one fragment from a versioned report without modifying it. */
export function lookupCssxDebugFragment(report: CssxDebugReport, className: string): CssxDebugFragment | undefined {
  if (report.version !== 2 || report.inspector.version !== 1) {
    return undefined;
  }
  return report.inspector.fragments.find((fragment) => fragment.className === className);
}
