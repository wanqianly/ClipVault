import * as React from 'react';
import { Dialog } from 'radix-ui';
import { AnimatePresence } from 'motion/react';
import {
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Film,
  Flame,
  FolderOpen,
  Layers,
  Lightbulb,
  Loader2,
  Music2,
  Pin,
  Plus,
  Presentation,
  Scissors,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  type ClipProFormat,
  type ClipProIdea,
  type ClipProMusicAsset,
  type ClipProProject,
  type ClipProTemplate,
  type VaultStats,
} from '@/lib/api';
import { cn, type VisualEffectsMode } from '@/lib/utils';
import { Button } from './ui/button';
import { MotionDialogBackdrop, MotionDialogShell } from './ui/MotionDialogParts';
import type { CinemaParticleTrigger } from './CinemaParticleField';
import { useParticleSurface } from '@/lib/useParticleSurface';

interface ClipProHubModalProps {
  open: boolean;
  stats: VaultStats | null;
  fxMode?: VisualEffectsMode;
  onParticleTrigger?: (opts: CinemaParticleTrigger) => void;
  onClose: () => void;
  onOpenCompoundStudio: () => void;
  onOpenAiEditing: () => void;
  onRefreshVault: () => Promise<void>;
}

const IDEA_KIND_META: Record<ClipProIdea['kind'], { label: string; tone: string }> = {
  idea: { label: '灵感选题', tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  script: { label: '口播脚本', tone: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30' },
  hook: { label: '开场钩子', tone: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30' },
  ppt_outline: { label: 'PPT 大纲', tone: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30' },
  brief: { label: '工作 Brief', tone: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
};

const IDEA_STATUS_CYCLE: ClipProIdea['status'][] = ['inbox', 'planned', 'in_progress', 'done'];
const IDEA_STATUS_LABEL: Record<ClipProIdea['status'], string> = {
  inbox: '待整理',
  planned: '计划做',
  in_progress: '制作中',
  done: '已完成',
};

export function ClipProHubModal({
  open,
  stats,
  fxMode = 'smooth',
  onParticleTrigger,
  onClose,
  onOpenCompoundStudio,
  onOpenAiEditing,
  onRefreshVault,
}: ClipProHubModalProps) {
  const [tab, setTab] = React.useState<'ideas' | 'assets' | 'bridges'>('ideas');
  const [loading, setLoading] = React.useState(false);
  const [ideas, setIdeas] = React.useState<ClipProIdea[]>([]);
  const [templates, setTemplates] = React.useState<ClipProTemplate[]>([]);
  const [formats, setFormats] = React.useState<ClipProFormat[]>([]);
  const [musicAssets, setMusicAssets] = React.useState<ClipProMusicAsset[]>([]);
  const [projects, setProjects] = React.useState<ClipProProject[]>([]);

  // Quick Idea Form
  const [ideaTitle, setIdeaTitle] = React.useState('');
  const [ideaContent, setIdeaContent] = React.useState('');
  const [ideaKind, setIdeaKind] = React.useState<ClipProIdea['kind']>('idea');
  const [ideaTags, setIdeaTags] = React.useState('');
  const [savingIdea, setSavingIdea] = React.useState(false);

  const isBasicFx = fxMode === 'basic';
  const { shellRef, requestCloseWithParticles, surfaceVariants, overlayTransition } = useParticleSurface<HTMLDivElement>({
    open,
    originKey: 'benchmark',
    targetKey: 'benchmark',
    fxMode,
    onParticleTrigger,
    radius: 20,
    layout: 'modal',
    accentHex: '#F59E0B',
  });

  const handleCloseWithMotion = React.useCallback(() => {
    requestCloseWithParticles(onClose);
  }, [requestCloseWithParticles, onClose]);

  const loadOverview = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getClipProOverview();
      setIdeas(res.ideas || []);
      setTemplates(res.templates || []);
      setFormats(res.formats || []);
      setMusicAssets(res.music_assets || []);
      setProjects(res.projects || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载 ClipPro 共有数据失败');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (open) void loadOverview();
  }, [open, loadOverview]);

  const handleLaunchClipProDesktop = async (targetTab = 'ideas') => {
    const bridge = (window as unknown as {
      clipproBridge?: { openClipProDesktop?: (tab?: string) => Promise<{ ok?: boolean; launched?: boolean; focused?: boolean; error?: string }> };
    }).clipproBridge;

    if (bridge?.openClipProDesktop) {
      try {
        const res = await bridge.openClipProDesktop(targetTab);
        if (res?.ok) {
          toast.success(res.focused ? '已切换到 ClipPro 桌面工作台' : '正在启动 ClipPro 桌面工作台…');
          return;
        }
        if (res?.error) toast.error(res.error);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '拉起 ClipPro 桌面端失败');
      }
    }
    window.open(`/clippro-studio/#${targetTab}`, '_blank', 'noopener');
  };

  const handleCreateIdea = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = ideaTitle.trim();
    if (!t) {
      toast.error('请先写一句创意标题或选题');
      return;
    }
    setSavingIdea(true);
    try {
      const tags = ideaTags
        .split(/[,，\s#]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 8);
      await api.createClipProIdea({
        title: t,
        content: ideaContent.trim(),
        kind: ideaKind,
        tags,
      });
      setIdeaTitle('');
      setIdeaContent('');
      setIdeaTags('');
      await Promise.all([loadOverview(), onRefreshVault()]);
      toast.success('已存入共有创意箱，ClipPro 桌面端已同步可见');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存创意失败');
    } finally {
      setSavingIdea(false);
    }
  };

  const handleCycleIdeaStatus = async (idea: ClipProIdea) => {
    const idx = IDEA_STATUS_CYCLE.indexOf(idea.status);
    const next = IDEA_STATUS_CYCLE[(idx + 1) % IDEA_STATUS_CYCLE.length];
    try {
      await api.updateClipProIdea(idea.id, { status: next });
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更新状态失败');
    }
  };

  const handleTogglePinIdea = async (idea: ClipProIdea) => {
    try {
      await api.updateClipProIdea(idea.id, { pinned: !idea.pinned });
      await loadOverview();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '置顶操作失败');
    }
  };

  const handleDeleteIdea = async (idea: ClipProIdea) => {
    try {
      await api.deleteClipProIdea(idea.id);
      await Promise.all([loadOverview(), onRefreshVault()]);
      toast.success('已删除该条创意');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleRevealDir = async (p: string) => {
    const desktop = (window as unknown as { clipvaultDesktop?: { revealPath?: (s: string) => Promise<boolean> } }).clipvaultDesktop;
    if (desktop?.revealPath && p) {
      await desktop.revealPath(p);
    }
  };

  const compoundVideosCount = stats?.compound_stats?.videos_count ?? 0;
  const compoundDeconstructed = stats?.compound_stats?.deconstructed_count ?? 0;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) handleCloseWithMotion();
      }}
    >
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <MotionDialogBackdrop
              transition={overlayTransition}
              className={cn('fixed inset-0 z-[72]', isBasicFx ? 'bg-black/54' : 'bg-black/50 backdrop-blur-[4px]')}
            />
            <Dialog.Content
              asChild
              aria-describedby={undefined}
              onCloseAutoFocus={(e) => e.preventDefault()}
            >
              <MotionDialogShell
                ref={shellRef}
                data-clippro-hub-modal="open"
                variants={surfaceVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[73] w-[min(920px,95vw)] max-h-[86dvh] flex flex-col rounded-[20px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface)] shadow-2xl overflow-hidden outline-none"
              >
                {/* Header */}
                <header className="px-5 py-4 border-b border-[var(--cv-border)] bg-gradient-to-r from-amber-500/10 via-transparent to-transparent flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src="./clippro-icon.png"
                      alt="ClipPro"
                      className="w-10 h-10 rounded-[11px] shrink-0 shadow-sm"
                    />
                    <div className="min-w-0">
                      <Dialog.Title className="m-0 text-[16px] font-bold text-[var(--cv-ink)] flex items-center gap-2">
                        <span>ClipPro · 共有工作台</span>
                        <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                          双端零拷贝实时互通
                        </span>
                      </Dialog.Title>
                      <Dialog.Description className="m-0 mt-0.5 text-[12px] text-[var(--cv-ink-muted)] truncate">
                        想法创意、模板音乐与对标拆解在这里统一沉淀；剪辑生产、PPT 拖拽复刻与调试交付交给 ClipPro 桌面端
                      </Dialog.Description>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      onClick={() => void handleLaunchClipProDesktop(tab === 'assets' ? 'templates' : 'ideas')}
                      className="h-8.5 px-3.5 text-[12px] font-semibold bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 border-0 shadow-sm"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>启动 ClipPro 桌面端</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Button>
                    <button
                      type="button"
                      onClick={handleCloseWithMotion}
                      aria-label="关闭 ClipPro 共有工作台"
                      className="w-8 h-8 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:bg-[var(--cv-hover)] flex items-center justify-center text-[var(--cv-ink-2)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </header>

                {/* Tab Strip */}
                <div className="px-5 pt-3 pb-2 border-b border-[var(--cv-border)] bg-[var(--cv-inset)]/50 flex items-center justify-between gap-3 shrink-0 flex-wrap">
                  <div className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-[var(--cv-inset)] border border-[var(--cv-border)]">
                    {[
                      { id: 'ideas' as const, label: '想法与创意箱', count: ideas.length, icon: <Lightbulb className="w-3.5 h-3.5" /> },
                      {
                        id: 'assets' as const,
                        label: '共有资产（模板/音乐/工单）',
                        count: templates.length + musicAssets.length + projects.length,
                        icon: <Layers className="w-3.5 h-3.5" />,
                      },
                      { id: 'bridges' as const, label: '对标复利 & AI 剪辑接入', count: compoundVideosCount, icon: <Flame className="w-3.5 h-3.5" /> },
                    ].map((t) => {
                      const active = tab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setTab(t.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 h-7.5 px-3 rounded-[8px] text-[12px] font-medium transition-colors cursor-pointer',
                            active
                              ? 'bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] font-semibold shadow-xs'
                              : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)]'
                          )}
                        >
                          {t.icon}
                          <span>{t.label}</span>
                          <span className="font-mono-num text-[10.5px] px-1.5 py-0.2 rounded-full bg-[var(--cv-inset)] text-[var(--cv-ink-2)]">
                            {t.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {loading && (
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--cv-ink-muted)]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      同步中…
                    </span>
                  )}
                </div>

                {/* Body */}
                <div className="cv-scroller flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
                  {tab === 'ideas' && (
                    <>
                      {/* Quick Idea Composer */}
                      <form
                        onSubmit={handleCreateIdea}
                        className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/60 space-y-2.5"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <input
                            type="text"
                            value={ideaTitle}
                            onChange={(e) => setIdeaTitle(e.target.value)}
                            placeholder="随手记一条工作灵感 / 选题标题 / PPT 构思（自动同步到 ClipPro）…"
                            className="flex-1 min-w-[220px] h-9 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13px] text-[var(--cv-ink)] outline-none focus:border-amber-500"
                          />
                          <select
                            value={ideaKind}
                            onChange={(e) => setIdeaKind(e.target.value as ClipProIdea['kind'])}
                            className="h-9 px-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] outline-none"
                          >
                            <option value="idea">灵感选题</option>
                            <option value="script">口播脚本</option>
                            <option value="hook">开场钩子</option>
                            <option value="ppt_outline">PPT 大纲</option>
                            <option value="brief">工作 Brief</option>
                          </select>
                          <Button type="submit" size="sm" variant="primary" disabled={savingIdea} className="h-9 px-3.5 text-[12px]">
                            {savingIdea ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                            <span>记入创意箱</span>
                          </Button>
                        </div>
                        <textarea
                          value={ideaContent}
                          onChange={(e) => setIdeaContent(e.target.value)}
                          rows={2}
                          placeholder="补充要点（每行 1 条，拖拽 PPT 模板复刻或发给 AI 剪辑时会自动带入每页/分镜）…"
                          className="w-full px-3 py-2 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12.5px] text-[var(--cv-ink)] outline-none focus:border-amber-500 resize-y"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            value={ideaTags}
                            onChange={(e) => setIdeaTags(e.target.value)}
                            placeholder="标签（空格或逗号分隔，如：AI工具 商业变现 PPT复刻）"
                            className="flex-1 h-7.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[11.5px] text-[var(--cv-ink-2)] outline-none"
                          />
                        </div>
                      </form>

                      {/* Idea List */}
                      {ideas.length === 0 ? (
                        <div className="py-10 text-center rounded-[14px] border border-dashed border-[var(--cv-border)] text-[12.5px] text-[var(--cv-ink-muted)]">
                          创意箱还是空的——在上面记下第一条选题、脚本或 PPT 构思，打开 ClipPro 桌面端就能直接拖拽模板开工。
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {ideas.map((idea) => {
                            const km = IDEA_KIND_META[idea.kind] || IDEA_KIND_META.idea;
                            return (
                              <div
                                key={idea.id}
                                className="p-3.5 rounded-[13px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-amber-500/45 transition-colors flex flex-col justify-between gap-2.5"
                              >
                                <div className="space-y-1.5">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className={cn('px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold border', km.tone)}>
                                        {km.label}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => void handleCycleIdeaStatus(idea)}
                                        title="点击切换进度状态"
                                        className="px-1.5 py-0.5 rounded-md text-[10.5px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer"
                                      >
                                        {IDEA_STATUS_LABEL[idea.status] || idea.status}
                                      </button>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => void handleTogglePinIdea(idea)}
                                        title={idea.pinned ? '取消置顶' : '置顶创意'}
                                        className={cn(
                                          'p-1 rounded-md cursor-pointer',
                                          idea.pinned ? 'text-amber-500' : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)]'
                                        )}
                                      >
                                        <Pin className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteIdea(idea)}
                                        title="删除创意"
                                        className="p-1 rounded-md text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                  <h4 className="m-0 text-[13.5px] font-bold text-[var(--cv-ink)] leading-snug">
                                    {idea.title}
                                  </h4>
                                  {idea.content && (
                                    <p className="m-0 text-[12px] text-[var(--cv-ink-2)] whitespace-pre-line line-clamp-3 leading-relaxed">
                                      {idea.content}
                                    </p>
                                  )}
                                </div>
                                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--cv-border)]/70">
                                  <div className="flex items-center gap-1 flex-wrap min-w-0">
                                    {(idea.tags || []).slice(0, 3).map((tag) => (
                                      <span key={tag} className="text-[10.5px] text-[var(--cv-ink-muted)]">
                                        #{tag}
                                      </span>
                                    ))}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => void handleLaunchClipProDesktop(idea.kind === 'ppt_outline' ? 'templates' : 'ideas')}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-300 hover:underline cursor-pointer shrink-0"
                                  >
                                    <span>去 ClipPro 开工</span>
                                    <ArrowUpRight className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}

                  {tab === 'assets' && (
                    <div className="space-y-4">
                      {/* KPI Summary */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {[
                          { label: '共享模板 (含PPT)', val: templates.length, icon: <Presentation className="w-4 h-4 text-violet-500" /> },
                          { label: '穿透音乐库', val: musicAssets.length, icon: <Music2 className="w-4 h-4 text-amber-500" /> },
                          { label: '节奏与格式规范', val: formats.length, icon: <Layers className="w-4 h-4 text-sky-500" /> },
                          { label: '剪辑/复刻工单', val: projects.length, icon: <Film className="w-4 h-4 text-emerald-500" /> },
                        ].map((k) => (
                          <div key={k.label} className="p-3 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55">
                            <div className="flex items-center justify-between">
                              <span className="text-[11.5px] text-[var(--cv-ink-muted)]">{k.label}</span>
                              {k.icon}
                            </div>
                            <div className="mt-1 font-mono-num text-[20px] font-bold text-[var(--cv-ink)]">{k.val}</div>
                          </div>
                        ))}
                      </div>

                      {/* Music Library */}
                      <section className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h4 className="m-0 text-[12.5px] font-bold text-[var(--cv-ink)]">共有音乐库（ClipVault 穿透 → ClipPro 直接卡点）</h4>
                          <span className="text-[11px] text-[var(--cv-ink-muted)]">在视频详情「音乐」页可一键存入</span>
                        </div>
                        {musicAssets.length === 0 ? (
                          <div className="p-3 rounded-[10px] border border-dashed border-[var(--cv-border)] text-[12px] text-[var(--cv-ink-muted)]">
                            暂无共有音乐资产——打开任意含音轨视频的「音乐」标签页点击「存入 ClipPro 音乐库」即可零拷贝共享。
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {musicAssets.slice(0, 8).map((m) => (
                              <div key={m.id} className="p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-[12.5px] font-semibold text-[var(--cv-ink)] truncate">{m.title}</div>
                                  <div className="text-[11px] text-[var(--cv-ink-muted)] truncate">
                                    {m.author || '未知音乐人'} · BPM {m.bpm > 0 ? m.bpm : '—'}
                                    {m.instrumental_path ? ' · 已分离纯净伴奏' : ''}
                                  </div>
                                </div>
                                <span className="font-mono-num text-[10.5px] px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-700 dark:text-amber-300 shrink-0">
                                  {m.highlight_beats_sec?.length || 0} 强拍
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>

                      {/* Templates & Projects */}
                      <section className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h4 className="m-0 text-[12.5px] font-bold text-[var(--cv-ink)]">已收藏/导入的复刻模板与最近工单</h4>
                          <button
                            type="button"
                            onClick={() => void handleLaunchClipProDesktop('templates')}
                            className="text-[11.5px] font-semibold text-amber-600 dark:text-amber-300 hover:underline cursor-pointer inline-flex items-center gap-1"
                          >
                            <span>去 ClipPro 浏览 200+ Popost 模板与导入 PPT</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                        {templates.length === 0 && projects.length === 0 ? (
                          <div className="p-3 rounded-[10px] border border-dashed border-[var(--cv-border)] text-[12px] text-[var(--cv-ink-muted)]">
                            暂无自建模板或工单——点右上角启动 ClipPro，即可直接预览 200+ 套 Popost 爆款模板或拖入 .pptx 模板复刻。
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {templates.slice(0, 6).map((t) => (
                              <div key={`tpl-${t.id}`} className="p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center gap-2.5">
                                {t.preview_image_path ? (
                                  <img src={t.preview_image_path} alt="" className="w-12 h-9 rounded-[6px] object-cover border border-[var(--cv-border)] shrink-0" />
                                ) : (
                                  <div className="w-12 h-9 rounded-[6px] bg-[var(--cv-inset)] flex items-center justify-center shrink-0">
                                    <Presentation className="w-4 h-4 text-[var(--cv-ink-muted)]" />
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="text-[12.5px] font-semibold text-[var(--cv-ink)] truncate">{t.name}</div>
                                  <div className="text-[11px] text-[var(--cv-ink-muted)] truncate">
                                    {t.asset_type === 'ppt_template' ? 'PPT 模板' : t.source_plugin} · {t.aspect_ratio}
                                  </div>
                                </div>
                              </div>
                            ))}
                            {projects.slice(0, 6).map((p) => (
                              <div key={`prj-${p.id}`} className="p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-[12.5px] font-semibold text-[var(--cv-ink)] truncate">{p.name}</div>
                                  <div className="text-[11px] text-[var(--cv-ink-muted)] truncate">
                                    {p.target_editor || 'clippro'} · rev.{p.revision} · {p.notes || p.status}
                                  </div>
                                </div>
                                {p.project_dir && (
                                  <button
                                    type="button"
                                    onClick={() => void handleRevealDir(p.draft_path || p.project_dir)}
                                    title="在资源管理器中打开"
                                    className="p-1.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer shrink-0"
                                  >
                                    <FolderOpen className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    </div>
                  )}

                  {tab === 'bridges' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {/* Compound Studio Isolated Domain */}
                      <div className="p-4 rounded-[14px] border border-amber-500/35 bg-gradient-to-br from-amber-500/10 via-transparent to-[var(--cv-surface)] space-y-3 flex flex-col justify-between">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-[14px] font-bold text-[var(--cv-ink)]">
                              <Flame className="w-4 h-4 text-amber-500" />
                              <span>复利视频工作站（对标拆解独立域）</span>
                            </span>
                            <span className="font-mono-num text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold">
                              {compoundVideosCount} 条对标
                            </span>
                          </div>
                          <p className="m-0 text-[12px] text-[var(--cv-ink-2)] leading-relaxed">
                            管理对标博主与爆款视频（严格与普通收藏库隔离），一键拆解钩子、节奏分镜与评论话题，拆完直接推给 ClipPro 复刻生产。
                          </p>
                          <div className="text-[11.5px] text-[var(--cv-ink-muted)]">
                            已拆解 {compoundDeconstructed} 条 · 对标博主 {stats?.compound_stats?.creators_count ?? 0} 位
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            onClose();
                            window.setTimeout(() => onOpenCompoundStudio(), 80);
                          }}
                          className="w-full h-9 text-[12.5px]"
                        >
                          <Flame className="w-3.5 h-3.5" />
                          <span>进入复利视频工作站</span>
                        </Button>
                      </div>

                      {/* AI Editing Agent Handoff */}
                      <div className="p-4 rounded-[14px] border border-violet-500/35 bg-gradient-to-br from-violet-500/10 via-transparent to-[var(--cv-surface)] space-y-3 flex flex-col justify-between">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-[14px] font-bold text-[var(--cv-ink)]">
                              <Scissors className="w-4 h-4 text-violet-500" />
                              <span>AI 剪辑工具一键发 Agent 接入</span>
                            </span>
                            <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-700 dark:text-violet-300 font-semibold">
                              零捆绑生态
                            </span>
                          </div>
                          <p className="m-0 text-[12px] text-[var(--cv-ink-2)] leading-relaxed">
                            一键生成给豆包 / Codex / WorkBuddy / 阿杜导演（MEP 1.0）/ Remotion 的标准接入指令，零复制直接读你的本地素材、字幕与节拍。
                          </p>
                          <div className="text-[11.5px] text-[var(--cv-ink-muted)]">
                            所有重型剪辑、Popost 可视化编辑与剪映多轨草稿直出都在 ClipPro 桌面端完成
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="subtle"
                            onClick={() => {
                              onClose();
                              window.setTimeout(() => onOpenAiEditing(), 80);
                            }}
                            className="flex-1 h-9 text-[12px]"
                          >
                            <Scissors className="w-3.5 h-3.5" />
                            <span>复制 Agent 接入指令</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            onClick={() => void handleLaunchClipProDesktop('studio')}
                            className="h-9 px-3 text-[12px]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>进 ClipPro</span>
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer */}
                <footer className="px-5 py-2.5 border-t border-[var(--cv-border)] bg-[var(--cv-inset)]/40 flex items-center justify-between text-[11.5px] text-[var(--cv-ink-muted)] shrink-0">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>ClipVault（看/收/想/存）与 ClipPro（做/剪/调/交付）共享同一本机 SQLite WAL 数据库</span>
                  </span>
                  <span className="font-mono-num">v4.0 Dual Ecosystem</span>
                </footer>
              </MotionDialogShell>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
