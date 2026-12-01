import { expect, it } from 'vitest';

import { containsCssxVariantsCall } from './contains-cssx-variants-call';

it('detects CSSX recipes through namespace and aliased named imports', () => {
  expect(containsCssxVariantsCall(`import * as cssx from '@cssxio/cssx'; cssx.variants({});`, '@cssxio/cssx')).toBe(
    true,
  );
  expect(
    containsCssxVariantsCall(`import { variants as recipe } from '@cssxio/cssx'; recipe({});`, '@cssxio/cssx'),
  ).toBe(true);
  expect(containsCssxVariantsCall(`import { variants } from '@cssxio/cssx'; variants({});`, '@cssxio/cssx')).toBe(true);
});

it('does not select the CSSX fallback for unrelated modules or imports', () => {
  expect(containsCssxVariantsCall(`import { variants } from 'other'; variants({});`, '@cssxio/cssx')).toBe(false);
  expect(containsCssxVariantsCall(`import { create } from '@cssxio/cssx'; const variants = {};`, '@cssxio/cssx')).toBe(
    false,
  );
});
