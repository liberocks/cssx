import { expect, it } from 'vitest';

import { encodeSourceCandidate } from './encode-source-candidate';

it('encodes every Unicode code point with an unambiguous separator', () => {
  expect(encodeSourceCandidate('grid-cols-[13rem minmax(0,1fr)]')).toBe(
    '67-72-69-64-2d-63-6f-6c-73-2d-5b-31-33-72-65-6d-20-6d-69-6e-6d-61-78-28-30-2c-31-66-72-29-5d',
  );
});
