import { expect, it } from 'vitest';

import { nativeButtonStyles as androidNativeButtonStyles } from '../../../examples/expo/src/design-system/native.android';
import { nativeButtonStyles as iosNativeButtonStyles } from '../../../examples/expo/src/design-system/native.ios';
import { buttonStyleSources, selectButtonStyles } from '../../../examples/expo/src/design-system/recipe';
import { compileWebButtonStyles } from '../../../examples/expo/src/design-system/web';
import { create, props } from './index';

it('compiles shared recipe tokens to CSS with explicit web-only overrides', async () => {
  const web = await compileWebButtonStyles();
  expect(web.css).toContain('background-color:oklch(54.62% 0.245 262.881)');
  expect(web.css).toContain('padding-left:calc(0.25rem * 4)');
  expect(web.css).toContain('border-radius:0.75rem');
  expect(web.css).toContain('hover');
  expect(web.css).toContain('background-color:oklch(48.79% 0.243 264.376)');
  expect(web.classNames['intent-primary']).toBeTruthy();
});

it('resolves dynamic recipe selections to native styles and platform overrides', () => {
  const selection = selectButtonStyles({ intent: 'primary', size: 'medium' });
  expect(selection).toEqual(['base', 'intent-primary', 'size-medium']);

  const iosReference = create(buttonStyleSources('native'), { platform: 'ios' });
  const androidReference = create(buttonStyleSources('native'), { platform: 'android' });
  const ios = props(...selection.map((name) => iosNativeButtonStyles[name])).style;
  const android = props(...selection.map((name) => androidNativeButtonStyles[name])).style;

  expect(ios).toMatchObject({
    backgroundColor: '#155dfc',
    paddingLeft: 16,
    paddingRight: 16,
    borderRadius: 16,
    flexDirection: 'row',
  });
  expect(android).toMatchObject({
    backgroundColor: '#155dfc',
    paddingLeft: 16,
    paddingRight: 16,
    borderRadius: 8,
    flexDirection: 'row',
  });
  expect(iosNativeButtonStyles).toEqual(iosReference);
  expect(androidNativeButtonStyles).toEqual(androidReference);
});

it('rejects browser-only selectors instead of silently dropping them on native', () => {
  expect(() => create({ browserOnly: 'hover:bg-blue-600' })).toThrow(
    'CSSX React Native cannot represent the variant in "hover:bg-blue-600".',
  );
});
