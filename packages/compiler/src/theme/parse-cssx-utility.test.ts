import { expect, it } from 'vitest';

import { parseCssxUtility } from './parse-cssx-utility';

it('parses one static utility body into immutable declarations', () => {
  const source = '@utility scrollbar-hidden { scrollbar-width: none; &::-webkit-scrollbar { display: none; } }';
  const utility = parseCssxUtility(
    'scrollbar-hidden',
    ' scrollbar-width: none; &::-webkit-scrollbar { display: none; } ',
    source,
    source.indexOf('{') + 1,
    0,
  );

  expect(utility).toMatchObject({
    name: 'scrollbar-hidden',
    declarations: [
      { property: 'scrollbar-width', value: 'none' },
      { property: 'display', value: 'none', selectorSuffix: '::-webkit-scrollbar' },
    ],
    source: { line: 1, column: 1 },
  });
  expect(Object.isFrozen(utility)).toBe(true);
  expect(Object.isFrozen(utility.declarations[0])).toBe(true);
});

it('rejects a utility body with no declarations', () => {
  expect(() => parseCssxUtility('empty', ' /* empty */ ', '@utility empty { /* empty */ }', 16, 0)).toThrow(
    'the definition must contain at least one declaration',
  );
});
