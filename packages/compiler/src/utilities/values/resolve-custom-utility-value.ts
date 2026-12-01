import { resolveThemeValue } from '../../theme/resolve-theme-value';
import { themeTokenName } from '../../theme/theme-token-name';
import type { CssxTheme } from '../../theme/theme-types';

/** Resolves simple theme-variable references in one custom declaration value. */
export function resolveCustomUtilityValue(theme: CssxTheme, value: string): string {
  return value.replace(/var\(\s*(--[a-z0-9_-]+)\s*\)/gi, (reference, name: string) => {
    if (theme.mode === 'inline') {
      return resolveThemeValue(theme, name) ?? reference;
    }
    return `var(${themeTokenName(theme, name)})`;
  });
}
