/** Creates a deterministic source-located error for a CSSX utility definition. */
export function cssxUtilityDiagnostic(source: string, offset: number, name: string, message: string): Error {
  const prefix = source.slice(0, offset);
  const lineBreak = prefix.lastIndexOf('\n');
  const line = prefix.split('\n').length;
  const column = prefix.length - lineBreak;
  return new Error(`CSSX @utility "${name}" at ${line}:${column}: ${message}.`);
}
