import * as React from 'react';
import { Dialog } from 'radix-ui';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  Gem,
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
  onToggleSnoozeVideo,
  onTrashWithMotion,
}: ReadingDrawerHeaderProps) {
  return (
    <header
      data-snap="header"
      className="cv-unfold-top h-[54px] px-4 border-b border-[var(--cv-border)] bg-[var(--cv-topbar)] flex items-center justify-between gap-3 shrink-0"
    >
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

        <Dialog.Title className="font-editorial text-[15px] sm:text-[16px] font-bold text-[var(--cv-ink)] truncate min-w-[48px] flex-1 m-0">
          {item.title}
        </Dialog.Title>

        {item.author && (
          <div className="hidden lg:inline-flex items-center gap-1 shrink-0 min-w-0">
            <span className="text-[12px] text-[var(--cv-ink-2)] font-medium max-w-[92px] truncate">@{item.author}</span>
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
                    <span className="hidden 2xl:inline">{matchedCreator ? '已重点关注' : '重点关注'}</span>
                    <span className="2xl:hidden">{matchedCreator ? '已关注' : '关注'}</span>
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

      <div data-header-actions="true" className="flex items-center gap-1.5 shrink-0">
        <div className="hidden 2xl:inline-flex items-center p-0.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)] shrink-0">
          {(['inbox', 'todo', 'done', 'trash'] as const).map((st) => {
            const active = item.status === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => {
                  if (st === 'trash' && item.status !== 'trash' && onTrashWithMotion) {
                    onTrashWithMotion(item);
                  } else {
                    onPatch(item.id, { status: st });
                    toast.success(`已切换为「${STATUS_LABELS[st]}」`);
                  }
                }}
                className={cn(
                  'h-6.5 px-2 rounded-[6px] text-[11.5px] font-medium cursor-pointer transition-all whitespace-nowrap shrink-0',
                  active
                    ? 'bg-[var(--cv-ink)] text-[var(--cv-surface)] font-semibold'
                    : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                )}
              >
                {st === 'trash' ? '回收' : STATUS_LABELS[st]}
              </button>
            );
          })}
        </div>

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
          className="inline-flex 2xl:hidden h-8 px-2 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[11.5px] font-semibold text-[var(--cv-ink)] cursor-pointer shrink-0"
        >
          {(['inbox', 'todo', 'done', 'trash'] as const).map((st) => (
            <option key={st} value={st}>
              {st === 'trash' ? '回收' : STATUS_LABELS[st]}
            </option>
          ))}
        </select>

        {isBenchmark && (
          <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border border-amber-500/40 bg-amber-500/12 text-amber-700 dark:text-amber-300 whitespace-nowrap shrink-0">
            <Flame className="w-3 h-3" />
            复利工作站
          </span>
        )}

        <Button
          size="sm"
          variant="subtle"
          data-copy-core-idea="true"
          onClick={onCopyCoreIdea}
          title="一键复制该视频的 AI 核心思想、重点框架与避坑清单，直接粘贴发给你的 AI Agent 复用执行"
          className="border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:border-sky-500 whitespace-nowrap shrink-0"
        >
          {copiedCoreIdea ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
          <span>{copiedCoreIdea ? '已复制' : '核心思想'}</span>
        </Button>

        {!item.is_demo && (
          <Button
            size="sm"
            variant={distillMode ? 'primary' : 'subtle'}
            data-distill-trigger="true"
            onClick={onToggleDistillMode}
            title="点击进入沉淀模式：左侧视频与AI讲解叠放（点底层随时上浮），右侧展开你的独立沉淀笔记栏"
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

        <Button size="sm" variant={editMode ? 'primary' : 'subtle'} onClick={onToggleEditMode} className="whitespace-nowrap shrink-0">
          <Pencil className="w-3.5 h-3.5" />
          <span>{editMode ? '取消编辑' : '编辑'}</span>
        </Button>

        {!isBenchmark && !item.is_demo && onMoveToBenchmark && (
          <Button
            size="sm"
            variant="subtle"
            onClick={() => void onMoveToBenchmark(item)}
            title="划入「复利视频工作站」进行爆款拆解（自动从普通库隐身）"
            className="whitespace-nowrap shrink-0"
          >
            <Flame className="w-3.5 h-3.5 text-amber-500" />
            <span className="hidden 2xl:inline">复利拆解</span>
          </Button>
        )}

        {onToggleSnoozeVideo && !item.is_demo && !isBenchmark && (
          <Button
            size="sm"
            variant="subtle"
            onClick={() => onToggleSnoozeVideo(item)}
            title={isSnoozed ? '恢复显示这条视频' : '看过了，今天先收起（不删视频，默认重启复原）'}
            className="whitespace-nowrap shrink-0"
          >
            {isSnoozed ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden 2xl:inline">{isSnoozed ? '恢复' : '先略过'}</span>
          </Button>
        )}

        <Button
          size="sm"
          variant="subtle"
          onClick={() => {
            onPatch(item.id, { starred: !item.starred });
            toast.success(item.starred ? '已取消标星' : '已加入标星精选');
          }}
          title="标星 (S)"
          className="whitespace-nowrap shrink-0"
        >
          <Star className={cn('w-3.5 h-3.5', item.starred && 'fill-amber-500 text-amber-500')} />
          <span className="hidden 2xl:inline">{item.starred ? '已标星' : '标星'}</span>
        </Button>

        <Button
          size="sm"
          variant="subtle"
          onClick={async () => {
            await copyToClipboard(formatItemMarkdown(item));
            toast.success('已复制完整 Markdown 笔记');
          }}
          title="复制完整 Markdown"
          className="whitespace-nowrap shrink-0"
        >
          <Copy className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">MD</span>
        </Button>

        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] text-[12px] text-[var(--cv-ink-2)] hover:text-[var(--cv-accent)] font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <span className="hidden xl:inline">原视频</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}

        <Dialog.Close asChild>
          <Button size="icon" variant="ghost" aria-label="关闭放映室" className="shrink-0">
            <X className="w-4 h-4" />
          </Button>
        </Dialog.Close>
      </div>
    </header>
  );
});
