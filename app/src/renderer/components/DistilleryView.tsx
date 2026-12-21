import * as React from 'react';
import { motion, useIsPresent } from 'motion/react';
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
import { useParticleSurface } from '@/lib/useParticleSurface';
import { resolveSceneFx, useFxPreferencesValue } from '@/lib/fxPreferences';

interface DistilleryViewProps {
  initialNoteId?: number | null;
  vaultRevision?: number;
  backgroundPaused?: boolean;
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
  vaultRevision = 0,
  backgroundPaused = false,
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

  // Right rail tab & editor preview / lightbox state
  const [railTab, setRailTab] = React.useState<'notes' | 'assets'>('notes');
  const [previewDraft, setPreviewDraft] = React.useState(false);
  const [lightboxSrc, setLightboxSrc] = React.useState<{ src: string; caption: string } | null>(null);
  const editorTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const hasLoadedOnceRef = React.useRef(false);

  // Open AI Editing Tools Hub Modal (Doubao/Codex, AduDirector, Remotion/FFmpeg, Jianying)
  const [aiEditingOpen, setAiEditingOpen] = React.useState(false);
  const [aiEditingCtx, setAiEditingCtx] = React.useState<AiEditingContext>({ kind: 'setup' });

  const fxPrefs = useFxPreferencesValue();
  const actionFx = resolveSceneFx(fxMode, fxPrefs, 'actions');
  const detailPaneRef = React.useRef<HTMLDivElement | null>(null);
  const isPresent = useIsPresent();
  const { shellRef, requestCloseWithParticles, surfaceVariants } = useParticleSurface<HTMLDivElement>({
    open: true,
    originKey: 'distillery',
    targetKey: 'distillery',
    fxMode,
    onParticleTrigger,
    radius: 0,
    layout: 'zone',
    accentHex: '#10B981',
  });

  const handleExitWithMotion = React.useCallback(() => {
    requestCloseWithParticles(onExit);
  }, [requestCloseWithParticles, onExit]);

  const fetchSeqRef = React.useRef(0);
  const lastSyncedRevRef = React.useRef(vaultRevision);

  const fetchNotes = React.useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    if (!hasLoadedOnceRef.current) setLoading(true);
    try {
      const res = await api.listDistilledNotes({
        q: query,
        maturity: maturityFilter,
        category: categoryFilter,
      });
      if (seq !== fetchSeqRef.current) return;
      hasLoadedOnceRef.current = true;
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

  // Silent refresh on global vault updates (source video deleted/released/SSE) without overwriting active draft
  React.useEffect(() => {
    if (vaultRevision === lastSyncedRevRef.current) return;
    lastSyncedRevRef.current = vaultRevision;
    void fetchNotes();
  }, [vaultRevision, fetchNotes]);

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
    setPreviewDraft(false);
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
    setPreviewDraft(false);
    setEditing(true);
  };

  const insertMdSnippet = (prefix: string, suffix = '') => {
    const el = editorTextareaRef.current;
    if (!el || previewDraft) {
      setDraftContent((prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}${prefix}${suffix}`);
      return;
    }
    const start = el.selectionStart ?? draftContent.length;
    const end = el.selectionEnd ?? draftContent.length;
    const sel = draftContent.slice(start, end);
    const next = `${draftContent.slice(0, start)}${prefix}${sel}${suffix}${draftContent.slice(end)}`;
    setDraftContent(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + prefix.length + sel.length;
      el.setSelectionRange(pos, pos);
    });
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
      // Trigger Special Ember Delete Particle FX over the note detail pane (when actions scene uses particle tier)
      if (actionFx.mode === 'particle' && onParticleTrigger && detailPaneRef.current) {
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

  const guardUnsaved = React.useCallback(
    (label: string, run: () => void) => {
      if (isDraftDirty) {
        setConfirmDiscardAction({ label, run });
        return;
      }
      run();
    },
    [isDraftDirty]
  );

  // Gentle Escape exit & J/K note stepping when no modal or input is focused
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        !isPresent ||
        backgroundPaused ||
        aiEditingOpen ||
        confirmSaveOpen ||
        Boolean(confirmDeleteNote) ||
        Boolean(confirmReleaseSource) ||
        Boolean(confirmDiscardAction)
      ) {
        return;
      }
      if (e.key === 'Escape') {
        if (lightboxSrc) {
          e.preventDefault();
          setLightboxSrc(null);
          return;
        }
        const tag = (document.activeElement as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        guardUnsaved('返回主库', handleExitWithMotion);
        return;
      }
      if (editing || lightboxSrc || !notes.length) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'j' || e.key === 'J' || e.key === 'k' || e.key === 'K') {
        const idx = Math.max(0, notes.findIndex((n) => n.id === selectedId));
        const nextIdx = e.key === 'j' || e.key === 'J'
          ? Math.min(notes.length - 1, idx + 1)
          : Math.max(0, idx - 1);
        if (nextIdx !== idx && notes[nextIdx]) {
          e.preventDefault();
          setSelectedId(notes[nextIdx].id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    isPresent,
    backgroundPaused,
    aiEditingOpen,
    confirmSaveOpen,
    confirmDeleteNote,
    confirmReleaseSource,
    confirmDiscardAction,
    lightboxSrc,
    editing,
    notes,
    selectedId,
    guardUnsaved,
    handleExitWithMotion,
  ]);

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
    <motion.div
      ref={shellRef}
      data-distillery-view="open"
      variants={surfaceVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      className={cn(
        'fixed inset-0 z-40 flex flex-col h-dvh w-full overflow-hidden bg-[var(--cv-bg)] text-[var(--cv-ink)]',
        !isPresent && 'pointer-events-none'
      )}
    >
      {/* Sleek Unified Single-Row Top Bar */}
      <header className="h-[56px] px-4 sm:px-5 border-b border-[var(--cv-border)] bg-[var(--cv-topbar)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Button size="sm" variant="subtle" onClick={() => guardUnsaved('返回主库', handleExitWithMotion)} className="shrink-0">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>返回主库</span>
          </Button>
          <div className="h-4 w-px bg-[var(--cv-border)] shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-[8px] bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Gem className="w-4 h-4" />
            </div>
            <h1 className="m-0 font-editorial text-[15.5px] font-bold text-[var(--cv-ink)] truncate">
              个人知识沉淀池
            </h1>
            <span
              title="视频是流转消耗品，这里是你亲手提炼的永久精华 · 原视频删了笔记仍在 · Agent 仅只读不可擅改"
              className="hidden sm:inline-flex font-mono-num px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-500/14 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 shrink-0"
            >
              {stats?.total_notes ?? notes.length} 篇永久资产
            </span>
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
            <span className="hidden sm:inline">接入 AI 剪辑工具</span>
          </Button>
          {stats?.dir_path && (
            <Button size="sm" variant="subtle" onClick={() => void handleRevealDistilleryDir()} title="在资源管理器中查看本地 Markdown 文件">
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden md:inline">本地 MD</span>
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={() => guardUnsaved('新建独立沉淀', startNewNote)}>
            <Plus className="w-3.5 h-3.5" />
            <span>新建沉淀</span>
          </Button>
        </div>
      </header>

      {/* Unified Left Primary Reading/Editing Canvas + Right Multi-Panel Rail */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_390px] overflow-hidden">
        {/* LEFT PRIMARY CANVAS: Editorial Reader & Markdown Editor */}
        <main
          ref={detailPaneRef}
          className="flex flex-col min-h-0 overflow-hidden bg-[var(--cv-surface-elevated)]"
        >
          {editing ? (
            /* Structured Edit / Create Mode with Live Preview Toggle */
            <div className="flex flex-col h-full min-h-0">
              <div className="px-5 py-3 border-b border-[var(--cv-border)] bg-[var(--cv-topbar)] flex items-center justify-between gap-2 flex-wrap shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span className="text-[13.5px] font-bold text-[var(--cv-ink)] truncate">
                    {creatingNew ? '新建独立沉淀笔记' : `编辑：${selectedNote?.title}`}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="inline-flex p-0.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
                    {([
                      [false, '编辑'],
                      [true, '预览'],
                    ] as const).map(([pv, label]) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => setPreviewDraft(pv)}
                        className={cn(
                          'px-2.5 py-1 rounded-[6px] text-[11.5px] font-medium cursor-pointer transition-colors',
                          previewDraft === pv
                            ? 'bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] font-semibold shadow-xs border border-[var(--cv-border)]'
                            : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] border border-transparent'
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={() =>
                      guardUnsaved('取消编辑', () => {
                        setEditing(false);
                        setCreatingNew(false);
                      })
                    }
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
                    <span>确认写入</span>
                  </Button>
                </div>
              </div>

              <div className="cv-scroller flex-1 min-h-0 overflow-y-auto p-6 max-w-[820px] w-full mx-auto space-y-4">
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

                {!previewDraft && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] text-[var(--cv-ink-muted)] mr-1">快捷排版：</span>
                    {[
                      { label: '# 标题', pre: '## ', suf: '' },
                      { label: '> 金句', pre: '> ', suf: '' },
                      { label: '- 要点', pre: '- ', suf: '' },
                      { label: '**加粗**', pre: '**', suf: '**' },
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => insertMdSnippet(chip.pre, chip.suf)}
                        className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-[var(--cv-inset)] border border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] cursor-pointer transition-colors"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                )}

                {previewDraft ? (
                  <article className="min-h-[320px] p-5 rounded-[12px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface)] space-y-1.5">
                    {draftContent.trim() ? (
                      renderSimpleMarkdown(draftContent)
                    ) : (
                      <div className="text-[13px] text-[var(--cv-ink-muted)] py-10 text-center">
                        暂无正文预览，切回「编辑」输入 Markdown 内容。
                      </div>
                    )}
                  </article>
                ) : (
                  <textarea
                    ref={editorTextareaRef}
                    rows={14}
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    placeholder="支持 Markdown（# 标题、> 引用、- 列表），写下属于你的深度思考..."
                    className="cv-autosize-lg w-full min-h-[340px] p-4 rounded-[12px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface)] text-[13.5px] leading-[1.8] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                  />
                )}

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
              <div className="px-5 py-3 border-b border-[var(--cv-border)] bg-[var(--cv-topbar)] flex items-center justify-between gap-2 flex-wrap shrink-0">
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
                    {selectedNote.word_count} 字 · {String(selectedNote.updated_at || '').slice(0, 16).replace('T', ' ')}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <Button size="sm" variant="primary" onClick={() => startEditNote(selectedNote)}>
                    <Pencil className="w-3.5 h-3.5" />
                    <span>编辑</span>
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
                    <span>AI 剪辑</span>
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

              <div className="cv-scroller flex-1 min-h-0 overflow-y-auto p-6 max-w-[780px] w-full mx-auto space-y-5">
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
                      暂无正文，点上方「编辑」补充你的思考。
                    </div>
                  )}
                </article>

                {/* Permanent Keyframes Gallery (clickable lightbox!) */}
                {selectedNote.saved_frames.length > 0 && (
                  <section className="space-y-2">
                    <div className="text-[11.5px] font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>独立永久保存的精华关键帧（{selectedNote.saved_frames.length} 张 · 点击查看大图）</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {selectedNote.saved_frames.map((fr) => (
                        <button
                          key={fr.id}
                          type="button"
                          onClick={() =>
                            setLightboxSrc({
                              src: safeMediaSrc(fr.src),
                              caption: `${fr.timestamp ? `[${fr.timestamp}] ` : ''}${fr.caption || fr.video_title || ''}`,
                            })
                          }
                          className="text-left rounded-[10px] overflow-hidden border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-emerald-500/60 cursor-pointer transition-colors"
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
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Compact Linked Source Shortcut pointing to Right Rail Assets Tab */}
                {selectedNote.source_videos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setRailTab('assets')}
                    className="w-full p-3 rounded-[11px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/70 hover:border-emerald-500/50 flex items-center justify-between gap-2 text-[12px] text-[var(--cv-ink-2)] cursor-pointer transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Film className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                      <span>已关联 <strong>{selectedNote.source_videos.length}</strong> 条灵感来源视频（释放原片空间与跳回原卡已收纳至右侧栏）</span>
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                      在右侧查看 →
                    </span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <Gem className="w-10 h-10 text-emerald-500/60" />
              <div className="text-[15px] font-bold text-[var(--cv-ink)]">选择右侧一篇沉淀笔记，或新建你的个人洞察</div>
              <p className="m-0 max-w-md text-[12.5px] text-[var(--cv-ink-muted)] leading-relaxed">
                每一篇沉淀笔记都会自动镜像成一份纯本地 Markdown 文件（含备份关键帧），属于你独有的长期知识复利。
              </p>
              <Button size="sm" variant="primary" onClick={() => guardUnsaved('新建独立沉淀', startNewNote)}>
                <Plus className="w-3.5 h-3.5" />
                <span>现在写第一篇沉淀</span>
              </Button>
            </div>
          )}
        </main>

        {/* RIGHT UNIFIED MULTI-PANEL RAIL: All Notes + Linked Sources & Permanent Assets */}
        <aside
          data-distillery-right-rail="true"
          className="border-l border-[var(--cv-border)] bg-[var(--cv-sidebar)] flex flex-col min-h-0 overflow-hidden"
        >
          {/* Rail Sub-Tab Switcher */}
          <div className="p-2.5 border-b border-[var(--cv-border)] bg-[var(--cv-surface)]/80 shrink-0">
            <div className="grid grid-cols-2 p-0.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
              <button
                type="button"
                onClick={() => setRailTab('notes')}
                className={cn(
                  'h-7.5 rounded-[7px] text-[11.5px] font-semibold transition-colors cursor-pointer',
                  railTab === 'notes'
                    ? 'bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] shadow-xs border border-[var(--cv-border)]'
                    : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] border border-transparent'
                )}
              >
                全部笔记 ({notes.length})
              </button>
              <button
                type="button"
                onClick={() => setRailTab('assets')}
                className={cn(
                  'h-7.5 rounded-[7px] text-[11.5px] font-semibold transition-colors cursor-pointer',
                  railTab === 'assets'
                    ? 'bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] shadow-xs border border-[var(--cv-border)]'
                    : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] border border-transparent'
                )}
              >
                关联来源与资产 ({(selectedNote?.source_videos.length || 0) + (selectedNote?.saved_frames.length || 0)})
              </button>
            </div>
          </div>

          {railTab === 'notes' ? (
            <>
              {/* Compact Search & Filters */}
              <div className="p-3 border-b border-[var(--cv-border)] space-y-2 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--cv-ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜标题、观点、标签或来源..."
                    className="w-full h-8 pl-8 pr-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                  />
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <div className="inline-flex p-0.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex-1">
                    {(
                      [
                        ['all', '全部'],
                        ['distilled', '💎 沉淀'],
                        ['refining', '🧪 提炼'],
                        ['seed', '🌱 萌芽'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setMaturityFilter(id)}
                        className={cn(
                          'flex-1 px-1.5 py-1 rounded-[6px] text-[10.5px] font-medium cursor-pointer transition-colors whitespace-nowrap',
                          maturityFilter === id
                            ? 'bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] font-semibold shadow-xs border border-[var(--cv-border)]'
                            : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] border border-transparent'
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 text-[10.5px] text-[var(--cv-ink-muted)]">
                  {stats && stats.categories.length > 0 ? (
                    <select
                      aria-label="按分类筛选沉淀笔记"
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      className="h-7 px-2 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[11px] text-[var(--cv-ink)] outline-none"
                    >
                      <option value="all">全部分类</option>
                      {stats.categories.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name} ({c.count})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span>关联来源 {stats?.linked_videos_count ?? 0} 条视频</span>
                  )}
                  {(stats?.released_sources_count ?? 0) > 0 && (
                    <span className="text-emerald-600 dark:text-emerald-300 font-semibold truncate">
                      已释放 {stats?.released_sources_count} 个旧视频空间
                    </span>
                  )}
                </div>
              </div>

              {/* Notes List */}
              <div className="cv-scroller flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">
                {loading ? (
                  <div className="py-12 text-center text-[12.5px] text-[var(--cv-ink-muted)]">正在加载沉淀池...</div>
                ) : notes.length === 0 ? (
                  <div className="p-5 rounded-[13px] border border-dashed border-[var(--cv-border-strong)] bg-[var(--cv-surface)] text-center space-y-2.5">
                    <div className="w-10 h-10 mx-auto rounded-[11px] bg-emerald-500/12 border border-emerald-500/30 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
                      <Gem className="w-5 h-5" />
                    </div>
                    <div className="text-[13px] font-bold text-[var(--cv-ink)]">沉淀池还没有第一篇笔记</div>
                    <p className="m-0 text-[11.5px] text-[var(--cv-ink-2)] leading-relaxed">
                      在视频双栏播放页点 <strong>「✦ 沉淀笔记」</strong>，左侧精密堆叠看视频+口播，右侧即可写下永久精华。
                    </p>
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
                          'w-full text-left p-3 rounded-[12px] border transition-all cursor-pointer space-y-1.5',
                          active
                            ? 'border-emerald-500/65 border-l-[3px] border-l-emerald-500 bg-[var(--cv-surface-elevated)] shadow-sm ring-1 ring-emerald-500/15'
                            : 'border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-border-strong)]'
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-editorial text-[13px] font-bold text-[var(--cv-ink)] line-clamp-2 leading-snug">
                            {n.pinned && <Pin className="w-3 h-3 inline mr-1 text-emerald-500" />}
                            {n.title}
                          </div>
                          <span className={cn('px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold border shrink-0', mMeta.cls)}>
                            {mMeta.short}
                          </span>
                        </div>
                        {n.summary && (
                          <p className="m-0 text-[11px] text-[var(--cv-ink-2)] line-clamp-2 leading-relaxed">
                            {n.summary}
                          </p>
                        )}
                        <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--cv-ink-muted)] pt-0.5">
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
              </div>
            </>
          ) : (
            /* Right Rail Tab 2: Linked Source Videos + Saved Frames + Local MD Mirror */
            <div className="cv-scroller flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
              {selectedNote ? (
                <>
                  <section className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--cv-ink-muted)] inline-flex items-center gap-1.5">
                      <Film className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                      <span>关联灵感来源视频（{selectedNote.source_videos.length}）</span>
                    </div>
                    {selectedNote.source_videos.length === 0 ? (
                      <div className="p-3.5 rounded-[11px] border border-dashed border-[var(--cv-border)] text-[11.5px] text-[var(--cv-ink-muted)]">
                        当前为独立沉淀笔记，尚未关联具体视频。
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {selectedNote.source_videos.map((sv, idx) => (
                          <div
                            key={`${sv.video_key || sv.video_id}-${idx}`}
                            className="p-2.5 rounded-[11px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-2"
                          >
                            <div className="min-w-0">
                              <div className="text-[12px] font-semibold text-[var(--cv-ink)] line-clamp-2 leading-snug">
                                {sv.title || '未命名视频'}
                              </div>
                              <div className="text-[10.5px] text-[var(--cv-ink-muted)] flex items-center gap-1.5 flex-wrap mt-1">
                                <span>{PLATFORM_META[sv.platform]?.short || sv.platform}</span>
                                {sv.author && <span>@{sv.author}</span>}
                                {sv.still_exists === false || sv.release_state === 'video_deleted' ? (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-semibold">
                                    <CheckCircle2 className="w-2.5 h-2.5" />
                                    原视频已删 · 笔记保留
                                  </span>
                                ) : sv.media_released || sv.release_state === 'media_released' ? (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-semibold">
                                    <CheckCircle2 className="w-2.5 h-2.5" />
                                    已释放 MP4 空间
                                  </span>
                                ) : sv.has_local_video ? (
                                  <span className="text-amber-600 dark:text-amber-300">存有本地 MP4</span>
                                ) : (
                                  <span>轻量文字卡</span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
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
                                  <span>释放视频</span>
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
                    )}
                  </section>

                  <section className="space-y-2 pt-2 border-t border-[var(--cv-border)]/70">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>永久备份关键帧（{selectedNote.saved_frames.length}）</span>
                    </div>
                    {selectedNote.saved_frames.length === 0 ? (
                      <div className="p-3 rounded-[10px] border border-dashed border-[var(--cv-border)] text-[11.5px] text-[var(--cv-ink-muted)]">
                        暂未嵌入关键帧；在视频播放页沉淀时点击「备份当前帧」即可永久留存。
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {selectedNote.saved_frames.map((fr) => (
                          <button
                            key={fr.id}
                            type="button"
                            onClick={() =>
                              setLightboxSrc({
                                src: safeMediaSrc(fr.src),
                                caption: `${fr.timestamp ? `[${fr.timestamp}] ` : ''}${fr.caption || fr.video_title || ''}`,
                              })
                            }
                            className="rounded-[8px] overflow-hidden border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-emerald-500/60 cursor-pointer text-left"
                          >
                            <div className="aspect-video bg-[var(--cv-inset)]">
                              <img src={safeMediaSrc(fr.src)} alt="" className="w-full h-full object-cover" />
                            </div>
                            <div className="px-1.5 py-1 text-[10px] font-mono-num text-[var(--cv-accent)] truncate">
                              {fr.timestamp || '截图'}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>

                  {selectedNote.markdown_path && (
                    <section className="p-3 rounded-[11px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-1.5">
                      <div className="text-[11px] font-bold text-[var(--cv-ink-2)]">本地 Markdown 镜像路径</div>
                      <code className="block font-mono text-[10.5px] text-[var(--cv-ink-muted)] break-all leading-relaxed">
                        {selectedNote.markdown_path}
                      </code>
                      <div className="flex items-center gap-1.5 pt-1">
                        <Button
                          size="sm"
                          variant="subtle"
                          className="h-7 px-2 text-[11px]"
                          onClick={async () => {
                            await copyToClipboard(selectedNote.markdown_path);
                            toast.success('已复制本地 Markdown 路径');
                          }}
                        >
                          <Copy className="w-3 h-3" />
                          <span>复制路径</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="subtle"
                          className="h-7 px-2 text-[11px]"
                          onClick={() => void handleRevealDistilleryDir()}
                        >
                          <FolderOpen className="w-3 h-3" />
                          <span>打开目录</span>
                        </Button>
                      </div>
                    </section>
                  )}
                </>
              ) : (
                <div className="py-10 text-center text-[12px] text-[var(--cv-ink-muted)]">
                  请先在「全部笔记」中选择一篇沉淀笔记。
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Lightbox for Permanent Keyframes */}
      {lightboxSrc && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxSrc(null)}
          className={cn(
            'fixed inset-0 z-50 flex flex-col items-center justify-center p-6 gap-3',
            fxMode === 'basic' ? 'bg-black/88' : 'bg-black/82 backdrop-blur-sm'
          )}
        >
          <img
            src={lightboxSrc.src}
            alt={lightboxSrc.caption}
            onClick={(e) => e.stopPropagation()}
            className="max-w-[92vw] max-h-[80vh] rounded-[12px] shadow-2xl border border-white/15 object-contain"
          />
          <div className="flex items-center gap-3 text-white/90 text-[12.5px]">
            <span>{lightboxSrc.caption}</span>
            <Button size="sm" variant="subtle" onClick={() => setLightboxSrc(null)}>
              关闭 (Esc)
            </Button>
          </div>
        </div>
      )}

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
        fxMode={fxMode}
        onParticleTrigger={onParticleTrigger}
        context={aiEditingCtx}
        onClose={() => setAiEditingOpen(false)}
        onOpenExternal={onOpenExternal}
      />
    </motion.div>
  );
}
