import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Eye, EyeOff, Pin, RotateCcw, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { VaultStats } from '@/lib/api';
import {
  countPinnedRules,
  countSnoozedRules,
  type ViewingFocusPersistMode,
  type ViewingFocusState,
} from '@/lib/curationPrefs';

interface ViewingFocusPopoverProps {
  open: boolean;
  onClose: () => void;
  state: ViewingFocusState;
  stats: VaultStats | null;
  hiddenCountInView: number;
  onSetPersistMode: (mode: ViewingFocusPersistMode) => void;
  onToggleFocusPinnedOnly: () => void;
  onToggleSnoozeCategory: (category: string) => void;
  onToggleSnoozeAuthor: (author: string) => void;
  onTogglePinCategory: (category: string) => void;
  onTogglePinAuthor: (author: string) => void;
  onClearSnoozedVideos: () => void;
  onRestoreAllSnoozed: () => void;
  onResetAll: () => void;
}

export function ViewingFocusPopover({
  open,
  onClose,
  state,
  stats,
  hiddenCountInView,
  onSetPersistMode,
  onToggleFocusPinnedOnly,
  onToggleSnoozeCategory,
  onToggleSnoozeAuthor,
  onTogglePinCategory,
  onTogglePinAuthor,
  onClearSnoozedVideos,
  onRestoreAllSnoozed,
  onResetAll,
}: ViewingFocusPopoverProps) {
  const panelRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onOutside);
    };
  }, [open, onClose]);

  const snoozedTotal = countSnoozedRules(state);
  const pinnedTotal = countPinnedRules(state);

  const quickCategories = (stats?.categories ?? []).slice(0, 8);
  const quickAuthors = (stats?.authors ?? []).slice(0, 6);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panelRef}
          initial={{ opacity: 0, y: -10, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 430, damping: 24, mass: 0.78 }}
          role="dialog"
          aria-label="选片聚焦与暂时收起"
          className="cv-chrome absolute right-0 top-[calc(100%+8px)] z-40 w-[min(430px,92vw)] rounded-[16px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] shadow-2xl p-4 space-y-3.5 text-left"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--cv-ink)]">
                <Sparkles className="w-4 h-4 text-[var(--cv-accent)]" />
                <span>选片口味 · 今日视图</span>
              </div>
              <p className="m-0 mt-0.5 text-[11.5px] text-[var(--cv-ink-muted)] leading-relaxed">
                只整理眼前画面，绝不删视频，也不会停掉 Agent 后台收录。
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭选片面板"
              className="p-1 rounded-[8px] text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] hover:bg-[var(--cv-inset)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Core Persist Mode Switch: 重启自动回归原样 vs 记住选择 */}
          <div className="rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/75 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <span className="font-semibold text-[var(--cv-ink)]">收起与置顶保留方式</span>
              <span className="text-[10.5px] text-[var(--cv-ink-muted)]">
                {state.persistMode === 'session' ? '无负担 · 下次打开自动复原' : '已开启长期记住'}
              </span>
            </div>
            <div
              role="radiogroup"
              aria-label="收起与置顶保留方式"
              className="grid grid-cols-2 p-0.5 rounded-[9px] bg-[var(--cv-surface)] border border-[var(--cv-border)]"
            >
              <button
                type="button"
                role="radio"
                aria-checked={state.persistMode === 'session'}
                onClick={() => onSetPersistMode('session')}
                className={cn(
                  'h-7 rounded-[7px] text-[11.5px] font-medium transition-all cursor-pointer',
                  state.persistMode === 'session'
                    ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] font-semibold shadow-2xs'
                    : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                )}
              >
                重启后回归原样（默认）
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={state.persistMode === 'remember'}
                onClick={() => onSetPersistMode('remember')}
                className={cn(
                  'h-7 rounded-[7px] text-[11.5px] font-medium transition-all cursor-pointer',
                  state.persistMode === 'remember'
                    ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] font-semibold shadow-2xs'
                    : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                )}
              >
                记住我的收起设置
              </button>
            </div>
          </div>

          {/* Section 1: 优先置顶（温和白名单语义） */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--cv-ink)]">
                <Pin className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                <span>置顶先看（{pinnedTotal}）</span>
              </span>
              {pinnedTotal > 0 && (
                <button
                  type="button"
                  onClick={onToggleFocusPinnedOnly}
                  className={cn(
                    'px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-colors cursor-pointer',
                    state.focusPinnedOnly
                      ? 'bg-[var(--cv-accent)] border-[var(--cv-accent)] text-[var(--cv-accent-ink)]'
                      : 'bg-[var(--cv-inset)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-accent)]'
                  )}
                >
                  {state.focusPinnedOnly ? '已开启：仅看置顶' : '只看置顶偏爱'}
                </button>
              )}
            </div>

            {pinnedTotal > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {state.pinnedCategories.map((cat) => (
                  <button
                    key={`pcat-${cat}`}
                    type="button"
                    onClick={() => onTogglePinCategory(cat)}
                    title="点击取消置顶"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] border border-[var(--cv-accent)]/35 hover:opacity-80 cursor-pointer"
                  >
                    <Pin className="w-3 h-3" />
                    <span>{cat}</span>
                    <X className="w-3 h-3 opacity-70" />
                  </button>
                ))}
                {state.pinnedAuthors.map((author) => (
                  <button
                    key={`pauth-${author}`}
                    type="button"
                    onClick={() => onTogglePinAuthor(author)}
                    title="点击取消置顶"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] border border-[var(--cv-accent)]/35 hover:opacity-80 cursor-pointer"
                  >
                    <Pin className="w-3 h-3" />
                    <span>@{author}</span>
                    <X className="w-3 h-3 opacity-70" />
                  </button>
                ))}
              </div>
            ) : (
              <p className="m-0 text-[11.5px] text-[var(--cv-ink-muted)]">
                暂无置顶偏好。点下方主题或悬停侧栏分类/博主可把想精看的内容浮到最前。
              </p>
            )}
          </div>

          {/* Section 2: 先收起 / 暂不看（温和黑名单语义） */}
          <div className="space-y-2 pt-2.5 border-t border-[var(--cv-border)]">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--cv-ink)]">
                <EyeOff className="w-3.5 h-3.5 text-[var(--cv-ink-2)]" />
                <span>暂不看 · 已先收起（{snoozedTotal}）</span>
                {hiddenCountInView > 0 && (
                  <span className="text-[10.5px] font-normal text-[var(--cv-ink-muted)]">
                    当前视图藏起 {hiddenCountInView} 条
                  </span>
                )}
              </span>
              {snoozedTotal > 0 && (
                <button
                  type="button"
                  onClick={onRestoreAllSnoozed}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--cv-accent)] hover:underline cursor-pointer"
                >
                  <Eye className="w-3 h-3" />
                  <span>全部恢复</span>
                </button>
              )}
            </div>

            {snoozedTotal > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {state.snoozedCategories.map((cat) => (
                  <button
                    key={`scat-${cat}`}
                    type="button"
                    onClick={() => onToggleSnoozeCategory(cat)}
                    title="点击恢复显示该分类"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] bg-[var(--cv-inset)] text-[var(--cv-ink-2)] border border-[var(--cv-border)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-ink)] cursor-pointer"
                  >
                    <EyeOff className="w-3 h-3 opacity-70" />
                    <span>分类：{cat}</span>
                    <X className="w-3 h-3 opacity-70" />
                  </button>
                ))}
                {state.snoozedAuthors.map((author) => (
                  <button
                    key={`sauth-${author}`}
                    type="button"
                    onClick={() => onToggleSnoozeAuthor(author)}
                    title="点击恢复显示该博主"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] bg-[var(--cv-inset)] text-[var(--cv-ink-2)] border border-[var(--cv-border)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-ink)] cursor-pointer"
                  >
                    <EyeOff className="w-3 h-3 opacity-70" />
                    <span>@{author}</span>
                    <X className="w-3 h-3 opacity-70" />
                  </button>
                ))}
                {state.snoozedVideoIds.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearSnoozedVideos}
                    title="点击恢复所有单条已略过视频"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] bg-[var(--cv-inset)] text-[var(--cv-ink-2)] border border-[var(--cv-border)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-ink)] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3 opacity-70" />
                    <span>已跳过 {state.snoozedVideoIds.length} 条看过的视频</span>
                    <X className="w-3 h-3 opacity-70" />
                  </button>
                )}
              </div>
            ) : (
              <p className="m-0 text-[11.5px] text-[var(--cv-ink-muted)]">
                暂无收起项。不想看某个分类，或重点博主的视频已经看过时，点一下即可先收起。
              </p>
            )}
          </div>

          {/* Quick Picker for Categories & Authors */}
          {(quickCategories.length > 0 || quickAuthors.length > 0) && (
            <div className="pt-2.5 border-t border-[var(--cv-border)] space-y-2 max-h-[195px] overflow-y-auto cv-scroller pr-0.5">
              {quickCategories.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-[var(--cv-ink-muted)]">
                    快捷调整主题分类（左置顶 / 右暂不看）：
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {quickCategories.map((cat) => {
                      const isPinned = state.pinnedCategories.some((x) => x.toLowerCase() === cat.name.toLowerCase());
                      const isSnoozed = state.snoozedCategories.some((x) => x.toLowerCase() === cat.name.toLowerCase());
                      return (
                        <div
                          key={cat.name}
                          className={cn(
                            'flex items-center justify-between gap-1 px-2 py-1 rounded-[8px] border text-[11.5px]',
                            isSnoozed
                              ? 'bg-[var(--cv-inset)]/40 border-[var(--cv-border)] opacity-60'
                              : isPinned
                                ? 'bg-[var(--cv-accent-soft)] border-[var(--cv-accent)]/40'
                                : 'bg-[var(--cv-surface)] border-[var(--cv-border)]'
                          )}
                        >
                          <span className="truncate font-medium">{cat.name}</span>
                          <span className="inline-flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onTogglePinCategory(cat.name)}
                              title={isPinned ? '取消置顶' : '置顶先看'}
                              className={cn(
                                'p-1 rounded hover:bg-[var(--cv-inset)] cursor-pointer',
                                isPinned ? 'text-[var(--cv-accent)]' : 'text-[var(--cv-ink-muted)]'
                              )}
                            >
                              <Pin className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleSnoozeCategory(cat.name)}
                              title={isSnoozed ? '恢复显示' : '先收起（暂不看）'}
                              className={cn(
                                'p-1 rounded hover:bg-[var(--cv-inset)] cursor-pointer',
                                isSnoozed ? 'text-[var(--cv-danger)]' : 'text-[var(--cv-ink-muted)]'
                              )}
                            >
                              {isSnoozed ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                            </button>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {quickAuthors.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-bold text-[var(--cv-ink-muted)]">
                    快捷调整常看博主：
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {quickAuthors.map((a) => {
                      const isPinned = state.pinnedAuthors.some((x) => x.toLowerCase() === a.name.toLowerCase());
                      const isSnoozed = state.snoozedAuthors.some((x) => x.toLowerCase() === a.name.toLowerCase());
                      return (
                        <div
                          key={a.name}
                          className={cn(
                            'flex items-center justify-between gap-1 px-2 py-1 rounded-[8px] border text-[11.5px]',
                            isSnoozed
                              ? 'bg-[var(--cv-inset)]/40 border-[var(--cv-border)] opacity-60'
                              : isPinned
                                ? 'bg-[var(--cv-accent-soft)] border-[var(--cv-accent)]/40'
                                : 'bg-[var(--cv-surface)] border-[var(--cv-border)]'
                          )}
                        >
                          <span className="truncate font-medium">@{a.name}</span>
                          <span className="inline-flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onTogglePinAuthor(a.name)}
                              title={isPinned ? '取消置顶' : '置顶先看'}
                              className={cn(
                                'p-1 rounded hover:bg-[var(--cv-inset)] cursor-pointer',
                                isPinned ? 'text-[var(--cv-accent)]' : 'text-[var(--cv-ink-muted)]'
                              )}
                            >
                              <Pin className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleSnoozeAuthor(a.name)}
                              title={isSnoozed ? '恢复显示' : '先收起（暂不看）'}
                              className={cn(
                                'p-1 rounded hover:bg-[var(--cv-inset)] cursor-pointer',
                                isSnoozed ? 'text-[var(--cv-danger)]' : 'text-[var(--cv-ink-muted)]'
                              )}
                            >
                              {isSnoozed ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                            </button>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {(snoozedTotal > 0 || pinnedTotal > 0) && (
            <div className="pt-2 border-t border-[var(--cv-border)] flex items-center justify-end">
              <button
                type="button"
                onClick={onResetAll}
                className="inline-flex items-center gap-1 text-[11.5px] text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>清空全部选片偏好</span>
              </button>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
