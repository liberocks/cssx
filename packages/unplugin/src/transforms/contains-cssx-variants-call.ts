/** Detects recipe API source that must use the full CSSX compiler transform. */
export function containsCssxVariantsCall(source: string, importSource: string): boolean {
  if (!source.includes(importSource)) {
    return false;
  }
  return (
    /\bvariants\s*(?:as\s+[A-Za-z_$][\w$]*)?\s*(?=,|})/.test(source) ||
    /\.\s*variants\s*\(/.test(source) ||
    /\bvariants\s*\(/.test(source)
  );
}
