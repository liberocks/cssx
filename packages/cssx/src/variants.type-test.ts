import { variants } from './variants';

/** Exercises inferred recipe selections and the expected TypeScript errors. */
const button = variants({
  base: 'inline-flex rounded-md',
  variants: {
    intent: { primary: 'bg-blue-600', outline: 'border bg-transparent' },
    size: { sm: 'h-8 px-3', lg: 'h-12 px-6' },
    disabled: { true: 'opacity-50', false: null },
  },
  defaultVariants: { intent: 'primary', size: 'sm', disabled: false },
  compoundVariants: [
    { intent: 'outline', disabled: true, class: 'border-muted' },
    { intent: ['primary', 'outline'], size: ['sm', 'lg'], className: 'font-medium' },
  ],
});

button({ intent: 'outline', size: 'lg', disabled: true, className: 'app-button' });
button({ intent: null, disabled: false });

// @ts-expect-error Unknown recipe axes are rejected.
button({ mood: 'calm' });
// @ts-expect-error Unknown values are rejected for each axis.
button({ intent: 'ghost' });
// @ts-expect-error Boolean axes accept booleans rather than their stringified object keys.
button({ disabled: 'true' });

variants({
  variants: { intent: { primary: 'bg-blue-600' } },
  // @ts-expect-error Defaults must name a declared option.
  defaultVariants: { intent: 'ghost' },
});

variants({
  variants: { intent: { primary: 'bg-blue-600' } },
  compoundVariants: [
    {
      // @ts-expect-error Compound conditions must name a declared axis.
      mood: 'calm',
      class: 'text-sm',
    },
  ],
});
