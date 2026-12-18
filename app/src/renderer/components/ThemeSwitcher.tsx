import * as React from 'react';
import { motion } from 'motion/react';
import { BookOpen, Droplets, Sparkles } from 'lucide-react';
import { cn, type ThemeId } from '@/lib/utils';

const THEMES: Array<{ id: ThemeId; label: string; short: string; icon: React.ReactNode }> = [
  { id: 'liquid-glass', label: '苹果液态玻璃', short: '液态玻璃', icon: <Droplets className="w-3.5 h-3.5" /> },
  { id: 'warm-paper', label: '高级暖白纸感', short: '暖白纸感', icon: <BookOpen className="w-3.5 h-3.5" /> },
  { id: 'starry-obsidian', label: '黑色星空', short: '黑色星空', icon: <Sparkles className="w-3.5 h-3.5" /> },
];

interface ThemeSwitcherProps {
  theme: ThemeId;
  onChange: (next: ThemeId) => void;
  compact?: boolean;
}

export function ThemeSwitcher({ theme, onChange, compact = false }: ThemeSwitcherProps) {
  return (
    <div
      role="radiogroup"
      aria-label="外观主题"
      className={cn(
        'relative grid grid-cols-3 p-[3px] rounded-[11px] border border-[var(--cv-border)] bg-[var(--cv-inset)]',
        compact ? 'w-full' : 'inline-grid'
      )}
    >
      {THEMES.map((t) => {
        const active = theme === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={active}
            title={t.label}
            onClick={() => onChange(t.id)}
            className={cn(
              'relative z-10 inline-flex items-center justify-center gap-1 rounded-[8px] px-2 py-1.5 text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              active ? 'text-[var(--cv-ink)] font-semibold' : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
            )}
          >
            {active && (
              <motion.span
                layoutId="clipvault-theme-pill"
                transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.75 }}
                className="absolute inset-0 -z-10 rounded-[8px] bg-[var(--cv-surface-elevated)] border border-[var(--cv-border)]"
                style={{ boxShadow: 'var(--cv-rim-highlight), 0 2px 6px rgb(0 0 0 / 0.08)' }}
              />
            )}
            {t.icon}
            <span>{t.short}</span>
          </button>
        );
      })}
    </div>
  );
}
