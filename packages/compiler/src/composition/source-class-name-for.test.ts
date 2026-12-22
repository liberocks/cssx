import { expect, it } from 'vitest';

import { encodeSourceCandidate } from './encode-source-candidate';
import { sourceClassNameFor } from './source-class-name-for';

it('keeps safe source names and encodes whitespace or reserved aliases', () => {
  expect(sourceClassNameFor('p-4')).toBe('p-4');
  const sourceCandidate = 'grid-cols-[a b]';
  const alias = sourceClassNameFor(sourceCandidate);
  const collidingSourceCandidate = `cssx-dev-${encodeSourceCandidate(sourceCandidate)}`;

  expect(alias).toBe(`cssx-dev-${encodeSourceCandidate(sourceCandidate)}`);
  expect(sourceClassNameFor(collidingSourceCandidate)).not.toBe(collidingSourceCandidate);
  expect(sourceClassNameFor(collidingSourceCandidate)).not.toBe(alias);
});
