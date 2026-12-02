import * as cssxMigrate from '@cssxio/cssx';

/* eslint-disable @typescript-eslint/no-namespace, @typescript-eslint/no-empty-object-type -- the isolated fixture declares the host JSX type shape */
declare global {
  namespace JSX {
    interface Element {}
    interface IntrinsicElements {
      button: {
        readonly type?: string;
        readonly disabled?: boolean;
        readonly className?: string;
        readonly 'data-testid'?: string;
      };
    }
  }
}

type ButtonProps = {
  readonly intent: 'primary' | 'outline';
  readonly size: 'default' | 'sm';
  readonly disabled?: boolean;
  readonly className?: string;
  readonly 'data-testid': string;
};

const buttonVariants = cssxMigrate.variants({
  base: 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
  variants: {
    intent: {
      primary: 'bg-primary text-primary-foreground shadow hover:bg-primary/90',
      outline: 'border border-input bg-background shadow-sm hover:bg-accent hover:text-accent-foreground',
    },
    size: {
      default: 'h-9 px-4 py-2',
      sm: 'h-8 rounded-md px-3 text-xs',
    },
  },
  defaultVariants: { intent: 'primary', size: 'default' },
});

export function ShadcnButton(props: ButtonProps) {
  return (
    <button
      type="button"
      disabled={props.disabled}
      data-testid={props['data-testid']}
      className={
        cssxMigrate.props(
          buttonVariants({
            intent: props.intent,
            size: props.size,
            className: props.className,
          }),
        ).className
      }
    />
  );
}
