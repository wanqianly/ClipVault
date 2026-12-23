import * as React from 'react';
import { Dialog } from 'radix-ui';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  Gem,
  MoreHorizontal,
  Pencil,
  ShieldCheck,
  Sparkles,
  Star,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { FollowedCreator, VideoItem } from '@/lib/api';
import { cn, copyToClipboard, STATUS_LABELS } from '@/lib/utils';
import { formatItemMarkdown } from '@/lib/reading-helpers';
import { Button } from './ui/button';

interface ReadingDrawerHeaderProps {
  item: VideoItem;
  positionLabel: string;
  pMeta: { code: string; label: string; desc: string };
  url: string;
  isBenchmark: boolean;
  matchedCreator: FollowedCreator | null;
  copiedCoreIdea: boolean;
  distillMode: boolean;
  linkedDistilledCount: number;
  editMode: boolean;
  isSnoozed: boolean;
  onCloseWithParticles: () => void;
  onSafeStep: (dir: -1 | 1) => void;
  onToggleFollowCreator?: (item: VideoItem) => void;
  onNavigateToCreatorZone?: (creatorId: number) => void;
  onPatch: (id: number, patch: Record<string, unknown>) => void;
  onCopyCoreIdea: () => void;
  onToggleDistillMode: () => void;
  onToggleEditMode: () => void;
  onMoveToBenchmark?: (item: VideoItem) => void;
  onOpenSendToPro?: () => void;
  sendToProOpen?: boolean;
  onToggleSnoozeVideo?: (item: VideoItem) => void;
  onTrashWithMotion?: (item: VideoItem) => void;
}

export const ReadingDrawerHeader = React.memo(function ReadingDrawerHeader({
  item,
  positionLabel,
  pMeta,
  url,
  isBenchmark,
  matchedCreator,
  copiedCoreIdea,
  distillMode,
  linkedDistilledCount,
  editMode,
  isSnoozed,
  onCloseWithParticles,
  onSafeStep,
  onToggleFollowCreator,
  onNavigateToCreatorZone,
  onPatch,
  onCopyCoreIdea,
  onToggleDistillMode,
  onToggleEditMode,
  onMoveToBenchmark,
  onOpenSendToPro,
  sendToProOpen = false,
  onToggleSnoozeVideo,
  onTrashWithMotion,
}: ReadingDrawerHeaderProps) {
  const [moreOpen, setMoreOpen] = React.useState(false);
  const moreRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [moreOpen]);

  return (
    <header
      data-snap="header"
      className="cv-unfold-top h-[54px] px-4 border-b border-[var(--cv-border)] bg-[var(--cv-topbar)] flex items-center justify-between gap-3 shrink-0"
    >
      {/* Left: Back + Step + Clean Generous Title + Author + Penetration Badge */}
      <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
        <Button size="sm" variant="subtle" onClick={onCloseWithParticles} title="返回 (Esc)" className="shrink-0 whitespace-nowrap">
          <ArrowLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">返回</span>
        </Button>

        <div className="inline-flex items-center gap-0.5 shrink-0">
          <Button size="icon" variant="ghost" onClick={() => onSafeStep(-1)} title="上一条 (K)" className="h-7 w-7">
            <ChevronUp className="w-4 h-4" />
          </Button>
          <Button size="icon" variant="ghost" onClick={() => onSafeStep(1)} title="下一条 (J)" className="h-7 w-7">
            <ChevronDown className="w-4 h-4" />
          </Button>
          <span className="text-[11.5px] text-[var(--cv-ink-muted)] font-mono-num px-1 whitespace-nowrap">
            {positionLabel}
          </span>
        </div>

        <div className="h-4 w-px bg-[var(--cv-border)] shrink-0 hidden md:block" />

        <Dialog.Title className="font-editorial text-[15px] sm:text-[16px] font-bold text-[var(--cv-ink)] truncate min-w-[80px] flex-1 m-0">
          {item.title}
        </Dialog.Title>

        {item.author && (
          <div className="hidden lg:inline-flex items-center gap-1 shrink-0 min-w-0">
            <span className="text-[12px] text-[var(--cv-ink-2)] font-medium max-w-[100px] truncate">@{item.author}</span>
            {isBenchmark ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300 whitespace-nowrap shrink-0">
                <Flame className="w-3 h-3" />
                <span>对标域</span>
              </span>
            ) : (
              <>
                {onToggleFollowCreator && (
                  <button
                    type="button"
                    onClick={() => void onToggleFollowCreator(item)}
                    className={cn(
                      'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors whitespace-nowrap shrink-0',
                      matchedCreator
                        ? 'bg-[var(--cv-accent)] border-[var(--cv-accent)] text-[var(--cv-accent-ink)]'
                        : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)]'
                    )}
                  >
                    {matchedCreator ? <UserCheck className="w-3 h-3 shrink-0" /> : <UserPlus className="w-3 h-3 shrink-0" />}
                    <span>{matchedCreator ? '已关注' : '关注'}</span>
                  </button>
                )}
                {matchedCreator && onNavigateToCreatorZone && (
                  <button
                    type="button"
                    data-header-creator-zone="true"
                    onClick={() => onNavigateToCreatorZone(matchedCreator.id)}
                    className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                  >
                    专区 ↗
                  </button>
                )}
              </>
            )}
          </div>
        )}

        <span
          title={`${pMeta.label}：${pMeta.desc}`}
          className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-[var(--cv-done)]/30 bg-[var(--cv-done-soft)] text-[var(--cv-done)] whitespace-nowrap shrink-0"
        >
          <ShieldCheck className="w-3 h-3 shrink-0" />
          {pMeta.code}
        </span>
      </div>

      {/* Right: Decluttered 5-Action Primary Rail + Clean Overflow Menu */}
      <div data-header-actions="true" className="flex items-center gap-1.5 shrink-0">
        <select
          aria-label="切换阅览状态"
          data-header-status-select="true"
          value={item.status}
          onChange={(e) => {
            const nextSt = e.target.value as VideoItem['status'];
            if (nextSt === 'trash' && item.status !== 'trash' && onTrashWithMotion) {
              onTrashWithMotion(item);
            } else {
              onPatch(item.id, { status: nextSt });
              toast.success(`已切换为「${STATUS_LABELS[nextSt]}」`);
            }
          }}
          className="h-8 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[11.5px] font-semibold text-[var(--cv-ink)] cursor-pointer shrink-0 outline-none focus:border-[var(--cv-accent)]"
        >
          {(['inbox', 'todo', 'done', 'trash'] as const).map((st) => (
            <option key={st} value={st}>
              {st === 'trash' ? '回收' : STATUS_LABELS[st]}
            </option>
          ))}
        </select>

        {!item.is_demo && (
          <Button
            size="sm"
            variant={distillMode ? 'primary' : 'subtle'}
            data-distill-trigger="true"
            onClick={onToggleDistillMode}
            title="点击进入沉淀模式：左侧视频与AI讲解叠放，右侧展开个人沉淀笔记栏"
            className={cn(
              'whitespace-nowrap shrink-0',
              !distillMode &&
                linkedDistilledCount > 0 &&
                'border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:border-emerald-500'
            )}
          >
            <Gem className="w-3.5 h-3.5" />
            <span>
              {distillMode
                ? '退出沉淀'
                : linkedDistilledCount > 0
                  ? `已沉淀 (${linkedDistilledCount})`
                  : '沉淀笔记'}
            </span>
          </Button>
        )}

        {!item.is_demo && onOpenSendToPro && (
          <Button
            size="sm"
            variant={sendToProOpen ? 'primary' : 'subtle'}
            data-header-send-to-pro="true"
            onClick={onOpenSendToPro}
            title="看视频顺手入 Pro：设为对标、记当前时间点灵感或同步音轨到 ClipPro"
            className={cn(
              'whitespace-nowrap shrink-0',
              !sendToProOpen &&
                (item.pro_linked
                  ? 'border-amber-500/60 bg-amber-500/18 text-amber-700 dark:text-amber-300 hover:border-amber-500'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:border-amber-500')
            )}
          >
            <span>{item.pro_linked ? '已在 Pro' : '入 Pro'}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Button>
        )}

        {editMode && (
          <Button size="sm" variant="primary" onClick={onToggleEditMode} className="whitespace-nowrap shrink-0">
            <Pencil className="w-3.5 h-3.5" />
            <span>退出编辑</span>
          </Button>
        )}

        <Button
          size="icon"
          variant="subtle"
          onClick={() => {
            onPatch(item.id, { starred: !item.starred });
            toast.success(item.starred ? '已取消标星' : '已加入标星精选');
          }}
          title={item.starred ? '取消标星 (S)' : '加入标星 (S)'}
          aria-label="标星"
          className="h-8 w-8 shrink-0"
        >
          <Star className={cn('w-3.5 h-3.5', item.starred && 'fill-amber-500 text-amber-500')} />
        </Button>

        {/* Clean Frosted Overflow Menu for Secondary Actions */}
        <div ref={moreRef} className="relative shrink-0">
          <Button
            size="icon"
            variant="subtle"
            onClick={() => setMoreOpen((v) => !v)}
            title="更多操作（核心思想 / 编辑卡片 / 复制 MD / 原视频）"
            aria-label="更多操作"
            className="h-8 w-8 shrink-0"
          >
            <MoreHorizontal className="w-4 h-4" />
          </Button>

          {moreOpen && (
            <div className="absolute right-0 top-10 z-50 w-[204px] p-1.5 rounded-[12px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] shadow-2xl space-y-0.5 text-[12px]">
              <button
                type="button"
                data-copy-core-idea="true"
                onClick={() => {
                  onCopyCoreIdea();
                  setMoreOpen(false);
                }}
                className="w-full h-8 px-2.5 rounded-[8px] hover:bg-[var(--cv-hover)] flex items-center gap-2 text-left text-sky-600 dark:text-sky-300 font-semibold cursor-pointer"
              >
                {copiedCoreIdea ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{copiedCoreIdea ? '已复制核心思想' : '复制核心思想给 Agent'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleEditMode();
                  setMoreOpen(false);
                }}
                className="w-full h-8 px-2.5 rounded-[8px] hover:bg-[var(--cv-hover)] flex items-center gap-2 text-left text-[var(--cv-ink)] cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-[var(--cv-ink-muted)]" />
                <span>{editMode ? '取消编辑卡片' : '编辑这张卡片'}</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  await copyToClipboard(formatItemMarkdown(item));
                  toast.success('已复制完整 Markdown 笔记');
                  setMoreOpen(false);
                }}
                className="w-full h-8 px-2.5 rounded-[8px] hover:bg-[var(--cv-hover)] flex items-center gap-2 text-left text-[var(--cv-ink)] cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[var(--cv-ink-muted)]" />
                <span>复制完整 Markdown</span>
              </button>

              {!isBenchmark && !item.is_demo && onMoveToBenchmark && !onOpenSendToPro && (
                <button
                  type="button"
                  onClick={() => {
                    void onMoveToBenchmark(item);
                    setMoreOpen(false);
                  }}
                  className="w-full h-8 px-2.5 rounded-[8px] hover:bg-[var(--cv-hover)] flex items-center gap-2 text-left text-amber-600 dark:text-amber-300 cursor-pointer"
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span>划入对标拆解</span>
                </button>
              )}

              {onToggleSnoozeVideo && !item.is_demo && !isBenchmark && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleSnoozeVideo(item);
                    setMoreOpen(false);
                  }}
                  className="w-full h-8 px-2.5 rounded-[8px] hover:bg-[var(--cv-hover)] flex items-center gap-2 text-left text-[var(--cv-ink)] cursor-pointer"
                >
                  {isSnoozed ? <Eye className="w-3.5 h-3.5 text-[var(--cv-ink-muted)]" /> : <EyeOff className="w-3.5 h-3.5 text-[var(--cv-ink-muted)]" />}
                  <span>{isSnoozed ? '恢复显示此条' : '先略过（今天收起）'}</span>
                </button>
              )}

              {url && (
                <>
                  <div className="my-1 h-px bg-[var(--cv-border)]" />
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMoreOpen(false)}
                    className="w-full h-8 px-2.5 rounded-[8px] hover:bg-[var(--cv-hover)] flex items-center justify-between gap-2 text-[var(--cv-ink-2)] hover:text-[var(--cv-accent)]"
                  >
                    <span>打开原平台视频</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </>
              )}
            </div>
          )}
        </div>

        <Dialog.Close asChild>
          <Button size="icon" variant="ghost" aria-label="关闭放映室" className="shrink-0">
            <X className="w-4 h-4" />
          </Button>
        </Dialog.Close>
      </div>
    </header>
  );
});
