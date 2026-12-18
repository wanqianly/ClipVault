import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-[12.5px] font-medium transition-all duration-150 cursor-pointer disabled:pointer-events-none disabled:opacity-45 active:scale-[0.97] select-none',
  {
    variants: {
      variant: {
        primary:
          'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] shadow-xs hover:bg-[var(--cv-accent-hover)]',
        subtle:
          'bg-[var(--cv-surface)] text-[var(--cv-ink)] border border-[var(--cv-border)] hover:bg-[var(--cv-hover)] hover:border-[var(--cv-border-strong)]',
        ghost:
          'bg-transparent text-[var(--cv-ink-2)] hover:bg-[var(--cv-hover)] hover:text-[var(--cv-ink)]',
        danger:
          'bg-[var(--cv-danger-soft)] text-[var(--cv-danger)] border border-transparent hover:border-[var(--cv-danger)]',
      },
      size: {
        sm: 'h-7 px-2.5 text-[12px] rounded-md',
        md: 'h-8.5 px-3.5',
        icon: 'h-8 w-8 p-0',
      },
    },
    defaultVariants: {
      variant: 'subtle',
      size: 'md',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  )
);
Button.displayName = 'Button';
