import * as React from 'react';
import { Dialog } from 'radix-ui';
import { AnimatePresence } from 'motion/react';
import {
  Bot,
  Check,
  Clapperboard,
  Code2,
  Copy,
  ExternalLink,
  Film,
  FolderOpen,
  Scissors,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, type AiEditingHandoff, type AiEditingToolMeta } from '@/lib/api';
import { cn, copyToClipboard, type VisualEffectsMode } from '@/lib/utils';
import { Button } from './ui/button';
import { MotionDialogBackdrop, MotionDialogShell } from './ui/MotionDialogParts';
import type { CinemaParticleTrigger } from './CinemaParticleField';
import { useParticleSurface } from '@/lib/useParticleSurface';

export type AiEditingContext =
  | { kind: 'setup' }
  | { kind: 'compound'; videoId: number; title?: string }
  | { kind: 'distillery'; noteId: number; title?: string };

interface AiEditingHandoffModalProps {
  open: boolean;
  fxMode?: VisualEffectsMode;
  onParticleTrigger?: (opts: CinemaParticleTrigger) => void;
  context?: AiEditingContext;
  /** Optional pre-fetched handoff for backwards compatibility */
  handoff?: AiEditingHandoff | null;
  loading?: boolean;
  onClose: () => void;
  onOpenExternal: (url: string) => void;
}

const PREFERRED_TOOL_KEY = 'clipvault:preferred_ai_editor';

function readPreferredTool(): string {
  try {
    const v = localStorage.getItem(PREFERRED_TOOL_KEY);
    if (v) return v;
  } catch {}
  return 'doubao_codex';
}

function renderToolIcon(toolId: string) {
  switch (toolId) {
    case 'doubao_codex':
      return <Bot className="w-4 h-4" />;
    case 'adudir':
      return <Clapperboard className="w-4 h-4" />;
    case 'remotion_ffmpeg':
      return <Code2 className="w-4 h-4" />;
    default:
      return <Film className="w-4 h-4" />;
  }
}

export function AiEditingHandoffModal({
  open,
  fxMode = 'smooth',
  onParticleTrigger,
  context = { kind: 'setup' },
  handoff: externalHandoff = null,
  loading: externalLoading = false,
  onClose,
  onOpenExternal,
}: AiEditingHandoffModalProps) {
  const [selectedToolId, setSelectedToolId] = React.useState<string>(() => readPreferredTool());
  const [modeTab, setModeTab] = React.useState<'produce' | 'setup'>(() =>
    context.kind === 'setup' ? 'setup' : 'produce'
  );
  const [fetchedHandoff, setFetchedHandoff] = React.useState<AiEditingHandoff | null>(null);
  const [fetching, setFetching] = React.useState(false);
  const [copied, setCopied] = React.useState(false);

  const hasSourcePayload = context.kind === 'compound' || context.kind === 'distillery';

  React.useEffect(() => {
    if (!open) {
      setCopied(false);
      return;
    }
    setModeTab(hasSourcePayload ? 'produce' : 'setup');
  }, [open, hasSourcePayload]);

  const contextKey =
    context.kind === 'compound'
      ? `compound:${context.videoId}`
      : context.kind === 'distillery'
        ? `distillery:${context.noteId}`
        : 'setup';

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setFetching(true);
    const load = async () => {
      try {
        let res: AiEditingHandoff;
        if (context.kind === 'compound') {
          res = await api.getCompoundEditingHandoff(context.videoId, selectedToolId);
        } else if (context.kind === 'distillery') {
          res = await api.getDistilledNoteEditingHandoff(context.noteId, selectedToolId);
        } else {
          res = await api.getAiEditingSetup(selectedToolId);
        }
        if (!cancelled) setFetchedHandoff(res);
      } catch (err) {
        if (!cancelled) {
          toast.error(err instanceof Error ? err.message : '加载 AI 剪辑接入指令失败');
        }
      } finally {
        if (!cancelled) setFetching(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, contextKey, selectedToolId]);

  const activeHandoff = fetchedHandoff || externalHandoff;
  const isLoading = (fetching && !activeHandoff) || externalLoading;
  const tools: AiEditingToolMeta[] = activeHandoff?.catalog?.tools || [];
  const activeTool =
    tools.find((t) => t.id === selectedToolId) ||
    activeHandoff?.tool ||
    tools[0] ||
    null;

  const activePrompt = React.useMemo(() => {
    if (!activeHandoff) return '';
    if (modeTab === 'setup' || !hasSourcePayload) {
      return activeHandoff.setup_prompt_markdown || activeHandoff.prompt_markdown;
    }
    return activeHandoff.prompt_markdown;
  }, [activeHandoff, modeTab, hasSourcePayload]);

  const handleSelectTool = (toolId: string) => {
    setSelectedToolId(toolId);
    setCopied(false);
    try {
      localStorage.setItem(PREFERRED_TOOL_KEY, toolId);
    } catch {}
  };

  const handleCopyPrompt = async () => {
    if (!activePrompt) return;
    await copyToClipboard(activePrompt);
    setCopied(true);
    const toolName = activeTool?.short || 'AI 剪辑工具';
    toast.success(
      modeTab === 'setup' || !hasSourcePayload
        ? `已复制「接入 ${toolName}」指令，直接粘贴发给豆包 / Codex / Claude 即可自动配置`
        : `已复制「${toolName}」成片交接包，直接粘贴发给你的 AI Agent 即可开剪`
    );
    window.setTimeout(() => setCopied(false), 2600);
  };

  const isBasicFx = fxMode === 'basic';
  const { shellRef, requestCloseWithParticles, surfaceVariants, overlayTransition } = useParticleSurface<HTMLDivElement>({
    open,
    originKey: 'ai-editing',
    targetKey: 'ai-editing',
    fxMode,
    onParticleTrigger,
    radius: 20,
    layout: 'modal',
    accentHex: '#8B5CF6',
  });

  const handleCloseWithMotion = React.useCallback(() => {
    requestCloseWithParticles(onClose);
  }, [requestCloseWithParticles, onClose]);

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && handleCloseWithMotion()}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <MotionDialogBackdrop
              transition={overlayTransition}
              className={cn('fixed inset-0 z-[72]', isBasicFx ? 'bg-black/54' : 'bg-black/52 backdrop-blur-[4px]')}
            />
            <Dialog.Content asChild aria-describedby={undefined} onCloseAutoFocus={(e) => e.preventDefault()}>
              <MotionDialogShell
                ref={shellRef}
                data-ai-editing-modal="open"
                variants={surfaceVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[73] w-[min(860px,95vw)] max-h-[88dvh] flex flex-col rounded-[20px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] shadow-2xl overflow-hidden outline-none"
              >
          <div className="h-[3px] w-full bg-gradient-to-r from-violet-500 via-[var(--cv-accent)] to-amber-500" />

          {/* Header */}
          <header className="px-5 py-3.5 border-b border-[var(--cv-border)] bg-[var(--cv-topbar)] flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-[11px] bg-violet-500/14 border border-violet-500/35 text-violet-600 dark:text-violet-300 flex items-center justify-center shrink-0">
                <Scissors className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <Dialog.Title className="m-0 font-editorial text-[16px] font-bold text-[var(--cv-ink)] truncate">
                  接入 AI 剪辑工具 · 一键发给 Agent 联动出片
                </Dialog.Title>
                <div className="text-[11.5px] text-[var(--cv-ink-muted)] truncate">
                  推荐豆包 / Codex AI 自动剪辑、阿杜导演（.motion/MEP）、Remotion / FFmpeg 等开放生态（不内置、零捆绑）
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCloseWithMotion}
              aria-label="关闭弹窗"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] hover:bg-[var(--cv-hover)] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </header>

          <div className="cv-scroller flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
            {isLoading || !activeHandoff ? (
              <div className="py-12 text-center text-[13px] text-[var(--cv-ink-muted)]">
                正在生成 AI 剪辑工具接入与成片交接指令...
              </div>
            ) : (
              <>
                {/* 1. 4-Card AI Editing Ecosystem Picker */}
                <section className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--cv-ink-muted)]">
                      1. 选择你想接入的 AI 剪辑工具（可随时切换）
                    </span>
                    <span className="text-[11px] text-[var(--cv-ink-muted)]">
                      ClipVault 负责上游拆解与知识沉淀 · 下游剪辑交给你选的 AI 工具
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {tools.map((tool) => {
                      const active = tool.id === selectedToolId;
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          onClick={() => handleSelectTool(tool.id)}
                          data-ai-tool-card={tool.id}
                          className={cn(
                            'p-3 rounded-[13px] border text-left transition-all cursor-pointer space-y-1',
                            active
                              ? 'border-violet-500 bg-violet-500/10 shadow-xs ring-1 ring-violet-500/25'
                              : 'border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-border-strong)] hover:bg-[var(--cv-surface)]'
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[var(--cv-ink)] min-w-0">
                              <span
                                className={cn(
                                  'w-6 h-6 rounded-[7px] flex items-center justify-center shrink-0',
                                  active
                                    ? 'bg-violet-500 text-white'
                                    : 'bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-ink-2)]'
                                )}
                              >
                                {renderToolIcon(tool.id)}
                              </span>
                              <span className="truncate">{tool.name}</span>
                            </span>
                            <span
                              className={cn(
                                'px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0',
                                tool.id === 'doubao_codex'
                                  ? 'bg-amber-500/16 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                                  : active
                                    ? 'bg-violet-500 text-white'
                                    : 'bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-ink-muted)]'
                              )}
                            >
                              {tool.badge}
                            </span>
                          </div>
                          <p className="m-0 text-[11.5px] text-[var(--cv-ink-2)] leading-snug line-clamp-2">
                            {tool.tagline}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* 2. Mode Switcher when opened from a specific video or distilled note */}
                {hasSourcePayload && (
                  <div className="flex items-center justify-between gap-2 flex-wrap p-1 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
                    <div className="grid grid-cols-2 gap-1 flex-1 min-w-[260px]">
                      <button
                        type="button"
                        onClick={() => {
                          setModeTab('produce');
                          setCopied(false);
                        }}
                        className={cn(
                          'h-8.5 px-3 rounded-[9px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer',
                          modeTab === 'produce'
                            ? 'bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] shadow-xs border border-[var(--cv-border)]'
                            : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)]'
                        )}
                      >
                        <Sparkles className="w-3.5 h-3.5 text-violet-500" />
                        <span>带上当前{context.kind === 'distillery' ? '沉淀笔记' : '对标视频'} · 交给 Agent 开剪</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setModeTab('setup');
                          setCopied(false);
                        }}
                        className={cn(
                          'h-8.5 px-3 rounded-[9px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer',
                          modeTab === 'setup'
                            ? 'bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] shadow-xs border border-[var(--cv-border)]'
                            : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)]'
                        )}
                      >
                        <Wrench className="w-3.5 h-3.5 text-amber-500" />
                        <span>首次接入 · 让 Agent 配好「{activeTool?.short}」</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* 3. Selected Tool Workflow & External Official Links */}
                {activeTool && (
                  <div className="p-3.5 rounded-[12px] border border-violet-500/30 bg-violet-500/[0.06] space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-violet-700 dark:text-violet-300">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>适配场景：{activeTool.best_for}</span>
                      </span>
                      {activeTool.links?.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {activeTool.links.map((lk) => (
                            <Button
                              key={lk.url}
                              size="sm"
                              variant="subtle"
                              className="h-7 px-2.5 text-[11px]"
                              onClick={() => onOpenExternal(lk.url)}
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>{lk.label}</span>
                            </Button>
                          ))}
                        </div>
                      )}
                    </div>
                    <ol className="m-0 pl-5 list-decimal space-y-1 text-[12px] text-[var(--cv-ink-2)] leading-relaxed">
                      {activeTool.workflow_steps.map((st, idx) => (
                        <li key={idx}>{st}</li>
                      ))}
                    </ol>
                    <p className="m-0 text-[11px] text-[var(--cv-ink-muted)]">
                      说明：{activeTool.disclaimer}
                    </p>
                  </div>
                )}

                {/* 4. Local Asset Paths Included */}
                {activeHandoff.asset_paths?.length > 0 && (
                  <div className="p-3 rounded-[11px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-1.5">
                    <div className="text-[11px] font-bold text-[var(--cv-ink-2)] inline-flex items-center gap-1">
                      <FolderOpen className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                      <span>
                        已附带 {activeHandoff.asset_paths.length} 个本机素材/目录绝对路径（发给 Agent 后可直接读取）
                      </span>
                    </div>
                    <div className="space-y-1 font-mono text-[11px] text-[var(--cv-ink-muted)] break-all">
                      {activeHandoff.asset_paths.map((p, i) => (
                        <div key={i}>{p}</div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 5. Ready-to-Send Prompt Preview */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11.5px]">
                    <span className="font-bold text-[var(--cv-ink)]">
                      {modeTab === 'setup' || !hasSourcePayload
                        ? `一键接入指令（直接发给豆包 / Codex / Claude / Antigravity）`
                        : `成片交接包正文（已整合分镜 / 笔记 / 人设 / 本机素材路径）`}
                    </span>
                    <span className="font-mono-num text-[var(--cv-ink-muted)]">
                      {fetching ? '刷新中...' : `${activePrompt.length} 字`}
                    </span>
                  </div>
                  <pre className="m-0 p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12px] leading-relaxed text-[var(--cv-ink)] whitespace-pre-wrap font-sans max-h-[270px] overflow-y-auto cv-scroller">
                    {activePrompt}
                  </pre>
                </div>
              </>
            )}
          </div>

          {/* Footer */}
          <footer className="px-5 py-3 border-t border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-2 shrink-0 flex-wrap">
            <span className="text-[11.5px] text-[var(--cv-ink-muted)]">
              复制后直接粘贴发给你正在用的 AI Agent（豆包 / Codex / Claude / Antigravity）即可自动接入
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="subtle" onClick={onClose}>
                关闭
              </Button>
              <Button size="sm" variant="primary" disabled={!activePrompt} onClick={() => void handleCopyPrompt()}>
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>
                  {copied
                    ? '已复制，快发给 Agent！'
                    : modeTab === 'setup' || !hasSourcePayload
                      ? '一键发给 Agent 接入'
                      : '一键复制交接包给 Agent 开剪'}
                </span>
              </Button>
            </div>
          </footer>
              </MotionDialogShell>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

// Backwards-compatible alias
export { AiEditingHandoffModal as AduDirectorHandoffModal };
