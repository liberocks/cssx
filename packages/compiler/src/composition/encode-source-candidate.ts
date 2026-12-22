/** Reversibly encodes every Unicode code point with an unambiguous separator. */
export function encodeSourceCandidate(candidate: string): string {
  return Array.from(candidate, (character) => character.codePointAt(0)!.toString(16)).join('-');
}
