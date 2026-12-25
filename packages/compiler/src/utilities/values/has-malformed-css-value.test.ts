import { expect, it } from 'vitest';

import { hasMalformedCssValue } from './has-malformed-css-value';

it('detects unbalanced strings, comments, and parentheses in decoded CSS values', () => {
  expect(hasMalformedCssValue('round')).toBe(false);
  expect(hasMalformedCssValue('superellipse(2.5)')).toBe(false);
  expect(hasMalformedCssValue('round/* valid */')).toBe(false);
  expect(hasMalformedCssValue('var(--shape, "/* inside string")')).toBe(false);
  expect(hasMalformedCssValue('"a\\"(/*" \'b\' x')).toBe(false);
  expect(hasMalformedCssValue('"a" /* unfinished')).toBe(true);
  expect(hasMalformedCssValue('round/* unfinished')).toBe(true);
  expect(hasMalformedCssValue('round/* valid *//* unfinished')).toBe(true);
  expect(hasMalformedCssValue('round(/*)*/')).toBe(true);
  expect(hasMalformedCssValue('round\\"/*')).toBe(true);
  expect(hasMalformedCssValue('"round')).toBe(true);
  expect(hasMalformedCssValue('superellipse(2.5')).toBe(true);
  expect(hasMalformedCssValue('round)')).toBe(true);
  expect(hasMalformedCssValue('round\\')).toBe(true);
  expect(hasMalformedCssValue('"round\\')).toBe(true);
});
