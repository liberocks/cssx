import { expect, it } from 'vitest';

import { hasMalformedCssValue, hasUnsupportedCssUrlFunction } from './has-malformed-css-value';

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
  expect(hasMalformedCssValue('round[/*]*/')).toBe(true);
  expect(hasMalformedCssValue('var(--shape,[round])')).toBe(false);
  expect(hasMalformedCssValue('var(--shape,[round)]')).toBe(true);
  expect(hasMalformedCssValue('round\\]')).toBe(false);
  expect(hasMalformedCssValue('"round\n"')).toBe(true);
  expect(hasMalformedCssValue("'round\r' ")).toBe(true);
  expect(hasMalformedCssValue('"round\f"')).toBe(true);
  expect(hasMalformedCssValue('"a\\\nb"')).toBe(false);
  expect(hasMalformedCssValue('"a\\\rb"')).toBe(false);
  expect(hasMalformedCssValue('"a\\\r\nb"')).toBe(false);
  expect(hasMalformedCssValue('"a\\\fb"')).toBe(false);
  expect(hasMalformedCssValue('round\\\n')).toBe(true);
  expect(hasMalformedCssValue('u\\72')).toBe(false);
  expect(hasMalformedCssValue('u\\0rl(x)')).toBe(false);
  expect(hasMalformedCssValue('u\\110000rl(x)')).toBe(false);
  expect(hasMalformedCssValue('var(--url)')).toBe(false);
  expect(hasMalformedCssValue('"url(x)"')).toBe(false);
  expect(hasMalformedCssValue('/* url(x) */round')).toBe(false);
  expect(hasMalformedCssValue('éurl(x)')).toBe(false);
});

it('detects CSS URL functions before URL recovery can expose later delimiters', () => {
  expect(hasUnsupportedCssUrlFunction('url(x"y)/*")')).toBe(true);
  expect(hasUnsupportedCssUrlFunction('URL(x)')).toBe(true);
  expect(hasUnsupportedCssUrlFunction('u\\72l(x)')).toBe(true);
  expect(hasUnsupportedCssUrlFunction('u\\72 l(x)')).toBe(true);
  expect(hasUnsupportedCssUrlFunction('u\\72\r\nl(x)')).toBe(true);
  expect(hasUnsupportedCssUrlFunction('u\\000072l(x)')).toBe(true);
  expect(hasUnsupportedCssUrlFunction('\\url(x)')).toBe(true);
  expect(hasUnsupportedCssUrlFunction('/* url(x) */round')).toBe(false);
  expect(hasUnsupportedCssUrlFunction('myurl(x)')).toBe(false);
  expect(hasUnsupportedCssUrlFunction('var(--url)')).toBe(false);
  expect(hasUnsupportedCssUrlFunction('url (x)')).toBe(false);
});
