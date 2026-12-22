import * as React from 'react';
import { formatClock } from '@/lib/reading-helpers';
import { parseTimecodeToSeconds, type VisualEffectsMode } from '@/lib/utils';
import type { KeyframeItem } from '@/lib/api';

export interface TimelineMarkerItem {
  timeSec: number;
  tc: string;
  label: string;
  thumb?: string;
  kind: 'chapter' | 'frame';
}

interface ParsedChapterLite {
  timeSec: number | null;
  text: string;
}

interface CinemaTimelineRulerProps {
  totalDurationSec: number;
  effectiveTimeSec: number;
  bufferedPct: number;
  hasLocalVideo: boolean;
  isPlaying: boolean;
  fxMode: VisualEffectsMode;
  coverUrl: string;
  timelineMarkers: TimelineMarkerItem[];
  parsedChapters: ParsedChapterLite[];
  keyframes: KeyframeItem[];
  onSeekTo: (secs: number, autoPlay: boolean) => void;
  compact?: boolean;
}

const TICK_COUNT = 92;

/**
 * Pure GPU-compositor optical timeline ruler.
 * - Uses fixed tick width/height + scale3d(sx, sy, 1) (ZERO height layout thrash!)
 * - Keeps hover preview state fully encapsulated so hovering never re-renders ReadingDrawer
 * - Caches track bounding rect on pointerenter/pointerdown and throttles pointermove via rAF
 */
export const CinemaTimelineRuler = React.memo(function CinemaTimelineRuler({
  totalDurationSec,
  effectiveTimeSec,
  bufferedPct,
  hasLocalVideo,
  isPlaying,
  fxMode,
  coverUrl,
  timelineMarkers,
  parsedChapters,
  keyframes,
  onSeekTo,
  compact = false,
}: CinemaTimelineRulerProps) {
  const trackRef = React.useRef<HTMLDivElement | null>(null);
  const trackRectRef = React.useRef<DOMRect | null>(null);
  const hoverRafRef = React.useRef<number>(0);
  const pendingClientXRef = React.useRef<number | null>(null);

  const [hoverNorm, setHoverNorm] = React.useState<number | null>(null);
  const [hoverMarker, setHoverMarker] = React.useState<{
    pct: number;
    tc: string;
    label: string;
    thumb?: string;
  } | null>(null);

  const isBasicFx = fxMode === 'basic';
  const progressPct = totalDurationSec > 0 ? Math.max(0, Math.min(100, (effectiveTimeSec / totalDurationSec) * 100)) : 0;

  // Precompute chapter & frame tick sets only when markers/duration change
  const { chapterCoreSet, chapterWingSet, frameTickSet, chapterMarkers } = React.useMemo(() => {
    const core = new Set<number>();
    const wing = new Set<number>();
    const frames = new Set<number>();
    const chMarkers: TimelineMarkerItem[] = [];
    for (const mk of timelineMarkers) {
      const norm = totalDurationSec > 0 ? Math.max(0, Math.min(1, mk.timeSec / totalDurationSec)) : 0;
      const idx = Math.round(norm * (TICK_COUNT - 1));
      if (mk.kind === 'chapter') {
        chMarkers.push(mk);
        core.add(idx);
        if (idx - 1 >= 0) wing.add(idx - 1);
        if (idx + 1 < TICK_COUNT) wing.add(idx + 1);
      } else {
        frames.add(idx);
      }
    }
    return { chapterCoreSet: core, chapterWingSet: wing, frameTickSet: frames, chapterMarkers: chMarkers };
  }, [timelineMarkers, totalDurationSec]);

  React.useEffect(() => {
    return () => {
      if (hoverRafRef.current) cancelAnimationFrame(hoverRafRef.current);
    };
  }, []);

  const refreshRect = () => {
    if (trackRef.current) {
      trackRectRef.current = trackRef.current.getBoundingClientRect();
    }
  };

  const applyHoverFromClientX = React.useCallback(
    (clientX: number) => {
      const rect = trackRectRef.current || trackRef.current?.getBoundingClientRect();
      if (!rect || totalDurationSec <= 0) return;
      trackRectRef.current = rect;
      const norm = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      setHoverNorm(norm);
      const sec = norm * totalDurationSec;
      const pct = norm * 100;

      let label = '';
      for (const ch of parsedChapters) {
        if (ch.timeSec !== null && ch.timeSec <= sec + 1) label = ch.text;
      }
      let thumb = coverUrl;
      if (keyframes.length > 0) {
        let bestKf = keyframes[0];
        let bestDiff = Infinity;
        for (const kf of keyframes) {
          const d = Math.abs(parseTimecodeToSeconds(kf.timestamp || '') - sec);
          if (d < bestDiff) {
            bestDiff = d;
            bestKf = kf;
          }
        }
        thumb = bestKf?.src || coverUrl;
        if (!label && bestKf?.caption) label = bestKf.caption;
      }
      setHoverMarker({
        pct,
        tc: formatClock(sec),
        label: (label || '点击跳到此时间点').slice(0, 34),
        thumb,
      });
    },
    [totalDurationSec, parsedChapters, keyframes, coverUrl]
  );

  const scheduleHover = React.useCallback(
    (clientX: number) => {
      pendingClientXRef.current = clientX;
      if (hoverRafRef.current) return;
      hoverRafRef.current = requestAnimationFrame(() => {
        hoverRafRef.current = 0;
        const x = pendingClientXRef.current;
        pendingClientXRef.current = null;
        if (x !== null) applyHoverFromClientX(x);
      });
    },
    [applyHoverFromClientX]
  );

  const scrubFromClientX = (clientX: number) => {
    const rect = trackRectRef.current || trackRef.current?.getBoundingClientRect();
    if (!rect) return;
    trackRectRef.current = rect;
    const norm = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onSeekTo(norm * totalDurationSec, isPlaying);
  };

  const activeTickFloat = (progressPct / 100) * (TICK_COUNT - 1);
  const activeIdx = Math.round(activeTickFloat);
  const hoverIdx = hoverNorm !== null ? hoverNorm * (TICK_COUNT - 1) : null;

  return (
    <div className="relative pt-1 pb-0.5 select-none">
      {hoverMarker && (
        <div
          className={`pointer-events-none absolute -translate-x-1/2 z-30 flex items-center gap-2 p-1.5 pr-2.5 rounded-[10px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] shadow-xl whitespace-nowrap max-w-[290px] ${
            compact ? 'bottom-[42px]' : 'bottom-[52px]'
          }`}
          style={{ left: `${Math.max(16, Math.min(84, hoverMarker.pct))}%` }}
        >
          {hoverMarker.thumb && (
            <img
              src={hoverMarker.thumb}
              alt=""
              className="w-12 h-8 rounded-[5px] object-cover shrink-0 border border-[var(--cv-border)]"
            />
          )}
          <div className="min-w-0">
            <div className="font-mono-num text-[10.5px] font-bold text-[var(--cv-ruler-amber-core)]">
              {hoverMarker.tc}
            </div>
            <div className="text-[11.5px] text-[var(--cv-ink)] truncate font-medium">
              {hoverMarker.label}
            </div>
          </div>
        </div>
      )}

      <div
        ref={trackRef}
        data-snap="ruler"
        role="slider"
        aria-label="光学刻度播放进度与重点节点"
        aria-valuemin={0}
        aria-valuemax={Math.round(totalDurationSec)}
        aria-valuenow={Math.round(effectiveTimeSec)}
        aria-valuetext={`${formatClock(effectiveTimeSec)} / ${formatClock(totalDurationSec)}`}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            onSeekTo(effectiveTimeSec + 5, isPlaying);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            onSeekTo(effectiveTimeSec - 5, isPlaying);
          } else if (e.key === 'Home') {
            e.preventDefault();
            onSeekTo(0, isPlaying);
          } else if (e.key === 'End') {
            e.preventDefault();
            onSeekTo(totalDurationSec, false);
          }
        }}
        onPointerEnter={refreshRect}
        onPointerDown={(e) => {
          refreshRect();
          e.currentTarget.setPointerCapture(e.pointerId);
          scrubFromClientX(e.clientX);
          applyHoverFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) {
            scrubFromClientX(e.clientX);
          }
          scheduleHover(e.clientX);
        }}
        onPointerLeave={() => {
          if (hoverRafRef.current) {
            cancelAnimationFrame(hoverRafRef.current);
            hoverRafRef.current = 0;
          }
          pendingClientXRef.current = null;
          setHoverMarker(null);
          setHoverNorm(null);
        }}
        style={
          isBasicFx
            ? { background: 'var(--cv-surface)' }
            : {
                background: `radial-gradient(84px 36px at ${progressPct}% 75%, color-mix(in oklab, var(--cv-ruler-red) 15%, transparent), transparent 72%), var(--cv-surface)`,
              }
        }
        className={`cv-chrome relative flex items-end cursor-pointer overflow-visible border border-[var(--cv-border)] shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_4px_14px_-10px_rgba(15,23,42,0.18)] ${
          compact ? 'h-[34px] px-2.5 rounded-[10px] pb-[5px]' : 'h-[44px] px-3 rounded-[13px] pb-[7px]'
        }`}
      >
        {/* Pure GPU scale3d tick array (zero layout reflow on playback or hover!) */}
        <div className={`relative w-full flex items-end justify-between pointer-events-none ${compact ? 'h-[24px]' : 'h-[30px]'}`}>
          {Array.from({ length: TICK_COUNT }, (_, tIdx) => {
            const norm = tIdx / (TICK_COUNT - 1);
            const distActive = Math.abs(tIdx - activeIdx);
            const isCoreChapter = chapterCoreSet.has(tIdx);
            const isWingChapter = !isCoreChapter && chapterWingSet.has(tIdx);
            const isFrameTick = !isCoreChapter && !isWingChapter && frameTickSet.has(tIdx);
            const isMajorGrad = tIdx % 8 === 0;
            const isWatched = tIdx < activeIdx;
            const isBuffered = hasLocalVideo && norm * 100 <= bufferedPct;

            const hoverDist = hoverIdx !== null && !isBasicFx ? Math.abs(tIdx - hoverIdx) : 99;
            const hoverLift = hoverDist < 3.2 ? Math.cos((hoverDist / 3.2) * (Math.PI / 2)) * 4.2 : 0;

            let heightPx = isMajorGrad ? 11 : 7.5;
            let widthPx = isMajorGrad ? 1.8 : 1.3;
            let bg = isWatched ? 'var(--cv-ink)' : 'var(--cv-ink-muted)';
            let opacity = isWatched ? 0.56 : isBuffered ? 0.34 : 0.2;
            let glow = 'none';

            if (isFrameTick) {
              heightPx = 13.5;
              widthPx = 2;
              bg = 'var(--cv-ruler-frame)';
              opacity = 0.68;
            }

            if (isWingChapter) {
              heightPx = 18;
              widthPx = 2.6;
              bg = 'var(--cv-ruler-amber-wing)';
              opacity = 0.94;
              if (!isBasicFx) glow = '0 0 6px color-mix(in oklab, var(--cv-ruler-amber-wing) 42%, transparent)';
            }
            if (isCoreChapter) {
              heightPx = 23;
              widthPx = 3;
              bg = 'var(--cv-ruler-amber-core)';
              opacity = 1;
              if (!isBasicFx) glow = '0 0 9px color-mix(in oklab, var(--cv-ruler-amber-core) 52%, transparent)';
            }

            if (distActive === 2 && !isCoreChapter && !isWingChapter) {
              heightPx = Math.max(heightPx, 15.5);
              widthPx = 2.2;
              bg = 'var(--cv-ruler-red-soft)';
              opacity = 0.62;
            } else if (distActive === 1) {
              heightPx = Math.max(heightPx, 22);
              widthPx = 2.6;
              bg = isCoreChapter ? 'var(--cv-ruler-amber-core)' : 'var(--cv-ruler-red-soft)';
              opacity = 0.92;
              if (!isBasicFx) {
                glow = isCoreChapter
                  ? '0 0 9px color-mix(in oklab, var(--cv-ruler-amber-core) 55%, transparent)'
                  : '0 0 7px color-mix(in oklab, var(--cv-ruler-red) 40%, transparent)';
              }
            } else if (distActive === 0) {
              heightPx = 30;
              widthPx = 3.4;
              bg = 'var(--cv-ruler-red)';
              opacity = 1;
              if (!isBasicFx) glow = '0 0 12px color-mix(in oklab, var(--cv-ruler-red) 62%, transparent)';
            }

            const baseTickHeight = compact ? 24 : 30;
            const scaleFactor = compact ? 0.8 : 1;
            const finalHeight = Math.min(compact ? 24 : 31, (heightPx + (distActive === 0 ? 0 : hoverLift)) * scaleFactor);
            if (hoverDist < 1.2 && distActive > 1 && !isCoreChapter && !isWingChapter) {
              opacity = Math.min(0.9, opacity + 0.32);
            }

            const sy = Math.max(0.22, finalHeight / baseTickHeight);
            const sx = Math.max(0.5, widthPx / 2.5);

            return (
              <span
                key={tIdx}
                className="rounded-full origin-bottom"
                style={{
                  width: '2.5px',
                  height: `${baseTickHeight}px`,
                  transform: `scale3d(${sx.toFixed(2)}, ${sy.toFixed(3)}, 1)`,
                  backgroundColor: bg,
                  opacity,
                  boxShadow: isBasicFx ? undefined : glow,
                }}
              />
            );
          })}
        </div>

        {/* Clickable Precision Hit Targets Directly Over Each 3-Bar Amber Keypoint Cluster */}
        {chapterMarkers.map((mk, i) => {
          const pct = totalDurationSec > 0 ? Math.max(0, Math.min(100, (mk.timeSec / totalDurationSec) * 100)) : 0;
          return (
            <button
              key={`${mk.tc}-${i}`}
              type="button"
              aria-label={`跳至重点 ${mk.tc} ${mk.label}`}
              onMouseEnter={(e) => {
                e.stopPropagation();
                setHoverNorm(pct / 100);
                setHoverMarker({ pct, tc: mk.tc, label: mk.label, thumb: mk.thumb });
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSeekTo(mk.timeSec, true);
              }}
              style={{ left: `calc(12px + (100% - 24px) * ${pct / 100})` }}
              className="absolute inset-y-0 -translate-x-1/2 w-5 bg-transparent cursor-pointer z-10 focus-visible:outline-2 focus-visible:outline-[var(--cv-ruler-amber-core)] rounded"
            />
          );
        })}
      </div>
    </div>
  );
});
