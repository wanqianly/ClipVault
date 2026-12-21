import * as React from 'react';
import { Dialog } from 'radix-ui';
import { AnimatePresence } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  Film,
  ListChecks,
  SkipForward,
  Star,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import type { VideoItem } from '@/lib/api';
import { cn, PLATFORM_META, safeMediaSrc, type VisualEffectsMode } from '@/lib/utils';
import { Button } from './ui/button';
import { MotionDialogBackdrop, MotionDialogShell } from './ui/MotionDialogParts';
import type { CinemaParticleTrigger } from './CinemaParticleField';
import { findMotionTarget, pulseMotionElement } from '@/lib/motionOrigin';
import { useParticleSurface } from '@/lib/useParticleSurface';
import { resolveSceneFx, useFxPreferencesValue } from '@/lib/fxPreferences';

type BatchSize = 5 | 10 | 'all';
type SortMode = 'rating' | 'newest' | 'shortest';

interface QuickDigestModalProps {
  open: boolean;
  loading?: boolean;
  fxMode?: VisualEffectsMode;
  onParticleTrigger?: (opts: CinemaParticleTrigger) => void;
  onOpenChange: (open: boolean) => void;
  inboxItems: VideoItem[];
  onPatch: (id: number, patch: Partial<VideoItem>) => Promise<void>;
  onOpenCinema: (item: VideoItem, seekSec?: number | null) => void;
}

function parseDurSec(dur: string): number {
  const s = String(dur || '').trim();
  if (!s) return 99999;
  const parts = s.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 99999;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return Number(s) || 99999;
}

function parseLeadingTimecode(line: string): { sec: number | null; badge: string; text: string } {
  const m = String(line || '').match(/^\[?(\d{1,2}):(\d{2})(?::(\d{2}))?\]?\s*(.*)$/);
  if (!m) return { sec: null, badge: '', text: String(line || '') };
  const hasH = m[3] !== undefined;
  const sec = hasH ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
  const badge = hasH ? `${m[1]}:${m[2]}:${m[3]}` : `${m[1].padStart(2, '0')}:${m[2]}`;
  return { sec, badge, text: m[4] || line };
}

export function QuickDigestModal({
  open,
  loading = false,
  fxMode = 'smooth',
  onParticleTrigger,
  onOpenChange,
  inboxItems,
  onPatch,
  onOpenCinema,
}: QuickDigestModalProps) {
  const [batchSize, setBatchSize] = React.useState<BatchSize>(5);
  const [sortMode, setSortMode] = React.useState<SortMode>('rating');
  const [queue, setQueue] = React.useState<VideoItem[]>([]);
  const [index, setIndex] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [stats, setStats] = React.useState({ done: 0, todo: 0, trash: 0, skipped: 0 });
  const seededRef = React.useRef(false);
  const isBasicFx = fxMode === 'basic';
  const { shellRef, requestCloseWithParticles, surfaceVariants, overlayTransition } = useParticleSurface<HTMLDivElement>({
    open,
    originKey: 'quick-digest',
    fxMode,
    onParticleTrigger,
    radius: 18,
    layout: 'modal',
  });

  const buildQueue = React.useCallback(
    (source: VideoItem[], size: BatchSize, sort: SortMode) => {
      const list = source.filter((it) => !it.is_demo && it.status === 'inbox');
      const sorted = [...list].sort((a, b) => {
        if (sort === 'rating') return (b.rating || 0) - (a.rating || 0) || (b.value_score || 0) - (a.value_score || 0);
        if (sort === 'shortest') return parseDurSec(a.duration) - parseDurSec(b.duration);
        return String(b.collected_at || '').localeCompare(String(a.collected_at || ''));
      });
      return size === 'all' ? sorted : sorted.slice(0, size);
    },
    []
  );

  React.useEffect(() => {
    if (!open) {
      seededRef.current = false;
      return;
    }
    const nextQ = buildQueue(inboxItems, batchSize, sortMode);
    setQueue(nextQ);
    seededRef.current = nextQ.length > 0;
    setIndex(0);
    setStats({ done: 0, todo: 0, trash: 0, skipped: 0 });
  }, [open, batchSize, sortMode, buildQueue]);

  // Late-arrival hydration when Quick Digest was opened from a non-inbox view (initial snapshot empty)
  React.useEffect(() => {
    if (!open || seededRef.current || index > 0) return;
    const nextQ = buildQueue(inboxItems, batchSize, sortMode);
    if (nextQ.length > 0) {
      seededRef.current = true;
      setQueue(nextQ);
    }
  }, [open, inboxItems, batchSize, sortMode, index, buildQueue]);

  const current = queue[index] ?? null;
  const finished = queue.length > 0 && index >= queue.length;
  const progressPct = queue.length > 0 ? Math.round((Math.min(index, queue.length) / queue.length) * 100) : 0;

  const fxPrefs = useFxPreferencesValue();
  const actionFx = resolveSceneFx(fxMode, fxPrefs, 'actions');
  const advance = React.useCallback(() => setIndex((i) => i + 1), []);

  const handleAction = React.useCallback(
    async (kind: 'done' | 'todo' | 'trash' | 'skip') => {
      if (!current || busy) return;
      if (kind === 'skip') {
        setStats((s) => ({ ...s, skipped: s.skipped + 1 }));
        advance();
        return;
      }
      setBusy(true);
      try {
        if (kind === 'trash') {
          const trashHit = findMotionTarget('trash');
          if (actionFx.mode === 'particle' && actionFx.particleStyle === 'experimental' && onParticleTrigger && shellRef.current) {
            const r = shellRef.current.getBoundingClientRect();
            onParticleTrigger({
              mode: 'trash',
              rect: { left: r.left, top: r.top, width: r.width, height: r.height },
              radius: 18,
              accentHex: '#F43F5E',
              isDark: document.documentElement.dataset.theme === 'starry-obsidian',
              target: trashHit?.point ?? { x: 112, y: 420 },
              targetEl: trashHit?.el,
              targetKey: 'trash',
              layout: 'modal',
              onImpact: () => pulseMotionElement(trashHit?.el ?? 'trash', 'trash'),
            });
          } else if (actionFx.mode !== 'basic') {
            pulseMotionElement(trashHit?.el ?? 'trash', 'trash');
          }
        }
        await onPatch(current.id, { status: kind });
        setStats((s) => ({ ...s, [kind]: s[kind] + 1 }));
        advance();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '操作失败，请重试');
      } finally {
        setBusy(false);
      }
    },
    [current, busy, onPatch, advance, actionFx.mode, actionFx.particleStyle, onParticleTrigger, shellRef]
  );

  React.useEffect(() => {
    if (!open || !current || finished) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (e.key === '1') {
        e.preventDefault();
        void handleAction('done');
      } else if (e.key === '2') {
        e.preventDefault();
        void handleAction('todo');
      } else if (e.key === '3') {
        e.preventDefault();
        onOpenCinema(current, null);
      } else if (e.key === '4') {
        e.preventDefault();
        void handleAction('skip');
      } else if (e.key === '5') {
        e.preventDefault();
        void handleAction('trash');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, current, finished, handleAction, onOpenCinema]);

  const coverSrc = safeMediaSrc(current?.cover_url || current?.keyframes?.[0]?.src || '');
  const remainingInbox = inboxItems.filter((it) => !it.is_demo && it.status === 'inbox').length;

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next ? onOpenChange(true) : requestCloseWithParticles(() => onOpenChange(false)))}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <MotionDialogBackdrop
              transition={overlayTransition}
              className={cn(
                'fixed inset-0 z-50',
                isBasicFx ? 'bg-black/52' : 'bg-black/48 backdrop-blur-[6px]'
              )}
            />
            <Dialog.Content asChild aria-describedby={undefined} onCloseAutoFocus={(e) => e.preventDefault()}>
              <MotionDialogShell
                ref={shellRef}
                variants={surfaceVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="cv-chrome fixed left-1/2 top-1/2 z-50 w-[min(780px,94vw)] max-h-[88vh] -translate-x-1/2 -translate-y-1/2 rounded-[18px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] shadow-2xl flex flex-col overflow-hidden outline-none"
              >
                {/* Header */}
                <header className="px-5 py-3.5 border-b border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-3 flex-wrap shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-[var(--cv-accent)]/12 text-[var(--cv-accent)] flex items-center justify-center shrink-0">
                      <Zap className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <Dialog.Title className="m-0 text-[14.5px] font-bold text-[var(--cv-ink)] truncate">
                        每日 3 分钟速览 · 轻量清积压
                      </Dialog.Title>
                      <div className="text-[11px] text-[var(--cv-ink-muted)]">
                        快捷键 1 已吸收 · 2 待实操 · 3 放映室 · 4 跳过 · 5 回收
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <div className="inline-flex items-center rounded-lg border border-[var(--cv-border)] bg-[var(--cv-surface)] p-0.5 text-[11px]">
                      {([5, 10, 'all'] as BatchSize[]).map((sz) => (
                        <button
                          key={String(sz)}
                          type="button"
                          onClick={() => setBatchSize(sz)}
                          className={cn(
                            'px-2 py-0.5 rounded-md font-medium cursor-pointer transition-colors',
                            batchSize === sz ? 'bg-[var(--cv-accent)] text-white' : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                          )}
                        >
                          {sz === 'all' ? '全部' : `${sz} 条`}
                        </button>
                      ))}
                    </div>

                    <select
                      value={sortMode}
                      onChange={(e) => setSortMode(e.target.value as SortMode)}
                      className="h-7 px-2 rounded-lg border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[11px] text-[var(--cv-ink)] outline-none cursor-pointer"
                    >
                      <option value="rating">高含金量优先</option>
                      <option value="newest">最新收藏</option>
                      <option value="shortest">短片优先</option>
                    </select>

                    <Dialog.Close asChild>
                      <button
                        type="button"
                        aria-label="关闭速览"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--cv-ink-muted)] hover:bg-[var(--cv-surface)] hover:text-[var(--cv-ink)] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </Dialog.Close>
                  </div>
                </header>

                {/* Progress Bar */}
                <div className="h-1.5 w-full bg-[var(--cv-inset)] shrink-0 overflow-hidden">
                  <div
                    className="h-full bg-[var(--cv-accent)] transition-all duration-300"
                    style={{ width: `${finished ? 100 : progressPct}%` }}
                  />
                </div>

                {/* Body */}
                <div className="cv-scroller flex-1 overflow-y-auto p-5">
                  {queue.length === 0 ? (
                    loading ? (
                      <div className="py-16 text-center space-y-2">
                        <Zap className="w-8 h-8 text-[var(--cv-accent)] mx-auto animate-pulse" />
                        <div className="text-[15px] font-bold text-[var(--cv-ink)]">正在加载待检阅清单...</div>
                        <p className="m-0 text-[12px] text-[var(--cv-ink-muted)]">马上为你按含金量排好本轮速览。</p>
                      </div>
                    ) : (
                      <div className="py-16 text-center space-y-2">
                        <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                        <div className="text-[16px] font-bold text-[var(--cv-ink)]">待检阅已全部清零！</div>
                        <p className="m-0 text-[12.5px] text-[var(--cv-ink-muted)]">放松一下，新收藏会自动在后台整理送达。</p>
                      </div>
                    )
                  ) : finished ? (
                    <div className="py-10 text-center space-y-4">
                      <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                      <div>
                        <div className="text-[18px] font-bold text-[var(--cv-ink)]">本轮速览完成 🎉</div>
                        <p className="m-0 mt-1 text-[12.5px] text-[var(--cv-ink-muted)]">
                          库内剩余待检阅：{remainingInbox} 条
                        </p>
                      </div>
                      <div className="grid grid-cols-4 gap-2.5 max-w-[460px] mx-auto text-[12px]">
                        <div className="p-3 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
                          <div className="text-[var(--cv-ink-muted)]">已吸收</div>
                          <div className="font-mono-num text-[18px] font-bold text-emerald-600 dark:text-emerald-400">{stats.done}</div>
                        </div>
                        <div className="p-3 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
                          <div className="text-[var(--cv-ink-muted)]">待实操</div>
                          <div className="font-mono-num text-[18px] font-bold text-[var(--cv-todo)]">{stats.todo}</div>
                        </div>
                        <div className="p-3 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
                          <div className="text-[var(--cv-ink-muted)]">已跳过</div>
                          <div className="font-mono-num text-[18px] font-bold text-[var(--cv-ink-2)]">{stats.skipped}</div>
                        </div>
                        <div className="p-3 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
                          <div className="text-[var(--cv-ink-muted)]">已回收</div>
                          <div className="font-mono-num text-[18px] font-bold text-rose-500">{stats.trash}</div>
                        </div>
                      </div>
                      <div className="flex items-center justify-center gap-2 pt-2">
                        {remainingInbox > 0 && (
                          <Button
                            variant="primary"
                            onClick={() => {
                              setQueue(buildQueue(inboxItems, batchSize, sortMode));
                              setIndex(0);
                              setStats({ done: 0, todo: 0, trash: 0, skipped: 0 });
                            }}
                          >
                            <Zap className="w-3.5 h-3.5" />
                            <span>再来一轮（{batchSize === 'all' ? remainingInbox : Math.min(batchSize, remainingInbox)} 条）</span>
                          </Button>
                        )}
                        <Button variant="subtle" onClick={() => onOpenChange(false)}>返回主界面</Button>
                      </div>
                    </div>
                  ) : current ? (
                    <div className="space-y-4">
                      {/* Counter & Top Meta */}
                      <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--cv-ink-muted)]">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono-num px-2 py-0.5 rounded-full bg-[var(--cv-accent)]/12 text-[var(--cv-accent)] font-bold">
                            {index + 1} / {queue.length}
                          </span>
                          <span className="px-2 py-0.5 rounded-full border border-[var(--cv-border)] bg-[var(--cv-inset)] font-medium text-[var(--cv-ink-2)]">
                            {PLATFORM_META[current.platform]?.short || current.platform}
                          </span>
                          {current.category && (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--cv-inset)] text-[var(--cv-ink-2)]">
                              {current.category}
                            </span>
                          )}
                          {current.duration && (
                            <span className="inline-flex items-center gap-1 font-mono-num">
                              <Clock className="w-3 h-3" /> {current.duration}
                            </span>
                          )}
                          {current.rating > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-amber-500 font-semibold">
                              <Star className="w-3 h-3 fill-current" /> {current.rating}
                            </span>
                          )}
                        </div>
                        <span className="truncate max-w-[180px]">@{current.author}</span>
                      </div>

                      {/* Main Card */}
                      <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr] gap-4">
                        <button
                          type="button"
                          onClick={() => onOpenCinema(current, null)}
                          className="group relative aspect-[16/10] sm:aspect-[4/3] rounded-[12px] overflow-hidden border border-[var(--cv-border)] bg-black/90 cursor-pointer shrink-0"
                          title="点此进入放映室细看"
                        >
                          {coverSrc ? (
                            <img src={coverSrc} alt={current.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-white/60">
                              <Film className="w-8 h-8" />
                            </div>
                          )}
                          <div className="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-gradient-to-t from-black/80 to-transparent text-[11px] text-white/95 font-medium flex items-center justify-between">
                            <span>点击播放细看</span>
                            <span className="font-mono-num text-[10px] opacity-85">{current.penetration_level}</span>
                          </div>
                        </button>

                        <div className="min-w-0 space-y-2.5">
                          <h3 className="m-0 font-editorial text-[19px] font-bold leading-snug text-[var(--cv-ink)]">
                            {current.title}
                          </h3>
                          {current.tldr && (
                            <div className="p-3 rounded-[11px] border border-[var(--cv-accent)]/28 bg-[var(--cv-accent)]/[0.06] text-[13px] font-medium text-[var(--cv-ink)] leading-relaxed">
                              {current.tldr}
                            </div>
                          )}
                          {current.plain_explainer && (
                            <p className="m-0 text-[12px] text-[var(--cv-ink-2)] leading-relaxed line-clamp-3">
                              {current.plain_explainer}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Key Points (Clickable Jump) */}
                      {current.key_points?.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                            核心重点（点击时间码直达放映室画面）
                          </div>
                          <div className="space-y-1.5">
                            {current.key_points.slice(0, 4).map((kp, i) => {
                              const parsed = parseLeadingTimecode(kp);
                              return (
                                <button
                                  key={i}
                                  type="button"
                                  onClick={() => onOpenCinema(current, parsed.sec)}
                                  className="w-full text-left px-3 py-2 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-accent)] transition-colors text-[12px] text-[var(--cv-ink-2)] flex items-start gap-2 cursor-pointer"
                                >
                                  {parsed.badge && (
                                    <span className="font-mono-num text-[11px] font-bold text-[var(--cv-accent)] bg-[var(--cv-accent)]/10 px-1.5 py-0.5 rounded shrink-0">
                                      {parsed.badge}
                                    </span>
                                  )}
                                  <span className="leading-snug line-clamp-2">{parsed.text}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Comment Snippet */}
                      {current.comment_highlights && (
                        <div className="p-2.5 rounded-[10px] border border-amber-500/25 bg-amber-500/[0.05] text-[11.5px] text-[var(--cv-ink-2)] leading-relaxed line-clamp-2">
                          <strong className="text-[var(--cv-ink)]">热评精华：</strong>
                          {current.comment_highlights}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>

                {/* Footer Actions */}
                {current && !finished && (
                  <footer className="px-5 py-3.5 border-t border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-2 flex-wrap shrink-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Button variant="primary" size="sm" disabled={busy} onClick={() => void handleAction('done')}>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>1 · 已吸收</span>
                      </Button>
                      <Button variant="subtle" size="sm" disabled={busy} onClick={() => void handleAction('todo')}>
                        <ListChecks className="w-3.5 h-3.5 text-[var(--cv-todo)]" />
                        <span>2 · 待实操</span>
                      </Button>
                      <Button variant="subtle" size="sm" disabled={busy} onClick={() => onOpenCinema(current, null)}>
                        <Film className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                        <span>3 · 放映室细看</span>
                      </Button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button variant="ghost" size="sm" disabled={busy} onClick={() => void handleAction('skip')}>
                        <SkipForward className="w-3.5 h-3.5" />
                        <span>4 · 跳过</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() => void handleAction('trash')}
                        className="text-rose-500 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>5 · 回收</span>
                      </Button>
                    </div>
                  </footer>
                )}
              </MotionDialogShell>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
