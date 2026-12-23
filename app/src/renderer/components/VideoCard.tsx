import * as React from 'react';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  EyeOff,
  Gem,
  Heart,
  Image as ImageIcon,
  MessageSquare,
  Pin,
  Play,
  Sparkles,
  Star,
} from 'lucide-react';
import { toast } from 'sonner';
import type { VideoItem } from '@/lib/api';
import {
  buildAgentCoreIdeaPrompt,
  cn,
  copyToClipboard,
  formatCompactNum,
  formatContentType,
  getCategoryMonogram,
  getCategorySlot,
  PENETRATION_META,
  PLATFORM_META,
  safeHttpUrl,
  safeMediaSrc,
} from '@/lib/utils';

interface VideoCardProps {
  item: VideoItem;
  index?: number;
  selected: boolean;
  selectionMode?: boolean;
  bulkSelected?: boolean;
  onToggleBulkSelect?: (id: number) => void;
  isFreshArrival: boolean;
  isPinned?: boolean;
  isDistilled?: boolean;
  onOpen: (id: number, seekSec?: number | null) => void;
  onToggleStar: (item: VideoItem) => void;
  onQuickStatus: (id: number, status: VideoItem['status']) => void;
  onFilterAuthor: (author: string) => void;
  onSnoozeVideo?: (item: VideoItem) => void;
  onSendToPro?: (item: VideoItem) => void;
}

export const VideoCard = React.memo(function VideoCard({
  item,
  index = 0,
  selected,
  selectionMode = false,
  bulkSelected = false,
  onToggleBulkSelect,
  isFreshArrival,
  isPinned = false,
  isDistilled = false,
  onOpen,
  onToggleStar,
  onQuickStatus,
  onFilterAuthor,
  onSnoozeVideo,
  onSendToPro,
}: VideoCardProps) {
  const [copiedRes, setCopiedRes] = React.useState<string | null>(null);
  const [coverFailed, setCoverFailed] = React.useState(false);

  React.useEffect(() => {
    setCoverFailed(false);
  }, [item.cover_url]);

  const url = safeHttpUrl(item.url);
  const primaryCover = !coverFailed ? safeMediaSrc(item.cover_url) : '';
  const fallbackFrame = item.keyframes?.length ? safeMediaSrc(item.keyframes[0]?.src) : '';
  const coverUrl = primaryCover || fallbackFrame;
  const catSlot = getCategorySlot(item.category);
  const monogram = getCategoryMonogram(item.category);
  const plat = PLATFORM_META[item.platform]?.short || '抖音';
  const typeLabel = formatContentType(item.content_type);
  const likesStr = formatCompactNum(item.digg_count);
  const pMeta = PENETRATION_META[item.penetration_level] || PENETRATION_META.L1;
  const frameCount = item.keyframes?.length || 0;
  const capturedCommentCount = item.comments?.length || 0;
  const isPlayable = Boolean(item.local_video_path);
  const rawDate = item.collected_at || item.published_at || '';
  const compactDate = React.useMemo(() => {
    if (!rawDate) return '';
    const yr = String(new Date().getFullYear());
    return rawDate.startsWith(`${yr}-`) ? rawDate.slice(5) : rawDate.slice(2);
  }, [rawDate]);

  const doneSteps = item.checklist_done.filter((i) => i >= 0 && i < item.steps.length).length;
  const stepPct = item.steps.length > 0 ? Math.round((doneSteps / item.steps.length) * 100) : 0;

  const pToneClass =
    pMeta.tone === 'done'
      ? 'bg-[var(--cv-done-soft)] text-[var(--cv-done)] border-[var(--cv-done)]/25'
      : pMeta.tone === 'accent'
        ? 'bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] border-[var(--cv-accent)]/25'
        : pMeta.tone === 'todo'
          ? 'bg-[var(--cv-todo-soft)] text-[var(--cv-todo)] border-[var(--cv-todo)]/25'
          : 'bg-[var(--cv-surface)] text-[var(--cv-ink-muted)] border-[var(--cv-border)]';

  const pointerRafRef = React.useRef<number>(0);
  const pendingPointerRef = React.useRef<{ x: number; y: number; el: HTMLElement } | null>(null);

  React.useEffect(() => {
    return () => {
      if (pointerRafRef.current) cancelAnimationFrame(pointerRafRef.current);
    };
  }, []);

  const handlePointerEnter = () => {};

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (document.documentElement.dataset.fx === 'basic') return;
    pendingPointerRef.current = { x: e.clientX, y: e.clientY, el: e.currentTarget };
    if (pointerRafRef.current) return;
    pointerRafRef.current = requestAnimationFrame(() => {
      pointerRafRef.current = 0;
      const p = pendingPointerRef.current;
      pendingPointerRef.current = null;
      if (!p || !p.el.isConnected) return;
      const rect = p.el.getBoundingClientRect();
      p.el.style.setProperty('--mx', `${p.x - rect.left}px`);
      p.el.style.setProperty('--my', `${p.y - rect.top}px`);
    });
  };

  const handleCopyResource = async (e: React.MouseEvent, res: string) => {
    e.stopPropagation();
    const ok = await copyToClipboard(res);
    if (ok) {
      setCopiedRes(res);
      toast.success(`已复制：${res}`);
      setTimeout(() => setCopiedRes((cur) => (cur === res ? null : cur)), 1300);
    }
  };

  return (
    <article
      data-video-card-id={item.id}
      data-cat={item.category}
      data-cat-slot={catSlot}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onClick={() => {
        if (selectionMode && onToggleBulkSelect) {
          onToggleBulkSelect(item.id);
          return;
        }
        onOpen(item.id, item.match_seconds ?? null);
      }}
      style={
        isFreshArrival
          ? { boxShadow: '0 0 0 2px var(--cv-accent), 0 18px 36px -12px rgb(0 113 227 / 0.28)' }
          : undefined
      }
      className={cn(
        'cat-tone cv-card-surface cv-specular-card cv-video-card group relative flex flex-col rounded-[16px] overflow-hidden cursor-pointer',
        index >= 6 && 'cv-card-deferred',
        selected && 'ring-2 ring-[var(--pigment)]',
        bulkSelected && 'ring-2 ring-[var(--cv-accent)] bg-[var(--cv-accent-soft)]/25'
      )}
    >
      {selectionMode && (
        <button
          type="button"
          data-card-select-box="true"
          aria-label={bulkSelected ? '取消选择' : '选择此视频'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleBulkSelect?.(item.id);
          }}
          className={cn(
            'absolute top-2.5 left-2.5 z-20 h-6 w-6 rounded-lg border-2 flex items-center justify-center shadow-md transition-all cursor-pointer',
            bulkSelected
              ? 'bg-[var(--cv-accent)] border-[var(--cv-accent)] text-white scale-105'
              : 'bg-black/55 border-white/80 text-transparent hover:bg-black/75'
          )}
        >
          <Check className="w-3.5 h-3.5 stroke-[3]" />
        </button>
      )}
      {/* Visual Header: Crisp 16:9 Cover (Keyframe or Original) or Bespoke Mineral Plate */}
      {coverUrl ? (
        <div className="relative aspect-video bg-[var(--cv-inset)] border-b border-[var(--cv-border)] overflow-hidden">
          <img
            src={coverUrl}
            alt=""
            loading={index >= 6 ? 'lazy' : 'eager'}
            decoding="async"
            onError={() => {
              if (!coverFailed && primaryCover) setCoverFailed(true);
            }}
            className="w-full h-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]"
          />
          {/* Subtle top & bottom optical scrim for crisp pill contrast without heavy nested backdrop-blur */}
          <div className="absolute inset-0 bg-gradient-to-b from-black/42 via-transparent via-45% to-black/68 pointer-events-none transition-opacity duration-200 group-hover:opacity-92" />

          <div className={cn('absolute top-2.5 inset-x-3 flex items-center justify-between gap-2 transition-[padding] duration-150', selectionMode && 'pl-8')}>
            <div className="flex items-center gap-1.5 flex-nowrap overflow-hidden">
              <span
                className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold shadow-sm border border-white/20 shrink-0"
                style={{ backgroundColor: 'color-mix(in oklab, var(--pigment) 92%, black 8%)', color: 'var(--pigment-ink)' }}
              >
                {item.category}
              </span>
              {isPinned && (
                <span
                  title="已置顶先看"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-pink-500/92 text-white border border-white/20 shrink-0"
                >
                  <Pin className="w-2.5 h-2.5" />
                  <span>置顶</span>
                </span>
              )}
              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-black/62 border border-white/15 text-white/95 truncate">
                {plat}·{item.source_list}
              </span>
              <span className="font-mono-num px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-black/68 border border-white/15 text-emerald-300 shrink-0">
                {pMeta.code}
              </span>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleStar(item);
              }}
              aria-label="标星"
              className="w-7 h-7 rounded-full bg-black/58 hover:bg-black/78 hover:scale-110 active:scale-90 border border-white/15 flex items-center justify-center text-white/90 hover:text-amber-300 cursor-pointer shrink-0 transition-all"
            >
              <Star className={cn('w-3.5 h-3.5', item.starred && 'fill-amber-400 text-amber-400')} />
            </button>
          </div>

          {/* Subtle hover play cue when locally cached video is ready for instant cinema playback */}
          {isPlayable && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
              <span className="w-11 h-11 rounded-full bg-black/72 text-white border border-white/25 flex items-center justify-center shadow-lg transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] scale-75 group-hover:scale-100">
                <Play className="w-4.5 h-4.5 fill-current ml-0.5" />
              </span>
            </div>
          )}

          <div className="absolute bottom-2.5 inset-x-3 flex items-center justify-between text-[11px] text-white/95 tabular-nums">
            <div className="flex items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-full bg-black/62 border border-white/15 font-medium">
                {typeLabel}
              </span>
              {isPlayable && (
                <span
                  title="已视觉无损缓存本地，点开即可直接秒播"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-600/92 border border-white/20 text-[10px] font-semibold text-white shadow-xs"
                >
                  <Play className="w-2.5 h-2.5 fill-current" />
                  <span>可播</span>
                </span>
              )}
              {isDistilled && (
                <span
                  title="已写入你的个人知识沉淀池（即使以后删除本视频，沉淀笔记也会永久保留）"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-teal-600/92 border border-white/25 text-[10px] font-semibold text-white shadow-xs"
                >
                  <Gem className="w-2.5 h-2.5" />
                  <span>已沉淀</span>
                </span>
              )}
              {item.pro_linked && (
                <span
                  title="已同步进入 ClipPro 工作台（零拷贝直连创作）"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/92 border border-white/25 text-[10px] font-bold text-slate-950 shadow-xs"
                >
                  <span>Pro</span>
                </span>
              )}
              {frameCount > 0 && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-black/62 border border-white/15 text-[10.5px] text-white/90">
                  <ImageIcon className="w-3 h-3 opacity-85" />
                  {frameCount}
                </span>
              )}
              {(capturedCommentCount > 0 || item.comment_highlights) && (
                <span
                  title="已抓取评论区热评与补充"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-black/62 border border-white/15 text-[10.5px] text-white/90">
                  <MessageSquare className="w-3 h-3 opacity-85" />
                  {capturedCommentCount > 0 ? capturedCommentCount : '热评'}
                </span>
              )}
            </div>
            <span className="px-2 py-0.5 rounded-full bg-black/62 border border-white/15 font-mono-num text-[10.5px]">
              {item.duration ? `${item.duration}` : ''}
              {item.duration && item.rating > 0 ? ' · ' : ''}
              {item.rating > 0 ? `★ ${item.rating}.0` : ''}
            </span>
          </div>
        </div>
      ) : (
        <div
          className="cv-plate-pattern relative px-3.5 py-2.5 border-b flex items-center justify-between gap-2 overflow-hidden"
          style={{ borderColor: 'color-mix(in srgb, var(--pigment) 16%, var(--cv-border))' }}
        >
          <span
            aria-hidden="true"
            className="font-editorial absolute right-3 -bottom-3.5 text-[52px] font-bold leading-none select-none pointer-events-none transition-transform duration-300 group-hover:scale-105 group-hover:-translate-x-1"
            style={{ color: 'color-mix(in srgb, var(--pigment) 12%, transparent)' }}
          >
            {monogram}
          </span>

          <div className="relative z-10 flex items-center gap-1.5 flex-nowrap min-w-0 overflow-hidden">
            <span
              className="px-2 py-0.5 rounded-full text-[11px] font-semibold shadow-2xs shrink-0"
              style={{ backgroundColor: 'var(--pigment)', color: 'var(--pigment-ink)' }}
            >
              {item.category}
            </span>
            <span
              title={`${pMeta.label}：${pMeta.desc}`}
              className={cn(
                'font-mono-num px-1.5 py-0.5 rounded-full text-[10.5px] font-bold border shrink-0',
                pToneClass
              )}
            >
              {pMeta.code}
            </span>
            <span className="px-1.5 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--cv-surface)]/85 border border-[var(--cv-border)] text-[var(--cv-ink-2)] truncate">
              {plat}·{item.source_list}
            </span>
            {item.ad_flag && item.ad_flag !== '无' && (
              <span className="px-1.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--cv-danger-soft)] text-[var(--cv-danger)] shrink-0">
                {item.ad_flag}
              </span>
            )}
          </div>

          <div className="relative z-10 flex items-center gap-1.5 shrink-0">
            {frameCount > 0 && (
              <span
                title={`已抽取 ${frameCount} 张高价值关键帧`}
                className="inline-flex items-center gap-0.5 text-[10.5px] text-[var(--cv-ink-2)] tabular-nums"
              >
                <ImageIcon className="w-3 h-3 opacity-75" />
                {frameCount}
              </span>
            )}
            <span
              className="px-1.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums bg-[var(--cv-surface)] border"
              style={{
                color: item.rating > 0 ? 'var(--pigment)' : 'var(--cv-ink-muted)',
                borderColor: item.rating > 0 ? 'color-mix(in srgb, var(--pigment) 28%, var(--cv-border))' : 'var(--cv-border)',
              }}
            >
              {item.rating > 0 ? `★ ${item.rating}.0` : '未评'}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleStar(item);
              }}
              aria-label="标星"
              className="p-0.5 text-[var(--cv-ink-muted)] hover:text-amber-500 hover:scale-110 active:scale-90 transition-all cursor-pointer"
            >
              <Star className={cn('w-4 h-4', item.starred && 'fill-amber-500 text-amber-500')} />
            </button>
          </div>
        </div>
      )}

      {/* Card Body: Top Event Name -> Center Attention Hook -> Compact Action Cue */}
      <div className="p-4 flex flex-col gap-3 flex-1">
        {/* Top Zone: Clean Event / Topic Name */}
        <h3 className="font-editorial text-[15.5px] font-bold leading-snug text-[var(--cv-ink)] line-clamp-2 m-0 tracking-[-0.01em]">
          {item.title}
        </h3>

        {/* Center Visual Focal Point: ≤2-line Lightweight Memory Anchor */}
        {item.tldr && (
          <div
            className="relative px-3.5 py-2.5 rounded-[10px] border border-[var(--cv-border)]/70"
            style={{
              backgroundColor: 'color-mix(in oklab, var(--pigment) 6%, var(--cv-inset))',
              borderLeft: '3px solid var(--pigment)',
            }}
          >
            <p className="m-0 text-[13.5px] font-medium leading-[1.55] text-[var(--cv-ink)] line-clamp-2">
              {item.tldr}
            </p>
          </div>
        )}

        {/* Search Match Snippet with optional one-click timecode jump */}
        {item.match_snippet && (
          <div className="px-2.5 py-1.5 rounded-[8px] border border-[var(--cv-accent)]/25 bg-[var(--cv-accent-soft)]/55 text-[11.5px] text-[var(--cv-ink-2)] leading-snug">
            <div className="flex items-center justify-between gap-2 mb-0.5">
              <span className="font-semibold text-[var(--cv-accent)]">
                {item.match_reason || '正文提及'}
              </span>
              {item.match_timestamp && (
                <button
                  type="button"
                  data-search-jump-tc="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen(item.id, item.match_seconds ?? 0);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--cv-accent)] text-white px-2 py-0.5 text-[10px] font-mono font-semibold hover:opacity-90 cursor-pointer shrink-0"
                  title={`点击直接跳播到 ${item.match_timestamp}`}
                >
                  <Play className="w-2.5 h-2.5 fill-current" />
                  {item.match_timestamp} 跳播
                </button>
              )}
            </div>
            <span className="line-clamp-2">{item.match_snippet}</span>
          </div>
        )}

        {/* Lightweight Cue Strip: Only steps bar or resource chips (full details live in drawer) */}
        {(item.steps.length > 0 || item.resources.length > 0) && (
          <div className="flex flex-col gap-2 mt-auto">
            {item.steps.length > 0 && (
              <div className="flex items-center gap-2.5 text-[11.5px] text-[var(--cv-ink-muted)] tabular-nums">
                <span>实操 {doneSteps}/{item.steps.length} 步</span>
                <div className="flex-1 h-1.5 rounded-full bg-[var(--cv-hover)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-[width] duration-300 ease-out"
                    style={{ backgroundColor: 'var(--cv-done)', width: `${stepPct}%` }}
                  />
                </div>
              </div>
            )}

            {item.resources.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {item.resources.slice(0, 3).map((res) => {
                  const isCopied = copiedRes === res;
                  return (
                    <button
                      key={res}
                      type="button"
                      onClick={(e) => handleCopyResource(e, res)}
                      title={`点击复制：${res}`}
                      className={cn(
                        'inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-[6px] text-[11.5px] border transition-colors cursor-pointer truncate',
                        isCopied
                          ? 'bg-[var(--cv-done-soft)] border-[var(--cv-done)] text-[var(--cv-done)] font-medium'
                          : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink)] hover:border-[var(--pigment)] hover:text-[var(--pigment)]'
                      )}
                    >
                      {isCopied && <Check className="w-3 h-3 shrink-0" />}
                      <span className="truncate">{isCopied ? '已复制' : res}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Crisp Single-Line Card Footer (Generous room for full @author name + compact actions) */}
      <footer className="px-3.5 py-2.5 border-t border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-2 text-[11.5px] text-[var(--cv-ink-muted)]">
        <div className="flex items-center gap-1.5 min-w-0 flex-1 whitespace-nowrap overflow-hidden tabular-nums">
          {item.author ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFilterAuthor(item.author);
              }}
              className="font-semibold text-[var(--cv-ink-2)] hover:text-[var(--pigment)] hover:underline truncate max-w-[136px] cursor-pointer"
              title={`只看 @${item.author}`}
            >
              @{item.author}
            </button>
          ) : (
            <span>未标博主</span>
          )}
          {likesStr && (
            <>
              <span className="opacity-50">·</span>
              <span className="inline-flex items-center gap-0.5 shrink-0">
                <Heart className="w-3 h-3 opacity-70" />
                {likesStr}
              </span>
            </>
          )}
          {compactDate && (
            <>
              <span className="opacity-50">·</span>
              <span className="font-mono-num shrink-0" title={rawDate}>
                {compactDate}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 opacity-80 group-hover:opacity-100 transition-opacity">
          {onSendToPro && !item.is_demo && (
            <button
              type="button"
              data-card-send-to-pro="true"
              onClick={(e) => {
                e.stopPropagation();
                onSendToPro(item);
              }}
              title={item.pro_linked ? '已在 ClipPro 工作台（点击可一键直达 ClipPro）' : '一键送入 ClipPro（作为素材/对标零拷贝同步，保留知识库记录）'}
              aria-label="入 Pro"
              className={cn(
                'h-6 px-1.5 rounded-[6px] border inline-flex items-center gap-0.5 text-[10.5px] font-semibold cursor-pointer transition-colors',
                item.pro_linked
                  ? 'border-amber-500/60 bg-amber-500/18 text-amber-700 dark:text-amber-300 hover:bg-amber-500/28'
                  : 'border-amber-500/35 bg-amber-500/8 text-amber-700 dark:text-amber-300 hover:border-amber-500 hover:bg-amber-500/18'
              )}
            >
              <span>{item.pro_linked ? 'Pro' : '入Pro'}</span>
              <ArrowUpRight className="w-2.5 h-2.5" />
            </button>
          )}
          <button
            type="button"
            data-card-copy-core-idea="true"
            onClick={async (e) => {
              e.stopPropagation();
              const text = buildAgentCoreIdeaPrompt(item);
              await copyToClipboard(text);
              toast.success(`已复制《${item.title.slice(0, 18)}》的 AI 核心思想，直接发给 Agent 即可复用`);
            }}
            title="一键复制 AI 核心思想与重点（直接粘贴给 Agent 复用）"
            aria-label="一键复制 AI 核心思想"
            className="h-6 w-6 rounded-[6px] border border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:border-sky-500 hover:bg-sky-500/20 inline-flex items-center justify-center cursor-pointer"
          >
            <Sparkles className="w-3 h-3" />
          </button>
          {onSnoozeVideo && !item.is_demo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSnoozeVideo(item);
              }}
              title="看过了 / 暂不看（今天先收起，不删视频，默认重启复原）"
              aria-label="暂不看（先收起）"
              className="h-6 w-6 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] inline-flex items-center justify-center cursor-pointer"
            >
              <EyeOff className="w-3 h-3" />
            </button>
          )}
          {item.status !== 'todo' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onQuickStatus(item.id, 'todo');
              }}
              title="加入待实操"
              aria-label="加入待实操"
              className="h-6 w-6 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-todo)] hover:text-[var(--cv-todo)] inline-flex items-center justify-center cursor-pointer"
            >
              <Clock className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickStatus(item.id, item.status === 'done' ? 'inbox' : 'done');
            }}
            title={item.status === 'done' ? '恢复到待检阅' : '标记为已吸收'}
            className="h-6 px-2 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-done)] hover:text-[var(--cv-done)] inline-flex items-center gap-1 text-[11px] cursor-pointer"
          >
            <CheckCircle2 className="w-3 h-3" />
            <span>{item.status === 'done' ? '重审' : '已吸收'}</span>
          </button>
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              title="打开原视频"
              className="h-6 w-6 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] inline-flex items-center justify-center"
            >
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </footer>
    </article>
  );
});
