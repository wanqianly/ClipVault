import * as React from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  BookOpenText,
  Check,
  Copy,
  FileText,
  FolderOpen,
  Link,
  Loader2,
  MessageSquare,
  Pencil,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import type { VideoItem } from '@/lib/api';
import {
  cn,
  copyToClipboard,
  formatCompactNum,
  HOOK_TYPE_META,
  parseTimecodeToSeconds,
  PLATFORM_META,
} from '@/lib/utils';
import {
  formatClock,
  type ParsedChapter,
  type TranscriptLine,
} from '@/lib/reading-helpers';
import { Button } from './ui/button';
import { CardEditDeck, type CardEditFormState, type EditSectionId } from './CardEditDeck';

type StudioTabId = 'deconstruct' | 'highlights' | 'explainer' | 'comments' | 'transcript';

interface ReadingCompanionDeckProps {
  item: VideoItem;
  distillMode: boolean;
  stackFront: 'video' | 'companion';
  onSetStackFront: (front: 'video' | 'companion') => void;
  isBasicFx: boolean;
  isBenchmark: boolean;
  pMeta: { code: string; label: string; desc: string };
  editMode: boolean;
  editInitialForm: CardEditFormState;
  editForm: CardEditFormState;
  editSection: EditSectionId;
  onEditSectionChange: (sec: EditSectionId) => void;
  onEditFormChange: React.Dispatch<React.SetStateAction<CardEditFormState>>;
  rememberStyle: boolean;
  onRememberStyleChange: (val: boolean) => void;
  savingEdit: boolean;
  effectiveTimeSec: number;
  onRequestSaveEdit: () => void;
  onRequestExitEdit: () => void;
  onResetEditForm: () => void;
  onOpenEditMode: (item: VideoItem, section: EditSectionId) => void;
  activeTab: StudioTabId;
  onSetActiveTab: (tab: StudioTabId) => void;
  tabRefs: React.MutableRefObject<Record<string, HTMLButtonElement | null>>;
  chapterRefs: React.MutableRefObject<Record<number, HTMLButtonElement | null>>;
  lyricRefs: React.MutableRefObject<Record<number, HTMLButtonElement | null>>;
  parsedChapters: ParsedChapter[];
  activeChapterIdx: number;
  currentChapter: ParsedChapter | null;
  currentLyric: TranscriptLine | null;
  transcriptLines: TranscriptLine[];
  filteredTranscript: TranscriptLine[];
  activeTranscriptIdx: number;
  transcriptQuery: string;
  onSetTranscriptQuery: (q: string) => void;
  commentsCount: number;
  doneSteps: number;
  stepPct: number;
  copiedCoreIdea: boolean;
  onCopyCoreIdea: () => void;
  deconstructing: boolean;
  onRunDeconstruct: () => void;
  onCopyRemixPack: () => void;
  onRevealLocalAsset: () => void;
  onMoveToVault?: (item: VideoItem) => void;
  onSeekToSeconds: (sec: number, autoPlay?: boolean) => void;
  onToggleStep: (idx: number) => void;
  onJumpRelated: (id: number) => void;
  notesDraft: string;
  onNotesChange: (val: string) => void;
  saveState: '' | 'saving' | 'saved';
  autoFollow: boolean;
  onToggleAutoFollow: () => void;
  onRequestDelete: () => void;
}

export function ReadingCompanionDeck({
  item,
  distillMode,
  stackFront,
  onSetStackFront,
  isBasicFx,
  isBenchmark,
  pMeta,
  editMode,
  editInitialForm,
  editForm,
  editSection,
  onEditSectionChange,
  onEditFormChange,
  rememberStyle,
  onRememberStyleChange,
  savingEdit,
  effectiveTimeSec,
  onRequestSaveEdit,
  onRequestExitEdit,
  onResetEditForm,
  onOpenEditMode,
  activeTab,
  onSetActiveTab,
  tabRefs,
  chapterRefs,
  lyricRefs,
  parsedChapters,
  activeChapterIdx,
  currentChapter,
  currentLyric,
  transcriptLines,
  filteredTranscript,
  activeTranscriptIdx,
  transcriptQuery,
  onSetTranscriptQuery,
  commentsCount,
  doneSteps,
  stepPct,
  copiedCoreIdea,
  onCopyCoreIdea,
  deconstructing,
  onRunDeconstruct,
  onCopyRemixPack,
  onRevealLocalAsset,
  onMoveToVault,
  onSeekToSeconds,
  onToggleStep,
  onJumpRelated,
  notesDraft,
  onNotesChange,
  saveState,
  autoFollow,
  onToggleAutoFollow,
  onRequestDelete,
}: ReadingCompanionDeckProps) {
  return (
    <motion.aside
      data-tour="cinema-notes"
      data-snap="right-pane"
      data-stack-card="companion"
      animate={
        distillMode
          ? stackFront === 'companion'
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
              zIndex: stackFront === 'companion' ? 20 : 10,
              height: 'calc(100% - 70px)',
              transformOrigin: 'top center',
            }
          : undefined
      }
      className={cn(
        'flex flex-col min-h-0 bg-[var(--cv-surface-elevated)] overflow-hidden',
        distillMode
          ? cn(
              'absolute inset-x-3 top-3 rounded-[16px] border',
              stackFront === 'companion'
                ? 'border-[var(--cv-border-strong)] shadow-[0_22px_50px_-14px_rgba(0,0,0,0.34)]'
                : 'border-[var(--cv-border)] shadow-md hover:border-[var(--cv-accent)]/60'
            )
          : ''
      )}
    >
      {/* Precision 52px Stack Handle Bar on Top of AI Companion Panel */}
      {distillMode && (
        <div
          role="button"
          tabIndex={0}
          data-stack-peek="companion"
          onClick={() => onSetStackFront('companion')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSetStackFront('companion');
            }
          }}
          className={cn(
            'h-[52px] px-3 border-b border-[var(--cv-border)] flex items-center justify-between gap-2 shrink-0 select-none transition-colors cursor-pointer',
            stackFront === 'companion'
              ? 'bg-[var(--cv-topbar)]'
              : 'bg-gradient-to-r from-amber-500/12 via-[var(--cv-surface-elevated)] to-[var(--cv-surface-elevated)] hover:from-amber-500/20'
          )}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--cv-ink)] shrink-0">
              <BookOpenText className="w-3.5 h-3.5 text-amber-500" />
              <span>AI 讲解 · 口播逐字稿</span>
            </span>
            {(currentChapter?.text || currentLyric?.text) && (
              <span className="text-[11px] text-[var(--cv-ink-2)] truncate">
                {currentChapter?.tc || currentLyric?.tc ? `[${currentChapter?.tc || currentLyric?.tc}] ` : ''}
                {currentChapter?.text || currentLyric?.text}
              </span>
            )}
          </div>
          <span
            className={cn(
              'px-2 py-0.5 rounded-full text-[10.5px] font-semibold shrink-0',
              stackFront === 'companion'
                ? 'bg-[var(--cv-inset)] text-[var(--cv-ink-muted)]'
                : 'bg-amber-500 text-white shadow-xs'
            )}
          >
            {stackFront === 'companion' ? '当前顶层' : '点击上浮 ⇅'}
          </span>
        </div>
      )}

      {editMode ? (
        <CardEditDeck
          initialForm={editInitialForm}
          form={editForm}
          section={editSection}
          onSectionChange={onEditSectionChange}
          onChange={onEditFormChange}
          rememberStyle={rememberStyle}
          onRememberStyleChange={onRememberStyleChange}
          currentTimeLabel={formatClock(effectiveTimeSec)}
          saving={savingEdit}
          onRequestSave={onRequestSaveEdit}
          onRequestCancel={onRequestExitEdit}
          onResetForm={onResetEditForm}
        />
      ) : (
        <>
          {/* Sticky Top Memory Hook + 4/5 Companion Tabs */}
          <div className="p-4 pb-3 border-b border-[var(--cv-border)] space-y-3 shrink-0">
            {item.tldr && (
              <div
                data-snap="hook-card"
                className="group/hook relative px-3.5 py-2.5 rounded-[11px] border border-[var(--cv-border)]"
                style={{
                  backgroundColor: 'color-mix(in oklab, var(--pigment) 7%, var(--cv-inset))',
                  borderLeft: '3.5px solid var(--pigment)',
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--cv-ink-muted)]">
                    核心记忆钩子
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={onCopyCoreIdea}
                      title="一键复制整片 AI 核心思想与重点框架，直接发给 Agent 复用"
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-medium text-sky-700 dark:text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 cursor-pointer transition-colors"
                    >
                      {copiedCoreIdea ? <Check className="w-2.5 h-2.5" /> : <Sparkles className="w-2.5 h-2.5" />}
                      <span>{copiedCoreIdea ? '已复制' : '复制核心思想给 Agent'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenEditMode(item, 'basic')}
                      title="直接编辑基础标题与记忆钩子"
                      className="opacity-0 group-hover/hook:opacity-100 focus-visible:opacity-100 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] text-[var(--cv-accent)] hover:bg-[var(--cv-surface)] cursor-pointer transition-opacity"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                      <span>改这里</span>
                    </button>
                  </div>
                </div>
                <p className="m-0 text-[13.5px] font-semibold leading-snug text-[var(--cv-ink)]">
                  {item.tldr}
                </p>
              </div>
            )}

            <div
              data-snap="tabs"
              role="tablist"
              aria-label="伴读知识分栏"
              onKeyDown={(e) => {
                const order: StudioTabId[] = isBenchmark
                  ? ['deconstruct', 'highlights', 'explainer', 'comments', 'transcript']
                  : ['highlights', 'explainer', 'comments', 'transcript'];
                const idx = order.indexOf(activeTab);
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  const next = order[(idx + 1) % order.length];
                  onSetActiveTab(next);
                  tabRefs.current[next]?.focus();
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const next = order[(idx - 1 + order.length) % order.length];
                  onSetActiveTab(next);
                  tabRefs.current[next]?.focus();
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  onSetActiveTab(order[0]);
                  tabRefs.current[order[0]]?.focus();
                } else if (e.key === 'End') {
                  e.preventDefault();
                  onSetActiveTab(order[order.length - 1]);
                  tabRefs.current[order[order.length - 1]]?.focus();
                }
              }}
              className={cn(
                'grid p-0.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]',
                isBenchmark ? 'grid-cols-5' : 'grid-cols-4'
              )}
            >
              {[
                ...(isBenchmark ? [{ id: 'deconstruct', label: '✦ 拆解', count: 0 }] : []),
                { id: 'highlights', label: '重点讲解', count: parsedChapters.length },
                { id: 'explainer', label: '通俗解读', count: 0 },
                { id: 'comments', label: '评论热评', count: commentsCount },
                { id: 'transcript', label: '同步逐字稿', count: 0 },
              ].map((tb) => {
                const active = activeTab === tb.id;
                return (
                  <button
                    key={tb.id}
                    id={`cv-studio-tab-${tb.id}`}
                    ref={(el) => {
                      tabRefs.current[tb.id] = el;
                    }}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    onClick={() => onSetActiveTab(tb.id as StudioTabId)}
                    className={cn(
                      'cv-studio-tab relative z-10 h-8.5 px-1.5 rounded-[8px] text-[12px] font-medium cursor-pointer transition-colors truncate border border-transparent',
                      active
                        ? 'text-[var(--cv-ink)] font-semibold'
                        : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)]'
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="cv-studio-tab-pill"
                        transition={{ type: 'spring', stiffness: 430, damping: 25, mass: 0.74 }}
                        className="absolute inset-0 -z-10 rounded-[8px] bg-[var(--cv-surface-elevated)] border border-[var(--cv-border)] shadow-xs"
                      />
                    )}
                    {tb.label}
                    {tb.count > 0 && (
                      <span className="ml-1 font-mono-num text-[10.5px] opacity-70">{tb.count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Independent Scrollable Reading Deck */}
          <div
            role="tabpanel"
            aria-labelledby={`cv-studio-tab-${activeTab}`}
            className="cv-scroller flex-1 min-h-0 overflow-y-auto p-4 space-y-4"
          >
            {activeTab === 'deconstruct' && isBenchmark && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap p-2.5 rounded-[11px] border border-amber-500/30 bg-amber-500/8">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Button size="sm" variant="primary" onClick={onCopyRemixPack} className="h-7.5 px-2.5 text-[11.5px]">
                      <Copy className="w-3.5 h-3.5" />
                      <span>一键复制复刻素材包</span>
                    </Button>
                    <Button size="sm" variant="subtle" onClick={onRevealLocalAsset} className="h-7.5 px-2.5 text-[11.5px]" title="在资源管理器中直接打开视频/关键帧所在文件夹">
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>打开素材位置</span>
                    </Button>
                    <Button size="sm" variant="subtle" disabled={deconstructing} onClick={onRunDeconstruct} className="h-7.5 px-2.5 text-[11.5px]">
                      {deconstructing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5 text-amber-500" />}
                      <span>{item.deconstruct ? '重新拆解' : '立即一键拆解'}</span>
                    </Button>
                  </div>
                  {onMoveToVault && (
                    <button
                      type="button"
                      onClick={() => void onMoveToVault(item)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] hover:bg-[var(--cv-surface)] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>移回普通库</span>
                    </button>
                  )}
                </div>

                {item.deconstruct ? (
                  <>
                    <section className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--cv-ink-muted)] inline-flex items-center gap-1">
                          <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                          黄金 3 秒钩子公式
                        </span>
                        {item.deconstruct.hook_type && (
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-bold"
                            style={{
                              color: HOOK_TYPE_META[item.deconstruct.hook_type]?.color || 'var(--cv-accent)',
                              backgroundColor: HOOK_TYPE_META[item.deconstruct.hook_type]?.bg || 'var(--cv-accent-soft)',
                            }}
                          >
                            {item.deconstruct.hook_type}
                          </span>
                        )}
                      </div>
                      {item.deconstruct.hook_line && (
                        <div className="text-[13.5px] font-bold text-[var(--cv-ink)] leading-snug">
                          “{item.deconstruct.hook_line}”
                        </div>
                      )}
                      {item.deconstruct.hook_why && (
                        <p className="m-0 text-[12px] text-[var(--cv-ink-2)] leading-relaxed">
                          {item.deconstruct.hook_why}
                        </p>
                      )}
                    </section>

                    {item.deconstruct.viral_drivers?.length > 0 && (
                      <section className="space-y-1.5">
                        <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                          爆款底层驱动力
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {item.deconstruct.viral_drivers.map((drv, idx) => (
                            <span
                              key={idx}
                              className="px-2.5 py-1 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)]"
                            >
                              • {drv}
                            </span>
                          ))}
                        </div>
                      </section>
                    )}

                    {item.deconstruct.pacing_segments?.length > 0 && (
                      <section className="space-y-2">
                        <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                          叙事节奏逐段拆解（点击秒跳原片）
                        </div>
                        <div className="space-y-1.5">
                          {item.deconstruct.pacing_segments.map((seg, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => onSeekToSeconds(parseTimecodeToSeconds(seg.start), true)}
                              className="w-full text-left p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/70 hover:border-[var(--cv-accent)] transition-colors cursor-pointer space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2 text-[11.5px]">
                                <span className="font-bold text-[var(--cv-ink)]">{seg.phase}</span>
                                <span className="font-mono-num text-[11px] text-[var(--cv-accent)] font-semibold">
                                  {seg.start} – {seg.end}
                                </span>
                              </div>
                              <p className="m-0 text-[12.5px] text-[var(--cv-ink-2)] leading-relaxed">{seg.summary}</p>
                            </button>
                          ))}
                        </div>
                      </section>
                    )}

                    {item.deconstruct.comment_topics?.length > 0 && (
                      <section className="space-y-1.5">
                        <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                          评论区衍生选题矿山
                        </div>
                        <div className="space-y-1.5">
                          {item.deconstruct.comment_topics.map((tp, idx) => (
                            <div
                              key={idx}
                              className="p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center justify-between gap-2 text-[12px]"
                            >
                              <span className="text-[var(--cv-ink)]">{tp}</span>
                              <button
                                type="button"
                                onClick={async () => {
                                  await copyToClipboard(tp);
                                  toast.success('已复制选题灵感');
                                }}
                                className="text-[11px] text-[var(--cv-accent)] hover:underline shrink-0 cursor-pointer"
                              >
                                复制
                              </button>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {item.deconstruct.remix_skeleton && (
                      <section className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                            可直接换血的二创口播骨架
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              await copyToClipboard(item.deconstruct?.remix_skeleton || '');
                              toast.success('已复制二创口播骨架');
                            }}
                            className="text-[11px] text-[var(--cv-accent)] hover:underline cursor-pointer"
                          >
                            复制骨架
                          </button>
                        </div>
                        <pre className="m-0 p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12px] whitespace-pre-wrap leading-relaxed text-[var(--cv-ink)] font-sans">
                          {item.deconstruct.remix_skeleton}
                        </pre>
                      </section>
                    )}
                  </>
                ) : (
                  <div className="p-8 rounded-[14px] border border-dashed border-[var(--cv-border)] text-center space-y-3">
                    <div className="text-[13.5px] font-bold text-[var(--cv-ink)]">尚未生成爆款结构拆解</div>
                    <p className="text-[12px] text-[var(--cv-ink-muted)] m-0">
                      点击上方「立即一键拆解」，系统会自动提炼黄金 3 秒钩子、叙事节奏色带、评论区衍生选题与可直接复刻的二创骨架。
                    </p>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'highlights' && (
              <>
                {parsedChapters.length > 0 ? (
                  <section className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                      <span>时间轴重点讲解（播到哪段亮哪段 · 点击跳播）</span>
                      <button
                        type="button"
                        onClick={() => onOpenEditMode(item, 'points')}
                        className="inline-flex items-center gap-1 text-[10.5px] font-medium normal-case text-[var(--cv-accent)] hover:underline cursor-pointer"
                      >
                        <Pencil className="w-2.5 h-2.5" />
                        <span>编辑重点</span>
                      </button>
                    </div>
                    <div className="space-y-2">
                      {parsedChapters.map((ch) => {
                        const active = ch.idx === activeChapterIdx;
                        return (
                          <button
                            key={ch.idx}
                            data-snap="note-card"
                            ref={(el) => {
                              chapterRefs.current[ch.idx] = el;
                            }}
                            type="button"
                            onClick={() => {
                              if (ch.timeSec !== null) onSeekToSeconds(ch.timeSec, true);
                            }}
                            className={cn(
                              'w-full text-left rounded-[11px] border p-3 transition-all',
                              ch.timeSec !== null ? 'cursor-pointer' : 'cursor-default',
                              active
                                ? 'border-[var(--cv-accent)] shadow-xs'
                                : 'border-[var(--cv-border)] bg-[var(--cv-inset)]/65 hover:border-[var(--cv-border-strong)]'
                            )}
                            style={
                              active
                                ? {
                                    backgroundColor: 'color-mix(in oklab, var(--cv-accent) 9%, var(--cv-surface))',
                                    boxShadow: 'inset 3px 0 0 var(--cv-accent)',
                                  }
                                : undefined
                            }
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2 min-w-0">
                                {ch.tc && (
                                  <span className="font-mono-num shrink-0 mt-0.5 px-1.5 py-0.5 rounded-[6px] text-[11px] font-bold bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-accent)]">
                                    {ch.tc}
                                  </span>
                                )}
                                <p className="m-0 text-[13px] leading-relaxed text-[var(--cv-ink)]">
                                  {ch.text}
                                </p>
                              </div>
                              {active && (
                                <span className="shrink-0 text-[10.5px] font-bold text-[var(--cv-accent)] whitespace-nowrap mt-0.5">
                                  ● 正在讲
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ) : (
                  <div className="p-4 rounded-[12px] border border-dashed border-[var(--cv-border)] text-[12.5px] text-[var(--cv-ink-muted)] text-center">
                    暂未拆分重点讲解，可切换到「通俗解读」或「同步逐字稿」查看完整信息。
                  </div>
                )}

                {item.pitfalls && (
                  <details className="group/pit rounded-[12px] border border-amber-500/35 bg-[var(--cv-todo-soft)]/55 overflow-hidden">
                    <summary className="px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--cv-todo)] cursor-pointer flex items-center justify-between gap-2 select-none list-none">
                      <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">前提限制与避坑提醒：{item.pitfalls}</span>
                      </span>
                      <span className="text-[11px] shrink-0 opacity-85 group-open/pit:hidden">展开 ▾</span>
                      <span className="text-[11px] shrink-0 opacity-85 hidden group-open/pit:inline">收起 ▴</span>
                    </summary>
                    <div className="px-3.5 pb-3 pt-2 text-[12.5px] text-[var(--cv-ink)] leading-relaxed border-t border-amber-500/20 whitespace-pre-wrap">
                      {item.pitfalls}
                    </div>
                  </details>
                )}

                {item.steps.length > 0 && (
                  <section className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                      <span>实操清单（边看边打勾）</span>
                      <span className="font-mono-num text-[var(--cv-done)]">
                        {doneSteps} / {item.steps.length}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--cv-inset)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--cv-done)] transition-all duration-300"
                        style={{ width: `${stepPct}%` }}
                      />
                    </div>
                    <div className="space-y-1.5">
                      {item.steps.map((st, idx) => {
                        const checked = item.checklist_done.includes(idx);
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => onToggleStep(idx)}
                            className={cn(
                              'w-full text-left flex items-start gap-2.5 p-2.5 rounded-[10px] border text-[12.5px] cursor-pointer transition-colors',
                              checked
                                ? 'border-[var(--cv-done)]/35 bg-[var(--cv-done-soft)]/40 text-[var(--cv-ink-muted)] line-through'
                                : 'border-[var(--cv-border)] bg-[var(--cv-inset)]/60 text-[var(--cv-ink)] hover:border-[var(--cv-done)]'
                            )}
                          >
                            <span
                              className={cn(
                                'w-4 h-4 mt-0.5 rounded-[5px] border flex items-center justify-center shrink-0',
                                checked
                                  ? 'bg-[var(--cv-done)] border-[var(--cv-done)] text-white'
                                  : 'border-[var(--cv-border-strong)] bg-[var(--cv-surface)]'
                              )}
                            >
                              {checked && <Check className="w-3 h-3" />}
                            </span>
                            <span className="leading-relaxed">{idx + 1}. {st}</span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {item.resources.length > 0 && (
                  <section className="space-y-2">
                    <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                      提及工具 / 开源仓库 / 链接（点击复制）
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {item.resources.map((res, idx) => (
                        <button
                          key={`${res}-${idx}`}
                          type="button"
                          onClick={async () => {
                            await copyToClipboard(res);
                            toast.success(`已复制：${res}`);
                          }}
                          className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] text-[12px] text-[var(--cv-ink)] cursor-pointer transition-colors"
                        >
                          <Link className="w-3 h-3 shrink-0 opacity-65" />
                          <span className="truncate">{res}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}

            {activeTab === 'explainer' && (
              <>
                {item.plain_explainer ? (
                  <section className="rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/70 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--cv-accent)]">
                        <BookOpenText className="w-4 h-4" />
                        <span>Agent 通俗解读与背景补充</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenEditMode(item, 'notes')}
                        className="inline-flex items-center gap-1 text-[11px] text-[var(--cv-accent)] hover:underline cursor-pointer"
                      >
                        <Pencil className="w-2.5 h-2.5" />
                        <span>编辑解读</span>
                      </button>
                    </div>
                    <p className="m-0 text-[13.5px] leading-[1.75] text-[var(--cv-ink)] whitespace-pre-wrap">
                      {item.plain_explainer}
                    </p>
                  </section>
                ) : (
                  <div className="p-5 rounded-[12px] border border-dashed border-[var(--cv-border)] text-center text-[12.5px] text-[var(--cv-ink-muted)]">
                    该条目暂无通俗解读，可点右上角「编辑」补充，或在 Agent 对话框里让它结合你的背景帮你拆解。
                  </div>
                )}

                {item.extra_notes && (
                  <section className="rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] p-3.5 space-y-1">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--cv-ink-muted)]">
                      补充备注
                    </div>
                    <p className="m-0 text-[12.5px] leading-relaxed text-[var(--cv-ink-2)] whitespace-pre-wrap">
                      {item.extra_notes}
                    </p>
                  </section>
                )}

                <section className="rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 p-3.5 text-[12px] text-[var(--cv-ink-2)] space-y-1">
                  <div className="font-semibold text-[var(--cv-ink)]">
                    穿透证据：{pMeta.code} {pMeta.label}（价值分 {item.value_score || 0}）
                  </div>
                  <div>{item.penetration_note || pMeta.desc}</div>
                </section>

                {item.related && item.related.length > 0 && (
                  <section className="space-y-2">
                    <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                      库内关联视频（一点直跳）
                    </div>
                    <div className="space-y-1.5">
                      {item.related.map((rel) => (
                        <button
                          key={rel.id}
                          type="button"
                          onClick={() => onJumpRelated(rel.id)}
                          className="w-full text-left p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/60 hover:border-[var(--cv-accent)] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-[var(--cv-ink)] truncate">
                              {rel.title}
                            </div>
                            <div className="text-[11.5px] text-[var(--cv-ink-muted)]">
                              @{rel.author || '未知'} · {PLATFORM_META[rel.platform]?.short || '抖音'}
                              {rel.rating > 0 ? ` · ★${rel.rating}.0` : ''}
                            </div>
                          </div>
                          <span className="text-[11.5px] font-semibold text-[var(--cv-accent)] shrink-0">查看 →</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}

            {activeTab === 'comments' && (
              <>
                {item.comment_highlights && (
                  <section
                    className="rounded-[12px] border p-3.5 space-y-1.5"
                    style={{
                      borderColor: 'color-mix(in oklab, var(--cv-accent) 32%, var(--cv-border))',
                      backgroundColor: 'color-mix(in oklab, var(--cv-accent) 7%, var(--cv-inset))',
                    }}
                  >
                    <div className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--cv-accent)]">
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>AI 提炼 · 评论区精华与避坑补充</span>
                    </div>
                    <p className="m-0 text-[13px] leading-relaxed text-[var(--cv-ink)] whitespace-pre-wrap">
                      {item.comment_highlights}
                    </p>
                  </section>
                )}

                {item.comments && item.comments.length > 0 ? (
                  <section className="space-y-2">
                    <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                      抓取到的原始高赞热评（{item.comments.length} 条）
                    </div>
                    <div className="space-y-2">
                      {item.comments.map((cm, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/65 space-y-1.5 text-[12.5px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--cv-ink)] flex items-center gap-1.5 truncate">
                              <span className="truncate">{cm.user || '网友'}</span>
                              {cm.is_pinned && (
                                <span className="px-1.5 py-0.2 rounded bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] text-[10.5px]">
                                  置顶
                                </span>
                              )}
                              {cm.is_author && (
                                <span className="px-1.5 py-0.2 rounded bg-[var(--cv-done-soft)] text-[var(--cv-done)] text-[10.5px]">
                                  作者
                                </span>
                              )}
                            </span>
                            {cm.digg_count > 0 && (
                              <span className="font-mono-num text-[11px] text-[var(--cv-ink-muted)] shrink-0">
                                ♥ {formatCompactNum(cm.digg_count)}
                              </span>
                            )}
                          </div>
                          <p className="m-0 text-[var(--cv-ink-2)] leading-relaxed">{cm.text}</p>
                          {cm.author_reply && (
                            <div className="pl-2.5 border-l-2 border-[var(--cv-done)] text-[12px] text-[var(--cv-ink-2)]">
                              <span className="font-semibold text-[var(--cv-done)]">作者回复：</span>
                              {cm.author_reply}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                ) : !item.comment_highlights ? (
                  <div className="p-6 rounded-[12px] border border-dashed border-[var(--cv-border)] text-center text-[12.5px] text-[var(--cv-ink-muted)]">
                    该旧条目穿透时未启用评论区抓取；后续新穿透的视频与重点关注博主作品会自动抓回高赞热评与作者置顶回复。
                  </div>
                ) : null}
              </>
            )}

            {activeTab === 'transcript' && (
              <>
                {transcriptLines.length > 0 ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-[var(--cv-ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="search"
                          value={transcriptQuery}
                          onChange={(e) => onSetTranscriptQuery(e.target.value)}
                          placeholder="在逐字稿内秒搜关键词..."
                          className="w-full h-8 pl-8 pr-3 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                        />
                      </div>
                      <Button
                        size="sm"
                        variant="subtle"
                        onClick={() => onOpenEditMode(item, 'transcript')}
                        title="直接编辑修正逐字稿错字"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>修正错字</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="subtle"
                        onClick={async () => {
                          await copyToClipboard(item.transcript);
                          toast.success('已复制完整逐字稿');
                        }}
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>复制全文</span>
                      </Button>
                    </div>

                    <div className="space-y-1">
                      {filteredTranscript.map((line) => {
                        const active = line.idx === activeTranscriptIdx;
                        return (
                          <button
                            key={line.idx}
                            ref={(el) => {
                              lyricRefs.current[line.idx] = el;
                            }}
                            type="button"
                            onClick={() => {
                              if (line.timeSec !== null) onSeekToSeconds(line.timeSec, true);
                            }}
                            className={cn(
                              'w-full text-left px-3 py-2 rounded-[8px] text-[12.5px] leading-relaxed transition-all flex items-start gap-2.5',
                              line.timeSec !== null ? 'cursor-pointer' : 'cursor-default',
                              active
                                ? 'text-[var(--cv-ink)] font-semibold'
                                : 'text-[var(--cv-ink-2)] hover:bg-[var(--cv-inset)]'
                            )}
                            style={
                              active
                                ? {
                                    backgroundColor: 'color-mix(in oklab, var(--cv-accent) 12%, transparent)',
                                    borderLeft: '3px solid var(--cv-accent)',
                                  }
                                : undefined
                            }
                          >
                            {line.tc && (
                              <span className="font-mono-num text-[11px] font-semibold text-[var(--cv-accent)] shrink-0 mt-0.5">
                                {line.tc}
                              </span>
                            )}
                            <span>{line.text}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="p-6 rounded-[12px] border border-dashed border-[var(--cv-border)] text-center text-[12.5px] text-[var(--cv-ink-muted)]">
                    该视频无口播逐字稿（可能为纯 BGM 画面或图文笔记），可直接查看左侧关键帧与重点讲解。
                  </div>
                )}
              </>
            )}
          </div>

          {/* Sticky Bottom Quick Note + Auto-Follow + Delete */}
          <footer className="px-3.5 py-2.5 border-t border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center gap-2 shrink-0">
            <div className="relative flex-1">
              <input
                type="text"
                value={notesDraft}
                onChange={(e) => onNotesChange(e.target.value)}
                placeholder="随手记一条我的批注（自动保存）..."
                className="w-full h-8 px-3 pr-14 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] placeholder:text-[var(--cv-ink-muted)] outline-none focus:border-[var(--cv-accent)]"
              />
              {saveState && (
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10.5px] text-[var(--cv-done)]">
                  {saveState === 'saving' ? '保存中' : '已存'}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onToggleAutoFollow}
              title="播放视频时自动高亮并滚动到当前讲解位置"
              className={cn(
                'h-8 px-2.5 rounded-[8px] border text-[11.5px] font-semibold cursor-pointer shrink-0 transition-colors',
                autoFollow
                  ? 'border-[var(--cv-accent)]/45 bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]'
                  : 'border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-muted)]'
              )}
            >
              {autoFollow ? '跟随：开' : '跟随：关'}
            </button>
            <button
              type="button"
              onClick={onRequestDelete}
              title="彻底删除此视频（你的个人沉淀笔记永不被删）"
              className="h-8 w-8 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] hover:border-[var(--cv-danger)] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </footer>
        </>
      )}
    </motion.aside>
  );
}
