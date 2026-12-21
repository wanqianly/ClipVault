import * as React from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  Gem,
  HardDrive,
  Image as ImageIcon,
  Pencil,
  Pin,
  Plus,
  Save,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  type DistilledNote,
  type DistilledNoteSourceVideo,
  type DistilleryStats,
} from '@/lib/api';
import {
  buildDistilledNoteCoreIdeaPrompt,
  CATEGORIES,
  cn,
  copyToClipboard,
  PLATFORM_META,
  safeMediaSrc,
  type VisualEffectsMode,
} from '@/lib/utils';
import { Button } from './ui/button';
import { ConfirmDialog } from './ConfirmDialog';
import { AiEditingHandoffModal, type AiEditingContext } from './AduDirectorHandoffModal';
import { renderSimpleMarkdown } from './DistillNoteComposer';
import type { CinemaParticleTrigger, ParticleRect, RawBgraBitmap } from './CinemaParticleField';

interface DistilleryViewProps {
  initialNoteId?: number | null;
  fxMode?: VisualEffectsMode;
  onParticleTrigger?: (opts: CinemaParticleTrigger) => void;
  onExit: () => void;
  onJumpToVideo: (videoId: number) => void;
  onNotesChanged: () => Promise<void>;
  onOpenExternal: (url: string) => void;
}

const MATURITY_META: Record<
  'seed' | 'refining' | 'distilled',
  { label: string; short: string; cls: string }
> = {
  seed: {
    label: '🌱 萌芽想法',
    short: '萌芽',
    cls: 'bg-sky-500/12 border-sky-500/35 text-sky-700 dark:text-sky-300',
  },
  refining: {
    label: '🧪 提炼中',
    short: '提炼中',
    cls: 'bg-amber-500/12 border-amber-500/35 text-amber-700 dark:text-amber-300',
  },
  distilled: {
    label: '💎 已入沉淀池',
    short: '已沉淀',
    cls: 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300',
  },
};

export function DistilleryView({
  initialNoteId = null,
  fxMode = 'smooth',
  onParticleTrigger,
  onExit,
  onJumpToVideo,
  onNotesChanged,
  onOpenExternal,
}: DistilleryViewProps) {
  const [notes, setNotes] = React.useState<DistilledNote[]>([]);
  const [stats, setStats] = React.useState<DistilleryStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState('');
  const [maturityFilter, setMaturityFilter] = React.useState<'all' | 'seed' | 'refining' | 'distilled'>('all');
  const [categoryFilter, setCategoryFilter] = React.useState('all');
  const [selectedId, setSelectedId] = React.useState<number | null>(initialNoteId);

  // Editor state (everything confirmed before saving/deleting!)
  const [editing, setEditing] = React.useState(false);
  const [draftTitle, setDraftTitle] = React.useState('');
  const [draftSummary, setDraftSummary] = React.useState('');
  const [draftCategory, setDraftCategory] = React.useState('知识沉淀');
  const [draftMaturity, setDraftMaturity] = React.useState<'seed' | 'refining' | 'distilled'>('distilled');
  const [draftTags, setDraftTags] = React.useState<string[]>([]);
  const [draftTagInput, setDraftTagInput] = React.useState('');
  const [draftContent, setDraftContent] = React.useState('');
  const [creatingNew, setCreatingNew] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  // Confirm dialogs
  const [confirmSaveOpen, setConfirmSaveOpen] = React.useState(false);
  const [confirmDeleteNote, setConfirmDeleteNote] = React.useState<DistilledNote | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [confirmReleaseSource, setConfirmReleaseSource] = React.useState<DistilledNoteSourceVideo | null>(null);
  const [releasingSource, setReleasingSource] = React.useState(false);

  // Open AI Editing Tools Hub Modal (Doubao/Codex, AduDirector, Remotion/FFmpeg, Jianying)
  const [aiEditingOpen, setAiEditingOpen] = React.useState(false);
  const [aiEditingCtx, setAiEditingCtx] = React.useState<AiEditingContext>({ kind: 'setup' });

  const detailPaneRef = React.useRef<HTMLDivElement | null>(null);

  const fetchSeqRef = React.useRef(0);

  const fetchNotes = React.useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const res = await api.listDistilledNotes({
        q: query,
        maturity: maturityFilter,
        category: categoryFilter,
      });
      if (seq !== fetchSeqRef.current) return;
      setNotes(res.notes || []);
      setStats(res.stats || null);
      setSelectedId((cur) => {
        if (cur && res.notes.some((n) => n.id === cur)) return cur;
        if (initialNoteId && res.notes.some((n) => n.id === initialNoteId)) return initialNoteId;
        return res.notes[0]?.id ?? null;
      });
    } catch (err) {
      if (seq === fetchSeqRef.current) {
        toast.error(err instanceof Error ? err.message : '加载个人沉淀池失败');
      }
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [query, maturityFilter, categoryFilter, initialNoteId]);

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      void fetchNotes();
    }, query ? 180 : 0);
    return () => window.clearTimeout(t);
  }, [fetchNotes, query]);

  const selectedNote = React.useMemo(
    () => notes.find((n) => n.id === selectedId) || null,
    [notes, selectedId]
  );

  const startEditNote = (note: DistilledNote) => {
    setCreatingNew(false);
    setDraftTitle(note.title);
    setDraftSummary(note.summary);
    setDraftCategory(note.category || '知识沉淀');
    setDraftMaturity(note.maturity || 'distilled');
    setDraftTags(note.tags || []);
    setDraftContent(note.content_md || '');
    setEditing(true);
  };

  const startNewNote = () => {
    setCreatingNew(true);
    setDraftTitle('');
    setDraftSummary('');
    setDraftCategory('知识沉淀');
    setDraftMaturity('distilled');
    setDraftTags([]);
    setDraftContent('');
    setEditing(true);
  };

  const handleConfirmSave = async () => {
    setSaving(true);
    try {
      if (creatingNew) {
        const res = await api.createDistilledNote({
          title: draftTitle.trim() || '未命名沉淀笔记',
          summary: draftSummary.trim(),
          content_md: draftContent,
          category: draftCategory.trim() || '知识沉淀',
          tags: draftTags,
          maturity: draftMaturity,
        });
        setCreatingNew(false);
        setEditing(false);
        setConfirmSaveOpen(false);
        setSelectedId(res.note.id);
        await fetchNotes();
        await onNotesChanged();
        toast.success(`已创建个人沉淀笔记：《${res.note.title}》`);
      } else if (selectedNote) {
        const res = await api.updateDistilledNote(selectedNote.id, {
          title: draftTitle.trim() || selectedNote.title,
          summary: draftSummary.trim(),
          content_md: draftContent,
          category: draftCategory.trim() || '知识沉淀',
          tags: draftTags,
          maturity: draftMaturity,
        });
        setEditing(false);
        setConfirmSaveOpen(false);
        setSelectedId(res.note.id);
        await fetchNotes();
        await onNotesChanged();
        toast.success('已确认更新个人沉淀笔记并同步至本地 Markdown');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存沉淀笔记失败');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteNote || deleting) return;
    const target = confirmDeleteNote;
    setDeleting(true);
    setConfirmDeleteNote(null);
    try {
      // Trigger Special Ember Delete Particle FX over the note detail pane!
      if (fxMode !== 'basic' && onParticleTrigger && detailPaneRef.current) {
        const r = detailPaneRef.current.getBoundingClientRect();
        const rect: ParticleRect = { left: r.left, top: r.top, width: r.width, height: r.height };
        const isDark = document.documentElement.dataset.theme === 'starry-obsidian';
        const desktopCap = (
          window as unknown as { clipvaultDesktop?: { captureRect?: (r: ParticleRect) => Promise<RawBgraBitmap | null> } }
        ).clipvaultDesktop?.captureRect;
        let rawBitmap: RawBgraBitmap | null = null;
        if (desktopCap) {
          rawBitmap = await Promise.race([
            desktopCap(rect).catch(() => null),
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 110)),
          ]);
        }
        onParticleTrigger({
          mode: 'delete',
          rect,
          radius: 16,
          accentHex: '#F97316',
          isDark,
          rawBitmap: rawBitmap || undefined,
          layout: 'modal',
        });
      }
      await api.deleteDistilledNote(target.id);
      setEditing(false);
      await fetchNotes();
      await onNotesChanged();
      toast.success(`已彻底删除沉淀笔记：《${target.title}》`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除笔记失败');
    } finally {
      setDeleting(false);
    }
  };

  const [confirmDiscardAction, setConfirmDiscardAction] = React.useState<null | { label: string; run: () => void }>(null);

  const isDraftDirty = React.useMemo(() => {
    if (!editing) return false;
    if (creatingNew) {
      return Boolean(draftTitle.trim() || draftSummary.trim() || draftContent.trim() || draftTags.length > 0);
    }
    if (!selectedNote) return false;
    return (
      draftTitle !== selectedNote.title ||
      draftSummary !== selectedNote.summary ||
      draftCategory !== (selectedNote.category || '知识沉淀') ||
      draftMaturity !== (selectedNote.maturity || 'distilled') ||
      draftContent !== (selectedNote.content_md || '') ||
      draftTags.join('|') !== (selectedNote.tags || []).join('|')
    );
  }, [editing, creatingNew, selectedNote, draftTitle, draftSummary, draftCategory, draftMaturity, draftContent, draftTags]);

  const guardUnsaved = (label: string, run: () => void) => {
    if (isDraftDirty) {
      setConfirmDiscardAction({ label, run });
      return;
    }
    run();
  };

  const handleTogglePin = async (note: DistilledNote) => {
    try {
      await api.updateDistilledNote(note.id, { pinned: !note.pinned });
      await fetchNotes();
      await onNotesChanged();
      toast.success(note.pinned ? '已取消置顶' : '已置顶到沉淀池顶部');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '置顶状态更新失败');
    }
  };

  const handleOpenAiEditingHub = (note?: DistilledNote | null) => {
    if (note) {
      setAiEditingCtx({ kind: 'distillery', noteId: note.id, title: note.title });
    } else {
      setAiEditingCtx({ kind: 'setup' });
    }
    setAiEditingOpen(true);
  };

  const handleRevealDistilleryDir = async () => {
    const dir = stats?.dir_path;
    if (!dir) return;
    const desktop = (window as unknown as { clipvaultDesktop?: { revealPath?: (p: string) => Promise<boolean> } }).clipvaultDesktop;
    if (desktop?.revealPath && (await desktop.revealPath(dir))) {
      toast.success('已打开本地沉淀池 Markdown 文件夹');
    } else {
      await copyToClipboard(dir);
      toast.success(`已复制本地沉淀池路径：${dir}`);
    }
  };

  const handleConfirmReleaseSourceMedia = async () => {
    if (!confirmReleaseSource || !confirmReleaseSource.video_id || releasingSource) return;
    setReleasingSource(true);
    try {
      const res = await api.releaseItemMedia(confirmReleaseSource.video_id);
      setConfirmReleaseSource(null);
      await fetchNotes();
      await onNotesChanged();
      const mb = ((res.freed_bytes || 0) / (1024 * 1024)).toFixed(1);
      toast.success(`已释放原视频本地缓存（腾出 ${mb} MB），你的沉淀笔记与备份关键帧完好无损`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '释放原视频缓存失败');
    } finally {
      setReleasingSource(false);
    }
  };

  return (
    <div
      data-distillery-view="open"
      className="flex flex-col h-dvh w-full overflow-hidden bg-[var(--cv-bg)] text-[var(--cv-ink)]"
    >
      {/* Top Bar */}
      <header className="h-[60px] px-5 border-b border-[var(--cv-border)] bg-[var(--cv-topbar)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Button size="sm" variant="subtle" onClick={() => guardUnsaved('返回主库', onExit)} className="shrink-0">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>返回主库</span>
          </Button>
          <div className="h-5 w-px bg-[var(--cv-border)] shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-[10px] bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Gem className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="m-0 font-editorial text-[16px] font-bold text-[var(--cv-ink)] truncate">
                  个人知识沉淀池
                </h1>
                <span className="font-mono-num px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/14 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  {stats?.total_notes ?? notes.length} 篇永久资产
                </span>
              </div>
              <p className="m-0 text-[11px] text-[var(--cv-ink-muted)] truncate">
                视频是流转消耗品，这里是你亲手提炼的永久精华 · 原视频删了笔记仍在 · Agent 仅只读不可擅改
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="subtle"
            onClick={() => handleOpenAiEditingHub(selectedNote || null)}
            className="border-violet-500/40 text-violet-700 dark:text-violet-300 hover:border-violet-500"
            title="接入豆包/Codex 剪辑、阿杜导演、Remotion/FFmpeg 等 AI 剪辑工具"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>接入 AI 剪辑工具</span>
          </Button>
          {stats?.dir_path && (
            <Button size="sm" variant="subtle" onClick={() => void handleRevealDistilleryDir()} title="在资源管理器中查看本地 Markdown 文件">
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden md:inline">本地 MD 目录</span>
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={() => guardUnsaved('新建独立沉淀', startNewNote)}>
            <Plus className="w-3.5 h-3.5" />
            <span>新建独立沉淀</span>
          </Button>
        </div>
      </header>

      {/* Filter Strip */}
      <div className="px-5 py-2.5 border-b border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center justify-between gap-3 flex-wrap shrink-0">
        <div className="flex items-center gap-2 flex-wrap flex-1 min-w-[240px]">
          <div className="relative w-[min(320px,100%)]">
            <Search className="w-3.5 h-3.5 text-[var(--cv-ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜标题、观点、标签或来源视频..."
              className="w-full h-8 pl-8 pr-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
            />
          </div>

          <div className="inline-flex p-0.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
            {(
              [
                ['all', '全部'],
                ['distilled', '💎 已沉淀'],
                ['refining', '🧪 提炼中'],
                ['seed', '🌱 萌芽'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMaturityFilter(id)}
                className={cn(
                  'px-2.5 py-1 rounded-[7px] text-[11.5px] font-medium cursor-pointer transition-colors',
                  maturityFilter === id
                    ? 'bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] font-semibold shadow-xs border border-[var(--cv-border)]'
                    : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {stats && stats.categories.length > 0 && (
            <select
              aria-label="按分类筛选沉淀笔记"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-8 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12px] text-[var(--cv-ink)] outline-none"
            >
              <option value="all">全部分类</option>
              {stats.categories.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name} ({c.count})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-3 text-[11.5px] text-[var(--cv-ink-muted)] font-mono-num">
          <span>关联来源 {stats?.linked_videos_count ?? 0} 条视频</span>
          {(stats?.released_sources_count ?? 0) > 0 && (
            <span className="text-emerald-600 dark:text-emerald-300 font-sans font-semibold">
              已安全释放 {stats?.released_sources_count} 个旧视频占用的空间
            </span>
          )}
        </div>
      </div>

      {/* Master-Detail Body */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[360px_minmax(0,1fr)] overflow-hidden">
        {/* Left Note List */}
        <aside className="cv-scroller border-r border-[var(--cv-border)] bg-[var(--cv-sidebar)] overflow-y-auto p-3 space-y-2">
          {loading ? (
            <div className="py-12 text-center text-[12.5px] text-[var(--cv-ink-muted)]">正在加载沉淀池...</div>
          ) : notes.length === 0 ? (
            <div className="p-6 rounded-[14px] border border-dashed border-[var(--cv-border-strong)] bg-[var(--cv-surface)] text-center space-y-3">
              <div className="w-11 h-11 mx-auto rounded-[12px] bg-emerald-500/12 border border-emerald-500/30 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
                <Gem className="w-5 h-5" />
              </div>
              <div className="text-[14px] font-bold text-[var(--cv-ink)]">沉淀池还没有第一篇笔记</div>
              <p className="m-0 text-[12px] text-[var(--cv-ink-2)] leading-relaxed">
                在任意视频双栏播放页点顶栏 <strong>「✦ 沉淀笔记」</strong>，左侧会自动变成精密堆叠（看视频+口播两不误），右侧就能直接写下属于你的长期精华。
              </p>
              <Button size="sm" variant="primary" onClick={() => guardUnsaved('新建独立沉淀', startNewNote)}>
                <Plus className="w-3.5 h-3.5" />
                <span>现在写第一篇沉淀</span>
              </Button>
            </div>
          ) : (
            notes.map((n) => {
              const active = !creatingNew && selectedId === n.id;
              const mMeta = MATURITY_META[n.maturity] || MATURITY_META.distilled;
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() =>
                    guardUnsaved('切换沉淀笔记', () => {
                      setCreatingNew(false);
                      setEditing(false);
                      setSelectedId(n.id);
                    })
                  }
                  className={cn(
                    'w-full text-left p-3 rounded-[13px] border transition-all cursor-pointer space-y-1.5',
                    active
                      ? 'border-emerald-500/60 bg-[var(--cv-surface-elevated)] shadow-sm'
                      : 'border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-border-strong)]'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-editorial text-[13.5px] font-bold text-[var(--cv-ink)] line-clamp-2 leading-snug">
                      {n.pinned && <Pin className="w-3 h-3 inline mr-1 text-emerald-500" />}
                      {n.title}
                    </div>
                    <span className={cn('px-1.5 py-0.5 rounded-full text-[10px] font-semibold border shrink-0', mMeta.cls)}>
                      {mMeta.short}
                    </span>
                  </div>
                  {n.summary && (
                    <p className="m-0 text-[11.5px] text-[var(--cv-ink-2)] line-clamp-2 leading-relaxed">
                      {n.summary}
                    </p>
                  )}
                  <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--cv-ink-muted)] pt-0.5">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="px-1.5 py-0.2 rounded bg-[var(--cv-inset)] border border-[var(--cv-border)]">
                        {n.category}
                      </span>
                      {n.saved_frames.length > 0 && (
                        <span className="inline-flex items-center gap-0.5">
                          <ImageIcon className="w-3 h-3" />
                          {n.saved_frames.length}
                        </span>
                      )}
                      {n.source_videos.length > 0 && (
                        <span className="inline-flex items-center gap-0.5">
                          <Film className="w-3 h-3" />
                          {n.source_videos.length}
                        </span>
                      )}
                    </div>
                    <span className="font-mono-num shrink-0">{String(n.updated_at || '').slice(0, 10)}</span>
                  </div>
                </button>
              );
            })
          )}
        </aside>

        {/* Right Detail / Editor Workspace */}
        <main
          ref={detailPaneRef}
          className="flex flex-col min-h-0 overflow-hidden bg-[var(--cv-surface-elevated)]"
        >
          {editing ? (
            /* Structured Edit / Create Mode */
            <div className="flex flex-col h-full min-h-0">
              <div className="px-6 py-3.5 border-b border-[var(--cv-border)] bg-[var(--cv-topbar)] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-500" />
                  <span className="text-[14px] font-bold text-[var(--cv-ink)]">
                    {creatingNew ? '新建独立沉淀笔记' : `编辑沉淀笔记：${selectedNote?.title}`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={() => {
                      setEditing(false);
                      setCreatingNew(false);
                    }}
                  >
                    取消
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      if (!draftTitle.trim()) {
                        toast.error('请填写标题');
                        return;
                      }
                      setConfirmSaveOpen(true);
                    }}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>确认写入沉淀池</span>
                  </Button>
                </div>
              </div>

              <div className="cv-scroller flex-1 min-h-0 overflow-y-auto p-6 max-w-[920px] w-full mx-auto space-y-4">
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="沉淀笔记标题..."
                  className="w-full h-11 px-4 rounded-[12px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface)] font-editorial text-[17px] font-bold text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                />

                <input
                  type="text"
                  value={draftSummary}
                  onChange={(e) => setDraftSummary(e.target.value)}
                  placeholder="一句话核心结论 / 底层心法..."
                  className="w-full h-9.5 px-3.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[13px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                />

                <div className="flex items-center gap-2.5 flex-wrap">
                  <input
                    type="text"
                    list="cv-distillery-edit-cats"
                    value={draftCategory}
                    onChange={(e) => setDraftCategory(e.target.value)}
                    placeholder="分类"
                    className="w-36 h-8.5 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)]"
                  />
                  <datalist id="cv-distillery-edit-cats">
                    <option value="知识沉淀" />
                    <option value="认知心法" />
                    <option value="实操方法论" />
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>

                  <div className="inline-flex p-0.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
                    {(['seed', 'refining', 'distilled'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDraftMaturity(m)}
                        className={cn(
                          'px-2.5 py-1 rounded-[7px] text-[11.5px] font-medium cursor-pointer',
                          draftMaturity === m
                            ? 'bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] font-semibold shadow-xs border border-[var(--cv-border)]'
                            : 'text-[var(--cv-ink-muted)]'
                        )}
                      >
                        {MATURITY_META[m].label}
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  rows={14}
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  placeholder="支持 Markdown（# 标题、> 引用、- 列表），写下属于你的深度思考..."
                  className="cv-autosize-lg w-full min-h-[340px] p-4 rounded-[12px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface)] text-[13.5px] leading-[1.8] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                />

                <div className="flex items-center gap-1.5 flex-wrap">
                  <Tag className="w-3.5 h-3.5 text-[var(--cv-ink-muted)]" />
                  {draftTags.map((t, idx) => (
                    <span
                      key={`${t}-${idx}`}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11.5px] bg-[var(--cv-inset)] border border-[var(--cv-border)]"
                    >
                      #{t}
                      <button
                        type="button"
                        onClick={() => setDraftTags(draftTags.filter((_, i) => i !== idx))}
                        className="hover:text-[var(--cv-danger)] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  <input
                    type="text"
                    value={draftTagInput}
                    onChange={(e) => setDraftTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        const tok = draftTagInput.trim().replace(/^#/, '');
                        if (tok && !draftTags.includes(tok)) setDraftTags([...draftTags, tok]);
                        setDraftTagInput('');
                      }
                    }}
                    placeholder="+ 标签回车"
                    className="w-28 h-7 px-2.5 rounded-full border border-dashed border-[var(--cv-border-strong)] bg-transparent text-[11.5px] outline-none"
                  />
                </div>
              </div>
            </div>
          ) : selectedNote ? (
            /* Serene Reading Detail View */
            <div className="flex flex-col h-full min-h-0">
              <div className="px-6 py-3.5 border-b border-[var(--cv-border)] bg-[var(--cv-topbar)] flex items-center justify-between gap-3 flex-wrap shrink-0">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded-full text-[11px] font-semibold border',
                      (MATURITY_META[selectedNote.maturity] || MATURITY_META.distilled).cls
                    )}
                  >
                    {(MATURITY_META[selectedNote.maturity] || MATURITY_META.distilled).label}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--cv-inset)] border border-[var(--cv-border)] text-[var(--cv-ink-2)]">
                    {selectedNote.category}
                  </span>
                  <span className="font-mono-num text-[11px] text-[var(--cv-ink-muted)]">
                    {selectedNote.word_count} 字 · 更新于 {String(selectedNote.updated_at || '').slice(0, 16).replace('T', ' ')}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <Button size="sm" variant="primary" onClick={() => startEditNote(selectedNote)}>
                    <Pencil className="w-3.5 h-3.5" />
                    <span>编辑笔记</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={async () => {
                      const text = buildDistilledNoteCoreIdeaPrompt(selectedNote);
                      await copyToClipboard(text);
                      toast.success(`已复制《${selectedNote.title.slice(0, 18)}》核心思想复用包，直接发给 Agent 即可复用`);
                    }}
                    title="一键复制这篇沉淀笔记的核心思想与判断框架，直接粘贴发给 AI Agent 复用执行"
                    className="border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:border-sky-500"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>复制核心思想</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={() => handleOpenAiEditingHub(selectedNote)}
                    title="导出结构化脚本与永久配图路径，交给豆包/Codex 剪辑、阿杜导演等 AI 剪辑工具生成成片"
                    className="border-violet-500/35 text-violet-700 dark:text-violet-300 hover:border-violet-500"
                  >
                    <Clapperboard className="w-3.5 h-3.5" />
                    <span>交给 AI 剪辑出片</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={() => void handleTogglePin(selectedNote)}
                    title={selectedNote.pinned ? '取消置顶' : '置顶笔记'}
                  >
                    <Pin className={cn('w-3.5 h-3.5', selectedNote.pinned && 'text-emerald-500 fill-emerald-500/30')} />
                  </Button>
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={async () => {
                      await copyToClipboard(`# ${selectedNote.title}\n\n${selectedNote.summary ? `> ${selectedNote.summary}\n\n` : ''}${selectedNote.content_md}`);
                      toast.success('已复制 Markdown 正文');
                    }}
                    title="复制 Markdown"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </Button>
                  <a
                    href={`/api/distillery/notes/${selectedNote.id}/export-md`}
                    download
                    title="导出独立 .md 文件"
                    className="inline-flex items-center justify-center h-8 w-8 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] hover:border-[var(--cv-border-strong)]"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </a>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirmDeleteNote(selectedNote)}
                    title="删除这篇沉淀笔记（需二次确认）"
                    className="text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>

              <div className="cv-scroller flex-1 min-h-0 overflow-y-auto p-6 max-w-[920px] w-full mx-auto space-y-5">
                <div className="space-y-2.5">
                  <h2 className="m-0 font-editorial text-[24px] font-bold text-[var(--cv-ink)] leading-snug">
                    {selectedNote.title}
                  </h2>
                  {selectedNote.summary && (
                    <div className="p-3.5 rounded-[12px] border border-emerald-500/30 bg-emerald-500/7 text-[13.5px] font-medium text-[var(--cv-ink)] leading-relaxed">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 block mb-1">
                        核心结论
                      </span>
                      {selectedNote.summary}
                    </div>
                  )}
                  {selectedNote.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedNote.tags.map((t) => (
                        <span
                          key={t}
                          className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--cv-inset)] border border-[var(--cv-border)] text-[var(--cv-ink-2)]"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Rendered Markdown Content */}
                <article className="p-5 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-1.5">
                  {selectedNote.content_md.trim() ? (
                    renderSimpleMarkdown(selectedNote.content_md)
                  ) : (
                    <div className="text-[13px] text-[var(--cv-ink-muted)] py-6 text-center">
                      暂无正文，点上方「编辑笔记」补充你的思考。
                    </div>
                  )}
                </article>

                {/* Permanent Keyframes Gallery */}
                {selectedNote.saved_frames.length > 0 && (
                  <section className="space-y-2">
                    <div className="text-[11.5px] font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>独立永久保存的精华关键帧（{selectedNote.saved_frames.length} 张 · 原视频删除后依然完好）</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {selectedNote.saved_frames.map((fr) => (
                        <div
                          key={fr.id}
                          className="rounded-[10px] overflow-hidden border border-[var(--cv-border)] bg-[var(--cv-surface)]"
                        >
                          <div className="aspect-video bg-[var(--cv-inset)]">
                            <img src={safeMediaSrc(fr.src)} alt={fr.caption || ''} className="w-full h-full object-cover" />
                          </div>
                          <div className="p-2 text-[11px] text-[var(--cv-ink-2)] truncate">
                            <span className="font-mono-num font-semibold text-[var(--cv-accent)] mr-1">
                              {fr.timestamp || '截图'}
                            </span>
                            <span>{fr.caption || fr.video_title}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Linked Inspiration Source Videos (Shows Graceful "Released" State + Space Reclaim Helper!) */}
                {selectedNote.source_videos.length > 0 && (
                  <section className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/70 space-y-2.5">
                    <div className="text-[11.5px] font-bold text-[var(--cv-ink-2)] inline-flex items-center gap-1.5">
                      <Film className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                      <span>关联灵感来源视频（{selectedNote.source_videos.length} 条）</span>
                    </div>
                    <div className="space-y-2">
                      {selectedNote.source_videos.map((sv, idx) => (
                        <div
                          key={`${sv.video_key || sv.video_id}-${idx}`}
                          className="p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center justify-between gap-2 flex-wrap"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-semibold text-[var(--cv-ink)] truncate">
                              {sv.title || '未命名视频'}
                            </div>
                            <div className="text-[11px] text-[var(--cv-ink-muted)] flex items-center gap-2 flex-wrap mt-0.5">
                              <span>{PLATFORM_META[sv.platform]?.label || sv.platform}</span>
                              {sv.author && <span>@{sv.author}</span>}
                              {sv.released ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-semibold">
                                  <CheckCircle2 className="w-3 h-3" />
                                  原视频已释放空间 · 笔记永久保留
                                </span>
                              ) : sv.has_local_video ? (
                                <span className="text-amber-600 dark:text-amber-300">本地仍存有原片 MP4</span>
                              ) : (
                                <span>仅保留轻量文字卡片</span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {sv.still_exists && sv.video_id > 0 && (
                              <Button
                                size="sm"
                                variant="subtle"
                                className="h-7 px-2 text-[11px]"
                                onClick={() => onJumpToVideo(sv.video_id)}
                              >
                                打开原卡片
                              </Button>
                            )}
                            {sv.still_exists && sv.has_local_video && sv.video_id > 0 && (
                              <Button
                                size="sm"
                                variant="subtle"
                                className="h-7 px-2 text-[11px]"
                                onClick={() => setConfirmReleaseSource(sv)}
                                title="仅删本地 MP4 文件释放磁盘空间，保留此笔记和卡片"
                              >
                                <HardDrive className="w-3 h-3" />
                                <span>释放视频腾空间</span>
                              </Button>
                            )}
                            {sv.url && (
                              <button
                                type="button"
                                onClick={() => onOpenExternal(sv.url)}
                                className="h-7 px-2 rounded-[7px] border border-[var(--cv-border)] text-[11px] text-[var(--cv-ink-muted)] hover:text-[var(--cv-accent)] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>原链</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <Gem className="w-10 h-10 text-emerald-500/60" />
              <div className="text-[15px] font-bold text-[var(--cv-ink)]">选择左侧一篇沉淀笔记，或新建你的个人洞察</div>
              <p className="m-0 max-w-md text-[12.5px] text-[var(--cv-ink-muted)] leading-relaxed">
                每一篇沉淀笔记都会自动镜像成一份纯本地 Markdown 文件（含备份关键帧），属于你独有的长期知识复利。
              </p>
            </div>
          )}
        </main>
      </div>

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={Boolean(confirmDiscardAction)}
        tone="warning"
        title={`放弃未保存的改动并${confirmDiscardAction?.label || '离开'}？`}
        description="当前个人沉淀笔记有尚未确认保存的修改，继续操作将会丢失本次未保存内容。"
        confirmLabel="放弃并继续"
        onCancel={() => setConfirmDiscardAction(null)}
        onConfirm={() => {
          const action = confirmDiscardAction;
          setConfirmDiscardAction(null);
          action?.run();
        }}
      />

      <ConfirmDialog
        open={confirmSaveOpen}
        tone="primary"
        title={creatingNew ? '确认创建这篇个人沉淀笔记？' : '确认保存沉淀笔记的修改？'}
        description={`《${draftTitle.trim() || '未命名沉淀笔记'}》将同步更新到数据库与本地独立 Markdown 文件。`}
        details={['个人沉淀池属于你独有的永久资产，外部 Agent 仅可只读查阅，无法擅自篡改。']}
        confirmLabel="确认写入"
        cancelLabel="再检查一下"
        busy={saving}
        onConfirm={handleConfirmSave}
        onCancel={() => setConfirmSaveOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteNote)}
        tone="danger"
        title="确认彻底删除这篇个人沉淀笔记？"
        description={`你正在删除亲手总结的沉淀笔记《${confirmDeleteNote?.title || ''}》，删除后将同时移除对应的本地 Markdown 文件，不可恢复！`}
        details={[
          '此操作仅删除这篇沉淀笔记，不会影响主库中关联的原视频卡片',
          '因为这是你自己沉淀的独有资产，请务必确认不再需要后再执行删除',
        ]}
        confirmLabel="确认彻底删除笔记"
        cancelLabel="保留我的笔记"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDeleteNote(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmReleaseSource)}
        tone="warning"
        title="确认释放该来源视频的本地 MP4 缓存？"
        description={`将删除《${confirmReleaseSource?.title || ''}》占用的本地视频文件，立即腾出硬盘空间。`}
        details={['你的这篇沉淀笔记、文字摘录与备份关键帧将 100% 完好保留。']}
        confirmLabel="确认释放视频文件"
        cancelLabel="暂不释放"
        busy={releasingSource}
        onConfirm={handleConfirmReleaseSourceMedia}
        onCancel={() => setConfirmReleaseSource(null)}
      />

      {/* Open AI Editing Tools Hub (Doubao/Codex, AduDirector, Remotion/FFmpeg, Jianying) */}
      <AiEditingHandoffModal
        open={aiEditingOpen}
        context={aiEditingCtx}
        onClose={() => setAiEditingOpen(false)}
        onOpenExternal={onOpenExternal}
      />
    </div>
  );
}
