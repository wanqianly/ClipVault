import * as React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Heart,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Play,
  Plus,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, type FollowedCreator, type VaultStats, type VideoItem } from '@/lib/api';
import {
  cn,
  formatCompactNum,
  formatContentType,
  getCategorySlot,
  PENETRATION_META,
  PLATFORM_META,
  safeHttpUrl,
  safeMediaSrc,
} from '@/lib/utils';
import { Button } from './ui/button';
import { PrismAtmosphere } from './PrismAtmosphere';

interface CreatorZoneViewProps {
  stats: VaultStats | null;
  initialCreatorId?: number | null;
  onExit: () => void;
  onOpenItem: (item: VideoItem, list: VideoItem[]) => void;
  onRefreshVault: () => Promise<void>;
}

/**
 * Creative Optical Filmstrip Timeline Dial (Leica focus ring × macOS Dock lens wave × Prism shimmer)
 * - Quiet & unobtrusive when idle; awakens with prismatic lens-magnified ticks on scroll or hover
 * - Supports click-to-jump and continuous scrub dragging along the entire timeline
 * - Left = Newest, Right = Oldest
 */
function PrismOpticalDial({
  items,
  scrollPos,
  isInteracting,
  onSeekTo,
  onScrubStart,
  onScrubEnd,
}: {
  items: VideoItem[];
  scrollPos: number;
  isInteracting: boolean;
  onSeekTo: (pos: number, snapAfter?: boolean) => void;
  onScrubStart: () => void;
  onScrubEnd: () => void;
}) {
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const [hoverNorm, setHoverNorm] = React.useState<number | null>(null);
  const [dragging, setDragging] = React.useState(false);

  const count = items.length;
  const activeIdx = Math.max(0, Math.min(count - 1, Math.round(scrollPos)));
  const currentItem = items[activeIdx];
  const progressNorm = count > 1 ? Math.max(0, Math.min(1, scrollPos / (count - 1))) : 0;

  // Build crisp optical ticks: always 37~49 delicate ticks so even 2 items look like a precision lens dial
  const totalTicks = React.useMemo(() => {
    if (count <= 1) return 25;
    const minTicks = 37;
    const stepsPerItem = Math.max(2, Math.ceil((minTicks - 1) / (count - 1)));
    return Math.min(65, (count - 1) * stepsPerItem + 1);
  }, [count]);

  const computePosFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el || count <= 1) return 0;
    const rect = el.getBoundingClientRect();
    const norm = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return norm * (count - 1);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    onScrubStart();
    onSeekTo(computePosFromClientX(e.clientX), false);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = trackRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      setHoverNorm(Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))));
    }
    if (dragging) {
      e.stopPropagation();
      onSeekTo(computePosFromClientX(e.clientX), false);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.stopPropagation();
    setDragging(false);
    onScrubEnd();
    onSeekTo(Math.round(computePosFromClientX(e.clientX)), true);
  };

  const focusNorm = hoverNorm !== null ? hoverNorm : progressNorm;
  const previewIdx = Math.max(
    0,
    Math.min(count - 1, Math.round((hoverNorm !== null && !dragging ? hoverNorm : progressNorm) * Math.max(0, count - 1)))
  );
  const previewItem = items[previewIdx] || currentItem;
  const previewDate = (previewItem?.published_at || previewItem?.collected_at || '').replace(/-/g, ' · ');
  const awake = isInteracting || hoverNorm !== null || dragging;

  return (
    <div
      onPointerLeave={() => {
        if (!dragging) setHoverNorm(null);
      }}
      className={cn(
        'relative flex flex-col items-center select-none transition-opacity duration-500',
        awake ? 'opacity-100' : 'opacity-42 hover:opacity-100'
      )}
    >
      {/* Floating Optical Date Coordinate Pill */}
      <div className="relative w-[min(460px,78vw)] h-7 mb-1 pointer-events-none">
        <div
          className="absolute bottom-0 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]/92 text-[var(--cv-ink)] shadow-sm backdrop-blur-md whitespace-nowrap transition-[left] duration-75"
          style={{ left: `${Math.max(12, Math.min(88, focusNorm * 100))}%` }}
        >
          {previewIdx === 0 && (
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--cv-accent)] shrink-0" />
          )}
          <span className="font-mono-num tracking-wide">
            {previewDate || '时间线'}
          </span>
          <span className="opacity-45">·</span>
          <span className="font-mono-num text-[var(--cv-ink-muted)]">
            {previewIdx + 1}/{count}
          </span>
        </div>
      </div>

      {/* Tactile Prismatic Optical Scale */}
      <div className="flex items-center gap-3.5">
        <span className="text-[10.5px] font-medium tracking-widest text-[var(--cv-ink-muted)] shrink-0">
          最新
        </span>

        <div
          ref={trackRef}
          role="slider"
          aria-label="棱镜时间刻盘（左最新、右最老）"
          aria-valuemin={1}
          aria-valuemax={Math.max(1, count)}
          aria-valuenow={activeIdx + 1}
          tabIndex={0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative w-[min(460px,72vw)] h-9 flex items-end justify-between px-3 py-1.5 rounded-full border border-[var(--cv-border)]/70 bg-[var(--cv-surface)]/55 backdrop-blur-md cursor-ew-resize shadow-xs"
        >
          {/* Ambient optical indicator glow behind active needle */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-1 h-4 w-20 -translate-x-1/2 rounded-full blur-md opacity-45"
            style={{
              left: `${progressNorm * 100}%`,
              background:
                'linear-gradient(90deg, rgba(56,189,248,0.6), rgba(99,102,241,0.75), rgba(244,114,182,0.55))',
            }}
          />

          {Array.from({ length: totalTicks }).map((_, tIdx) => {
            const norm = totalTicks > 1 ? tIdx / (totalTicks - 1) : 0;
            const isItemMajor =
              count <= 1
                ? tIdx === Math.floor(totalTicks / 2)
                : Math.abs(norm * (count - 1) - Math.round(norm * (count - 1))) < 0.04;

            const distToActive = Math.abs(norm - progressNorm);
            const distToLens = Math.abs(norm - focusNorm);
            const lensLift = Math.exp(-Math.pow(distToLens / 0.11, 2));
            const activeGlow = Math.exp(-Math.pow(distToActive / 0.075, 2));

            const baseH = isItemMajor ? 11 : 6;
            const heightPx = Math.round(baseH + lensLift * (isItemMajor ? 12 : 8));
            const isNeedle = distToActive < (totalTicks > 1 ? 0.55 / (totalTicks - 1) : 1);

            let bg = 'var(--cv-ink-muted)';
            let opacity = isItemMajor ? 0.45 : 0.22;
            if (isNeedle) {
              bg = 'var(--cv-accent)';
              opacity = 1;
            } else if (activeGlow > 0.25 || lensLift > 0.35) {
              const strength = Math.max(activeGlow, lensLift * 0.85);
              opacity = Math.min(0.95, 0.35 + strength * 0.6);
              if (norm < progressNorm) {
                bg = 'color-mix(in oklab, #38BDF8 65%, var(--cv-accent))';
              } else {
                bg = 'color-mix(in oklab, #A78BFA 62%, var(--cv-accent))';
              }
            }

            return (
              <span
                key={tIdx}
                className="pointer-events-none rounded-full transition-[height,opacity] duration-100 ease-out"
                style={{
                  width: isNeedle ? '2.5px' : isItemMajor ? '1.8px' : '1.2px',
                  height: `${heightPx}px`,
                  backgroundColor: bg,
                  opacity,
                }}
              />
            );
          })}
        </div>

        <span className="text-[10.5px] font-medium tracking-widest text-[var(--cv-ink-muted)] shrink-0">
          更早
        </span>
      </div>
    </div>
  );
}

export function CreatorZoneView({
  stats,
  initialCreatorId = null,
  onExit,
  onOpenItem,
  onRefreshVault,
}: CreatorZoneViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const [creators, setCreators] = React.useState<FollowedCreator[]>([]);
  const [items, setItems] = React.useState<VideoItem[]>([]);
  const [selectedCreatorId, setSelectedCreatorId] = React.useState<number | null>(initialCreatorId);
  const [loading, setLoading] = React.useState(true);

  // Continuous floating-point deck position (0 = leftmost/newest, items.length - 1 = rightmost/oldest)
  const [scrollPos, setScrollPos] = React.useState(0);
  const [isInteracting, setIsInteracting] = React.useState(false);

  const posRef = React.useRef(0);
  const targetRef = React.useRef(0);
  const velRef = React.useRef(0);
  const rafRef = React.useRef<number>(0);
  const snapTimerRef = React.useRef<number | null>(null);
  const idleTimerRef = React.useRef<number | null>(null);
  const draggingRef = React.useRef(false);
  const dragMovedRef = React.useRef(false);
  const dragStartXRef = React.useRef(0);
  const dragStartPosRef = React.useRef(0);
  const dragLastXRef = React.useRef(0);
  const dragLastTimeRef = React.useRef(0);
  const dragVelocityRef = React.useRef(0);
  const isScrubbingDialRef = React.useRef(false);

  const [addPanelOpen, setAddPanelOpen] = React.useState(false);
  const [urlInput, setUrlInput] = React.useState('');
  const [nickInput, setNickInput] = React.useState('');
  const [adding, setAdding] = React.useState(false);

  const maxIndex = Math.max(0, items.length - 1);
  const maxIndexRef = React.useRef(maxIndex);
  maxIndexRef.current = maxIndex;

  const markInteracting = React.useCallback(() => {
    setIsInteracting(true);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      if (!draggingRef.current && !isScrubbingDialRef.current) {
        setIsInteracting(false);
      }
    }, 2200);
  }, []);

  const startPhysicsLoop = React.useCallback(() => {
    if (rafRef.current) return;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;

      const maxIdx = maxIndexRef.current;
      // Soft rubber-band clamp on target during free motion
      const clampedTarget = Math.max(0, Math.min(maxIdx, targetRef.current));
      const target = draggingRef.current ? targetRef.current : clampedTarget;

      if (prefersReducedMotion) {
        posRef.current = target;
        velRef.current = 0;
        setScrollPos(posRef.current);
        rafRef.current = 0;
        return;
      }

      // Critically-damped iOS-like spring physics
      const stiffness = draggingRef.current ? 320 : 175;
      const damping = draggingRef.current ? 34 : 24.5;
      const force = (target - posRef.current) * stiffness;
      velRef.current = (velRef.current + force * dt) * Math.exp(-damping * dt);
      posRef.current += velRef.current * dt;

      const settled =
        !draggingRef.current &&
        Math.abs(target - posRef.current) < 0.0012 &&
        Math.abs(velRef.current) < 0.004;

      if (settled) {
        posRef.current = target;
        velRef.current = 0;
        setScrollPos(posRef.current);
        rafRef.current = 0;
        return;
      }

      setScrollPos(posRef.current);
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
  }, [prefersReducedMotion]);

  const scheduleSnap = React.useCallback(
    (delayMs = 150) => {
      if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = window.setTimeout(() => {
        if (draggingRef.current || isScrubbingDialRef.current) return;
        const maxIdx = maxIndexRef.current;
        const snapped = Math.max(0, Math.min(maxIdx, Math.round(targetRef.current)));
        targetRef.current = snapped;
        startPhysicsLoop();
      }, delayMs);
    },
    [startPhysicsLoop]
  );

  const glideTo = React.useCallback(
    (nextPos: number, snapAfter = true) => {
      const maxIdx = maxIndexRef.current;
      targetRef.current = Math.max(0, Math.min(maxIdx, nextPos));
      markInteracting();
      startPhysicsLoop();
      if (snapAfter) scheduleSnap(180);
    },
    [markInteracting, scheduleSnap, startPhysicsLoop]
  );

  const stepBy = React.useCallback(
    (delta: number) => {
      const maxIdx = maxIndexRef.current;
      const base = Math.round(targetRef.current);
      targetRef.current = Math.max(0, Math.min(maxIdx, base + delta));
      markInteracting();
      startPhysicsLoop();
    },
    [markInteracting, startPhysicsLoop]
  );

  React.useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, []);

  const loadZone = React.useCallback(async (creatorId: number | null) => {
    setLoading(true);
    try {
      const res = await api.getCreatorZone(creatorId || undefined);
      setCreators(res.creators || []);
      setItems(res.items || []);
      const maxI = Math.max(0, (res.items?.length || 1) - 1);
      const clamped = Math.max(0, Math.min(posRef.current, maxI));
      posRef.current = clamped;
      targetRef.current = clamped;
      velRef.current = 0;
      setScrollPos(clamped);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载博主专区失败');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadZone(selectedCreatorId);
  }, [selectedCreatorId, loadZone]);

  React.useEffect(() => {
    posRef.current = 0;
    targetRef.current = 0;
    velRef.current = 0;
    setScrollPos(0);
  }, [selectedCreatorId]);

  const activeIndex = Math.max(0, Math.min(maxIndex, Math.round(scrollPos)));

  // Keyboard navigation: Left = newer, Right = older, Enter = open, Esc = exit
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (addPanelOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setAddPanelOpen(false);
        }
        return;
      }
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepBy(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepBy(1);
      } else if (e.key === 'Enter' && items[activeIndex]) {
        e.preventDefault();
        onOpenItem(items[activeIndex], items);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [addPanelOpen, activeIndex, items, onExit, onOpenItem, stepBy]);

  // Continuous smooth wheel glide (iOS App Switcher momentum feel, NOT discrete snapping jumps!)
  const handleWheel = (e: React.WheelEvent) => {
    if (addPanelOpen || items.length <= 1) return;
    const dominant = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(dominant) < 1) return;
    // Notched mouse wheel (delta >= 50) glides cleanly across the snap midpoint (~0.88) so 1 notch always advances smoothly;
    // fine trackpad gestures stay 1:1 silky continuous
    const normDelta = Math.abs(dominant) >= 50 ? Math.sign(dominant) * 0.88 : dominant / 160;
    const rawNext = targetRef.current + normDelta;
    if (rawNext < 0) {
      targetRef.current = Math.max(-0.24, rawNext * 0.35);
    } else if (rawNext > maxIndex) {
      targetRef.current = Math.min(maxIndex + 0.24, maxIndex + (rawNext - maxIndex) * 0.35);
    } else {
      targetRef.current = rawNext;
    }
    markInteracting();
    startPhysicsLoop();
    scheduleSnap(160);
  };

  // Continuous 1:1 pointer drag with inertia + rubber-band edge bounce
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (addPanelOpen || items.length <= 1) return;
    if ((e.target as HTMLElement).closest('button, a, input, [role="slider"]')) return;
    draggingRef.current = true;
    dragMovedRef.current = false;
    dragStartXRef.current = e.clientX;
    dragStartPosRef.current = posRef.current;
    dragLastXRef.current = e.clientX;
    dragLastTimeRef.current = performance.now();
    dragVelocityRef.current = 0;
    if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
    markInteracting();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - dragStartXRef.current;
    if (Math.abs(dx) > 6) dragMovedRef.current = true;

    const now = performance.now();
    const dtMs = Math.max(8, now - dragLastTimeRef.current);
    const stepDx = e.clientX - dragLastXRef.current;
    dragVelocityRef.current = -(stepDx / 300) / (dtMs / 1000);
    dragLastXRef.current = e.clientX;
    dragLastTimeRef.current = now;

    // Drag left -> advance right (older); drag right -> pull left (newer)
    let next = dragStartPosRef.current - dx / 310;
    if (next < 0) next = next * 0.28;
    else if (next > maxIndex) next = maxIndex + (next - maxIndex) * 0.28;

    targetRef.current = next;
    startPhysicsLoop();
  };

  const finishDrag = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    // Apply natural flick momentum then magnet-snap to nearest card
    const projected = targetRef.current + Math.max(-1.6, Math.min(1.6, dragVelocityRef.current * 0.16));
    targetRef.current = Math.max(0, Math.min(maxIndex, Math.round(projected)));
    startPhysicsLoop();
    markInteracting();
  };

  const handleAddByForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = urlInput.trim();
    const nick = nickInput.trim();
    if (!url && !nick) {
      toast.info('请粘贴抖音博主主页链接，或填上博主昵称（缺失链接时 Agent 下次会主动问你）');
      return;
    }
    setAdding(true);
    try {
      const secMatch = url.match(/\/user\/([A-Za-z0-9_-]{12,})/);
      const res = await api.addCreator({
        platform: 'douyin',
        profile_url: url || undefined,
        sec_uid: secMatch ? secMatch[1] : undefined,
        nickname: nick || undefined,
        resolve: Boolean(url),
        initial_top_n: 15,
        history_days: 365,
        recent_hours: 48,
      });
      toast.success(`已重点关注 @${res.creator.nickname}，下次穿透由 Agent 自动精选近 1 年 15 个精品 + 48 小时新作`);
      setUrlInput('');
      setNickInput('');
      setAddPanelOpen(false);
      await loadZone(selectedCreatorId);
      await onRefreshVault();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '关注失败');
    } finally {
      setAdding(false);
    }
  };

  const handleQuickFollowExisting = async (authorName: string) => {
    setAdding(true);
    try {
      const res = await api.addCreator({
        platform: 'douyin',
        nickname: authorName,
        initial_top_n: 15,
        history_days: 365,
        recent_hours: 48,
      });
      toast.success(`已将 @${res.creator.nickname} 加入重点关注，下次由 Agent 精选近 1 年 15 精品 + 48h 新作`);
      await loadZone(selectedCreatorId);
      await onRefreshVault();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '关注失败');
    } finally {
      setAdding(false);
    }
  };

  const handleRemoveCreator = async (c: FollowedCreator) => {
    await api.removeCreator(c.id);
    toast.success(`已取消重点关注 @${c.nickname}（已穿透视频保留在主库中）`);
    if (selectedCreatorId === c.id) setSelectedCreatorId(null);
    await loadZone(selectedCreatorId === c.id ? null : selectedCreatorId);
    await onRefreshVault();
  };

  const followedNickSet = React.useMemo(
    () => new Set(creators.map((c) => c.nickname.toLowerCase())),
    [creators]
  );

  const suggestedAuthors = React.useMemo(
    () => (stats?.authors || []).filter((a) => !followedNickSet.has(a.name.toLowerCase())).slice(0, 8),
    [stats?.authors, followedNickSet]
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.24 }}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      className="fixed inset-0 z-40 flex flex-col justify-between overflow-hidden select-none"
      style={{
        background:
          'linear-gradient(160deg, color-mix(in oklab, var(--cv-bg) 96%, var(--cv-accent) 4%) 0%, var(--cv-bg) 52%, color-mix(in oklab, var(--cv-bg) 93%, black 7%) 100%)',
      }}
    >
      {/* Original Prismatic Atmospheric Field Backdrop (0fps idle, zero foreground blur) */}
      <PrismAtmosphere scrollPos={scrollPos} />

      {/* Top Floating Chrome: Safe Padding, Unobtrusive Top-Left Exit + Clean Single-Row Creator Bar */}
      <header className="relative z-30 px-6 pt-5 pb-2 flex items-center justify-between gap-4 shrink-0">
        <button
          type="button"
          onClick={onExit}
          title="退出重点博主专区 (Esc)"
          className="inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-full text-[12px] font-medium text-[var(--cv-ink)] bg-[var(--cv-surface)]/55 border border-[var(--cv-border)]/70 backdrop-blur-md opacity-45 hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>退出博主专区</span>
        </button>

        <div className="flex items-center gap-2 min-w-0 max-w-[74vw]">
          <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto no-scrollbar py-0.5 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedCreatorId(null)}
              className={cn(
                'h-8.5 px-3.5 rounded-full text-[12px] font-medium border backdrop-blur-md cursor-pointer transition-all shrink-0',
                selectedCreatorId === null
                  ? 'bg-[var(--cv-ink)] border-[var(--cv-ink)] text-[var(--cv-surface)] font-semibold shadow-sm'
                  : 'bg-[var(--cv-surface)]/78 border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
              )}
            >
              全部重点博主（{creators.length}）
            </button>

            {creators.map((c) => {
              const active = selectedCreatorId === c.id;
              const missingLink = !c.sec_uid && !c.profile_url;
              return (
                <div key={c.id} className="group relative inline-flex items-center shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedCreatorId(active ? null : c.id)}
                    title={
                      missingLink
                        ? `@${c.nickname} 还缺主页链接：把 TA 的抖音主页链接发给 Agent，即可自动精选近 1 年 15 个精品 + 48h 新作`
                        : `@${c.nickname}（已收 ${c.video_count} 条）`
                    }
                    className={cn(
                      'inline-flex items-center gap-1.5 h-8.5 pl-1.5 pr-3 rounded-full text-[12px] border backdrop-blur-md cursor-pointer transition-all',
                      active
                        ? 'bg-[var(--cv-accent)] border-[var(--cv-accent)] text-[var(--cv-accent-ink)] font-semibold shadow-sm'
                        : 'bg-[var(--cv-surface)]/78 border-[var(--cv-border)] text-[var(--cv-ink)] hover:border-[var(--cv-accent)]'
                    )}
                  >
                    {c.avatar_url ? (
                      <img
                        src={safeMediaSrc(c.avatar_url)}
                        alt=""
                        className="w-5 h-5 rounded-full object-cover border border-white/30"
                      />
                    ) : (
                      <span className="w-5 h-5 rounded-full bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] text-[10.5px] font-bold flex items-center justify-center">
                        {c.nickname.slice(0, 1)}
                      </span>
                    )}
                    <span className="max-w-[110px] truncate">@{c.nickname}</span>
                    {missingLink && (
                      <span
                        aria-label="待补主页链接"
                        className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                      />
                    )}
                    <span className="font-mono-num text-[10.5px] opacity-75">{c.video_count}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveCreator(c)}
                    title={`取消重点关注 @${c.nickname}`}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 -ml-2 mr-0.5 w-5 h-5 rounded-full bg-[var(--cv-danger)] text-white flex items-center justify-center shadow-xs cursor-pointer transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setAddPanelOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-full text-[12px] font-semibold border border-[var(--cv-accent)]/45 bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] hover:bg-[var(--cv-accent)] hover:text-[var(--cv-accent-ink)] backdrop-blur-md cursor-pointer transition-colors shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>关注博主</span>
          </button>
        </div>
      </header>

      {/* Main Stage: iOS App-Switcher Stacked Deck (Razor-Sharp 1:1 Center Card, Continuous Glide) */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center min-h-0 px-6">
        {loading ? (
          <div className="text-[13.5px] text-[var(--cv-ink-muted)]">正在载入重点博主作品流...</div>
        ) : items.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="cv-card-surface max-w-[560px] w-full rounded-[22px] p-8 text-center space-y-5"
          >
            <div className="w-12 h-12 rounded-2xl bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] flex items-center justify-center mx-auto">
              <Layers className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-editorial text-[21px] font-bold m-0">
                {creators.length === 0 ? '开启你的重点关注博主专区' : '已记入名单，等待 Agent 首次精选'}
              </h2>
              <p className="text-[13px] text-[var(--cv-ink-2)] m-0 leading-relaxed">
                {creators.length === 0
                  ? '点下关注后，下次穿透将由你的 AI Agent 自动为你精选该博主近 1 年内 15 个历史精品 + 48 小时全部新作；拿不准偏好时 Agent 会用大白话直接问你。'
                  : '下次穿透时，你的 AI Agent 会自动精选该博主近 1 年内 15 个历史精品 + 48 小时新作上墙；如果还缺主页链接，Agent 也会主动问你。'}
              </p>
            </div>

            {suggestedAuthors.length > 0 && (
              <div className="space-y-2 text-left">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--cv-ink-muted)]">
                  从库中已有宝藏博主一键加入（立即展示已有作品）
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedAuthors.map((a) => (
                    <button
                      key={a.name}
                      type="button"
                      disabled={adding}
                      onClick={() => handleQuickFollowExisting(a.name)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] cursor-pointer transition-colors"
                    >
                      <Plus className="w-3 h-3" />
                      <span>@{a.name}</span>
                      <span className="font-mono-num text-[10.5px] text-[var(--cv-ink-muted)]">{a.count}条</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-1 flex items-center justify-center gap-2">
              <Button variant="primary" onClick={() => setAddPanelOpen(true)}>
                <UserPlus className="w-3.5 h-3.5" />
                <span>粘贴抖音博主主页链接添加</span>
              </Button>
            </div>
          </motion.div>
        ) : (
          <div className="relative w-full h-full flex flex-col items-center justify-center">
            {/* Subtle directional edge buttons */}
            {activeIndex > 0 && (
              <button
                type="button"
                onClick={() => stepBy(-1)}
                aria-label="切到更新的视频（左侧）"
                className="absolute left-5 top-1/2 -translate-y-1/2 z-40 w-10 h-10 rounded-full bg-[var(--cv-surface)]/75 hover:bg-[var(--cv-surface)] border border-[var(--cv-border)] backdrop-blur-md flex items-center justify-center text-[var(--cv-ink)] shadow-md cursor-pointer opacity-55 hover:opacity-100"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            {activeIndex < items.length - 1 && (
              <button
                type="button"
                onClick={() => stepBy(1)}
                aria-label="切到更老的视频（右侧）"
                className="absolute right-5 top-1/2 -translate-y-1/2 z-40 w-10 h-10 rounded-full bg-[var(--cv-surface)]/75 hover:bg-[var(--cv-surface)] border border-[var(--cv-border)] backdrop-blur-md flex items-center justify-center text-[var(--cv-ink)] shadow-md cursor-pointer opacity-55 hover:opacity-100"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}

            {/* Continuous iOS App-Switcher Stacked Deck Stage (NO positive translateZ scaling -> 100% razor-sharp text & image!) */}
            <div className="relative w-full h-[min(68vh,560px)] flex items-center justify-center">
              {items.map((item, idx) => {
                const delta = idx - scrollPos; // < 0: left (newer), 0: center active, > 0: right (older)
                const absDelta = Math.abs(delta);
                if (absDelta > 4.6) return null;

                const sign = Math.sign(delta);
                // Authentic iOS App Switcher card deck spacing:
                // Adjacent card peeks cleanly out from behind the hero card; further cards fan into a tight layered stack
                const primaryOffset = Math.min(absDelta, 1) * 260;
                const extraDepth = Math.max(0, absDelta - 1);
                const stackTail = extraDepth > 0 ? (extraDepth * 88) / (1 + extraDepth * 0.28) : 0;
                const xPx = sign * (primaryOffset + stackTail);

                // Slight vertical drop on background cards mimics stacked phone multitasking deck
                const yPx = Math.min(absDelta, 3.5) * 6;
                // Center card is EXACTLY 1.000 (pixel-sharp); stacked cards smoothly recede 1.0 -> 0.90 -> 0.83 -> 0.77
                const scale = absDelta < 0.002 ? 1 : 1 - (1 - Math.exp(-absDelta * 0.44)) * 0.29;
                const opacity = absDelta <= 3.2 ? 1 - Math.min(0.68, absDelta * 0.17) : Math.max(0, 1 - (absDelta - 3.2) * 0.65);
                const dimOverlay = Math.min(0.42, absDelta * 0.14);
                const zIndex = 60 - Math.round(absDelta * 10);
                const isFront = absDelta < 0.45;
                const isPixelLocked = absDelta < 0.003;

                // Pure 2D integer-aligned transform when center-locked => ZERO Chromium 3D raster blur!
                const cardTransform = isPixelLocked
                  ? 'translate3d(0px, 0px, 0px)'
                  : `translate3d(${xPx.toFixed(1)}px, ${yPx.toFixed(1)}px, 0px) scale(${scale.toFixed(4)})`;

                const coverSrc =
                  safeMediaSrc(item.cover_url) ||
                  (item.keyframes?.length ? safeMediaSrc(item.keyframes[0]?.src) : '');
                const catSlot = getCategorySlot(item.category);
                const pMeta = PENETRATION_META[item.penetration_level] || PENETRATION_META.L1;
                const cmtCount = item.comments?.length || 0;

                return (
                  <article
                    key={item.id}
                    data-cat={item.category}
                    data-cat-slot={catSlot}
                    style={{
                      transform: cardTransform,
                      opacity: Number(opacity.toFixed(3)),
                      zIndex,
                      willChange: isPixelLocked ? 'auto' : 'transform, opacity',
                    }}
                    onClick={() => {
                      if (dragMovedRef.current) return;
                      if (isFront) onOpenItem(item, items);
                      else glideTo(idx, true);
                    }}
                    className={cn(
                      'cat-tone absolute w-[min(800px,64vw)] rounded-[22px] overflow-hidden border cursor-pointer',
                      isFront
                        ? 'cv-deck-card-active border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]'
                        : 'cv-deck-card-stack border-[var(--cv-border)] bg-[var(--cv-surface)]'
                    )}
                  >
                    {/* Crisp 16:9 Cinema Cover Frame */}
                    <div className="relative aspect-[16/9.4] w-full bg-[var(--cv-inset)] overflow-hidden">
                      {coverSrc ? (
                        <img
                          src={coverSrc}
                          alt={item.title}
                          draggable={false}
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="cv-plate-pattern w-full h-full flex flex-col items-center justify-center p-8 text-center">
                          <span
                            className="font-editorial text-[56px] font-bold opacity-20"
                            style={{ color: 'var(--pigment)' }}
                          >
                            {item.category.slice(0, 2)}
                          </span>
                        </div>
                      )}

                      {/* Optical Scrim for Crisp Headline Contrast */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/84 via-black/14 to-black/32 pointer-events-none" />

                      {/* Subtle Depth Shading Veil for Stacked Background Cards (zero blur, pure depth) */}
                      {dimOverlay > 0.01 && (
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-black pointer-events-none"
                          style={{ opacity: Number(dimOverlay.toFixed(3)) }}
                        />
                      )}

                      {/* Top Meta Pills */}
                      <div className="absolute top-3.5 inset-x-4 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold backdrop-blur-md border border-white/20"
                            style={{
                              backgroundColor: 'color-mix(in oklab, var(--pigment) 88%, transparent)',
                              color: 'var(--pigment-ink)',
                            }}
                          >
                            {item.category}
                          </span>
                          <span className="font-mono-num px-2 py-0.5 rounded-full text-[11px] font-bold bg-black/55 backdrop-blur-md border border-white/15 text-emerald-300">
                            {pMeta.code}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-black/48 backdrop-blur-md border border-white/15 text-white/95">
                            {formatContentType(item.content_type)}
                          </span>
                          {idx === 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--cv-accent)] text-white shadow-xs">
                              最新
                            </span>
                          )}
                          {Boolean(item.local_video_path) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-500/85 text-white border border-white/20 backdrop-blur-md shadow-xs">
                              <Play className="w-2.5 h-2.5 fill-current" />
                              <span>本地可播</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 text-[11.5px] text-white/92 font-mono-num">
                          {item.keyframes?.length > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/48 backdrop-blur-md border border-white/15">
                              <ImageIcon className="w-3 h-3" />
                              {item.keyframes.length}帧
                            </span>
                          )}
                          {(cmtCount > 0 || item.comment_highlights) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/48 backdrop-blur-md border border-white/15">
                              <MessageSquare className="w-3 h-3" />
                              {cmtCount > 0 ? `${cmtCount}热评` : '含热评'}
                            </span>
                          )}
                          {item.duration && (
                            <span className="px-2 py-0.5 rounded-full bg-black/48 backdrop-blur-md border border-white/15">
                              {item.duration}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Bottom Hero Overlay: Clean Event Title + 2-Line Memory Hook */}
                      <div className="absolute bottom-0 inset-x-0 p-5 pt-10 space-y-1.5 text-white">
                        <div className="flex items-center gap-2 text-[12px] text-white/82 tabular-nums">
                          <span className="font-semibold text-white">@{item.author || '未知博主'}</span>
                          <span>·</span>
                          <span>{PLATFORM_META[item.platform]?.short || '抖音'}</span>
                          {(item.published_at || item.collected_at) && (
                            <>
                              <span>·</span>
                              <span className="font-mono-num">{item.published_at || item.collected_at}</span>
                            </>
                          )}
                          {item.digg_count > 0 && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                <Heart className="w-3 h-3" />
                                {formatCompactNum(item.digg_count)}
                              </span>
                            </>
                          )}
                          {item.rating > 0 && (
                            <>
                              <span>·</span>
                              <span className="text-amber-300 font-semibold">★ {item.rating}.0</span>
                            </>
                          )}
                        </div>

                        <h2 className="font-editorial text-[22px] sm:text-[24px] font-bold leading-snug m-0 line-clamp-2 drop-shadow-sm">
                          {item.title}
                        </h2>

                        {item.tldr && (
                          <p className="m-0 text-[13.5px] sm:text-[14px] leading-relaxed text-white/90 line-clamp-2 max-w-[92%]">
                            {item.tldr}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Crisp Action Footer Bar (kept uniform height across all cards; subtle when stacked behind) */}
                    <div
                      className={cn(
                        'px-5 py-2.5 bg-[var(--cv-surface-elevated)] border-t border-[var(--cv-border)] flex items-center justify-between gap-3 text-[12px] transition-opacity duration-200',
                        !isFront && 'opacity-45'
                      )}
                    >
                      <span className="text-[var(--cv-ink-2)] truncate">
                        {item.comment_highlights
                          ? `热评补充：${item.comment_highlights}`
                          : item.resources?.length
                            ? `提及工具：${item.resources.slice(0, 3).join(' · ')}`
                            : '点击大图展开完整关键帧、避坑、评论区热评与逐字稿'}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {safeHttpUrl(item.url) && (
                          <a
                            href={safeHttpUrl(item.url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[var(--cv-ink-2)] hover:text-[var(--cv-accent)]"
                          >
                            <span>原视频</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] font-semibold">
                          <Sparkles className="w-3 h-3" />
                          <span>查看穿透详情</span>
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Creative Optical Prism Timeline Dial (Quiet when idle, awakens on hover/scroll) */}
      <footer className="relative z-30 px-8 pb-5 pt-1 flex flex-col items-center shrink-0">
        {items.length > 0 && (
          <PrismOpticalDial
            items={items}
            scrollPos={scrollPos}
            isInteracting={isInteracting}
            onScrubStart={() => {
              isScrubbingDialRef.current = true;
              markInteracting();
            }}
            onScrubEnd={() => {
              isScrubbingDialRef.current = false;
              markInteracting();
            }}
            onSeekTo={(pos, snap) => glideTo(pos, snap)}
          />
        )}
      </footer>

      {/* Floating Add-Creator Popover Card */}
      <AnimatePresence>
        {addPanelOpen && (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="cv-chrome fixed top-16 right-6 z-50 w-[min(420px,92vw)] rounded-[16px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] shadow-2xl p-4 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold text-[13.5px]">
                <Star className="w-4 h-4 text-[var(--cv-accent)]" />
                <span>添加重点关注博主</span>
              </div>
              <button
                type="button"
                onClick={() => setAddPanelOpen(false)}
                className="p-1 rounded-md text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="m-0 text-[11.5px] text-[var(--cv-ink-2)] leading-relaxed">
              点下关注后，下次穿透将由你的 <strong>AI Agent</strong> 自动为你判断精选该博主<strong>近 1 年内 15 个历史精品 + 最近 48 小时全部新作</strong>；如缺少主页链接或需要确认方向，Agent 会直接用大白话问你。
            </p>

            <form onSubmit={handleAddByForm} className="space-y-2.5">
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="粘贴抖音博主主页链接（选填，不填时 Agent 会主动问你）"
                className="w-full h-9 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12.5px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
              />
              <input
                type="text"
                value={nickInput}
                onChange={(e) => setNickInput(e.target.value)}
                placeholder="博主昵称（贴链接可留空自动识别）"
                className="w-full h-9 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12.5px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
              />
              <div className="flex items-center justify-end gap-2">
                <Button type="button" size="sm" variant="subtle" onClick={() => setAddPanelOpen(false)}>
                  取消
                </Button>
                <Button type="submit" size="sm" variant="primary" disabled={adding}>
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{adding ? '识别中...' : '确认重点关注'}</span>
                </Button>
              </div>
            </form>

            {suggestedAuthors.length > 0 && (
              <div className="pt-2.5 border-t border-[var(--cv-border)] space-y-1.5">
                <div className="text-[11px] font-bold text-[var(--cv-ink-muted)]">
                  快捷勾选库内已有博主：
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-[110px] overflow-y-auto cv-scroller">
                  {suggestedAuthors.map((a) => (
                    <button
                      key={a.name}
                      type="button"
                      disabled={adding}
                      onClick={() => handleQuickFollowExisting(a.name)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>@{a.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {creators.length > 0 && (
              <div className="pt-2.5 border-t border-[var(--cv-border)] space-y-1.5">
                <div className="text-[11px] font-bold text-[var(--cv-ink-muted)]">
                  已重点关注（{creators.length}）：
                </div>
                <div className="space-y-1 max-h-[120px] overflow-y-auto cv-scroller">
                  {creators.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] bg-[var(--cv-inset)] text-[12px]"
                    >
                      <span className="truncate font-medium">
                        @{c.nickname}
                        <span className="text-[11px] text-[var(--cv-ink-muted)] ml-1.5">
                          {c.video_count}条 · {c.initial_completed ? '持续追更新作' : '待 Agent 精选近1年15精品+48h'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveCreator(c)}
                        className="text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] p-1 cursor-pointer"
                        title="取消重点关注"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
