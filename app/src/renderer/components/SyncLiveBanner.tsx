import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2, Sparkles } from 'lucide-react';
import type { PenetrationProgress, SyncLiveStatus } from '@/lib/api';

interface SyncLiveBannerProps {
  progress: PenetrationProgress | null;
  liveStatus: SyncLiveStatus | null;
}

/**
 * Lightweight, non-intrusive live progress ribbon showing active Agent penetration /
 * batch commit / comment backfill progress in real time. Automatically hides when idle.
 */
export function SyncLiveBanner({ progress, liveStatus }: SyncLiveBannerProps) {
  const activeProg = progress?.active ? progress : liveStatus?.progress?.active ? liveStatus.progress : null;
  const batch = liveStatus?.batch_progress && !liveStatus.batch_progress.finalized && liveStatus.batch_progress.pending_batches > 0
    ? liveStatus.batch_progress
    : null;

  const visible = Boolean(activeProg || batch);
  const current = activeProg ? activeProg.current : (batch?.completed_batches ?? 0);
  const total = activeProg ? activeProg.total : (batch?.total_batches ?? 0);
  const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;

  const headline = activeProg
    ? activeProg.stage || 'AI Agent 正在执行穿透任务'
    : batch
      ? `分批质检进行中：已完成 ${batch.completed_batches} / ${batch.total_batches} 批（共 ${batch.total_items} 条）`
      : '';
  const detail = activeProg?.current_title || '';

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="cv-sync-live-banner"
          data-sync-live-banner="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="border-b border-[var(--cv-accent)]/25 bg-[var(--cv-accent-soft)]/70 shrink-0"
        >
          <div className="px-6 py-2 flex items-center justify-between gap-4 text-[12px]">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="h-3.5 w-3.5 text-[var(--cv-accent)] animate-spin shrink-0" />
              <span className="font-semibold text-[var(--cv-ink)] truncate">
                {headline}
              </span>
              {detail && (
                <span className="hidden sm:inline text-[11.5px] text-[var(--cv-ink-muted)] truncate max-w-[300px]">
                  · {detail}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="inline-flex items-center gap-1 text-[11.5px] font-mono-num font-semibold text-[var(--cv-accent)]">
                <Sparkles className="h-3 w-3" />
                {total > 0 ? `${current}/${total} (${pct}%)` : '处理中'}
              </span>
              {total > 0 && (
                <div className="w-32 h-1.5 rounded-full bg-[var(--cv-surface)] overflow-hidden">
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-[var(--cv-accent)] to-emerald-500"
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(4, pct)}%` }}
                    transition={{ duration: 0.35 }}
                  />
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
