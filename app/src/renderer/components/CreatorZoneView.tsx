import * as React from 'react';
import { AnimatePresence, motion, useIsPresent, useReducedMotion, type Variants } from 'motion/react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  Heart,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Play,
  Plus,
  RotateCcw,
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
  type VisualEffectsMode,
} from '@/lib/utils';
import { Button } from './ui/button';
import { PrismAtmosphere, type PrismAtmosphereHandle } from './PrismAtmosphere';
import type { CinemaParticleTrigger } from './CinemaParticleField';
import {
  captureRectBitmap,
  computeAppleZoomDelta,
  computeSolidExpandMotion,
  findMotionTarget,
  getLastPointerOrigin,
  isElementInViewport,
  measureFinalLayoutRect,
  peekMotionOrigin,
  pulseMotionElement,
  rememberMotionOrigin,
  resolveLiveMotionOrigin,
} from '@/lib/motionOrigin';
import { resolveSceneFx, useFxPreferencesValue } from '@/lib/fxPreferences';

interface CreatorZoneViewProps {
  stats: VaultStats | null;
  initialCreatorId?: number | null;
  vaultRevision?: number;
  recentDeletedIds?: number[];
  fxMode?: VisualEffectsMode;
  onParticleTrigger?: (opts: CinemaParticleTrigger) => void;
  backgroundPaused?: boolean;
  snoozedVideoIds?: number[];
  onToggleSnoozeVideo?: (item: VideoItem) => void;
  onRestoreSnoozedVideos?: () => void;
  onToggleStarVideo?: (item: VideoItem) => Promise<void> | void;
  onExit: () => void;
  onOpenItem: (item: VideoItem, list: VideoItem[]) => void;
  onRefreshVault: () => Promise<void>;
}

interface PrismOpticalDialHandle {
  sync: (pos: number) => void;
}

/**
 * Zero-Re-Render 120Hz Optical Filmstrip Timeline Dial
 * - Driven directly via imperative ref during rAF physics glides (ZERO React reconciliation per frame!)
 * - Pure GPU compositor scaleY & translate3d (zero height/left layout thrash)
 * - Left = Newest, Right = Oldest
 */
const PrismOpticalDial = React.memo(
  React.forwardRef<
    PrismOpticalDialHandle,
    {
      items: VideoItem[];
      initialPos: number;
      isInteracting: boolean;
      onSeekTo: (pos: number, snapAfter?: boolean) => void;
      onScrubStart: () => void;
      onScrubEnd: () => void;
    }
  >(function PrismOpticalDial(
    { items, initialPos, isInteracting, onSeekTo, onScrubStart, onScrubEnd },
    ref
  ) {
    const trackRef = React.useRef<HTMLDivElement | null>(null);
    const trackRectRef = React.useRef<DOMRect | null>(null);
    const pillSlideRef = React.useRef<HTMLDivElement | null>(null);
    const pillDotRef = React.useRef<HTMLSpanElement | null>(null);
    const pillDateRef = React.useRef<HTMLSpanElement | null>(null);
    const pillCountRef = React.useRef<HTMLSpanElement | null>(null);
    const glowRef = React.useRef<HTMLDivElement | null>(null);
    const tickRefs = React.useRef<Array<HTMLSpanElement | null>>([]);
    const hoverNormRef = React.useRef<number | null>(null);
    const posRef = React.useRef(initialPos);
    const [hovered, setHovered] = React.useState(false);
    const [dragging, setDragging] = React.useState(false);

    const count = items.length;
    const totalTicks = React.useMemo(() => {
      if (count <= 1) return 25;
      const minTicks = 37;
      const stepsPerItem = Math.max(2, Math.ceil((minTicks - 1) / (count - 1)));
      return Math.min(65, (count - 1) * stepsPerItem + 1);
    }, [count]);

    const applyDialDom = React.useCallback(
      (pos: number) => {
        posRef.current = pos;
        const c = items.length;
        const activeIdx = Math.max(0, Math.min(c - 1, Math.round(pos)));
        const progressNorm = c > 1 ? Math.max(0, Math.min(1, pos / (c - 1))) : 0;
        const hNorm = hoverNormRef.current;
        const focusNorm = hNorm !== null ? hNorm : progressNorm;
        const previewIdx = Math.max(
          0,
          Math.min(c - 1, Math.round((hNorm !== null && !dragging ? hNorm : progressNorm) * Math.max(0, c - 1)))
        );
        const previewItem = items[previewIdx] || items[activeIdx];
        const previewDate = (previewItem?.published_at || previewItem?.collected_at || '').replace(/-/g, ' · ');

        if (trackRef.current) {
          trackRef.current.setAttribute('aria-valuenow', String(activeIdx + 1));
        }

        const clampedPillPct = Math.max(12, Math.min(88, focusNorm * 100));
        if (pillSlideRef.current) {
          pillSlideRef.current.style.transform = `translate3d(${clampedPillPct.toFixed(2)}%, 0, 0)`;
        }
        if (pillDotRef.current) {
          pillDotRef.current.style.display = previewIdx === 0 ? 'inline-block' : 'none';
        }
        if (pillDateRef.current) {
          pillDateRef.current.textContent = previewDate || '时间线';
        }
        if (pillCountRef.current) {
          pillCountRef.current.textContent = `${previewIdx + 1}/${c}`;
        }
        if (glowRef.current) {
          glowRef.current.style.transform = `translate3d(${(progressNorm * 100).toFixed(2)}%, 0, 0)`;
        }

        for (let tIdx = 0; tIdx < totalTicks; tIdx++) {
          const el = tickRefs.current[tIdx];
          if (!el) continue;
          const norm = totalTicks > 1 ? tIdx / (totalTicks - 1) : 0;
          const isItemMajor =
            c <= 1
              ? tIdx === Math.floor(totalTicks / 2)
              : Math.abs(norm * (c - 1) - Math.round(norm * (c - 1))) < 0.04;

          const distToActive = Math.abs(norm - progressNorm);
          const distToLens = Math.abs(norm - focusNorm);
          const lensLift = Math.exp(-Math.pow(distToLens / 0.11, 2));
          const activeGlow = Math.exp(-Math.pow(distToActive / 0.075, 2));

          const baseH = isItemMajor ? 11 : 6;
          const heightPx = baseH + lensLift * (isItemMajor ? 12 : 8);
          const scaleY = Math.max(0.22, Math.min(1, heightPx / 23));
          const isNeedle = distToActive < (totalTicks > 1 ? 0.55 / (totalTicks - 1) : 1);

          let bg = 'var(--cv-ink-muted)';
          let opacity = isItemMajor ? 0.45 : 0.22;
          if (isNeedle) {
            bg = 'var(--cv-accent)';
            opacity = 1;
          } else if (activeGlow > 0.25 || lensLift > 0.35) {
            const strength = Math.max(activeGlow, lensLift * 0.85);
            opacity = Math.min(0.95, 0.35 + strength * 0.6);
            bg =
              norm < progressNorm
                ? 'color-mix(in oklab, #38BDF8 65%, var(--cv-accent))'
                : 'color-mix(in oklab, #A78BFA 62%, var(--cv-accent))';
          }

          const sx = isNeedle ? 1.15 : isItemMajor ? 0.85 : 0.56;
          el.style.transform = `scale3d(${sx.toFixed(2)}, ${scaleY.toFixed(3)}, 1)`;
          el.style.backgroundColor = bg;
          el.style.opacity = opacity.toFixed(3);
        }
      },
      [items, totalTicks, dragging]
    );

    React.useImperativeHandle(ref, () => ({ sync: applyDialDom }), [applyDialDom]);

    React.useLayoutEffect(() => {
      applyDialDom(posRef.current);
    }, [applyDialDom, items]);

    const computePosFromClientX = (clientX: number) => {
      const rect = trackRectRef.current || trackRef.current?.getBoundingClientRect();
      if (!rect || count <= 1) return 0;
      trackRectRef.current = rect;
      const norm = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      return norm * (count - 1);
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (trackRef.current) trackRectRef.current = trackRef.current.getBoundingClientRect();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(true);
      onScrubStart();
      onSeekTo(computePosFromClientX(e.clientX), false);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const rect = trackRectRef.current || trackRef.current?.getBoundingClientRect();
      if (rect) {
        trackRectRef.current = rect;
        hoverNormRef.current = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
        if (!hovered) setHovered(true);
      }
      if (dragging) {
        e.stopPropagation();
        onSeekTo(computePosFromClientX(e.clientX), false);
      } else {
        applyDialDom(posRef.current);
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragging) return;
      e.stopPropagation();
      setDragging(false);
      onScrubEnd();
      onSeekTo(Math.round(computePosFromClientX(e.clientX)), true);
    };

    const awake = isInteracting || hovered || dragging;

    return (
      <div
        onPointerLeave={() => {
          if (!dragging) {
            hoverNormRef.current = null;
            setHovered(false);
            applyDialDom(posRef.current);
          }
        }}
        className={cn(
          'relative flex flex-col items-center select-none transition-opacity duration-500',
          awake ? 'opacity-100' : 'opacity-50 hover:opacity-100'
        )}
      >
        {/* Floating Optical Date Coordinate Pill */}
        <div className="relative w-[min(460px,78vw)] h-7 mb-1 pointer-events-none overflow-visible">
          <div ref={pillSlideRef} className="absolute inset-0 will-change-transform">
            <div className="absolute left-0 bottom-0 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]/92 text-[var(--cv-ink)] shadow-sm backdrop-blur-md whitespace-nowrap">
              <span
                ref={pillDotRef}
                className="w-1.5 h-1.5 rounded-full bg-[var(--cv-accent)] shrink-0"
              />
              <span ref={pillDateRef} className="font-mono-num tracking-wide">
                时间线
              </span>
              <span className="opacity-45">·</span>
              <span ref={pillCountRef} className="font-mono-num text-[var(--cv-ink-muted)]">
                1/{count}
              </span>
            </div>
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
            aria-valuenow={1}
            tabIndex={0}
            onPointerEnter={() => {
              if (trackRef.current) trackRectRef.current = trackRef.current.getBoundingClientRect();
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative w-[min(460px,72vw)] h-9 flex items-end justify-between px-3 py-1.5 rounded-full border border-[var(--cv-border)]/70 bg-[var(--cv-surface)]/58 backdrop-blur-md cursor-ew-resize shadow-xs overflow-hidden"
          >
            <div ref={glowRef} aria-hidden="true" className="pointer-events-none absolute inset-0 will-change-transform">
              <div
                className="absolute left-0 bottom-1 h-4 w-24 -translate-x-1/2 rounded-full blur-md opacity-55"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(56,189,248,0.62), rgba(99,102,241,0.8), rgba(244,114,182,0.58))',
                }}
              />
            </div>

            {Array.from({ length: totalTicks }).map((_, tIdx) => (
              <span
                key={tIdx}
                ref={(el) => {
                  tickRefs.current[tIdx] = el;
                }}
                className="pointer-events-none h-[23px] origin-bottom rounded-full"
                style={{ width: '2.2px', transform: 'scale3d(0.56, 0.28, 1)', opacity: 0.22 }}
              />
            ))}
          </div>

          <span className="text-[10.5px] font-medium tracking-widest text-[var(--cv-ink-muted)] shrink-0">
            更早
          </span>
        </div>
      </div>
    );
  })
);

function filterCachedItemsForCreator(
  allItems: VideoItem[],
  creators: FollowedCreator[],
  creatorId: number | null
): VideoItem[] {
  if (creatorId === null) return allItems;
  const target = creators.find((c) => c.id === creatorId);
  if (!target) return [];
  const tPlat = (target.platform || 'douyin').toLowerCase();
  const nickLower = target.nickname.toLowerCase();
  return allItems.filter((it) => {
    const vPlat = (it.platform || 'douyin').toLowerCase();
    if (tPlat && vPlat && tPlat !== vPlat) return false;
    return (
      (target.sec_uid && it.author_sec_uid && it.author_sec_uid === target.sec_uid) ||
      (it.author && it.author.toLowerCase() === nickLower)
    );
  });
}

export function CreatorZoneView({
  stats,
  initialCreatorId = null,
  vaultRevision = 0,
  recentDeletedIds = [],
  fxMode = 'smooth',
  onParticleTrigger,
  backgroundPaused = false,
  snoozedVideoIds = [],
  onToggleSnoozeVideo,
  onRestoreSnoozedVideos,
  onToggleStarVideo,
  onExit,
  onOpenItem,
  onRefreshVault,
}: CreatorZoneViewProps) {
  const osReducedMotion = useReducedMotion();
  const isPresent = useIsPresent();
  const fxPrefs = useFxPreferencesValue();
  const studioFx = resolveSceneFx(fxMode, fxPrefs, 'studios');
  const isBasicFx = studioFx.mode === 'basic';
  const isParticleFx = studioFx.mode === 'particle';
  const prefersReducedMotion = Boolean(osReducedMotion || isBasicFx);
  const [creators, setCreators] = React.useState<FollowedCreator[]>([]);
  const [rawItems, setRawItems] = React.useState<VideoItem[]>([]);
  const [selectedCreatorId, setSelectedCreatorId] = React.useState<number | null>(initialCreatorId);
  const [showSnoozedInZone, setShowSnoozedInZone] = React.useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = React.useState<number | null>(null);
  const [initialLoaded, setInitialLoaded] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [isInteracting, setIsInteracting] = React.useState(false);
  const [easterEggBadge, setEasterEggBadge] = React.useState(false);

  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const creatorBarRef = React.useRef<HTMLDivElement | null>(null);
  const allItemsCacheRef = React.useRef<VideoItem[] | null>(null);
  const creatorItemsCacheRef = React.useRef<Map<string, VideoItem[]>>(new Map());
  const creatorsCacheRef = React.useRef<FollowedCreator[]>([]);
  const loadSeqRef = React.useRef(0);
  const exitInFlightRef = React.useRef(false);
  const exitTokenRef = React.useRef(0);
  const smoothPulseTimerRef = React.useRef<number | null>(null);
  const lastCreatorSwitchOriginRef = React.useRef<{ x: number; y: number } | null>(null);
  const hasEnteredParticlesRef = React.useRef(false);

  // Direct-DOM 120Hz Physics Engine Refs (ZERO React re-render per animation frame!)
  const prismRef = React.useRef<PrismAtmosphereHandle | null>(null);
  const dialRef = React.useRef<PrismOpticalDialHandle | null>(null);
  const cardRefs = React.useRef<Map<number, HTMLElement>>(new Map());
  const imgRefs = React.useRef<Map<number, HTMLImageElement>>(new Map());
  const veilRefs = React.useRef<Map<number, HTMLDivElement>>(new Map());
  const footerRefs = React.useRef<Map<number, HTMLDivElement>>(new Map());

  const posRef = React.useRef(0);
  const targetRef = React.useRef(0);
  const velRef = React.useRef(0);
  const activeIdxRef = React.useRef(0);
  const rafRef = React.useRef<number>(0);
  const snapTimerRef = React.useRef<number | null>(null);
  const idleTimerRef = React.useRef<number | null>(null);
  const eggBadgeTimerRef = React.useRef<number | null>(null);
  const draggingRef = React.useRef(false);
  const dragMovedRef = React.useRef(false);
  const dragStartXRef = React.useRef(0);
  const dragStartPosRef = React.useRef(0);
  const dragLastXRef = React.useRef(0);
  const dragLastTimeRef = React.useRef(0);
  const dragVelocityRef = React.useRef(0);
  const isScrubbingDialRef = React.useRef(false);
  const bgTapCountRef = React.useRef(0);
  const bgTapTimerRef = React.useRef<number | null>(null);
  const lastSuperWaveAtRef = React.useRef(0);

  const [addPanelOpen, setAddPanelOpen] = React.useState(false);
  const [platformInput, setPlatformInput] = React.useState('douyin');
  const [urlInput, setUrlInput] = React.useState('');
  const [nickInput, setNickInput] = React.useState('');
  const [adding, setAdding] = React.useState(false);
  const lastSyncedRevRef = React.useRef(vaultRevision);

  React.useEffect(() => {
    setSelectedCreatorId(initialCreatorId ?? null);
    setConfirmRemoveId(null);
  }, [initialCreatorId]);

  const snoozedSet = React.useMemo(() => new Set(snoozedVideoIds), [snoozedVideoIds]);
  const snoozedInZoneCount = React.useMemo(
    () => rawItems.filter((it) => snoozedSet.has(it.id)).length,
    [rawItems, snoozedSet]
  );
  const items = React.useMemo(
    () => (showSnoozedInZone ? rawItems : rawItems.filter((it) => !snoozedSet.has(it.id))),
    [rawItems, snoozedSet, showSnoozedInZone]
  );

  const itemsRef = React.useRef(items);
  itemsRef.current = items;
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

  /**
   * Direct compositor-only DOM layout update for all visible deck cards & optical dial.
   * Runs inside requestAnimationFrame with 0 React re-renders => locked 60/120fps silky glide.
   */
  const applyDeckDom = React.useCallback(
    (pos: number, vel: number) => {
      const list = itemsRef.current;
      const reduced = Boolean(prefersReducedMotion);

      for (let idx = 0; idx < list.length; idx++) {
        const item = list[idx];
        const cardEl = cardRefs.current.get(item.id);
        if (!cardEl) continue;

        const delta = idx - pos;
        const absDelta = Math.abs(delta);

        if (absDelta > 4.6) {
          cardEl.style.opacity = '0';
          cardEl.style.pointerEvents = 'none';
          cardEl.style.visibility = 'hidden';
          continue;
        }

        const sign = Math.sign(delta);
        const primaryOffset = Math.min(absDelta, 1) * 284;
        const extraDepth = Math.max(0, absDelta - 1);
        const stackTail = extraDepth > 0 ? (extraDepth * 94) / (1 + extraDepth * 0.24) : 0;
        const xPx = sign * (primaryOffset + stackTail);

        const yPx = Math.pow(Math.min(absDelta, 3.6), 1.15) * 8.5;
        const scale = absDelta < 0.002 ? 1 : 1 - (1 - Math.exp(-absDelta * 0.42)) * 0.28;
        // Keep foreground & immediate neighbors 100% solid (zero see-through ghosting during glide)
        const opacity = absDelta <= 2.6 ? 1 : Math.max(0, 1 - (absDelta - 2.6) / 1.9);
        const dimOverlay = Math.min(0.45, absDelta * 0.145);
        const zIndex = 60 - Math.round(absDelta * 10);
        const isFront = absDelta < 0.45;
        const isPixelLocked = absDelta < 0.004 && Math.abs(vel) < 0.04;

        const baseTilt = -sign * Math.min(13.5, absDelta * 7.8);
        const velTilt = Math.max(-5.2, Math.min(5.2, -vel * 1.35));
        const totalTilt = baseTilt + velTilt;

        const cardTransform = isPixelLocked
          ? 'translate3d(0px, 0px, 0px)'
          : reduced
            ? `translate3d(${xPx.toFixed(1)}px, ${yPx.toFixed(1)}px, 0px) scale(${scale.toFixed(4)})`
            : `perspective(1850px) translate3d(${xPx.toFixed(1)}px, ${yPx.toFixed(1)}px, 0px) rotateY(${totalTilt.toFixed(2)}deg) scale(${scale.toFixed(4)})`;

        const isMoving = Math.abs(vel) > 0.015 || draggingRef.current;
        cardEl.style.visibility = 'visible';
        cardEl.style.pointerEvents = 'auto';
        cardEl.style.transform = cardTransform;
        cardEl.style.opacity = opacity.toFixed(3);
        cardEl.style.zIndex = String(zIndex);
        cardEl.style.willChange = isMoving && !isPixelLocked ? 'transform, opacity' : 'auto';
        cardEl.style.setProperty('--peek-x', `${sign * 14}px`);
        cardEl.dataset.front = isFront ? 'true' : 'false';

        const imgEl = imgRefs.current.get(item.id);
        if (imgEl) {
          if (isPixelLocked || reduced) {
            imgEl.style.transform = '';
            imgEl.style.willChange = 'auto';
          } else {
            const coverShiftPx = Math.max(-26, Math.min(26, -delta * 20));
            const coverScale =
              1 + Math.min(0.065, absDelta * 0.042 + Math.min(0.025, Math.abs(vel) * 0.01));
            imgEl.style.transform = `translate3d(${coverShiftPx.toFixed(1)}px, 0px, 0px) scale(${coverScale.toFixed(4)})`;
            imgEl.style.willChange = isMoving ? 'transform' : 'auto';
          }
        }

        const veilEl = veilRefs.current.get(item.id);
        if (veilEl) {
          veilEl.style.opacity = dimOverlay > 0.008 ? dimOverlay.toFixed(3) : '0';
        }

        const footerEl = footerRefs.current.get(item.id);
        if (footerEl) {
          const footerAlpha = Math.max(0.45, 1 - Math.min(0.55, absDelta * 0.45));
          footerEl.style.opacity = footerAlpha.toFixed(3);
        }
      }

      dialRef.current?.sync(pos);
    },
    [prefersReducedMotion]
  );

  const startPhysicsLoop = React.useCallback(() => {
    if (rafRef.current) return;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;

      const maxIdx = maxIndexRef.current;
      const clampedTarget = Math.max(0, Math.min(maxIdx, targetRef.current));
      const target = draggingRef.current ? targetRef.current : clampedTarget;

      if (prefersReducedMotion) {
        posRef.current = target;
        velRef.current = 0;
        applyDeckDom(posRef.current, 0);
        const nextInt = Math.max(0, Math.min(maxIdx, Math.round(posRef.current)));
        if (nextInt !== activeIdxRef.current) {
          activeIdxRef.current = nextInt;
          setActiveIndex(nextInt);
        }
        rafRef.current = 0;
        return;
      }

      // Silky, gently bouncy iOS App Switcher spring physics
      const stiffness = draggingRef.current ? 400 : 210;
      const damping = draggingRef.current ? 36 : 22.8;
      const force = (target - posRef.current) * stiffness;
      velRef.current = (velRef.current + force * dt) * Math.exp(-damping * dt);
      posRef.current += velRef.current * dt;

      prismRef.current?.pulse(posRef.current, velRef.current);

      // High-energy flick launches a generous prismatic shimmer wave without disturbing UI
      if (Math.abs(velRef.current) > 13 && now - lastSuperWaveAtRef.current > 900) {
        lastSuperWaveAtRef.current = now;
        prismRef.current?.burst(0.5, 0.5, false);
      }

      const settled =
        !draggingRef.current &&
        Math.abs(target - posRef.current) < 0.001 &&
        Math.abs(velRef.current) < 0.0035;

      if (settled) {
        posRef.current = target;
        velRef.current = 0;
        applyDeckDom(posRef.current, 0);
        const nextInt = Math.max(0, Math.min(maxIdx, Math.round(posRef.current)));
        if (nextInt !== activeIdxRef.current) {
          activeIdxRef.current = nextInt;
          setActiveIndex(nextInt);
        }
        rafRef.current = 0;
        return;
      }

      applyDeckDom(posRef.current, velRef.current);

      // Only notify React when crossing into a new active card slot (for halo pigment, arrows, back-to-latest pill)
      const nextInt = Math.max(0, Math.min(maxIdx, Math.round(posRef.current)));
      if (nextInt !== activeIdxRef.current) {
        activeIdxRef.current = nextInt;
        setActiveIndex(nextInt);
      }

      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
  }, [prefersReducedMotion, applyDeckDom]);

  const scheduleSnap = React.useCallback(
    (delayMs = 125) => {
      if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = window.setTimeout(() => {
        if (draggingRef.current || isScrubbingDialRef.current) return;
        const maxIdx = maxIndexRef.current;
        const projected = targetRef.current + Math.max(-0.45, Math.min(0.45, velRef.current * 0.055));
        targetRef.current = Math.max(0, Math.min(maxIdx, Math.round(projected)));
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
      if (snapAfter) scheduleSnap(150);
    },
    [markInteracting, scheduleSnap, startPhysicsLoop]
  );

  const stepBy = React.useCallback(
    (delta: number) => {
      const maxIdx = maxIndexRef.current;
      const base = Math.round(targetRef.current);
      const nextSlot = base + delta;
      if (nextSlot < 0) {
        targetRef.current = -0.18;
        velRef.current = Math.min(velRef.current, -1.6);
        scheduleSnap(85);
      } else if (nextSlot > maxIdx) {
        targetRef.current = maxIdx + 0.18;
        velRef.current = Math.max(velRef.current, 1.6);
        scheduleSnap(85);
      } else {
        targetRef.current = nextSlot;
      }
      markInteracting();
      startPhysicsLoop();
    },
    [markInteracting, scheduleSnap, startPhysicsLoop]
  );

  React.useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      if (eggBadgeTimerRef.current) window.clearTimeout(eggBadgeTimerRef.current);
      if (bgTapTimerRef.current) window.clearTimeout(bgTapTimerRef.current);
      if (smoothPulseTimerRef.current !== null) window.clearTimeout(smoothPulseTimerRef.current);
    };
  }, []);

  // Seamless zero-flash creator loading: uses per-creator cache immediately; never flashes empty/white!
  const loadZone = React.useCallback(async (creatorId: number | null, silentSwitch = false) => {
    const seq = ++loadSeqRef.current;
    const cacheKey = creatorId === null ? 'all' : String(creatorId);
    if (silentSwitch) {
      const cached = creatorItemsCacheRef.current.get(cacheKey);
      if (cached) {
        setRawItems(cached);
      } else if (allItemsCacheRef.current) {
        const instant = filterCachedItemsForCreator(
          allItemsCacheRef.current,
          creatorsCacheRef.current,
          creatorId
        );
        if (instant.length > 0) setRawItems(instant);
      }
      // If cache miss, keep current cards visible silently until response arrives (ZERO white flash!)
    }
    try {
      const res = await api.getCreatorZone(creatorId || undefined, { compact: true });
      if (seq !== loadSeqRef.current) return;
      const nextCreators = res.creators || [];
      creatorsCacheRef.current = nextCreators;
      setCreators(nextCreators);

      if (creatorId === null) {
        const list = res.items || [];
        allItemsCacheRef.current = list;
        creatorItemsCacheRef.current.set('all', list);
        setRawItems(list);
      } else if (!nextCreators.some((c) => c.id === creatorId)) {
        setSelectedCreatorId(null);
        const allRes = await api.getCreatorZone(undefined, { compact: true });
        if (seq !== loadSeqRef.current) return;
        const allList = allRes.items || [];
        creatorsCacheRef.current = allRes.creators || [];
        allItemsCacheRef.current = allList;
        creatorItemsCacheRef.current.set('all', allList);
        setCreators(allRes.creators || []);
        setRawItems(allList);
      } else {
        const list = res.items || [];
        creatorItemsCacheRef.current.set(cacheKey, list);
        setRawItems(list);
      }
    } catch (err) {
      if (seq === loadSeqRef.current) {
        toast.error(err instanceof Error ? err.message : '加载博主专区失败');
      }
    } finally {
      if (seq === loadSeqRef.current) setInitialLoaded(true);
    }
  }, []);

  const handleExitWithParticles = React.useCallback(() => {
    if (exitInFlightRef.current) return;
    if (!isParticleFx || !onParticleTrigger) {
      if (studioFx.mode === 'smooth' && studioFx.smoothStyle === 'apple') {
        if (smoothPulseTimerRef.current !== null) window.clearTimeout(smoothPulseTimerRef.current);
        smoothPulseTimerRef.current = window.setTimeout(() => {
          smoothPulseTimerRef.current = null;
          const live = findMotionTarget('creator-zone')?.el;
          if (live && isElementInViewport(live)) pulseMotionElement(live, 'reassemble');
        }, 185);
      }
      onExit();
      return;
    }
    const rootEl = rootRef.current;
    const rect = measureFinalLayoutRect(rootEl);
    const targetHit = findMotionTarget('creator-zone');
    const saved = peekMotionOrigin('creator-zone');
    const targetPt = targetHit?.point ?? (saved ? { x: saved.x, y: saved.y } : { x: 120, y: 110 });
    const isDark = document.documentElement.dataset.theme === 'starry-obsidian';
    const accentHex = isDark ? '#7DA6FF' : '#0071E3';
    const token = ++exitTokenRef.current;

    exitInFlightRef.current = true;
    void captureRectBitmap(rect).then((rawBitmap) => {
      exitInFlightRef.current = false;
      if (token !== exitTokenRef.current) return;
      if (studioFx.particleStyle === 'classic') {
        onParticleTrigger({
          mode: 'close',
          rect,
          radius: 0,
          accentHex,
          isDark,
          rawBitmap: rawBitmap || undefined,
          layout: 'zone',
          durationMs: 660,
        });
      } else {
        onParticleTrigger({
          mode: 'return',
          rect,
          radius: 0,
          accentHex,
          isDark,
          target: targetPt,
          targetEl: targetHit?.el,
          targetKey: 'creator-zone',
          rawBitmap: rawBitmap || undefined,
          layout: 'zone',
          durationMs: 680,
          onImpact: () => {
            const live = targetHit?.el && targetHit.el.isConnected ? targetHit.el : findMotionTarget('creator-zone')?.el;
            if (live && isElementInViewport(live)) pulseMotionElement(live, 'reassemble');
          },
        });
      }
      onExit();
    });
  }, [isParticleFx, studioFx.mode, studioFx.particleStyle, studioFx.smoothStyle, onParticleTrigger, onExit]);

  // Entrance particle surge from sidebar click origin (or v3.3.0 classic diagonal sand)
  React.useLayoutEffect(() => {
    if (hasEnteredParticlesRef.current || !isParticleFx || !onParticleTrigger || !rootRef.current) return;
    hasEnteredParticlesRef.current = true;
    const rect = measureFinalLayoutRect(rootRef.current);
    const isDark = document.documentElement.dataset.theme === 'starry-obsidian';
    if (studioFx.particleStyle === 'classic') {
      onParticleTrigger({
        mode: 'classic-open',
        rect,
        radius: 0,
        accentHex: isDark ? '#7DA6FF' : '#0071E3',
        isDark,
        revealEl: rootRef.current,
        layout: 'zone',
        durationMs: 660,
      });
    } else {
      const origin = peekMotionOrigin('creator-zone') || getLastPointerOrigin();
      onParticleTrigger({
        mode: 'open',
        rect,
        radius: 0,
        accentHex: isDark ? '#7DA6FF' : '#0071E3',
        isDark,
        origin: { x: origin.x, y: origin.y },
        revealEl: rootRef.current,
        layout: 'zone',
        durationMs: 620,
      });
    }
  }, [isParticleFx, studioFx.particleStyle, onParticleTrigger]);

  React.useEffect(() => {
    void loadZone(selectedCreatorId, initialLoaded);
  }, [selectedCreatorId]);

  // 0ms optimistic removal when items are hard-deleted anywhere in the app
  React.useEffect(() => {
    if (!recentDeletedIds.length) return;
    const delSet = new Set(recentDeletedIds);
    setRawItems((prev) => prev.filter((it) => !delSet.has(it.id)));
    if (allItemsCacheRef.current) {
      allItemsCacheRef.current = allItemsCacheRef.current.filter((it) => !delSet.has(it.id));
    }
    for (const [k, list] of creatorItemsCacheRef.current.entries()) {
      creatorItemsCacheRef.current.set(k, list.filter((it) => !delSet.has(it.id)));
    }
  }, [recentDeletedIds]);

  // Live silent sync whenever global vaultRevision bumps (delete/trash/benchmark/edit/SSE) without jumping back to slot 0
  React.useEffect(() => {
    if (vaultRevision === lastSyncedRevRef.current) return;
    lastSyncedRevRef.current = vaultRevision;
    allItemsCacheRef.current = null;
    creatorItemsCacheRef.current.clear();
    void loadZone(selectedCreatorId, false);
  }, [vaultRevision, selectedCreatorId, loadZone]);

  // Auto-reset confirmRemoveId after 5s so stale red confirm button never lingers
  React.useEffect(() => {
    if (confirmRemoveId === null) return;
    const t = window.setTimeout(() => setConfirmRemoveId(null), 5000);
    return () => window.clearTimeout(t);
  }, [confirmRemoveId]);

  const didMountCreatorRef = React.useRef(false);
  React.useEffect(() => {
    setConfirmRemoveId(null);
    if (!didMountCreatorRef.current) {
      didMountCreatorRef.current = true;
      posRef.current = 0;
      targetRef.current = 0;
      velRef.current = 0;
      activeIdxRef.current = 0;
      setActiveIndex(0);
      applyDeckDom(0, 0);
      return;
    }

    activeIdxRef.current = 0;
    setActiveIndex(0);

    if (isBasicFx || osReducedMotion) {
      posRef.current = 0;
      targetRef.current = 0;
      velRef.current = 0;
      applyDeckDom(0, 0);
      return;
    }

    // Smooth & Particle tiers: silky Q-bounce settle glide INSIDE persistent stage (ZERO flash!)
    posRef.current = -0.32;
    targetRef.current = 0;
    velRef.current = 2.4;
    applyDeckDom(-0.32, 2.4);
    startPhysicsLoop();

    if (isParticleFx && studioFx.particleStyle === 'experimental' && onParticleTrigger && stageRef.current) {
      const sr = stageRef.current.getBoundingClientRect();
      const clickOrigin = lastCreatorSwitchOriginRef.current || getLastPointerOrigin();
      lastCreatorSwitchOriginRef.current = null;
      const nx = Math.max(0.1, Math.min(0.9, clickOrigin.x / Math.max(1, window.innerWidth)));
      const ny = Math.max(0.05, Math.min(0.4, clickOrigin.y / Math.max(1, window.innerHeight)));
      prismRef.current?.burst(nx, ny, false);
      const isDark = document.documentElement.dataset.theme === 'starry-obsidian';
      onParticleTrigger({
        mode: 'open',
        rect: { left: sr.left, top: sr.top, width: sr.width, height: sr.height },
        radius: 22,
        accentHex: isDark ? '#7DA6FF' : '#0071E3',
        isDark,
        origin: { x: clickOrigin.x, y: clickOrigin.y },
        revealEl: stageRef.current,
        layout: 'zone',
        durationMs: 520,
      });
    }
  }, [selectedCreatorId, isBasicFx, isParticleFx, studioFx.particleStyle, osReducedMotion, applyDeckDom, startPhysicsLoop, onParticleTrigger]);

  // Clamp deck position cleanly whenever visible items shrink (unfollow / snooze)
  React.useEffect(() => {
    const clampedMax = Math.max(0, items.length - 1);
    if (posRef.current > clampedMax || targetRef.current > clampedMax) {
      posRef.current = Math.min(posRef.current, clampedMax);
      targetRef.current = Math.min(targetRef.current, clampedMax);
      velRef.current = 0;
      const nextInt = Math.max(0, Math.min(clampedMax, Math.round(posRef.current)));
      activeIdxRef.current = nextInt;
      setActiveIndex(nextInt);
    }
  }, [items.length]);

  // Synchronize newly mounted window cards immediately before browser paint
  React.useLayoutEffect(() => {
    applyDeckDom(posRef.current, velRef.current);
  }, [items, activeIndex, applyDeckDom]);

  const handleTriggerEasterEgg = React.useCallback((nx = 0.5, ny = 0.5) => {
    prismRef.current?.triggerEasterEgg(nx, ny);
    setEasterEggBadge(true);
    if (eggBadgeTimerRef.current) window.clearTimeout(eggBadgeTimerRef.current);
    eggBadgeTimerRef.current = window.setTimeout(() => setEasterEggBadge(false), 3600);
  }, []);

  const handleToggleStarLocal = React.useCallback(
    async (item: VideoItem) => {
      const nextStarred = !item.starred;
      setRawItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, starred: nextStarred } : it)));
      if (allItemsCacheRef.current) {
        allItemsCacheRef.current = allItemsCacheRef.current.map((it) =>
          it.id === item.id ? { ...it, starred: nextStarred } : it
        );
      }
      try {
        if (onToggleStarVideo) {
          await onToggleStarVideo(item);
        } else {
          await api.patchItem(item.id, { starred: nextStarred });
          await onRefreshVault();
        }
        toast.success(nextStarred ? '已加入标星精选' : '已取消标星');
      } catch (err) {
        // Revert optimistic update on failure
        setRawItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, starred: !nextStarred } : it)));
        if (allItemsCacheRef.current) {
          allItemsCacheRef.current = allItemsCacheRef.current.map((it) =>
            it.id === item.id ? { ...it, starred: !nextStarred } : it
          );
        }
        toast.error(err instanceof Error ? err.message : '标星失败');
      }
    },
    [onToggleStarVideo, onRefreshVault]
  );

  // Keyboard navigation: Left/Right = glide, Home = back to newest, S = star, P = Prism Easter Egg, Enter = open, Esc = exit
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (backgroundPaused) return;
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
        if (!isPresent) return;
        e.preventDefault();
        handleExitWithParticles();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepBy(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepBy(1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        glideTo(0, true);
      } else if ((e.key === 's' || e.key === 'S') && items[activeIndex]) {
        e.preventDefault();
        void handleToggleStarLocal(items[activeIndex]);
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        handleTriggerEasterEgg(0.5, 0.5);
      } else if (e.key === 'Enter' && items[activeIndex]) {
        e.preventDefault();
        onOpenItem(items[activeIndex], items);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPresent, backgroundPaused, addPanelOpen, activeIndex, items, handleExitWithParticles, onOpenItem, stepBy, glideTo, handleToggleStarLocal, handleTriggerEasterEgg]);

  // Silky wheel glide: discrete mouse wheel notches advance exact integer slots; trackpad stays 1:1 continuous
  const handleWheel = (e: React.WheelEvent) => {
    if (addPanelOpen || items.length <= 1) return;
    const dominant = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(dominant) < 1) return;

    const isDiscreteNotch = e.deltaMode !== 0 || Math.abs(dominant) >= 48;
    if (isDiscreteNotch) {
      if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
      const step = Math.sign(dominant);
      const baseSlot = Math.round(targetRef.current);
      const nextSlot = baseSlot + step;
      if (nextSlot < 0) {
        targetRef.current = -0.18;
        velRef.current = Math.min(velRef.current, -1.6);
        scheduleSnap(85);
      } else if (nextSlot > maxIndex) {
        targetRef.current = maxIndex + 0.18;
        velRef.current = Math.max(velRef.current, 1.6);
        scheduleSnap(85);
      } else {
        targetRef.current = nextSlot;
      }
      markInteracting();
      startPhysicsLoop();
      return;
    }

    const rawNext = targetRef.current + dominant / 175;
    if (rawNext < 0) {
      targetRef.current = Math.max(-0.26, rawNext * 0.34);
    } else if (rawNext > maxIndex) {
      targetRef.current = Math.min(maxIndex + 0.26, maxIndex + (rawNext - maxIndex) * 0.34);
    } else {
      targetRef.current = rawNext;
    }
    markInteracting();
    startPhysicsLoop();
    scheduleSnap(125);
  };

  // Continuous 1:1 pointer drag + Hidden Triple-Click Easter Egg on empty prism backdrop
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const targetEl = e.target as HTMLElement;
    const clickedBackdrop = !targetEl.closest('header, footer, article, button, a, input, [role="slider"]');

    if (clickedBackdrop && !addPanelOpen) {
      bgTapCountRef.current += 1;
      if (bgTapTimerRef.current) window.clearTimeout(bgTapTimerRef.current);
      if (bgTapCountRef.current >= 3) {
        bgTapCountRef.current = 0;
        const nx = e.clientX / Math.max(1, window.innerWidth);
        const ny = e.clientY / Math.max(1, window.innerHeight);
        handleTriggerEasterEgg(nx, ny);
      } else {
        bgTapTimerRef.current = window.setTimeout(() => {
          bgTapCountRef.current = 0;
        }, 420);
      }
    }

    if (addPanelOpen || items.length <= 1) return;
    if (targetEl.closest('header, button, a, input, [role="slider"]')) return;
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

    let next = dragStartPosRef.current - dx / 310;
    if (next < 0) next = next * 0.28;
    else if (next > maxIndex) next = maxIndex + (next - maxIndex) * 0.28;

    targetRef.current = next;
    startPhysicsLoop();
  };

  const finishDrag = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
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
      toast.info('输入博主昵称即可（系统会自动帮你找主页），也可以顺手粘贴抖音主页链接');
      return;
    }
    setAdding(true);
    try {
      const secMatch = url.match(/\/user\/([A-Za-z0-9_-]{12,})/);
      const res = await api.addCreator({
        platform: platformInput || 'douyin',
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
      allItemsCacheRef.current = null;
      creatorItemsCacheRef.current.clear();
      await loadZone(selectedCreatorId, false);
      await onRefreshVault();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '关注失败');
    } finally {
      setAdding(false);
    }
  };

  const handleQuickFollowExisting = async (authorName: string, platform = 'douyin') => {
    setAdding(true);
    try {
      const res = await api.addCreator({
        platform: platform || 'douyin',
        nickname: authorName,
        initial_top_n: 15,
        history_days: 365,
        recent_hours: 48,
      });
      toast.success(`已将 @${res.creator.nickname} 加入重点关注，下次由 Agent 精选近 1 年 15 精品 + 48h 新作`);
      allItemsCacheRef.current = null;
      creatorItemsCacheRef.current.clear();
      await loadZone(selectedCreatorId, false);
      await onRefreshVault();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '关注失败');
    } finally {
      setAdding(false);
    }
  };

  const handleRemoveCreator = async (c: FollowedCreator) => {
    try {
      await api.removeCreator(c.id);
      setConfirmRemoveId(null);
      toast.success(`已取消重点关注 @${c.nickname}（已穿透视频保留在主库中）`);
      allItemsCacheRef.current = null;
      creatorItemsCacheRef.current.clear();
      const nextSelected = selectedCreatorId === c.id ? null : selectedCreatorId;
      if (selectedCreatorId === c.id) {
        setSelectedCreatorId(null);
      }
      await loadZone(nextSelected, false);
      await onRefreshVault();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '取消关注失败');
    }
  };

  const followedKeySet = React.useMemo(
    () => new Set(creators.map((c) => `${(c.platform || 'douyin').toLowerCase()}:${c.nickname.toLowerCase()}`)),
    [creators]
  );

  const suggestedAuthors = React.useMemo(
    () =>
      (stats?.authors || [])
        .filter((a) => !followedKeySet.has(`${(a.platform || 'douyin').toLowerCase()}:${a.name.toLowerCase()}`))
        .slice(0, 8),
    [stats?.authors, followedKeySet]
  );

  const activeItem = items[activeIndex] ?? null;
  const activeCatSlot = activeItem ? getCategorySlot(activeItem.category) : -1;

  const zoneVariants = React.useMemo<Variants>(() => {
    if (prefersReducedMotion) {
      return {
        hidden: { opacity: 0 },
        visible: { opacity: 1, transition: { duration: 0.09, ease: 'easeOut' } },
        exit: { opacity: 0, transition: { duration: 0.08, ease: 'easeOut' } },
      };
    }
    if (isParticleFx) {
      return {
        hidden: { opacity: 1, scale: 1 },
        visible: { opacity: 1, scale: 1, transition: { duration: studioFx.particleStyle === 'classic' ? 0.01 : 0.16 } },
        exit: { opacity: 0, transition: { duration: 0.02 } },
      };
    }
    if (studioFx.smoothStyle === 'classic') {
      return {
        hidden: { opacity: 0.88, scale: 0.985, clipPath: 'inset(1% 1% 1% 1% round 14px)' },
        visible: {
          opacity: 1,
          scale: 1,
          clipPath: 'inset(0px 0px 0px 0px round 0px)',
          transition: {
            type: 'spring',
            stiffness: 380,
            damping: 32,
            mass: 0.85,
            clipPath: { duration: 0.3, ease: [0.22, 1, 0.36, 1] },
          },
        },
        exit: {
          opacity: 0,
          scale: 0.99,
          clipPath: 'inset(1% 1% 1% 1% round 14px)',
          transition: { duration: 0.2, ease: 'easeOut' },
        },
      };
    }
    return {
      hidden: () => {
        const { origin } = resolveLiveMotionOrigin('creator-zone', 'creator-zone');
        const m = computeSolidExpandMotion(null, origin, 'zone');
        void computeAppleZoomDelta;
        return { opacity: m.opacityFrom, x: m.dx, y: m.dy, scale: m.scale, clipPath: m.clipFrom };
      },
      visible: {
        opacity: 1,
        x: 0,
        y: 0,
        scale: 1,
        clipPath: 'inset(0px 0px 0px 0px round 0px)',
        transition: {
          type: 'spring',
          stiffness: 390,
          damping: 32,
          mass: 0.86,
          clipPath: { duration: 0.34, ease: [0.22, 1, 0.36, 1] },
          opacity: { duration: 0.12, ease: 'easeOut' },
        },
      },
      exit: () => {
        const { origin } = resolveLiveMotionOrigin('creator-zone', 'creator-zone');
        const m = computeSolidExpandMotion(null, origin, 'zone');
        return {
          opacity: 0.04,
          x: m.dx,
          y: m.dy,
          scale: m.scale,
          clipPath: m.clipFrom,
          transition: {
            duration: 0.24,
            ease: [0.32, 0.72, 0, 1],
            opacity: { duration: 0.22, ease: [0.55, 0, 1, 1] },
          },
        };
      },
    };
  }, [prefersReducedMotion, isParticleFx, studioFx.particleStyle, studioFx.smoothStyle]);

  return (
    <motion.div
      ref={rootRef}
      data-creator-zone="open"
      variants={zoneVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      className={cn(
        'fixed inset-0 z-40 flex flex-col justify-between overflow-hidden select-none',
        !isPresent && 'pointer-events-none'
      )}
      style={{
        background:
          'linear-gradient(160deg, color-mix(in oklab, var(--cv-bg) 96%, var(--cv-accent) 4%) 0%, var(--cv-bg) 52%, color-mix(in oklab, var(--cv-bg) 93%, black 7%) 100%)',
      }}
    >
      {/* Wide-Scale Prismatic Optical Wave Backdrop + Triple-Click / 'P' Aurora Easter Egg */}
      <PrismAtmosphere ref={prismRef} disabled={isBasicFx} paused={backgroundPaused} />

      {/* Dynamic Ambient Mineral Halo tinted softly by active card category */}
      {activeItem && (
        <div
          aria-hidden="true"
          data-cat-slot={activeCatSlot}
          className="cat-tone cv-stage-halo pointer-events-none fixed inset-0 z-[1]"
        />
      )}

      {/* Subtle Easter-Egg Awakening Pill (non-intrusive, fades gracefully) */}
      <AnimatePresence>
        {easterEggBadge && (
          <motion.div
            key="prism-egg-badge"
            initial={{ opacity: 0, y: 12, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 420, damping: 24 }}
            className="pointer-events-none fixed bottom-6 left-6 z-50 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-pink-400/45 bg-[var(--cv-surface-elevated)]/90 text-[12px] font-semibold text-[var(--cv-ink)] shadow-lg backdrop-blur-md"
          >
            <Sparkles className="w-3.5 h-3.5 text-pink-500" />
            <span>棱镜彩蛋已唤醒 · 极光星尘共振</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Floating Chrome */}
      <motion.header
        initial={prefersReducedMotion ? false : { opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8 }}
        transition={{ type: 'spring', stiffness: 380, damping: 28 }}
        className="relative z-30 px-6 pt-5 pb-2 flex items-center justify-between gap-4 shrink-0"
      >
        <button
          type="button"
          onClick={handleExitWithParticles}
          title="退出重点博主专区 (Esc)"
          className="inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-full text-[12px] font-medium text-[var(--cv-ink)] bg-[var(--cv-surface)]/72 border border-[var(--cv-border)]/80 backdrop-blur-md opacity-78 hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>退出博主专区</span>
        </button>

        <div className="flex items-center justify-end gap-2 flex-1 min-w-0">
          <div
            ref={creatorBarRef}
            onWheel={(e) => {
              const el = creatorBarRef.current;
              if (!el || el.scrollWidth <= el.clientWidth + 4) return;
              e.stopPropagation();
              el.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
            }}
            className="flex items-center gap-2 flex-nowrap overflow-x-auto no-scrollbar py-0.5 px-0.5 min-w-0"
          >
            <button
              type="button"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                lastCreatorSwitchOriginRef.current = { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
                setSelectedCreatorId(null);
                setConfirmRemoveId(null);
              }}
              className={cn(
                'relative h-8.5 px-3.5 rounded-full text-[12px] font-medium border backdrop-blur-md cursor-pointer transition-colors shrink-0 overflow-hidden',
                selectedCreatorId === null
                  ? 'border-[var(--cv-ink)] text-[var(--cv-surface)] font-semibold shadow-sm'
                  : 'bg-[var(--cv-surface)]/78 border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
              )}
            >
              {selectedCreatorId === null && (
                <motion.span
                  layoutId={prefersReducedMotion ? undefined : 'cv-creator-pill-bg'}
                  transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 440, damping: 24, mass: 0.78 }}
                  className="absolute inset-0 z-0 rounded-full bg-[var(--cv-ink)]"
                />
              )}
              <span className="relative z-10">全部重点博主（{creators.length}）</span>
            </button>

            {creators.map((c) => {
              const active = selectedCreatorId === c.id;
              const missingLink = !c.sec_uid && !c.profile_url;
              const confirming = confirmRemoveId === c.id;
              return (
                <div
                  key={c.id}
                  className={cn(
                    'relative inline-flex items-center h-8.5 rounded-full border backdrop-blur-md transition-colors shrink-0 overflow-hidden',
                    active
                      ? 'border-[var(--cv-accent)] text-[var(--cv-accent-ink)] font-semibold shadow-sm'
                      : 'bg-[var(--cv-surface)]/82 border-[var(--cv-border)] text-[var(--cv-ink)] hover:border-[var(--cv-accent)]'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId={prefersReducedMotion ? undefined : 'cv-creator-pill-bg'}
                      transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 440, damping: 24, mass: 0.78 }}
                      className="absolute inset-0 z-0 rounded-full bg-[var(--cv-accent)]"
                    />
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      lastCreatorSwitchOriginRef.current = { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
                      setConfirmRemoveId(null);
                      setSelectedCreatorId(active ? null : c.id);
                    }}
                    title={
                      missingLink
                        ? `@${c.nickname} 正在自动定位主页（系统会自动反查或站内搜人，无需手动贴链接）`
                        : `@${c.nickname}（已收 ${c.video_count} 条）`
                    }
                    className={cn(
                      'relative z-10 inline-flex items-center gap-1.5 h-full pl-1.5 cursor-pointer',
                      active ? 'pr-2' : 'pr-3'
                    )}
                  >
                    {c.avatar_url ? (
                      <img
                        src={safeMediaSrc(c.avatar_url)}
                        alt=""
                        className="w-5 h-5 rounded-full object-cover border border-white/30 shrink-0"
                      />
                    ) : (
                      <span
                        className={cn(
                          'w-5 h-5 rounded-full text-[10.5px] font-bold flex items-center justify-center shrink-0',
                          active
                            ? 'bg-white/25 text-white'
                            : 'bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]'
                        )}
                      >
                        {c.nickname.slice(0, 1)}
                      </span>
                    )}
                    <span className="max-w-[110px] truncate text-[12px]">@{c.nickname}</span>
                    {missingLink && (
                      <span
                        aria-label="待补主页链接"
                        className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                      />
                    )}
                    <span className="font-mono-num text-[10.5px] opacity-80">{c.video_count}</span>
                  </button>

                  {active &&
                    (confirming ? (
                      <button
                        type="button"
                        onClick={() => void handleRemoveCreator(c)}
                        title={`确认取消重点关注 @${c.nickname}`}
                        className="relative z-10 h-full px-2.5 text-[11px] font-semibold bg-[var(--cv-danger)] text-white hover:brightness-110 cursor-pointer shrink-0 transition-colors"
                      >
                        确认取消
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(c.id)}
                        title={`取消重点关注 @${c.nickname}`}
                        aria-label={`取消重点关注 ${c.nickname}`}
                        className="relative z-10 h-full px-2 border-l border-white/20 hover:bg-black/15 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    ))}
                </div>
              );
            })}
          </div>

          {snoozedInZoneCount > 0 && (
            <button
              type="button"
              onClick={() => setShowSnoozedInZone((v) => !v)}
              title={showSnoozedInZone ? '重新隐藏已先略过的视频' : '临时显示已略过的视频'}
              className={cn(
                'inline-flex items-center gap-1 h-8.5 px-3 rounded-full text-[11.5px] font-medium border backdrop-blur-md cursor-pointer transition-colors shrink-0',
                showSnoozedInZone
                  ? 'bg-[var(--cv-ink)] text-[var(--cv-surface)] border-[var(--cv-ink)]'
                  : 'bg-[var(--cv-surface)]/80 text-[var(--cv-ink-2)] border-[var(--cv-border)] hover:border-[var(--cv-accent)]'
              )}
            >
              {showSnoozedInZone ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{showSnoozedInZone ? '已显示全部' : `已略过 ${snoozedInZoneCount}`}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setAddPanelOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-full text-[12px] font-semibold border border-[var(--cv-accent)]/45 bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] hover:bg-[var(--cv-accent)] hover:text-[var(--cv-accent-ink)] backdrop-blur-md cursor-pointer transition-colors shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{creators.length > 0 ? '管理 / 关注' : '关注博主'}</span>
          </button>
        </div>
      </motion.header>

      {/* Main Stage: Optical Cross-Dissolve on Creator Switch + Zero-Re-Render 120Hz Stacked Deck */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center min-h-0 px-6">
        {!initialLoaded ? (
          <div className="text-[13.5px] text-[var(--cv-ink-muted)]">正在载入重点博主作品流...</div>
        ) : items.length === 0 && snoozedInZoneCount > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 390, damping: 26 }}
            className="cv-card-surface max-w-[460px] w-full rounded-[22px] p-7 text-center space-y-4"
          >
            <div className="w-11 h-11 rounded-2xl bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] flex items-center justify-center mx-auto">
              <EyeOff className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="font-editorial text-[19px] font-bold m-0">
                这 {snoozedInZoneCount} 条视频今天都已先略过
              </h2>
              <p className="text-[12.5px] text-[var(--cv-ink-2)] m-0 leading-relaxed">
                视频都完好保存在库里，不会影响博主后续自动追更。
              </p>
            </div>
            <div className="flex items-center justify-center gap-2">
              <Button
                variant="primary"
                onClick={() => {
                  if (onRestoreSnoozedVideos) onRestoreSnoozedVideos();
                  else setShowSnoozedInZone(true);
                }}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>立刻恢复显示</span>
              </Button>
            </div>
          </motion.div>
        ) : items.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 390, damping: 26 }}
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
                  ? '只需填博主昵称或从下方点选，系统会自动定位 TA 的主页，下次穿透由你的 AI Agent 精选近 1 年内 15 个历史精品 + 48 小时全部新作。'
                  : '下次穿透时，系统会自动定位该博主主页并由 AI Agent 精选近 1 年内 15 个历史精品 + 48 小时新作上墙。'}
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
                      key={`${a.platform || 'douyin'}:${a.name}`}
                      type="button"
                      disabled={adding}
                      onClick={() => handleQuickFollowExisting(a.name, a.platform || 'douyin')}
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
                <span>添加重点关注博主</span>
              </Button>
            </div>
          </motion.div>
        ) : (
          <div className="relative w-full h-full flex flex-col items-center justify-center">
            {/* Subtle directional edge buttons with soft spring fade */}
            <AnimatePresence>
              {activeIndex > 0 && (
                <motion.button
                  key="deck-nav-prev"
                  type="button"
                  initial={{ opacity: 0, x: -10, scale: 0.9 }}
                  animate={{ opacity: 0.68, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: -10, scale: 0.9 }}
                  whileHover={{ opacity: 1, scale: 1.09 }}
                  whileTap={{ scale: 0.92 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  onClick={() => stepBy(-1)}
                  aria-label="切到更新的视频（左侧）"
                  className="absolute left-5 top-1/2 -translate-y-1/2 z-40 w-10 h-10 rounded-full bg-[var(--cv-surface)]/80 hover:bg-[var(--cv-surface)] border border-[var(--cv-border)] backdrop-blur-md flex items-center justify-center text-[var(--cv-ink)] shadow-md cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </motion.button>
              )}
              {activeIndex < items.length - 1 && (
                <motion.button
                  key="deck-nav-next"
                  type="button"
                  initial={{ opacity: 0, x: 10, scale: 0.9 }}
                  animate={{ opacity: 0.68, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: 10, scale: 0.9 }}
                  whileHover={{ opacity: 1, scale: 1.09 }}
                  whileTap={{ scale: 0.92 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  onClick={() => stepBy(1)}
                  aria-label="切到更老的视频（右侧）"
                  className="absolute right-5 top-1/2 -translate-y-1/2 z-40 w-10 h-10 rounded-full bg-[var(--cv-surface)]/80 hover:bg-[var(--cv-surface)] border border-[var(--cv-border)] backdrop-blur-md flex items-center justify-center text-[var(--cv-ink)] shadow-md cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </motion.button>
              )}
            </AnimatePresence>

            {/* Persistent Zero-Flash Stage Container (eliminates white background flash on creator switch!) */}
            <div
              ref={stageRef}
              className="relative w-full h-[min(68vh,560px)] flex items-center justify-center"
            >
              {items.map((item, idx) => {
                // Pre-mount generous ±6 card buffer so fast flicks never trigger DOM mount hitches
                if (Math.abs(idx - activeIndex) > 6) return null;

                const coverSrc =
                  safeMediaSrc(item.cover_url) ||
                  (item.keyframes?.length ? safeMediaSrc(item.keyframes[0]?.src) : '');
                const catSlot = getCategorySlot(item.category);
                const pMeta = PENETRATION_META[item.penetration_level] || PENETRATION_META.L1;
                const cmtCount = item.comments?.length || 0;
                const isFrontInit = idx === activeIndex;
                const isNearCenter = Math.abs(idx - activeIndex) <= 2;

                return (
                  <article
                    key={item.id}
                    data-video-card-id={item.id}
                    ref={(el) => {
                      if (el) {
                        cardRefs.current.set(item.id, el);
                      } else {
                        const prev = cardRefs.current.get(item.id);
                        if (prev && !prev.isConnected) cardRefs.current.delete(item.id);
                      }
                    }}
                    data-cat={item.category}
                    data-cat-slot={catSlot}
                    data-front={isFrontInit ? 'true' : 'false'}
                    onClick={(e) => {
                      if (dragMovedRef.current) return;
                      if (Math.abs(idx - posRef.current) < 0.45) {
                        const r = e.currentTarget.getBoundingClientRect();
                        rememberMotionOrigin('drawer', {
                          x: e.clientX || r.left + r.width * 0.5,
                          y: e.clientY || r.top + r.height * 0.5,
                          rect: { left: r.left, top: r.top, width: r.width, height: r.height },
                          ts: performance.now(),
                        });
                        onOpenItem(item, items);
                      } else {
                        glideTo(idx, true);
                      }
                    }}
                    className="cv-deck-card cat-tone absolute w-[min(800px,64vw)] rounded-[22px] cursor-pointer"
                  >
                    <div className="cv-deck-card-inner border bg-[var(--cv-surface-elevated)]">
                      {/* Crisp 16:9 Cinema Cover Frame (dark cinema backdrop prevents white decode flash) */}
                      <div className="relative aspect-[16/9.4] w-full bg-[#101521] overflow-hidden">
                        {coverSrc ? (
                          <img
                            ref={(el) => {
                              if (el) {
                                imgRefs.current.set(item.id, el);
                              } else {
                                const prev = imgRefs.current.get(item.id);
                                if (prev && !prev.isConnected) imgRefs.current.delete(item.id);
                              }
                            }}
                            src={coverSrc}
                            alt={item.title}
                            draggable={false}
                            loading={isNearCenter ? 'eager' : 'lazy'}
                            decoding={isNearCenter ? 'sync' : 'async'}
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

                          {/* Smooth Depth Shading Veil for Stacked Background Cards (GPU opacity, zero blur overhead) */}
                          <div
                            ref={(el) => {
                              if (el) {
                                veilRefs.current.set(item.id, el);
                              } else {
                                const prev = veilRefs.current.get(item.id);
                                if (prev && !prev.isConnected) veilRefs.current.delete(item.id);
                              }
                            }}
                            aria-hidden="true"
                            className="absolute inset-0 bg-black pointer-events-none"
                            style={{ opacity: 0 }}
                          />

                          {/* Top Meta Pills (crisp high-contrast translucent pills — zero nested GPU backdrop-blur!) */}
                          <div className="absolute top-3.5 inset-x-4 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className="px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold border border-white/20 shadow-xs"
                                style={{
                                  backgroundColor: 'var(--pigment)',
                                  color: 'var(--pigment-ink)',
                                }}
                              >
                                {item.category}
                              </span>
                              <span className="font-mono-num px-2 py-0.5 rounded-full text-[11px] font-bold bg-black/68 border border-white/15 text-emerald-300">
                                {pMeta.code}
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-black/62 border border-white/15 text-white/95">
                                {formatContentType(item.content_type)}
                              </span>
                              {idx === 0 && (
                                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--cv-accent)] text-white shadow-xs">
                                  最新
                                </span>
                              )}
                              {Boolean(item.local_video_path) && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-600/90 text-white border border-white/20 shadow-xs">
                                  <Play className="w-2.5 h-2.5 fill-current" />
                                  <span>本地可播</span>
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 text-[11.5px] text-white/92 font-mono-num">
                              {item.keyframes?.length > 0 && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/62 border border-white/15">
                                  <ImageIcon className="w-3 h-3" />
                                  {item.keyframes.length}帧
                                </span>
                              )}
                              {(cmtCount > 0 || item.comment_highlights) && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/62 border border-white/15">
                                  <MessageSquare className="w-3 h-3" />
                                  {cmtCount > 0 ? `${cmtCount}热评` : '含热评'}
                                </span>
                              )}
                              {item.duration && (
                                <span className="px-2 py-0.5 rounded-full bg-black/62 border border-white/15">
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

                        {/* Crisp Action Footer Bar (One-Click Star + Snooze + Origin + Cinema Entry) */}
                        <div
                          ref={(el) => {
                            if (el) {
                              footerRefs.current.set(item.id, el);
                            } else {
                              const prev = footerRefs.current.get(item.id);
                              if (prev && !prev.isConnected) footerRefs.current.delete(item.id);
                            }
                          }}
                          className="px-5 py-2.5 bg-[var(--cv-surface-elevated)] border-t border-[var(--cv-border)] flex items-center justify-between gap-3 text-[12px]"
                        >
                          <span className="text-[var(--cv-ink-2)] min-w-0 flex-1 truncate">
                            {item.comment_highlights
                              ? `热评补充：${item.comment_highlights}`
                              : item.resources?.length
                                ? `提及工具：${item.resources.slice(0, 3).join(' · ')}`
                                : '点击大图展开完整关键帧、避坑、评论区热评与逐字稿'}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <motion.button
                              type="button"
                              whileHover={{ scale: 1.08 }}
                              whileTap={{ scale: 0.86, rotate: item.starred ? -12 : 16 }}
                              transition={{ type: 'spring', stiffness: 520, damping: 18 }}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleToggleStarLocal(item);
                              }}
                              title={item.starred ? '取消标星 (S)' : '一键标星收藏 (S)'}
                              aria-label={item.starred ? '取消标星' : '标星'}
                              className={cn(
                                'inline-flex items-center justify-center w-7 h-7 rounded-full border cursor-pointer transition-colors',
                                item.starred
                                  ? 'border-amber-400/60 bg-amber-500/12 text-amber-500'
                                  : 'border-[var(--cv-border)] bg-[var(--cv-inset)] text-[var(--cv-ink-2)] hover:text-amber-500 hover:border-amber-400/50'
                              )}
                            >
                              <Star className={cn('w-3.5 h-3.5', item.starred && 'fill-amber-400 text-amber-500')} />
                            </motion.button>
                            {onToggleSnoozeVideo && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleSnoozeVideo(item);
                                }}
                                title={snoozedSet.has(item.id) ? '恢复显示这条视频' : '看过了，今天先略过（不删视频，默认重启复原）'}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] hover:border-[var(--cv-accent)] cursor-pointer transition-colors"
                              >
                                {snoozedSet.has(item.id) ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                                <span>{snoozedSet.has(item.id) ? '恢复显示' : '看过先略过'}</span>
                              </button>
                            )}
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
                      </div>
                    </article>
                  );
                })}
              </div>
          </div>
        )}
      </div>

      {/* Footer: Floating "Back to Newest" Q-Bounce Pill + Zero-Re-Render Optical Prism Timeline Dial */}
      <motion.footer
        initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={prefersReducedMotion ? undefined : { opacity: 0, y: 10 }}
        transition={{ type: 'spring', stiffness: 360, damping: 28, delay: 0.04 }}
        className="relative z-30 px-8 pb-5 pt-1 flex flex-col items-center gap-1.5 shrink-0"
      >
        <AnimatePresence>
          {items.length > 2 && activeIndex >= 2 && (
            <motion.button
              key="back-to-newest-pill"
              type="button"
              initial={{ opacity: 0, y: 8, scale: 0.88 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.88 }}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 460, damping: 22 }}
              onClick={() => glideTo(0, true)}
              title="一键回到最新视频 (Home)"
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border border-[var(--cv-accent)]/40 bg-[var(--cv-surface-elevated)]/90 text-[var(--cv-accent)] hover:bg-[var(--cv-accent)] hover:text-[var(--cv-accent-ink)] shadow-sm backdrop-blur-md cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>回到最新</span>
            </motion.button>
          )}
        </AnimatePresence>

        {items.length > 0 && (
          <PrismOpticalDial
            ref={dialRef}
            items={items}
            initialPos={posRef.current}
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
      </motion.footer>

      {/* Floating Add-Creator Popover Card */}
      <AnimatePresence>
        {addPanelOpen && (
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 440, damping: 24, mass: 0.8 }}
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
              只需填写<strong>博主昵称</strong>，系统会自动在后台查找 TA 的抖音主页（也可以直接粘贴主页链接）；下次穿透将由你的 <strong>AI Agent</strong> 自动精选<strong>近 1 年内 15 个历史精品 + 最近 48 小时全部新作</strong>。
            </p>

            <form onSubmit={handleAddByForm} className="space-y-2.5">
              <div className="flex items-center gap-2">
                <select
                  aria-label="选择博主平台"
                  value={platformInput}
                  onChange={(e) => setPlatformInput(e.target.value)}
                  className="h-9 px-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12.5px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)] shrink-0"
                >
                  <option value="douyin">抖音</option>
                  <option value="bilibili">B站</option>
                  <option value="xiaohongshu">小红书</option>
                  <option value="kuaishou">快手</option>
                  <option value="youtube">YouTube</option>
                  <option value="channels">视频号</option>
                </select>
                <input
                  type="text"
                  value={nickInput}
                  onChange={(e) => setNickInput(e.target.value)}
                  placeholder="输入博主昵称即可（自动定位主页）"
                  className="flex-1 min-w-0 h-9 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12.5px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                />
              </div>
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="博主主页链接（选填，不填会自动搜人定位）"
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
                      key={`${a.platform || 'douyin'}:${a.name}`}
                      type="button"
                      disabled={adding}
                      onClick={() => handleQuickFollowExisting(a.name, a.platform || 'douyin')}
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
