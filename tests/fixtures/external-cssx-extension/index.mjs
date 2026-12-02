import { defineCssxExtension } from '@cssxio/compiler';

/** Example external package using only CSSX's documented compiler entry point. */
export const scrollbarExtension = defineCssxExtension({
  schemaVersion: 1,
  name: '@cssx-fixtures/scrollbar-extension',
  version: '1.0.0',
  cssxApi: '^1.0.0',
  utilities: [
    {
      name: 'scrollbar-hidden',
      declarations: [
        { property: 'scrollbar-width', value: 'none' },
        { property: 'display', value: 'none', selectorSuffix: '::-webkit-scrollbar' },
      ],
    },
  ],
  variants: [{ name: 'scrollbar-open', selector: '&[data-scrollbar="open"]' }],
});
