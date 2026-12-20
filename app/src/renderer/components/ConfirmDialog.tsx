import * as React from 'react';
import { AlertTriangle, Flame, ShieldAlert, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';

export interface ConfirmDialogProps {
  open: boolean;
  tone?: 'danger' | 'warning' | 'primary';
  title: string;
  description: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

/**
 * Native <dialog> Confirmation Guard (Modern Web Guidance compliant):
 * - Opened via showModal() so browser manages top-layer, inert background, focus return & Esc.
 * - Safe action (Cancel) receives initial focus on destructive confirmations to prevent accidental Enter.
 * - Resetting returnValue prevents stale close states across re-opens.
 */
export function ConfirmDialog({
  open,
  tone = 'warning',
  title,
  description,
  details = [],
  confirmLabel = '确认执行',
  cancelLabel = '取消',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = React.useRef<HTMLDialogElement | null>(null);
  const titleId = React.useId();

  React.useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      if (!dlg.open) {
        dlg.returnValue = '';
        dlg.showModal();
      }
    } else if (dlg.open) {
      dlg.returnValue = '';
      dlg.close();
    }
  }, [open]);

  const handleClose = () => {
    const dlg = dialogRef.current;
    if (dlg) dlg.returnValue = '';
    if (open) onCancel();
  };

  const handleCancelEvent = (e: React.SyntheticEvent<HTMLDialogElement>) => {
    if (busy) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    onCancel();
  };

  const Icon = tone === 'danger' ? Flame : tone === 'primary' ? ShieldCheck : AlertTriangle;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={handleClose}
      onCancel={handleCancelEvent}
      className="cv-native-dialog"
    >
      {open && (
        <div className="w-[min(450px,calc(100vw-24px))] rounded-[18px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] shadow-2xl overflow-hidden">
          <div
            className={cn(
              'h-[3px] w-full',
              tone === 'danger'
                ? 'bg-gradient-to-r from-rose-500 via-orange-500 to-amber-400'
                : tone === 'primary'
                  ? 'bg-gradient-to-r from-[var(--cv-accent)] via-emerald-500 to-cyan-400'
                  : 'bg-gradient-to-r from-amber-500 via-orange-400 to-rose-400'
            )}
          />
          <div className="p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  'w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 border',
                  tone === 'danger'
                    ? 'bg-[var(--cv-danger-soft)] border-[var(--cv-danger)]/30 text-[var(--cv-danger)]'
                    : tone === 'primary'
                      ? 'bg-[var(--cv-accent-soft)] border-[var(--cv-accent)]/30 text-[var(--cv-accent)]'
                      : 'bg-amber-500/14 border-amber-500/30 text-amber-600 dark:text-amber-300'
                )}
              >
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <h1 id={titleId} className="m-0 font-editorial text-[16px] font-bold text-[var(--cv-ink)] leading-snug">
                  {title}
                </h1>
                <p className="m-0 text-[13px] text-[var(--cv-ink-2)] leading-relaxed">{description}</p>
              </div>
            </div>

            {details.length > 0 && (
              <div className="p-3 rounded-[11px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-1.5 text-[12px] text-[var(--cv-ink-2)]">
                {details.map((line, i) => (
                  <div key={i} className="flex items-start gap-2 leading-relaxed">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--cv-accent)]" />
                    <span>{line}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="subtle"
                size="sm"
                disabled={busy}
                autoFocus={tone === 'danger' || tone === 'warning'}
                onClick={onCancel}
              >
                {cancelLabel}
              </Button>
              <Button
                type="button"
                variant={tone === 'danger' ? 'danger' : 'primary'}
                size="sm"
                disabled={busy}
                autoFocus={tone === 'primary'}
                onClick={() => void onConfirm()}
              >
                {busy ? '处理中...' : confirmLabel}
              </Button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
