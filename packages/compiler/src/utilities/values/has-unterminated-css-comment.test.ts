import { expect, it } from 'vitest';

import { hasUnterminatedCssComment } from './has-unterminated-css-comment';

it('detects an unfinished CSS comment outside quoted strings', () => {
  expect(hasUnterminatedCssComment('round')).toBe(false);
  expect(hasUnterminatedCssComment('round/* valid */')).toBe(false);
  expect(hasUnterminatedCssComment('var(--shape, "/* inside string")')).toBe(false);
  expect(hasUnterminatedCssComment('"a\\"/*" \'b\' x')).toBe(false);
  expect(hasUnterminatedCssComment('"a" /* unfinished')).toBe(true);
  expect(hasUnterminatedCssComment('round/* unfinished')).toBe(true);
  expect(hasUnterminatedCssComment('round/* valid *//* unfinished')).toBe(true);
});
