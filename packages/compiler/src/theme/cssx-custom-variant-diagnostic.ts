/** Creates a deterministic source-located error for a CSSX custom variant. */
export function cssxCustomVariantDiagnostic(source: string, offset: number, name: string, message: string): Error {
  const prefix = source.slice(0, offset);
  const lineBreak = prefix.lastIndexOf('\n');
  const line = prefix.split('\n').length;
  const column = prefix.length - lineBreak;
  return new Error(`CSSX @custom-variant "${name}" at ${line}:${column}: ${message}.`);
}
