import * as React from 'react';
import { ChevronLeft, ChevronRight, Image as ImageIcon, Maximize2, PlusCircle, Sparkles } from 'lucide-react';
import type { KeyframeItem } from '@/lib/api';
import { cn } from '@/lib/utils';

interface ImageNoteGalleryProps {
  slides: KeyframeItem[];
  coverFallback?: string;
  title: string;
  platform?: string;
  distillMode?: boolean;
  onCaptureSlide?: (slide: KeyframeItem, index: number) => void;
  onOpenLightbox?: (src: string, caption: string) => void;
}

/**
 * High-resolution multi-image carousel for Xiaohongshu / Douyin image-note items
 * (replaces the video player cleanly when the item is an image carousel without an MP4 stream).
 */
export function ImageNoteGallery({
  slides,
  coverFallback,
  title,
  platform,
  distillMode = false,
  onCaptureSlide,
  onOpenLightbox,
}: ImageNoteGalleryProps) {
  const effectiveSlides = React.useMemo<KeyframeItem[]>(() => {
    if (slides.length > 0) return slides;
    if (coverFallback) return [{ timestamp: '01/01', src: coverFallback, caption: title }];
    return [];
  }, [slides, coverFallback, title]);

  const [activeIdx, setActiveIdx] = React.useState(0);

  React.useEffect(() => {
    setActiveIdx(0);
  }, [effectiveSlides.length, title]);

  const safeIdx = Math.min(activeIdx, Math.max(0, effectiveSlides.length - 1));
  const current = effectiveSlides[safeIdx];

  const handlePrev = React.useCallback(() => {
    setActiveIdx((i) => (i > 0 ? i - 1 : Math.max(0, effectiveSlides.length - 1)));
  }, [effectiveSlides.length]);

  const handleNext = React.useCallback(() => {
    setActiveIdx((i) => (i + 1 < effectiveSlides.length ? i + 1 : 0));
  }, [effectiveSlides.length]);

  if (!current) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--cv-border)] bg-[var(--cv-surface-subtle)] py-16 text-center">
        <ImageIcon className="h-9 w-9 text-[var(--cv-text-tertiary)] mb-2" />
        <p className="text-[13px] font-medium text-[var(--cv-text-secondary)]">暂无图文画廊图片</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5" data-image-note-gallery="true">
      {/* Main High-Res Slide Stage */}
      <div className="relative group rounded-2xl overflow-hidden bg-black/90 border border-[var(--cv-border)] aspect-[16/10] flex items-center justify-center select-none">
        <img
          src={current.src}
          alt={current.caption || `${title} 图 ${safeIdx + 1}`}
          className="max-h-full max-w-full object-contain transition-opacity duration-200"
        />

        {/* Top badge */}
        <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-black/65 backdrop-blur-md px-2.5 py-1 text-[11px] font-medium text-white border border-white/15">
          <Sparkles className="h-3 w-3 text-rose-300" />
          <span>{platform === 'xiaohongshu' ? '小红书图文画廊' : '图文轮播模式'}</span>
          <span className="opacity-70 font-mono">
            {safeIdx + 1} / {effectiveSlides.length}
          </span>
        </div>

        {/* Top-right actions */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          {distillMode && onCaptureSlide && (
            <button
              type="button"
              onClick={() => onCaptureSlide(current, safeIdx)}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--cv-accent)]/92 hover:bg-[var(--cv-accent)] px-2.5 py-1 text-[11px] font-medium text-white shadow-md cursor-pointer transition-transform active:scale-95"
              title="将当前图文页永久收入沉淀笔记"
            >
              <PlusCircle className="h-3 w-3" />
              摘录此图进笔记
            </button>
          )}
          {onOpenLightbox && (
            <button
              type="button"
              onClick={() => onOpenLightbox(current.src, current.caption || `第 ${safeIdx + 1} 页`)}
              className="h-7 w-7 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center border border-white/15 cursor-pointer"
              title="放大查看原图"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Prev / Next arrows */}
        {effectiveSlides.length > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="上一张"
              className="absolute left-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center border border-white/15 opacity-80 group-hover:opacity-100 transition cursor-pointer"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="下一张"
              className="absolute right-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center border border-white/15 opacity-80 group-hover:opacity-100 transition cursor-pointer"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}

        {/* Bottom slide caption */}
        {current.caption && (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-4 pt-6 pb-2.5">
            <p className="text-[12px] text-white/92 line-clamp-2">{current.caption}</p>
          </div>
        )}
      </div>

      {/* Thumbnail Filmstrip */}
      {effectiveSlides.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {effectiveSlides.map((s, idx) => (
            <button
              key={`${s.src}-${idx}`}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={cn(
                'relative shrink-0 h-14 w-20 rounded-lg overflow-hidden border transition-all cursor-pointer',
                idx === safeIdx
                  ? 'border-[var(--cv-accent)] ring-2 ring-[var(--cv-accent)]/30 scale-[1.02]'
                  : 'border-[var(--cv-border)] opacity-70 hover:opacity-100'
              )}
            >
              <img src={s.src} alt={`图 ${idx + 1}`} className="h-full w-full object-cover" loading="lazy" />
              <span className="absolute bottom-0.5 right-1 rounded bg-black/70 px-1 text-[9.5px] font-mono text-white">
                {idx + 1}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
