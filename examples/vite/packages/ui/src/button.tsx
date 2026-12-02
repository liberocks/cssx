import { sx } from '@cssxio/cssx';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'outline' | 'ghost';
export type ButtonSize = 'default' | 'sm' | 'lg' | 'icon';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly intent?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly children?: ReactNode;
};

/** A small shadcn-compatible Button implemented with CSSX's explicit `sx()` API. */
export function Button({
  intent = 'primary',
  size = 'default',
  disabled = false,
  className,
  children,
  ...buttonProps
}: ButtonProps) {
  const cssxClassName = sx(
    'inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
    intent === 'primary' && 'bg-primary text-primary-foreground hover:bg-primary/90',
    intent === 'secondary' && 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
    intent === 'destructive' && 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
    intent === 'outline' && 'border border-input bg-background hover:bg-accent hover:text-accent-foreground',
    intent === 'ghost' && 'hover:bg-accent hover:text-accent-foreground',
    size === 'default' && 'h-9 px-4 py-2',
    size === 'sm' && 'h-8 rounded-md px-3 text-xs',
    size === 'lg' && 'h-10 rounded-md px-8',
    size === 'icon' && 'size-9',
  );

  return (
    <button {...buttonProps} className={[cssxClassName, className].filter(Boolean).join(' ')} disabled={disabled}>
      {children}
    </button>
  );
}
