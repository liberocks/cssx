import { expect, it } from 'vitest';

import { parseTheme } from '../../theme/parse-theme';
import { resolveCustomUtilityValue } from './resolve-custom-utility-value';

it('resolves inline theme tokens and leaves unknown variables untouched', () => {
  const theme = parseTheme('@theme { --color-brand: var(--color-base); --color-base: #123456; }');

  expect(resolveCustomUtilityValue(theme, 'color: var(--color-brand)')).toBe('color: #123456');
  expect(resolveCustomUtilityValue(theme, 'color: var(--external-color)')).toBe('color: var(--external-color)');
  expect(resolveCustomUtilityValue(theme, 'display: flex')).toBe('display: flex');
});

it('rewrites theme variables to the configured output prefix', () => {
  const theme = parseTheme('@theme prefix(app) { --color-brand: #123456; }');

  expect(resolveCustomUtilityValue(theme, 'color: var(--color-brand)')).toBe('color: var(--app-color-brand)');
});
