/** Shared semantic token names used by the web and React Native adapters. */
export const designTokens = {
  color: {
    brand: 'blue-600',
    brandHover: 'blue-700',
  },
  spacing: {
    compact: '3',
    comfortable: '4',
  },
  radius: {
    control: 'xl',
    iosControl: '2xl',
    androidControl: 'lg',
  },
} as const;

/** Utility sources shared by both targets. Keep this list browser independent. */
export const sharedButtonStyles = {
  base: `flex-row items-center justify-center rounded-${designTokens.radius.control} font-semibold`,
  'intent-primary': `bg-${designTokens.color.brand} text-white`,
  'intent-secondary': 'border border-slate-300 bg-slate-100 text-slate-900',
  'size-small': `px-${designTokens.spacing.compact} py-2`,
  'size-medium': `px-${designTokens.spacing.comfortable} py-3`,
} as const;

/** Browser-only refinements are added only by the web adapter. */
export const webButtonOverrides: Partial<Record<keyof typeof sharedButtonStyles, string>> = {
  base: 'transition-colors',
  'intent-primary': `hover:bg-${designTokens.color.brandHover}`,
  'intent-secondary': 'hover:bg-slate-200',
};

/** Native platform differences are explicit variants, never browser fallbacks. */
export const nativeButtonOverrides: Partial<Record<keyof typeof sharedButtonStyles, string>> = {
  base: `ios:rounded-${designTokens.radius.iosControl} android:rounded-${designTokens.radius.androidControl}`,
};

export type ButtonIntent = 'primary' | 'secondary';
export type ButtonSize = 'small' | 'medium';
export type ButtonStyleName = keyof typeof sharedButtonStyles;
export type ButtonSelection = Readonly<{
  intent?: ButtonIntent;
  size?: ButtonSize;
}>;

/** Returns static style names for a dynamic recipe selection. */
export function selectButtonStyles(selection: ButtonSelection = {}): readonly ButtonStyleName[] {
  const intent = selection.intent ?? 'primary';
  const size = selection.size ?? 'medium';
  return ['base', `intent-${intent}`, `size-${size}`];
}

/** Builds one target's complete static style map without leaking overrides. */
export function buttonStyleSources(target: 'web' | 'native'): Record<ButtonStyleName, string> {
  const overrides = target === 'web' ? webButtonOverrides : nativeButtonOverrides;
  return Object.fromEntries(
    Object.entries(sharedButtonStyles).map(([name, sharedSource]) => {
      const override = overrides[name as ButtonStyleName];
      return [name, [sharedSource, override].filter(Boolean).join(' ')];
    }),
  ) as Record<ButtonStyleName, string>;
}
