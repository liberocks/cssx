/** Recognizes class names already emitted by an earlier CSSX transform. */
export function isGeneratedClassNames(value: string, buildId?: string): boolean {
  if (!value) {
    return false;
  }
  const scopedSuffix = buildId ? `-b${buildId}` : undefined;
  return value.split(/\s+/).every((className) => {
    if (/^(?:s[0-9A-Za-z]+x|d[0-9a-z]+x)(?:-b[A-Za-z0-9_-]{1,64})?$/.test(className)) {
      return true;
    }
    return scopedSuffix !== undefined && className.length > scopedSuffix.length && className.endsWith(scopedSuffix);
  });
}
