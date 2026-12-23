import * as React from 'react';
import {
  Check,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, type KeyframeItem, type VideoItem } from '@/lib/api';
import { cn, safeMediaSrc } from '@/lib/utils';

type CapturePhase = 'idle' | 'head_marked' | 'seeking_tail' | 'ready';

const ROLE_OPTIONS = ['黄金开场钩子', '神级转场', '视觉实证', '数据对比', '情绪反转', '金句收口'] as const;

function fmtPrecise(sec: number): string {
  const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

export interface FragmentClipModalProps {
  open: boolean;
  item: VideoItem;
  videoSrc: string;
  initialTimeSec: number;
  durationSec: number;
  keyframes: KeyframeItem[];
  onClose: () => void;
}

export function FragmentClipModal({
  open,
  item,
  videoSrc,
  initialTimeSec,
  durationSec,
  keyframes,
  onClose,
}: FragmentClipModalProps) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const trackRef = React.useRef<HTMLDivElement | null>(null);

  const [mediaDur, setMediaDur] = React.useState<number>(Math.max(2, durationSec || 60));
  const totalDur = Math.max(2, mediaDur || durationSec || 60);

  const [currentTime, setCurrentTime] = React.useState<number>(Math.max(0, initialTimeSec || 0));
  const [isPlaying, setIsPlaying] = React.useState<boolean>(false);
  const [rate, setRate] = React.useState<number>(1);

  const [startSec, setStartSec] = React.useState<number>(() =>
    Math.max(0, Math.min(totalDur - 1.5, Math.round((initialTimeSec || 0) * 10) / 10))
  );
  const [endSec, setEndSec] = React.useState<number>(() =>
    Math.min(totalDur, Math.round(((initialTimeSec || 0) + 10) * 10) / 10)
  );
  const [phase, setPhase] = React.useState<CapturePhase>('idle');
  const [loopPreview, setLoopPreview] = React.useState<boolean>(false);
  const [roleTag, setRoleTag] = React.useState<string>('黄金开场钩子');
  const [titleDraft, setTitleDraft] = React.useState<string>('');
  const [submitting, setSubmitting] = React.useState<boolean>(false);
  const [savedHistory, setSavedHistory] = React.useState<Array<{ code: string; range: string; title: string }>>([]);

  // Dragging refs (window-level listener fallback guarantees smooth drag in WebView2)
  const dragModeRef = React.useRef<null | 'start' | 'end' | 'window' | 'playhead'>(null);
  const dragOriginXRef = React.useRef<number>(0);
  const dragOriginStartRef = React.useRef<number>(0);
  const dragOriginEndRef = React.useRef<number>(0);
  const startRef = React.useRef<number>(startSec);
  const endRef = React.useRef<number>(endSec);
  const totalDurRef = React.useRef<number>(totalDur);
  const loopPreviewRef = React.useRef<boolean>(loopPreview);
  startRef.current = startSec;
  endRef.current = endSec;
  totalDurRef.current = totalDur;
  loopPreviewRef.current = loopPreview;

  const [activeDrag, setActiveDrag] = React.useState<null | 'start' | 'end' | 'window' | 'playhead'>(null);

  // Reset range cleanly when opened
  React.useEffect(() => {
    if (!open) return;
    const d = Math.max(2, durationSec || 60);
    setMediaDur(d);
    const s = Math.max(0, Math.min(d - 1.2, Math.round((initialTimeSec || 0) * 10) / 10));
    const e = Math.min(d, Math.max(s + 1.2, Math.round((s + Math.min(10, d * 0.25)) * 10) / 10));
    setStartSec(s);
    setEndSec(e);
    setCurrentTime(s);
    setIsPlaying(false);
    setPhase('idle');
    setLoopPreview(false);
    setTitleDraft('');
    setSavedHistory([]);
    const t = window.setTimeout(() => {
      const v = videoRef.current;
      if (v) {
        try {
          v.currentTime = s;
        } catch {}
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [open, item.id]);

  // 60fps silky playhead tracking + frame-accurate loop preview while playing
  React.useEffect(() => {
    if (!open || !isPlaying) return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v && !v.paused) {
        let now = v.currentTime;
        if (loopPreviewRef.current && (now >= endRef.current - 0.04 || now < startRef.current - 0.35)) {
          v.currentTime = startRef.current;
          now = startRef.current;
        }
        setCurrentTime(now);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, isPlaying]);

  const seekAndShow = React.useCallback((sec: number, autoPlay?: boolean) => {
    const clamped = Math.max(0, Math.min(totalDurRef.current, sec));
    setCurrentTime(clamped);
    const v = videoRef.current;
    if (v) {
      try {
        v.currentTime = clamped;
        if (autoPlay === true) {
          v.playbackRate = rate;
          void v.play().catch(() => {});
        } else if (autoPlay === false && !v.paused) {
          v.pause();
        }
      } catch {}
    }
  }, [rate]);

  const togglePlay = React.useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (loopPreviewRef.current && (v.currentTime < startRef.current || v.currentTime >= endRef.current - 0.1)) {
        v.currentTime = startRef.current;
      }
      v.playbackRate = rate;
      void v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, [rate]);

  // Signature 3-Step Single-Button Capture ("点一下定开头帧 -> 再点续播 -> 再点定尾帧并循环试看")
  const handleStepCaptureClick = React.useCallback(() => {
    const v = videoRef.current;
    const now = Math.max(0, Math.min(totalDurRef.current, Math.round((v?.currentTime ?? currentTime) * 10) / 10));

    if (phase === 'idle' || phase === 'ready') {
      setLoopPreview(false);
      setStartSec(now);
      if (endRef.current <= now + 1.0) {
        setEndSec(Math.min(totalDurRef.current, Math.round((now + Math.min(8, totalDurRef.current * 0.25)) * 10) / 10));
      }
      if (v && !v.paused) v.pause();
      setPhase('head_marked');
      toast.info(`已定开头帧 ${fmtPrecise(now)} — 可直接拖蓝把手微调，或再点一下继续播放找尾帧`);
      return;
    }

    if (phase === 'head_marked') {
      setLoopPreview(false);
      setPhase('seeking_tail');
      seekAndShow(startRef.current, true);
      return;
    }

    if (phase === 'seeking_tail') {
      const finalEnd =
        now > startRef.current + 0.6
          ? now
          : Math.min(totalDurRef.current, Math.round((startRef.current + 3) * 10) / 10);
      setEndSec(finalEnd);
      setPhase('ready');
      setLoopPreview(true);
      seekAndShow(startRef.current, true);
      toast.success(
        `已锁定片段 ${fmtPrecise(startRef.current)} – ${fmtPrecise(finalEnd)}（${(finalEnd - startRef.current).toFixed(1)}s），已开启循环试看`
      );
    }
  }, [phase, currentTime, seekAndShow]);

  // Keyboard shortcuts inside Focus Clip Studio: Space=play/pause, C=3-step capture, Arrow=±0.5s, Esc=close
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        handleStepCaptureClick();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekAndShow((videoRef.current?.currentTime ?? currentTime) - 0.5, false);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekAndShow((videoRef.current?.currentTime ?? currentTime) + 0.5, false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose, togglePlay, handleStepCaptureClick, seekAndShow, currentTime]);

  const secFromClientX = React.useCallback((clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * totalDurRef.current * 10) / 10;
  }, []);

  const updateDragFromClientX = React.useCallback(
    (clientX: number) => {
      const mode = dragModeRef.current;
      if (!mode) return;
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;

      if (mode === 'start') {
        const nextS = Math.max(0, Math.min(endRef.current - 0.6, secFromClientX(clientX)));
        setStartSec(nextS);
        seekAndShow(nextS, false);
      } else if (mode === 'end') {
        const nextE = Math.min(totalDurRef.current, Math.max(startRef.current + 0.6, secFromClientX(clientX)));
        setEndSec(nextE);
        seekAndShow(nextE, false);
      } else if (mode === 'window') {
        const span = dragOriginEndRef.current - dragOriginStartRef.current;
        const dxSec = ((clientX - dragOriginXRef.current) / rect.width) * totalDurRef.current;
        const nextS = Math.max(
          0,
          Math.min(totalDurRef.current - span, Math.round((dragOriginStartRef.current + dxSec) * 10) / 10)
        );
        const nextE = Math.min(totalDurRef.current, Math.round((nextS + span) * 10) / 10);
        setStartSec(nextS);
        setEndSec(nextE);
        seekAndShow(nextS, false);
      } else if (mode === 'playhead') {
        seekAndShow(secFromClientX(clientX), false);
      }
    },
    [secFromClientX, seekAndShow]
  );

  // Window-level pointermove/pointerup guarantees buttery handle scrubbing even if pointer leaves track
  React.useEffect(() => {
    if (!activeDrag) return;
    const onMove = (e: PointerEvent) => {
      updateDragFromClientX(e.clientX);
    };
    const onUp = () => {
      dragModeRef.current = null;
      setActiveDrag(null);
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    return () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
    };
  }, [activeDrag, updateDragFromClientX]);

  const beginDrag = (mode: 'start' | 'end' | 'window' | 'playhead', e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
    dragModeRef.current = mode;
    setActiveDrag(mode);
    dragOriginXRef.current = e.clientX;
    dragOriginStartRef.current = startRef.current;
    dragOriginEndRef.current = endRef.current;
    setLoopPreview(false);
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
    if (mode === 'playhead') {
      seekAndShow(secFromClientX(e.clientX), false);
    }
  };

  const handleCommitManualSlice = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const s = Math.max(0, startSec);
      const e = Math.max(s + 0.6, endSec);
      const finalTitle = titleDraft.trim() || `${roleTag} · ${item.title.slice(0, 16)}`;
      const res = await api.unpackClipProFragment({
        video_id: item.id,
        start_sec: s,
        end_sec: e,
        role_tag: roleTag,
        title: finalTitle,
      });
      const code = res.fragment?.code || '#S';
      setSavedHistory((prev) => [{ code, range: `${fmtPrecise(s)}–${fmtPrecise(e)}`, title: finalTitle }, ...prev]);
      setTitleDraft('');
      setPhase('idle');
      setLoopPreview(false);
      toast.success(`已手动拆封 ${code}（${(e - s).toFixed(1)}s）送入 ClipPro 片段选择仓！可继续拆下一段`);
    } catch (err: any) {
      toast.error(err?.message || '拆封片段失败');
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  const startPct = Math.max(0, Math.min(100, (startSec / totalDur) * 100));
  const endPct = Math.max(startPct, Math.min(100, (endSec / totalDur) * 100));
  const playPct = Math.max(0, Math.min(100, (currentTime / totalDur) * 100));
  const clipLen = Math.max(0.5, endSec - startSec);
  const stripThumbs = keyframes.slice(0, 10).map((k) => safeMediaSrc(k.src)).filter(Boolean);
  const ambientThumb = stripThumbs[0] || safeMediaSrc(item.cover_url);
  const badgesClose = endPct - startPct < 14;

  // Smart edge-clamped positioning so "头 00:00.0" and "尾 00:39.5" NEVER get clipped or collide!
  const startLabelCls =
    startPct < 9
      ? 'left-0 translate-x-0'
      : startPct > 91
        ? 'right-0 left-auto translate-x-0'
        : badgesClose
          ? 'right-0 left-auto translate-x-0'
          : 'left-1/2 -translate-x-1/2';

  const endLabelCls =
    endPct > 91
      ? 'right-0 left-auto translate-x-0'
      : endPct < 9
        ? 'left-0 translate-x-0'
        : badgesClose
          ? 'left-0 translate-x-0'
          : 'left-1/2 -translate-x-1/2';

  // Rendered INSIDE ReadingDrawer's <Dialog.Content> (never portaled outside Radix modal focus/pointer scope!)
  return (
    <div
      className="absolute inset-0 z-[90] bg-[var(--cv-surface-elevated)] flex flex-col overflow-hidden rounded-[20px]"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Clean Minimal Studio Header */}
      <header className="px-5 py-3 border-b border-[var(--cv-border)] flex items-center justify-between gap-3 shrink-0 bg-[var(--cv-surface)]/92 backdrop-blur-xl">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-[10px] bg-gradient-to-br from-violet-500 to-sky-500 text-white flex items-center justify-center shadow-sm shrink-0">
            <Scissors className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <strong className="text-[14.5px] text-[var(--cv-ink)]">手动片段截取室</strong>
              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-violet-500/12 text-violet-600 dark:text-violet-300 border border-violet-500/25">
                手切直入 ClipPro 选择仓
              </span>
            </div>
            <div className="text-[11.5px] text-[var(--cv-ink-muted)] truncate">
              {item.title} · 拖动蓝/橙把手微调头尾帧，或按「C」三步单键（定头 → 续播 → 定尾）
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {savedHistory.length > 0 && (
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/12 border border-emerald-500/30 text-emerald-600 dark:text-emerald-300 text-[11.5px] font-semibold">
              本次已切 {savedHistory.length} 段
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:bg-[var(--cv-hover)] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" /> 完成返回
          </button>
        </div>
      </header>

      {/* LARGE CINEMA VIDEO VIEWPORT with Ambient Glow Backdrop for Portrait Videos */}
      <div className="relative flex-1 min-h-0 bg-[#070B16] flex items-center justify-center overflow-hidden">
        {ambientThumb && (
          <img
            src={ambientThumb}
            alt=""
            aria-hidden
            className="absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-24 saturate-150 pointer-events-none select-none"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/45 pointer-events-none" />

        <video
          ref={videoRef}
          src={videoSrc}
          playsInline
          onClick={togglePlay}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 1) {
              setMediaDur(d);
              setEndSec((prev) => Math.min(d, Math.max(startRef.current + 0.8, prev)));
            }
          }}
          onTimeUpdate={(e) => {
            if (!isPlaying) setCurrentTime(e.currentTarget.currentTime);
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          className="relative z-10 max-w-full max-h-full object-contain cursor-pointer drop-shadow-[0_12px_36px_rgba(0,0,0,0.65)]"
        />

        {/* Top-Left Live Capture Status HUD */}
        <div className="absolute z-20 top-3.5 left-4 flex items-center gap-2 pointer-events-none">
          <span className="px-3 py-1 rounded-full bg-black/68 backdrop-blur-md border border-white/15 text-white font-mono-num text-[12px] font-bold">
            {fmtPrecise(currentTime)} <span className="opacity-50">/ {fmtPrecise(totalDur)}</span>
          </span>
          {activeDrag === 'start' && (
            <span className="px-3 py-1 rounded-full bg-sky-500/95 text-white text-[11.5px] font-bold shadow-lg">
              正在微调开头帧 · {fmtPrecise(startSec)}
            </span>
          )}
          {activeDrag === 'end' && (
            <span className="px-3 py-1 rounded-full bg-amber-500/95 text-slate-950 text-[11.5px] font-bold shadow-lg">
              正在微调结尾帧 · {fmtPrecise(endSec)}
            </span>
          )}
          {phase === 'head_marked' && !activeDrag && (
            <span className="px-3 py-1 rounded-full bg-violet-600/90 text-white text-[11.5px] font-semibold">
              ✓ 开头帧已定 {fmtPrecise(startSec)} · 点主按钮继续播放找尾帧
            </span>
          )}
          {phase === 'seeking_tail' && !activeDrag && (
            <span className="px-3 py-1 rounded-full bg-rose-500/90 text-white text-[11.5px] font-semibold">
              ● 播放中 · 看到结尾瞬间再点一次定尾帧
            </span>
          )}
        </div>

        {/* Top-Right Speed Pills */}
        <div className="absolute z-20 top-3.5 right-4 flex items-center gap-1 p-1 rounded-full bg-black/62 backdrop-blur-md border border-white/15">
          {[0.5, 1, 1.25, 1.5].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setRate(r);
                if (videoRef.current) videoRef.current.playbackRate = r;
              }}
              className={cn(
                'px-2 py-0.5 rounded-full text-[11px] font-mono-num font-bold cursor-pointer transition-colors',
                rate === r ? 'bg-white text-slate-950' : 'text-white/75 hover:text-white'
              )}
            >
              {r}x
            </button>
          ))}
        </div>

        {!isPlaying && !activeDrag && (
          <button
            type="button"
            onClick={togglePlay}
            aria-label="播放"
            className="absolute z-20 w-14 h-14 rounded-full bg-white/92 hover:bg-white text-slate-950 flex items-center justify-center shadow-2xl transition-transform hover:scale-105 cursor-pointer"
          >
            <Play className="w-6 h-6 fill-current ml-0.5" />
          </button>
        )}
      </div>

      {/* TACTILE CINEMA FILMSTRIP RANGE TIMELINE + 3-STEP CAPTURE CONTROLS */}
      <div className="px-5 py-4 border-t border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-3.5 shrink-0 select-none">
        {/* Primary Playback & 3-Step Single-Button Capture Row */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="h-9 px-3.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-border-strong)] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
              <span>{isPlaying ? '暂停' : '播放'}</span>
            </button>

            <button
              type="button"
              onClick={handleStepCaptureClick}
              className={cn(
                'h-9 px-4 rounded-[10px] text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm transition-all',
                phase === 'seeking_tail'
                  ? 'bg-gradient-to-r from-rose-500 to-amber-500 text-white'
                  : phase === 'head_marked'
                    ? 'bg-gradient-to-r from-sky-500 to-indigo-500 text-white'
                    : 'bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white'
              )}
            >
              {phase === 'head_marked' ? <Play className="w-4 h-4 fill-current" /> : <Scissors className="w-4 h-4" />}
              <span>
                {phase === 'idle' || phase === 'ready'
                  ? `① 点此定开头帧 (${fmtPrecise(currentTime)})`
                  : phase === 'head_marked'
                    ? '② 再点继续播放找尾帧'
                    : `③ 点此定结尾帧 (${fmtPrecise(currentTime)})`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !loopPreview;
                setLoopPreview(next);
                if (next) seekAndShow(startSec, true);
                else if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
              }}
              className={cn(
                'h-9 px-3 rounded-[10px] border text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors',
                loopPreview
                  ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-300'
                  : 'border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-sky-500'
              )}
            >
              <RotateCcw className="w-3.5 h-3.5" /> {loopPreview ? '循环感受中' : '循环试看这段'}
            </button>
          </div>

          {/* Precision Nudge Readouts */}
          <div className="flex items-center gap-2 text-[11.5px] font-mono-num">
            <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[9px] bg-sky-500/10 border border-sky-500/30 text-sky-700 dark:text-sky-300">
              <span className="font-sans font-bold text-[10.5px]">头</span>
              <button
                type="button"
                onClick={() => {
                  const n = Math.max(0, Math.round((startSec - 0.2) * 10) / 10);
                  setStartSec(n);
                  seekAndShow(n, false);
                }}
                className="px-1 hover:bg-sky-500/20 rounded cursor-pointer"
              >
                -
              </button>
              <span className="font-bold">{fmtPrecise(startSec)}</span>
              <button
                type="button"
                onClick={() => {
                  const n = Math.min(endSec - 0.6, Math.round((startSec + 0.2) * 10) / 10);
                  setStartSec(n);
                  seekAndShow(n, false);
                }}
                className="px-1 hover:bg-sky-500/20 rounded cursor-pointer"
              >
                +
              </button>
            </div>
            <span className="text-[var(--cv-ink-muted)]">→</span>
            <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[9px] bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300">
              <span className="font-sans font-bold text-[10.5px]">尾</span>
              <button
                type="button"
                onClick={() => {
                  const n = Math.max(startSec + 0.6, Math.round((endSec - 0.2) * 10) / 10);
                  setEndSec(n);
                  seekAndShow(n, false);
                }}
                className="px-1 hover:bg-amber-500/20 rounded cursor-pointer"
              >
                -
              </button>
              <span className="font-bold">{fmtPrecise(endSec)}</span>
              <button
                type="button"
                onClick={() => {
                  const n = Math.min(totalDur, Math.round((endSec + 0.2) * 10) / 10);
                  setEndSec(n);
                  seekAndShow(n, false);
                }}
                className="px-1 hover:bg-amber-500/20 rounded cursor-pointer"
              >
                +
              </button>
            </div>
            <span className="px-2 py-1 rounded-[8px] bg-[var(--cv-inset)] border border-[var(--cv-border)] font-bold text-[var(--cv-ink)]">
              {clipLen.toFixed(1)}s
            </span>
          </div>
        </div>

        {/* Interactive Draggable Filmstrip Track with Safe Horizontal Margins (ZERO Clipping!) */}
        <div className="pt-6 pb-1 px-3">
          <div
            ref={trackRef}
            onPointerDown={(e) => beginDrag('playhead', e)}
            className="relative h-[62px] rounded-[12px] bg-[#0B1020] border border-[var(--cv-border-strong)] cursor-pointer overflow-visible touch-none"
          >
            {/* Filmstrip Visual Backdrop */}
            <div className="absolute inset-0 rounded-[11px] overflow-hidden flex pointer-events-none">
              {stripThumbs.length > 0 ? (
                stripThumbs.map((src, i) => (
                  <img key={i} src={src} alt="" draggable={false} className="flex-1 min-w-0 h-full object-cover opacity-75" />
                ))
              ) : (
                <div className="w-full h-full bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900" />
              )}
            </div>

            {/* Dimmed Unselected Left & Right Regions */}
            <div
              className="absolute top-0 bottom-0 left-0 rounded-l-[11px] bg-black/62 pointer-events-none"
              style={{ width: `${startPct}%` }}
            />
            <div
              className="absolute top-0 bottom-0 right-0 rounded-r-[11px] bg-black/62 pointer-events-none"
              style={{ width: `${Math.max(0, 100 - endPct)}%` }}
            />

            {/* Draggable Highlighted Clip Window */}
            <div
              onPointerDown={(e) => beginDrag('window', e)}
              title="按住中间选区可左右整体平移片段"
              className="absolute top-0 bottom-0 border-y-[3px] border-violet-400 bg-violet-500/14 cursor-grab active:cursor-grabbing z-10"
              style={{ left: `${startPct}%`, width: `${Math.max(1.5, endPct - startPct)}%` }}
            />

            {/* Left Draggable Opening-Frame Handle */}
            <div
              onPointerDown={(e) => beginDrag('start', e)}
              title="左右拖动精确微调开头帧（实时联动上方画面）"
              style={{ left: `${startPct}%` }}
              className="absolute -top-1 -bottom-1 -translate-x-1/2 w-[18px] rounded-[7px] bg-sky-500 hover:bg-sky-400 border-2 border-white shadow-lg flex items-center justify-center cursor-ew-resize z-20"
            >
              <span className="w-0.5 h-5 rounded-full bg-white/95" />
              <span
                className={cn(
                  'absolute -top-6.5 px-1.5 py-0.5 rounded-[5px] bg-sky-600 text-white font-mono-num text-[10px] font-bold whitespace-nowrap shadow pointer-events-none',
                  startLabelCls
                )}
              >
                头 {fmtPrecise(startSec)}
              </span>
            </div>

            {/* Right Draggable Closing-Frame Handle */}
            <div
              onPointerDown={(e) => beginDrag('end', e)}
              title="左右拖动精确微调结尾帧（实时联动上方画面）"
              style={{ left: `${endPct}%` }}
              className="absolute -top-1 -bottom-1 -translate-x-1/2 w-[18px] rounded-[7px] bg-amber-500 hover:bg-amber-400 border-2 border-white shadow-lg flex items-center justify-center cursor-ew-resize z-20"
            >
              <span className="w-0.5 h-5 rounded-full bg-slate-950/85" />
              <span
                className={cn(
                  'absolute -top-6.5 px-1.5 py-0.5 rounded-[5px] bg-amber-500 text-slate-950 font-mono-num text-[10px] font-bold whitespace-nowrap shadow pointer-events-none',
                  endLabelCls
                )}
              >
                尾 {fmtPrecise(endSec)}
              </span>
            </div>

            {/* Live White Playhead Needle (draggable top dot + crisp vertical line) */}
            <div
              onPointerDown={(e) => beginDrag('playhead', e)}
              title="拖动定位当前播放画面"
              className="absolute -top-2 -bottom-1.5 -translate-x-1/2 w-3 flex flex-col items-center cursor-ew-resize z-30"
              style={{ left: `${playPct}%` }}
            >
              <span className="w-2.5 h-2.5 rounded-full bg-white border border-slate-900/50 shadow-md shrink-0" />
              <span className="w-[2px] flex-1 bg-white/95 shadow-[0_0_8px_rgba(255,255,255,0.95)]" />
            </div>
          </div>
        </div>

        {/* Bottom Commit Bar: Role Pills + Name + Save to ClipPro Warehouse */}
        <div className="flex items-center justify-between gap-2.5 flex-wrap pt-0.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            {ROLE_OPTIONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoleTag(r)}
                className={cn(
                  'h-7.5 px-2.5 rounded-full text-[11.5px] font-semibold border cursor-pointer transition-all',
                  roleTag === r
                    ? 'bg-[var(--cv-ink)] text-[var(--cv-surface)] border-transparent'
                    : 'bg-[var(--cv-inset)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-border-strong)]'
                )}
              >
                {r}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-1 min-w-[260px] justify-end">
            <input
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              placeholder="给这段片段起个好记的名字（可选）…"
              className="flex-1 max-w-[260px] h-9 px-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12px] outline-none focus:border-violet-500"
            />
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleCommitManualSlice()}
              className="h-9 px-4 rounded-[10px] bg-violet-600 hover:bg-violet-500 text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm shrink-0 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              <span>{submitting ? '正在拆封…' : '确认拆封入 Pro 片段仓'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
