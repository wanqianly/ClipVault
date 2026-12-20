import * as React from 'react';
import { motion } from 'motion/react';
import { cn } from '@/lib/utils';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

interface SegmentedControlProps<T extends string> {
  id: string;
  value: T;
  options: Array<SegmentedOption<T>>;
  onChange: (value: T) => void;
  className?: string;
  size?: 'sm' | 'md';
  ariaLabel?: string;
}

export function SegmentedControl<T extends string>({
  id,
  value,
  options,
  onChange,
  className,
  size = 'md',
  ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'relative inline-flex items-center p-[3px] rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]',
        className
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={active}
            className={cn(
              'relative z-10 inline-flex items-center justify-center gap-1.5 rounded-[7px] font-medium transition-colors duration-150 cursor-pointer select-none whitespace-nowrap',
              size === 'sm' ? 'h-6 px-2 text-[11.5px]' : 'h-[26px] px-2.5 text-[12px]',
              active ? 'text-[var(--cv-ink)] font-semibold' : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
            )}
          >
            {active && (
              <motion.span
                layoutId={`seg-pill-${id}`}
                transition={{ type: 'spring', stiffness: 430, damping: 24, mass: 0.72 }}
                className="absolute inset-0 -z-10 rounded-[7px] bg-[var(--cv-surface-elevated)] border border-[var(--cv-border)] shadow-xs"
                style={{ boxShadow: 'var(--cv-rim-highlight), 0 1px 3px rgb(0 0 0 / 0.08)' }}
              />
            )}
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
