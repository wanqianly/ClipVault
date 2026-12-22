import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  DownloadCloud,
  Film,
  Grid2x2,
  Heart,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Smartphone,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { KeyframeItem, VideoItem } from '@/lib/api';
import {
  cn,
  copyToClipboard,
  formatCompactNum,
  formatContentType,
  parseTimecodeToSeconds,
  safeMediaSrc,
  STATUS_LABELS,
} from '@/lib/utils';
import {
  formatClock,
  isImageNoteItem,
  savePlaybackSec,
  type ParsedChapter,
  type TranscriptLine,
} from '@/lib/reading-helpers';
import { Button } from './ui/button';
import { CinemaTimelineRuler } from './CinemaTimelineRuler';
import { ImageNoteGallery } from './ImageNoteGallery';

export interface TimelineMarker {
  timeSec: number;
  tc: string;
  label: string;
  thumb?: string;
  kind: 'chapter' | 'frame';
}

interface ReadingVideoStageProps {
  item: VideoItem;
  distillMode: boolean;
  stackFront: 'video' | 'companion';
  onSetStackFront: (front: 'video' | 'companion') => void;
  isBasicFx: boolean;
  fxMode: 'basic' | 'smooth' | 'particle';
  isBenchmark: boolean;
  isNoteOrArticle: boolean;
  localVideoSrc: string;
  coverUrl: string;
  sheetUrl: string;
  ambientBackdropSrc: string;
  keyframes: KeyframeItem[];
  currentSlide: KeyframeItem | null;
  slideIdx: number;
  onSetSlideIdx: React.Dispatch<React.SetStateAction<number>>;
  activeFrameIdx: number;
  showSheetMode: boolean;
  onToggleSheetMode: () => void;
  cachingVideo: boolean;
  onCacheVideoNow: () => void;
  isPlaying: boolean;
  effectiveTimeSec: number;
  totalDurationSec: number;
  progressPct: number;
  bufferedPct: number;
  playbackRate: number;
  rates: readonly number[];
  muted: boolean;
  volume: number;
  hudBadge: string | null;
  currentChapter: ParsedChapter | null;
  currentLyric: TranscriptLine | null;
  timelineMarkers: TimelineMarker[];
  parsedChapters: ParsedChapter[];
  videoRef: React.RefObject<HTMLVideoElement | null>;
  frameRefs: React.MutableRefObject<Record<number, HTMLButtonElement | null>>;
  lastUiTimeUpdateAtRef: React.MutableRefObject<number>;
  lastSavedPlaybackAtRef: React.MutableRefObject<number>;
  onSetMediaDuration: (sec: number) => void;
  onSetBufferedPct: (pct: number) => void;
  onSetCurrentTime: (sec: number) => void;
  onSetIsPlaying: (playing: boolean) => void;
  onTryResumePlayback: (v: HTMLVideoElement) => void;
  onTogglePlay: () => void;
  onSeekToSeconds: (sec: number, autoPlay?: boolean) => void;
  onStepMarker: (dir: -1 | 1) => void;
  onToggleMute: () => void;
  onApplyVolume: (vol: number) => void;
  onApplyRate: (rate: number) => void;
  onSetLightboxFrame: (frame: KeyframeItem | null) => void;
  onSetCoverFrame: (frame: KeyframeItem) => void;
  onPatch: (id: number, patch: Record<string, unknown>) => void;
  isPortraitVideo?: boolean;
  portraitAdaptEnabled?: boolean;
  portraitAdapted?: boolean;
  onTogglePortraitAdapt?: () => void;
  onMediaAspectDetected?: (w: number, h: number) => void;
  capturingFrame?: boolean;
  reextractingFrames?: boolean;
  onCaptureKeyframe?: () => void;
  onReextractKeyframes?: () => void;
  onRemoveKeyframe?: (frame: KeyframeItem) => void;
  onOpenMusicTab?: () => void;
}

export function ReadingVideoStage({
  item,
  distillMode,
  stackFront,
  onSetStackFront,
  isBasicFx,
  fxMode,
  isBenchmark,
  isNoteOrArticle,
  localVideoSrc,
  coverUrl,
  sheetUrl,
  ambientBackdropSrc,
  keyframes,
  currentSlide,
  slideIdx,
  onSetSlideIdx,
  activeFrameIdx,
  showSheetMode,
  onToggleSheetMode,
  cachingVideo,
  onCacheVideoNow,
  isPlaying,
  effectiveTimeSec,
  totalDurationSec,
  progressPct,
  bufferedPct,
  playbackRate,
  rates,
  muted,
  volume,
  hudBadge,
  currentChapter,
  currentLyric,
  timelineMarkers,
  parsedChapters,
  videoRef,
  frameRefs,
  lastUiTimeUpdateAtRef,
  lastSavedPlaybackAtRef,
  onSetMediaDuration,
  onSetBufferedPct,
  onSetCurrentTime,
  onSetIsPlaying,
  onTryResumePlayback,
  onTogglePlay,
  onSeekToSeconds,
  onStepMarker,
  onToggleMute,
  onApplyVolume,
  onApplyRate,
  onSetLightboxFrame,
  onSetCoverFrame,
  onPatch,
  isPortraitVideo = false,
  portraitAdaptEnabled = false,
  portraitAdapted = false,
  onTogglePortraitAdapt,
  onMediaAspectDetected,
  capturingFrame = false,
  reextractingFrames = false,
  onCaptureKeyframe,
  onReextractKeyframes,
  onRemoveKeyframe,
  onOpenMusicTab,
}: ReadingVideoStageProps) {
  const isPortraitStudio = portraitAdapted && !distillMode && !isImageNoteItem(item);
  const hasFilmstripPanel = keyframes.length > 0 || Boolean(sheetUrl) || Boolean(localVideoSrc);

  const handleCopyAgentCapturePrompt = React.useCallback(async () => {
    const ts = formatClock(effectiveTimeSec);
    const prompt = `请帮我为 ClipVault 视频 id=${item.id}《${item.title}》在时间点 ${ts} 附近定点抽取关键帧，并附上简洁准确的画面说明（调用 POST /api/items/${item.id}/keyframes/capture 或重新分析该片段）。`;
    const ok = await copyToClipboard(prompt);
    if (ok) toast.success(`已复制定点抽帧指令（${ts}），发给 Agent 即可`);
  }, [effectiveTimeSec, item.id, item.title]);

  const handleCyclePlaybackRate = React.useCallback(() => {
    if (!rates.length) return;
    const idx = rates.indexOf(playbackRate);
    const nextRate = rates[(idx + 1) % rates.length];
    onApplyRate(nextRate);
  }, [rates, playbackRate, onApplyRate]);

  return (
    <motion.section
      data-tour="cinema-stage"
      data-snap="left-pane"
      data-stack-card="video"
      animate={
        distillMode
          ? stackFront === 'video'
            ? { y: 54, scale: 1, opacity: 1 }
            : { y: 0, scale: 0.966, opacity: 0.96 }
          : { y: 0, scale: 1, opacity: 1 }
      }
      transition={
        isBasicFx
          ? { duration: 0.1 }
          : { type: 'spring', stiffness: 370, damping: 30, mass: 0.84 }
      }
      style={
        distillMode
          ? {
              zIndex: stackFront === 'video' ? 20 : 10,
              height: 'calc(100% - 70px)',
              transformOrigin: 'top center',
            }
          : undefined
      }
      className={cn(
        'flex flex-col min-h-0 overflow-hidden',
        distillMode
          ? cn(
              'absolute inset-x-3 top-3 rounded-[16px] border bg-[var(--cv-surface-elevated)]',
              stackFront === 'video'
                ? 'border-[var(--cv-border-strong)] shadow-[0_22px_50px_-14px_rgba(0,0,0,0.34)]'
                : 'border-[var(--cv-border)] shadow-md hover:border-[var(--cv-accent)]/60'
            )
          : isPortraitStudio
            ? 'p-3 pb-2.5 gap-2 border-b lg:border-b-0 lg:border-r border-[var(--cv-border)] bg-[var(--cv-inset)]/65 overflow-y-auto lg:overflow-hidden cv-scroller'
            : 'p-4 pb-3 gap-3 border-b lg:border-b-0 lg:border-r border-[var(--cv-border)] bg-[var(--cv-inset)]/65 overflow-y-auto lg:overflow-hidden cv-scroller'
      )}
    >
      {/* Precision 52px Stack Handle Bar on Top of Video Panel (Visible in Distill Mode) */}
      {distillMode && (
        <div
          role="button"
          tabIndex={0}
          data-stack-peek="video"
          onClick={() => onSetStackFront('video')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSetStackFront('video');
            }
          }}
          className={cn(
            'h-[52px] px-3 border-b border-[var(--cv-border)] flex items-center justify-between gap-2 shrink-0 select-none transition-colors cursor-pointer',
            stackFront === 'video'
              ? 'bg-[var(--cv-topbar)]'
              : 'bg-gradient-to-r from-[var(--cv-accent-soft)]/70 via-[var(--cv-surface-elevated)] to-[var(--cv-surface-elevated)] hover:from-[var(--cv-accent-soft)]'
          )}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {ambientBackdropSrc && (
              <img
                src={ambientBackdropSrc}
                alt=""
                className="w-8 h-6 rounded-[5px] object-cover border border-[var(--cv-border)] shrink-0"
              />
            )}
            <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--cv-ink)] shrink-0">
              <Film className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
              <span>视频面板</span>
            </span>
            {localVideoSrc && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTogglePlay();
                }}
                title={isPlaying ? '暂停播放' : '继续播放'}
                className="h-6 px-2 rounded-full bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                {isPlaying ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5 fill-current" />}
                <span className="font-mono-num">{formatClock(effectiveTimeSec)}</span>
              </button>
            )}
            {stackFront !== 'video' && (
              <div className="hidden sm:block flex-1 h-1.5 rounded-full bg-[var(--cv-inset)] overflow-hidden max-w-[110px]">
                <div
                  className="h-full rounded-full bg-[var(--cv-accent)]"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            )}
          </div>
          <span
            className={cn(
              'px-2 py-0.5 rounded-full text-[10.5px] font-semibold shrink-0',
              stackFront === 'video'
                ? 'bg-[var(--cv-inset)] text-[var(--cv-ink-muted)]'
                : 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] shadow-xs'
            )}
          >
            {stackFront === 'video' ? '当前顶层' : '点击上浮 ⇅'}
          </span>
        </div>
      )}

      <div
        className={cn(
          distillMode
            ? 'flex-1 min-h-0 flex flex-col gap-2.5 p-3 overflow-y-auto cv-scroller bg-[var(--cv-inset)]/45'
            : 'contents'
        )}
      >
        {/* TOP-LEFT HERO VIDEO / KEYFRAME SLIDESHOW STAGE (+ RIGHT VERTICAL FILMSTRIP IN PORTRAIT STUDIO) */}
        <div className={isPortraitStudio ? 'flex-1 min-h-0 flex items-stretch gap-2' : 'contents'}>
        <div
          data-snap="video-stage"
          className={cn(
            'relative flex-1 rounded-[16px] overflow-hidden border border-[var(--cv-border-strong)] bg-[#080B13] flex items-center justify-center shadow-lg group',
            !isBasicFx && !distillMode && 'cv-unfold-left',
            distillMode
              ? 'min-h-[210px]'
              : isPortraitStudio
                ? 'min-w-0 h-full min-h-[380px]'
                : 'min-h-[260px] lg:min-h-[340px]'
          )}
        >
          {ambientBackdropSrc && !isBasicFx && (
            <>
              <img
                src={ambientBackdropSrc}
                alt=""
                aria-hidden="true"
                className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover scale-125 blur-2xl opacity-30 saturate-150"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(ellipse 68% 82% at 50% 50%, rgb(8 11 19 / 0.25) 0%, rgb(6 9 16 / 0.78) 100%)',
                }}
              />
            </>
          )}

          <AnimatePresence>
            {hudBadge && (
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94 }}
                transition={{ duration: 0.14 }}
                className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-black/72 text-white text-[12px] font-semibold border border-white/15 backdrop-blur-md shadow-lg"
              >
                {hudBadge}
              </motion.div>
            )}
          </AnimatePresence>

          {localVideoSrc ? (
            <>
              <video
                ref={videoRef}
                src={localVideoSrc}
                poster={coverUrl || (keyframes[0] ? safeMediaSrc(keyframes[0].src) : undefined)}
                playsInline
                preload="metadata"
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (v.videoWidth > 0 && v.videoHeight > 0) {
                    onMediaAspectDetected?.(v.videoWidth, v.videoHeight);
                  }
                  if (Number.isFinite(v.duration) && v.duration > 0) onSetMediaDuration(v.duration);
                  v.playbackRate = playbackRate;
                  v.volume = volume;
                  v.muted = muted;
                  onTryResumePlayback(v);
                }}
                onProgress={(e) => {
                  const v = e.currentTarget;
                  if (v.buffered.length > 0 && v.duration > 0) {
                    const end = v.buffered.end(v.buffered.length - 1);
                    onSetBufferedPct(Math.min(100, (end / v.duration) * 100));
                  }
                }}
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  const now = performance.now();
                  const nearEnd = v.duration > 0 && v.currentTime >= v.duration - 0.35;
                  if (nearEnd || now - lastUiTimeUpdateAtRef.current >= 220) {
                    lastUiTimeUpdateAtRef.current = now;
                    onSetCurrentTime(v.currentTime);
                  }
                  if (item && !item.is_demo && now - lastSavedPlaybackAtRef.current > 2000) {
                    lastSavedPlaybackAtRef.current = now;
                    savePlaybackSec(item.video_key || `id:${item.id}`, v.currentTime, v.duration);
                  }
                }}
                onPlay={() => onSetIsPlaying(true)}
                onPause={(e) => {
                  onSetIsPlaying(false);
                  if (item && !item.is_demo) {
                    savePlaybackSec(item.video_key || `id:${item.id}`, e.currentTarget.currentTime, e.currentTarget.duration);
                  }
                }}
                onEnded={(e) => {
                  onSetIsPlaying(false);
                  if (item && !item.is_demo) {
                    savePlaybackSec(item.video_key || `id:${item.id}`, e.currentTarget.duration, e.currentTarget.duration);
                  }
                }}
                onClick={onTogglePlay}
                className="relative z-10 w-full h-full object-contain cursor-pointer drop-shadow-[0_14px_34px_rgba(0,0,0,0.6)]"
              />
              <div className="absolute top-3 inset-x-3 z-30 flex items-center justify-between gap-2 pointer-events-none">
                <div className="flex items-center gap-1.5 pointer-events-auto">
                  {!isPortraitStudio && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-black/58 text-white/90 border border-white/15 backdrop-blur-md whitespace-nowrap shrink-0">
                      <Film className="w-3 h-3 text-emerald-300" />
                      <span>本地视觉无损缓存 · 秒播秒跳</span>
                    </span>
                  )}
                  {isPortraitVideo && !distillMode && onTogglePortraitAdapt && (
                    <button
                      type="button"
                      data-portrait-adapt-toggle="true"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePortraitAdapt();
                      }}
                      title="切换双栏竖屏视频自适应宽度（默认关闭，状态持久记忆）"
                      className={cn(
                        'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-semibold border backdrop-blur-md cursor-pointer transition-colors whitespace-nowrap shrink-0',
                        portraitAdaptEnabled
                          ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] border-white/30'
                          : 'bg-black/58 text-white/88 border-white/20 hover:bg-black/78'
                      )}
                    >
                      <Smartphone className="w-3 h-3 shrink-0" />
                      <span>{portraitAdaptEnabled ? '竖屏适配：开' : '竖屏适配：关'}</span>
                    </button>
                  )}
                </div>
                {!isPortraitStudio && currentChapter && (
                  <span className="max-w-[46%] truncate px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--cv-accent)]/90 text-white shadow-sm backdrop-blur-md">
                    {currentChapter.tc ? `${currentChapter.tc} · ` : ''}
                    {currentChapter.text}
                  </span>
                )}
              </div>
              {!isPlaying && (
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label="播放视频"
                  className="absolute inset-0 z-20 flex items-center justify-center bg-black/15 hover:bg-black/25 transition-colors cursor-pointer"
                >
                  <span className="w-15 h-15 rounded-full bg-white/92 text-[#0B1020] flex items-center justify-center shadow-2xl transition-transform group-hover:scale-105">
                    <Play className="w-6 h-6 fill-current ml-0.5" />
                  </span>
                </button>
              )}
            </>
          ) : isImageNoteItem(item) ? (
            <div className="relative z-10 w-full h-full p-2.5 overflow-y-auto flex flex-col justify-center">
              <ImageNoteGallery
                slides={keyframes.map((kf) => ({ ...kf, src: safeMediaSrc(kf.src) }))}
                coverFallback={coverUrl}
                title={item.title}
                platform={item.platform}
                distillMode={distillMode}
                onCaptureSlide={(_slide, idx) => {
                  onSetSlideIdx(idx);
                  toast.info(`已选定第 ${idx + 1} 页图文，点击右侧沉淀栏「摘录当前帧」即可永久收入笔记`);
                }}
                onOpenLightbox={(src, caption) => onSetLightboxFrame({ src, timestamp: '', caption })}
              />
            </div>
          ) : (
            <>
              {currentSlide || coverUrl ? (
                <img
                  src={currentSlide ? safeMediaSrc(currentSlide.src) : coverUrl}
                  alt={item.title}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      onMediaAspectDetected?.(img.naturalWidth, img.naturalHeight);
                    }
                  }}
                  onClick={() => {
                    if (currentSlide) onSetLightboxFrame(currentSlide);
                  }}
                  className="relative z-10 w-full h-full object-contain cursor-zoom-in drop-shadow-[0_14px_34px_rgba(0,0,0,0.55)]"
                />
              ) : (
                <div className="relative z-10 cv-plate-pattern w-full h-full flex flex-col items-center justify-center gap-2 text-[var(--cv-ink-muted)]">
                  <Film className="w-10 h-10 opacity-40" />
                  <span className="text-[13px]">暂无本地画面预览</span>
                </div>
              )}

              <div className="absolute top-3 inset-x-3 z-20 flex items-center justify-between gap-2">
                {!isPortraitStudio ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-black/62 text-white/92 border border-white/15 backdrop-blur-md whitespace-nowrap shrink-0">
                    <ImageIcon className="w-3 h-3 text-sky-300" />
                    <span>
                      {isNoteOrArticle
                        ? `高清图文轮播 · ${slideIdx + 1}/${Math.max(1, keyframes.length)}`
                        : keyframes.length > 0
                          ? `关键帧放映 · ${slideIdx + 1}/${keyframes.length}${currentSlide?.timestamp ? ` (${currentSlide.timestamp})` : ''}`
                          : '封面预览模式'}
                    </span>
                  </span>
                ) : (
                  <div className="flex items-center gap-1.5">
                    {isPortraitVideo && !distillMode && onTogglePortraitAdapt && (
                      <button
                        type="button"
                        data-portrait-adapt-toggle="true"
                        onClick={onTogglePortraitAdapt}
                        className={cn(
                          'inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[10.5px] font-semibold border backdrop-blur-md cursor-pointer transition-colors whitespace-nowrap shrink-0',
                          portraitAdaptEnabled
                            ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] border-white/30'
                            : 'bg-black/58 text-white/90 border-white/20 hover:bg-black/78'
                        )}
                      >
                        <Smartphone className="w-3 h-3 shrink-0" />
                        <span>{portraitAdaptEnabled ? '竖屏适配：开' : '竖屏适配：关'}</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  {!isPortraitStudio && isPortraitVideo && !distillMode && onTogglePortraitAdapt && (
                    <button
                      type="button"
                      data-portrait-adapt-toggle="true"
                      onClick={onTogglePortraitAdapt}
                      className={cn(
                        'inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-[11px] font-semibold border backdrop-blur-md cursor-pointer transition-colors whitespace-nowrap shrink-0',
                        portraitAdaptEnabled
                          ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] border-white/30'
                          : 'bg-black/58 text-white/90 border-white/20 hover:bg-black/78'
                      )}
                    >
                      <Smartphone className="w-3 h-3 shrink-0" />
                      <span>{portraitAdaptEnabled ? '竖屏适配：开' : '竖屏适配：关'}</span>
                    </button>
                  )}
                  {item.url && !isNoteOrArticle && (
                    <button
                      type="button"
                      disabled={cachingVideo}
                      onClick={onCacheVideoNow}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[11.5px] font-semibold bg-[var(--cv-accent)] hover:bg-[var(--cv-accent-hover)] text-[var(--cv-accent-ink)] shadow-lg cursor-pointer disabled:opacity-70"
                    >
                      {cachingVideo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <DownloadCloud className="w-3.5 h-3.5" />
                      )}
                      <span>{cachingVideo ? '拉取精压中...' : '一键缓存本片播放'}</span>
                    </button>
                  )}
                  {currentSlide && (
                    <button
                      type="button"
                      onClick={() => onSetLightboxFrame(currentSlide)}
                      title="放大当前关键帧"
                      className="w-8 h-8 rounded-full bg-black/58 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center cursor-pointer backdrop-blur-md"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {keyframes.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => onSetSlideIdx((i) => Math.max(0, i - 1))}
                    disabled={slideIdx <= 0}
                    aria-label="上一关键帧"
                    className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center cursor-pointer disabled:opacity-25 backdrop-blur-md"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetSlideIdx((i) => Math.min(keyframes.length - 1, i + 1))}
                    disabled={slideIdx >= keyframes.length - 1}
                    aria-label="下一关键帧"
                    className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center cursor-pointer disabled:opacity-25 backdrop-blur-md"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}

              {currentSlide?.caption && (
                <div className="absolute bottom-3 inset-x-4 z-20 px-3 py-1.5 rounded-lg bg-black/62 text-white/92 text-[12px] backdrop-blur-md truncate pointer-events-none">
                  {currentSlide.caption}
                </div>
              )}
            </>
          )}
        </div>

        {isPortraitStudio && hasFilmstripPanel && (
          <aside
            data-snap="filmstrip"
            data-portrait-filmstrip="true"
            className={cn(
              'w-[86px] sm:w-[92px] shrink-0 flex flex-col min-h-0 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-surface)]/90 p-1.5 gap-1.5',
              !isBasicFx && 'cv-unfold-right'
            )}
          >
            <div className="shrink-0 space-y-1">
              <div className="text-[10.5px] font-semibold text-[var(--cv-ink-muted)] flex items-center justify-between px-0.5">
                <span>胶片</span>
                <span className="font-mono-num">{keyframes.length}</span>
              </div>
              <div className="grid grid-cols-2 gap-1">
                {localVideoSrc && onCaptureKeyframe && (
                  <button
                    type="button"
                    disabled={capturingFrame}
                    onClick={onCaptureKeyframe}
                    title="从当前播放时间点直接截取一张高清关键帧"
                    aria-label="截当前帧"
                    className="h-6 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] text-[var(--cv-ink-2)] flex items-center justify-center cursor-pointer disabled:opacity-50"
                  >
                    {capturingFrame ? <Loader2 className="w-3 h-3 animate-spin" /> : <Camera className="w-3 h-3" />}
                  </button>
                )}
                {localVideoSrc && onReextractKeyframes && (
                  <button
                    type="button"
                    disabled={reextractingFrames}
                    onClick={onReextractKeyframes}
                    title="使用 v3.6 七信号智能引擎重新抽取关键帧"
                    aria-label="智能重抽关键帧"
                    className="h-6 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] text-[var(--cv-ink-2)] flex items-center justify-center cursor-pointer disabled:opacity-50"
                  >
                    {reextractingFrames ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                  </button>
                )}
                {localVideoSrc && (
                  <button
                    type="button"
                    onClick={() => void handleCopyAgentCapturePrompt()}
                    title="复制当前时间点指令发给 Agent 定点抽帧"
                    aria-label="让 Agent 定点抽帧"
                    className="h-6 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] text-[var(--cv-ink-2)] flex items-center justify-center cursor-pointer"
                  >
                    <Crosshair className="w-3 h-3" />
                  </button>
                )}
                {sheetUrl && keyframes.length > 0 && (
                  <button
                    type="button"
                    onClick={onToggleSheetMode}
                    title={showSheetMode ? '切回胶片带' : '查看完整宫格图'}
                    aria-label={showSheetMode ? '切回胶片带' : '查看完整宫格图'}
                    className={cn(
                      'h-6 rounded-[6px] border flex items-center justify-center cursor-pointer',
                      showSheetMode
                        ? 'border-[var(--cv-accent)] bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]'
                        : 'border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] text-[var(--cv-ink-2)]'
                    )}
                  >
                    <Grid2x2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {showSheetMode && sheetUrl ? (
              <button
                type="button"
                onClick={() => onSetLightboxFrame({ timestamp: '全片宫格', src: item.contact_sheet_path, caption: item.title })}
                title="点击放大查看全片宫格图"
                className="flex-1 min-h-[120px] w-full rounded-[9px] overflow-hidden border border-[var(--cv-border)] bg-[var(--cv-inset)] cursor-zoom-in"
              >
                <img src={sheetUrl} alt="全片关键帧宫格图" className="w-full h-full object-cover" />
              </button>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto cv-scroller flex flex-col gap-1.5 pr-0.5">
                {keyframes.map((kf, idx) => {
                  const active = idx === activeFrameIdx;
                  const isCover = Boolean(kf.src && item.cover_url === kf.src);
                  const src = safeMediaSrc(kf.src);
                  return (
                    <div
                      key={`${kf.timestamp}-${idx}`}
                      className={cn('group/kf relative shrink-0 w-full', !isBasicFx && idx < 8 && 'cv-unfold-tile')}
                      style={!isBasicFx && idx < 8 ? ({ '--cv-stagger': idx } as React.CSSProperties) : undefined}
                    >
                      <button
                        ref={(el) => {
                          frameRefs.current[idx] = el;
                        }}
                        type="button"
                        onClick={() => {
                          onSetSlideIdx(idx);
                          if (localVideoSrc && kf.timestamp) {
                            onSeekToSeconds(parseTimecodeToSeconds(kf.timestamp), true);
                          }
                        }}
                        onDoubleClick={() => onSetLightboxFrame(kf)}
                        title={kf.caption ? `${kf.timestamp} ${kf.caption}（双击放大）` : `${kf.timestamp}（双击放大）`}
                        className={cn(
                          'block w-full rounded-[9px] overflow-hidden border bg-[var(--cv-surface)] text-left cursor-pointer transition-all',
                          active
                            ? 'border-[var(--cv-accent)] ring-2 ring-[var(--cv-accent)]/35'
                            : 'border-[var(--cv-border)] hover:border-[var(--cv-border-strong)] opacity-85 hover:opacity-100'
                        )}
                      >
                        <div className="relative aspect-[9/14] bg-[var(--cv-inset)]">
                          {src && <img src={src} alt={kf.caption || ''} className="w-full h-full object-cover" />}
                          <span className="font-mono-num absolute bottom-1 right-1 px-1 py-0.2 rounded bg-black/72 text-white text-[9px] font-semibold">
                            {kf.timestamp || `#${idx + 1}`}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSetCoverFrame(kf);
                        }}
                        title={isCover ? '当前卡片封面' : '设为卡片封面'}
                        className={cn(
                          'absolute top-1 left-1 px-1 py-0.5 rounded text-[9px] font-semibold backdrop-blur-md cursor-pointer transition-opacity',
                          isCover
                            ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] opacity-100'
                            : 'bg-black/68 text-white/92 opacity-0 group-hover/kf:opacity-100 focus-visible:opacity-100 hover:bg-[var(--cv-accent)]'
                        )}
                      >
                        {isCover ? '封面' : '设封面'}
                      </button>
                      {onRemoveKeyframe && keyframes.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveKeyframe(kf);
                          }}
                          title="移除这张关键帧"
                          aria-label="移除关键帧"
                          className="absolute top-1 right-1 w-4 h-4 rounded-full bg-black/70 hover:bg-rose-600 text-white flex items-center justify-center opacity-0 group-hover/kf:opacity-100 focus-visible:opacity-100 cursor-pointer transition-opacity"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        )}
        </div>

        {/* PRECISION OPTICAL WAVEFORM PROGRESS RULER */}
        {!isImageNoteItem(item) && (
          <div
            className={cn(
              isPortraitStudio ? 'space-y-1.5 shrink-0' : 'space-y-2 shrink-0',
              !isBasicFx && !distillMode && 'cv-unfold-block'
            )}
            style={!isBasicFx && !distillMode ? ({ '--cv-stagger': 1 } as React.CSSProperties) : undefined}
          >
            <CinemaTimelineRuler
              compact={isPortraitStudio}
              totalDurationSec={totalDurationSec}
              effectiveTimeSec={effectiveTimeSec}
              bufferedPct={bufferedPct}
              hasLocalVideo={Boolean(localVideoSrc)}
              isPlaying={isPlaying}
              fxMode={fxMode}
              coverUrl={coverUrl}
              timelineMarkers={timelineMarkers}
              parsedChapters={parsedChapters}
              keyframes={keyframes}
              onSeekTo={onSeekToSeconds}
            />

            {isBenchmark && item.deconstruct?.pacing_segments && item.deconstruct.pacing_segments.length > 0 && (
              <div className="flex items-center gap-1 pt-0.5">
                {item.deconstruct.pacing_segments.map((seg, idx) => {
                  const palette: Record<string, string> = {
                    rose: 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25',
                    amber: 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25',
                    blue: 'bg-sky-500/15 border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500/25',
                    violet: 'bg-violet-500/15 border-violet-500/40 text-violet-700 dark:text-violet-300 hover:bg-violet-500/25',
                    emerald: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25',
                    cyan: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/25',
                  };
                  return (
                    <button
                      key={`${seg.phase}-${idx}`}
                      type="button"
                      onClick={() => onSeekToSeconds(parseTimecodeToSeconds(seg.start), true)}
                      title={`${seg.start}-${seg.end} ${seg.phase}：${seg.summary}（点击秒跳）`}
                      className={cn(
                        'flex-1 min-w-0 px-2 py-1 rounded-[7px] border text-[10.5px] font-semibold truncate cursor-pointer transition-colors text-left',
                        palette[seg.color] || palette.blue
                      )}
                    >
                      <span className="font-mono-num opacity-75 mr-1">{seg.start}</span>
                      <span>{seg.phase}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {isPortraitStudio ? (
              <div className="flex items-center justify-between gap-1.5 flex-nowrap text-[11.5px]">
                <div className="flex items-center gap-1 min-w-0 shrink-0">
                  {localVideoSrc ? (
                    <Button size="sm" variant="primary" onClick={onTogglePlay} className="h-7 px-2.5 shrink-0">
                      {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                      <span>{isPlaying ? '暂停' : '播放'}</span>
                    </Button>
                  ) : !isNoteOrArticle ? (
                    <Button
                      size="sm"
                      variant="subtle"
                      disabled={cachingVideo || !item.url}
                      onClick={onCacheVideoNow}
                      className="h-7 px-2 shrink-0"
                    >
                      {cachingVideo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <DownloadCloud className="w-3.5 h-3.5" />}
                      <span>{cachingVideo ? '压制中...' : '缓存'}</span>
                    </Button>
                  ) : null}

                  {timelineMarkers.length > 0 && (
                    <>
                      <Button
                        size="sm"
                        variant="subtle"
                        onClick={() => onStepMarker(-1)}
                        title="跳到上一个重点节点"
                        aria-label="上一重点"
                        className="h-7 w-7 px-0 shrink-0"
                      >
                        <SkipBack className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="subtle"
                        onClick={() => onStepMarker(1)}
                        title="跳到下一个重点节点"
                        aria-label="下一重点"
                        className="h-7 w-7 px-0 shrink-0"
                      >
                        <SkipForward className="w-3.5 h-3.5" />
                      </Button>
                    </>
                  )}

                  <span className="font-mono-num text-[11px] text-[var(--cv-ink-2)] pl-1 whitespace-nowrap shrink-0">
                    {formatClock(effectiveTimeSec)} / {formatClock(totalDurationSec)}
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {localVideoSrc && (
                    <>
                      <div className="group/vol inline-flex items-center gap-1 h-7 px-1.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)] shrink-0">
                        <button
                          type="button"
                          onClick={onToggleMute}
                          title={muted ? '取消静音 (M)' : '静音 (M)'}
                          className="w-4.5 h-4.5 flex items-center justify-center text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer"
                        >
                          {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        </button>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={muted ? 0 : volume}
                          aria-label="音量调节"
                          onChange={(e) => onApplyVolume(Number(e.target.value))}
                          className="w-10 h-1 accent-[var(--cv-accent)] cursor-pointer"
                        />
                      </div>
                      <button
                        type="button"
                        data-portrait-rate-cycle="true"
                        onClick={handleCyclePlaybackRate}
                        title="点击切换倍速 (1x/1.25x/1.5x/2x)"
                        className="h-7 px-2 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] font-mono-num text-[11px] font-semibold text-[var(--cv-ink)] cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        {playbackRate}x
                      </button>
                      <button
                        type="button"
                        onClick={() => videoRef.current?.requestFullscreen?.().catch(() => {})}
                        title="全屏观看 (F)"
                        className="h-7 w-7 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center justify-center text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer shrink-0"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <div className="flex items-center gap-1.5">
                {localVideoSrc ? (
                  <Button size="sm" variant="primary" onClick={onTogglePlay} className="h-7.5 px-3">
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    <span>{isPlaying ? '暂停' : '播放'}</span>
                  </Button>
                ) : !isNoteOrArticle ? (
                  <Button
                    size="sm"
                    variant="subtle"
                    disabled={cachingVideo || !item.url}
                    onClick={onCacheVideoNow}
                    className="h-7.5 px-2.5"
                  >
                    {cachingVideo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <DownloadCloud className="w-3.5 h-3.5" />}
                    <span>{cachingVideo ? '压制中...' : '缓存视频播放'}</span>
                  </Button>
                ) : null}

                {timelineMarkers.length > 0 && (
                  <>
                    <Button
                      size="sm"
                      variant="subtle"
                      onClick={() => onStepMarker(-1)}
                      title="跳到上一个重点节点"
                      className="h-7.5 px-2"
                    >
                      <SkipBack className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">上一重点</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="subtle"
                      onClick={() => onStepMarker(1)}
                      title="跳到下一个重点节点"
                      className="h-7.5 px-2"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">下一重点</span>
                    </Button>
                  </>
                )}

                <span className="font-mono-num text-[11.5px] text-[var(--cv-ink-2)] pl-1">
                  {formatClock(effectiveTimeSec)} / {formatClock(totalDurationSec)}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {localVideoSrc && (
                  <>
                    <div className="group/vol inline-flex items-center gap-1 h-7.5 px-1.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
                      <button
                        type="button"
                        onClick={onToggleMute}
                        title={muted ? '取消静音 (M)' : '静音 (M)'}
                        className="w-5 h-5 flex items-center justify-center text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer"
                      >
                        {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={muted ? 0 : volume}
                        aria-label="音量调节"
                        onChange={(e) => onApplyVolume(Number(e.target.value))}
                        className="w-12 sm:w-14 h-1 accent-[var(--cv-accent)] cursor-pointer"
                      />
                    </div>
                    <div className="inline-flex items-center p-0.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
                      {rates.map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => onApplyRate(r)}
                          className={cn(
                            'px-1.5 py-0.5 rounded-[5px] font-mono-num text-[11px] cursor-pointer transition-colors',
                            playbackRate === r
                              ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] font-bold'
                              : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)]'
                          )}
                        >
                          {r}x
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => videoRef.current?.requestFullscreen?.().catch(() => {})}
                      title="全屏观看 (F)"
                      className="h-7.5 w-7.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center justify-center text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
            )}
          </div>
        )}

        {/* LIVE "CURRENTLY EXPLAINING" SPOTLIGHT BAR */}
        {(currentChapter || currentLyric) && (
          isPortraitStudio ? (
            <div
              data-snap="spotlight"
              title={`${currentChapter?.tc || currentLyric?.tc ? `${currentChapter?.tc || currentLyric?.tc} ` : ''}${currentChapter?.text || ''}${currentLyric?.text ? ` — “${currentLyric.text}”` : ''}`}
              className="shrink-0 h-7 px-2.5 rounded-[9px] border bg-[var(--cv-surface)] flex items-center gap-1.5 text-[11px] min-w-0"
              style={{ borderColor: 'color-mix(in oklab, var(--cv-accent) 36%, var(--cv-border))' }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--cv-accent)] shrink-0" />
              {(currentChapter?.tc || currentLyric?.tc) && (
                <span className="font-mono-num px-1 py-0.2 rounded bg-[var(--cv-inset)] border border-[var(--cv-border)] text-[10px] font-semibold text-[var(--cv-ink)] shrink-0">
                  {currentChapter?.tc || currentLyric?.tc}
                </span>
              )}
              <span className="truncate text-[var(--cv-ink-2)] min-w-0">
                {currentChapter ? currentChapter.text : `“${currentLyric?.text}”`}
              </span>
            </div>
          ) : (
          <div
            data-snap="spotlight"
            className="shrink-0 rounded-[12px] border px-3.5 py-2.5 bg-[var(--cv-surface)] space-y-1"
            style={{ borderColor: 'color-mix(in oklab, var(--cv-accent) 36%, var(--cv-border))' }}
          >
            <div className="flex items-center gap-2 text-[11.5px]">
              <span className="inline-flex items-center gap-1.5 font-bold text-[var(--cv-accent)] shrink-0">
                <span className="w-2 h-2 rounded-full bg-[var(--cv-accent)]" />
                <span>正在讲到这里</span>
              </span>
              {(currentChapter?.tc || currentLyric?.tc) && (
                <span className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--cv-inset)] border border-[var(--cv-border)] text-[10.5px] font-semibold text-[var(--cv-ink)]">
                  {currentChapter?.tc || currentLyric?.tc}
                </span>
              )}
              {currentChapter && (
                <span className="font-semibold text-[var(--cv-ink)] truncate">
                  {currentChapter.text}
                </span>
              )}
            </div>
            {currentLyric && (
              <p className="m-0 text-[12px] text-[var(--cv-ink-2)] line-clamp-2 leading-relaxed">
                “{currentLyric.text}”
              </p>
            )}
          </div>
          )
        )}

        {/* SYNCED HORIZONTAL KEYFRAME FILMSTRIP */}
        {!isPortraitStudio && hasFilmstripPanel && (
          <div data-snap="filmstrip" className="shrink-0 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--cv-ink-muted)]">
              <span className="font-semibold">关键帧同步胶片带（点击秒跳画面）</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {localVideoSrc && onCaptureKeyframe && (
                  <button
                    type="button"
                    disabled={capturingFrame}
                    onClick={onCaptureKeyframe}
                    title="从当前播放时间点直接截取一张高清关键帧"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] text-[10.5px] font-medium cursor-pointer disabled:opacity-50"
                  >
                    {capturingFrame ? <Loader2 className="w-3 h-3 animate-spin" /> : <Camera className="w-3 h-3" />}
                    <span>+ 截当前帧</span>
                  </button>
                )}
                {localVideoSrc && onReextractKeyframes && (
                  <button
                    type="button"
                    disabled={reextractingFrames}
                    onClick={onReextractKeyframes}
                    title="使用 v3.6 七信号智能引擎重新抽取关键帧"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] text-[10.5px] font-medium cursor-pointer disabled:opacity-50"
                  >
                    {reextractingFrames ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                    <span>✦ 智能重抽</span>
                  </button>
                )}
                {localVideoSrc && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ts = formatClock(effectiveTimeSec);
                      const prompt = `请帮我为 ClipVault 视频 id=${item.id}《${item.title}》在时间点 ${ts} 附近定点抽取关键帧，并附上简洁准确的画面说明（调用 POST /api/items/${item.id}/keyframes/capture 或重新分析该片段）。`;
                      const ok = await copyToClipboard(prompt);
                      if (ok) toast.success(`已复制定点抽帧指令（${ts}），发给 Agent 即可`);
                    }}
                    title="复制当前时间点指令发给 Agent 定点抽帧"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] text-[10.5px] font-medium cursor-pointer"
                  >
                    <span>让 Agent 定点抽</span>
                  </button>
                )}
                {sheetUrl && keyframes.length > 0 && (
                  <button
                    type="button"
                    onClick={onToggleSheetMode}
                    className="inline-flex items-center gap-1 text-[var(--cv-accent)] hover:underline cursor-pointer"
                  >
                    <Grid2x2 className="w-3 h-3" />
                    <span>{showSheetMode ? '切回胶片带' : '看完整宫格图'}</span>
                  </button>
                )}
                <span className="font-mono-num">{keyframes.length} 帧</span>
              </div>
            </div>

            {showSheetMode && sheetUrl ? (
              <button
                type="button"
                onClick={() => onSetLightboxFrame({ timestamp: '全片宫格', src: item.contact_sheet_path, caption: item.title })}
                className="w-full h-[84px] rounded-[10px] overflow-hidden border border-[var(--cv-border)] bg-[var(--cv-surface)] cursor-zoom-in"
              >
                <img src={sheetUrl} alt="全片关键帧宫格图" className="w-full h-full object-cover" />
              </button>
            ) : (
              <div className="flex items-center gap-2 overflow-x-auto pb-1 cv-scroller">
                {keyframes.map((kf, idx) => {
                  const active = idx === activeFrameIdx;
                  const isCover = Boolean(kf.src && item.cover_url === kf.src);
                  const src = safeMediaSrc(kf.src);
                  return (
                    <div key={`${kf.timestamp}-${idx}`} className="group/kf relative shrink-0">
                      <button
                        ref={(el) => {
                          frameRefs.current[idx] = el;
                        }}
                        type="button"
                        onClick={() => {
                          onSetSlideIdx(idx);
                          if (localVideoSrc && kf.timestamp) {
                            onSeekToSeconds(parseTimecodeToSeconds(kf.timestamp), true);
                          }
                        }}
                        onDoubleClick={() => onSetLightboxFrame(kf)}
                        title={kf.caption ? `${kf.timestamp} ${kf.caption}（双击放大）` : `${kf.timestamp}（双击放大）`}
                        className={cn(
                          'block rounded-[9px] overflow-hidden border bg-[var(--cv-surface)] text-left cursor-pointer transition-all',
                          portraitAdapted ? 'w-[76px]' : 'w-[108px]',
                          active
                            ? 'border-[var(--cv-accent)] ring-2 ring-[var(--cv-accent)]/35'
                            : 'border-[var(--cv-border)] hover:border-[var(--cv-border-strong)] opacity-85 hover:opacity-100'
                        )}
                      >
                        <div className={cn('relative bg-[var(--cv-inset)]', portraitAdapted ? 'aspect-[9/14]' : 'aspect-video')}>
                          {src && <img src={src} alt={kf.caption || ''} className="w-full h-full object-cover" />}
                          <span className="font-mono-num absolute bottom-1 right-1 px-1.5 py-0.2 rounded bg-black/72 text-white text-[9.5px] font-semibold">
                            {kf.timestamp || `#${idx + 1}`}
                          </span>
                        </div>
                        {kf.caption && (
                          <div className="px-1.5 py-1 text-[9.5px] text-[var(--cv-ink-2)] truncate border-t border-[var(--cv-border)]">
                            {kf.caption}
                          </div>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSetCoverFrame(kf);
                        }}
                        title={isCover ? '当前卡片封面' : '设为卡片封面'}
                        className={cn(
                          'absolute top-1 left-1 px-1.5 py-0.5 rounded text-[9.5px] font-semibold backdrop-blur-md cursor-pointer transition-opacity',
                          isCover
                            ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] opacity-100'
                            : 'bg-black/68 text-white/92 opacity-0 group-hover/kf:opacity-100 focus-visible:opacity-100 hover:bg-[var(--cv-accent)]'
                        )}
                      >
                        {isCover ? '封面' : '设封面'}
                      </button>
                      {onRemoveKeyframe && keyframes.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveKeyframe(kf);
                          }}
                          title="移除这张关键帧"
                          aria-label="移除关键帧"
                          className="absolute top-1 right-1 w-4.5 h-4.5 rounded-full bg-black/70 hover:bg-rose-600 text-white flex items-center justify-center opacity-0 group-hover/kf:opacity-100 focus-visible:opacity-100 cursor-pointer transition-opacity"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SINGLE-LINE CONDENSED META BAR */}
        <div
          className={cn(
            'shrink-0 border-t border-[var(--cv-border)] flex items-center justify-between gap-2 text-[var(--cv-ink-muted)] tabular-nums',
            isPortraitStudio ? 'pt-1.5 text-[11px] overflow-hidden' : 'pt-2 flex-wrap text-[11.5px]'
          )}
        >
          <div className={cn('flex items-center gap-1.5', isPortraitStudio ? 'min-w-0 flex-nowrap' : 'flex-wrap')}>
            <span
              className="px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--pigment)', color: 'var(--pigment-ink)' }}
            >
              {item.category}
            </span>
            <span className="px-2 py-0.5 rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-2)] whitespace-nowrap shrink-0">
              {formatContentType(item.content_type)}
            </span>
            <span className="inline-flex items-center gap-0.5 px-1 shrink-0">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onPatch(item.id, { rating: n === item.rating ? 0 : n })}
                  title={`设为 ${n} 星含金量`}
                  className="cursor-pointer"
                >
                  <Star
                    className={cn(
                      'w-3.5 h-3.5',
                      n <= item.rating ? 'fill-amber-400 text-amber-400' : 'text-[var(--cv-border-strong)]'
                    )}
                  />
                </button>
              ))}
            </span>
            {!isPortraitStudio && item.tags.slice(0, 4).map((t) => (
              <span key={t} className="text-[11px]">#{t}</span>
            ))}
            {item.music_meta && (item.music_meta.title || item.music_meta.bpm > 0) && onOpenMusicTab && (
              <button
                type="button"
                onClick={onOpenMusicTab}
                title="点击查看音乐与节拍卡点面板"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10.5px] font-medium cursor-pointer whitespace-nowrap max-w-[160px] truncate"
              >
                <span className="truncate">
                  ♪ {item.music_meta.title || '原声'}
                  {item.music_meta.bpm > 0 ? ` · ${item.music_meta.bpm} BPM` : ''}
                </span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
            <select
              aria-label="切换阅览状态"
              value={item.status}
              onChange={(e) => {
                const nextSt = e.target.value as VideoItem['status'];
                onPatch(item.id, { status: nextSt });
                toast.success(`已切换为「${STATUS_LABELS[nextSt]}」`);
              }}
              className="xl:hidden h-6 px-1.5 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[11px] text-[var(--cv-ink)] cursor-pointer"
            >
              {(['inbox', 'todo', 'done', 'trash'] as const).map((st) => (
                <option key={st} value={st}>
                  {STATUS_LABELS[st]}
                </option>
              ))}
            </select>
            {item.digg_count > 0 && (
              <span className="inline-flex items-center gap-0.5">
                <Heart className="w-3 h-3" />
                {formatCompactNum(item.digg_count)}
              </span>
            )}
            <span>收藏 {item.collected_at}</span>
            {!isPortraitStudio && item.published_at && <span>· 原发 {item.published_at}</span>}
          </div>
        </div>
      </div>
    </motion.section>
  );
}
