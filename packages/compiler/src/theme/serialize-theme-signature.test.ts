import { expect, it } from 'vitest';

import { serializeThemeSignature } from './serialize-theme-signature';
import { parseTheme } from './theme';
import type { CssxTheme } from './theme';

const theme = (mode: CssxTheme['mode'], prefix = ''): CssxTheme => ({
  tokens: { '--z': 'zed', '--a': 'initial' },
  keyframes: { z: 'frame-z', a: 'frame-a' },
  mode,
  prefix,
});

it('sorts theme tokens and keyframes and represents reset tokens as initial', () => {
  expect(serializeThemeSignature(theme('inline'))).toBe('--a:initial|--z:zed|a:frame-a|z:frame-z');
});

it('includes output mode and prefix for reference themes', () => {
  expect(serializeThemeSignature(theme('reference', 'app'))).toBe(
    'reference:app|--a:initial|--z:zed|a:frame-a|z:frame-z',
  );
});

it('includes a nonempty prefix even when inline output is selected', () => {
  expect(serializeThemeSignature(theme('inline', 'app'))).toBe('inline:app|--a:initial|--z:zed|a:frame-a|z:frame-z');
});

it('includes custom selector definitions in a stable, order-independent theme namespace', () => {
  const first = parseTheme(`
    @custom-variant data-open (&:where([data-state="open"]));
    @custom-variant data-closed (&:where([data-state="closed"]));
  `);
  const reordered = parseTheme(`
    @custom-variant data-closed (&:where([data-state="closed"]));
    @custom-variant data-open (&:where([data-state="open"]));
  `);
  const changed = parseTheme('@custom-variant data-open (&[data-state="open"]);');

  expect(serializeThemeSignature(first)).toBe(serializeThemeSignature(reordered));
  expect(serializeThemeSignature(first)).not.toBe(serializeThemeSignature(changed));
});
