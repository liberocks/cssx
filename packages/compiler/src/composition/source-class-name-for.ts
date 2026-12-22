import { encodeSourceCandidate } from './encode-source-candidate';

/** Encodes names that cannot be emitted as one safe, unambiguous HTML class. */
export function sourceClassNameFor(candidate: string): string {
  return /\s/u.test(candidate) || candidate.startsWith('cssx-dev-')
    ? `cssx-dev-${encodeSourceCandidate(candidate)}`
    : candidate;
}
