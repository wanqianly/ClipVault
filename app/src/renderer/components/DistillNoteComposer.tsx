import * as React from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  Film,
  Gem,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Quote,
  ShieldCheck,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  type DistilledNote,
  type DistilledNoteFrame,
  type DistilledNoteSourceVideo,
  type KeyframeItem,
  type VideoItem,
} from '@/lib/api';
import { CATEGORIES, cn, safeMediaSrc } from '@/lib/utils';
import { Button } from './ui/button';
import { ConfirmDialog } from './ConfirmDialog';

interface DistillNoteComposerProps {
  item: VideoItem;
  currentTimeLabel: string;
  currentQuoteText: string;
  activeKeyframe: KeyframeItem | null;
  allNotes: DistilledNote[];
  onNoteSaved: (note: DistilledNote) => Promise<void> | void;
  onOpenDistillery?: (noteId?: number) => void;
  onReleaseVideoMedia?: (item: VideoItem) => Promise<void>;
  onExitDistillMode: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

const MATURITY_OPTIONS: Array<{
  id: 'seed' | 'refining' | 'distilled';
  label: string;
  badge: string;
}> = [
  { id: 'seed', label: '🌱 萌芽想法', badge: '刚记下灵感' },
  { id: 'refining', label: '🧪 提炼中', badge: '持续补充' },
  { id: 'distilled', label: '💎 已入沉淀池', badge: '长期资产' },
];

function renderInlineMarkdown(text: string): React.ReactNode {
  const parts = String(text || '').split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-[var(--cv-ink)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-[var(--cv-inset)] border border-[var(--cv-border)] font-mono text-[11.5px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

export function renderSimpleMarkdown(md: string) {
  const lines = String(md || '').split(/\r?\n/);
  return lines.map((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={i} className="h-2" />;
    if (trimmed.startsWith('### ')) {
      return (
        <h4 key={i} className="m-0 pt-2 pb-1 text-[13.5px] font-bold text-[var(--cv-ink)]">
          {renderInlineMarkdown(trimmed.slice(4))}
        </h4>
      );
    }
    if (trimmed.startsWith('## ')) {
      return (
        <h3 key={i} className="m-0 pt-2.5 pb-1 text-[14.5px] font-bold text-[var(--cv-ink)] border-b border-[var(--cv-border)]">
          {renderInlineMarkdown(trimmed.slice(3))}
        </h3>
      );
    }
    if (trimmed.startsWith('# ')) {
      return (
        <h2 key={i} className="m-0 pt-2 pb-1 font-editorial text-[16px] font-bold text-[var(--cv-ink)]">
          {renderInlineMarkdown(trimmed.slice(2))}
        </h2>
      );
    }
    if (trimmed.startsWith('> ')) {
      return (
        <blockquote
          key={i}
          className="m-0 my-1 pl-3 py-1 border-l-[3px] border-[var(--cv-accent)] bg-[var(--cv-inset)] rounded-r-[8px] text-[12.5px] text-[var(--cv-ink-2)] leading-relaxed"
        >
          {renderInlineMarkdown(trimmed.slice(2))}
        </blockquote>
      );
    }
    if (/^[-*]\s+/.test(trimmed)) {
      return (
        <div key={i} className="flex items-start gap-2 text-[13px] text-[var(--cv-ink)] leading-relaxed pl-1">
          <span className="text-[var(--cv-accent)] font-bold">•</span>
          <span>{renderInlineMarkdown(trimmed.replace(/^[-*]\s+/, ''))}</span>
        </div>
      );
    }
    const numMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
    if (numMatch) {
      return (
        <div key={i} className="flex items-start gap-2 text-[13px] text-[var(--cv-ink)] leading-relaxed pl-1">
          <span className="font-mono-num text-[var(--cv-accent)] font-bold shrink-0">{numMatch[1]}</span>
          <span>{renderInlineMarkdown(numMatch[2])}</span>
        </div>
      );
    }
    return (
      <p key={i} className="m-0 text-[13px] text-[var(--cv-ink)] leading-[1.75] whitespace-pre-wrap">
        {renderInlineMarkdown(line)}
      </p>
    );
  });
}

export function DistillNoteComposer({
  item,
  currentTimeLabel,
  currentQuoteText,
  activeKeyframe,
  allNotes,
  onNoteSaved,
  onOpenDistillery,
  onReleaseVideoMedia,
  onExitDistillMode,
  onDirtyChange,
}: DistillNoteComposerProps) {
  const linkedNotes = React.useMemo(
    () =>
      allNotes.filter((n) =>
        n.source_videos.some((sv) => sv.video_key === item.video_key || sv.video_id === item.id)
      ),
    [allNotes, item.id, item.video_key]
  );

  const [targetMode, setTargetMode] = React.useState<'new' | 'existing'>(() =>
    linkedNotes.length > 0 ? 'existing' : 'new'
  );
  const [selectedNoteId, setSelectedNoteId] = React.useState<number>(() =>
    linkedNotes[0]?.id ?? allNotes[0]?.id ?? 0
  );
  const [title, setTitle] = React.useState('');
  const [summary, setSummary] = React.useState('');
  const [category, setCategory] = React.useState(item.category || '知识沉淀');
  const [maturity, setMaturity] = React.useState<'seed' | 'refining' | 'distilled'>('distilled');
  const [tags, setTags] = React.useState<string[]>(() => (item.tags || []).slice(0, 4));
  const [tagDraft, setTagDraft] = React.useState('');
  const [contentMd, setContentMd] = React.useState('');
  const [savedFrames, setSavedFrames] = React.useState<DistilledNoteFrame[]>([]);
  const [previewMd, setPreviewMd] = React.useState(false);
  const [copyingFrame, setCopyingFrame] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = React.useState(false);
  const [confirmReleaseOpen, setConfirmReleaseOpen] = React.useState(false);
  const [releasingMedia, setReleasingMedia] = React.useState(false);
  const [lastSavedNote, setLastSavedNote] = React.useState<DistilledNote | null>(null);
  const [isDirty, setIsDirty] = React.useState(false);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  const draftStorageKey = `clipvault:distill_draft:v1:${item.video_key || item.id}`;

  // Hydrate fields cleanly when switching between New vs Existing note
  React.useEffect(() => {
    if (targetMode === 'existing') {
      const target = allNotes.find((n) => n.id === selectedNoteId) || linkedNotes[0] || allNotes[0];
      if (target) {
        setSelectedNoteId(target.id);
        setTitle(target.title);
        setSummary(target.summary);
        setCategory(target.category || '知识沉淀');
        setMaturity(target.maturity || 'distilled');
        setTags(target.tags || []);
        setContentMd(target.content_md || '');
        setSavedFrames(target.saved_frames || []);
        setIsDirty(false);
        return;
      }
      setTargetMode('new');
    }

    // Restore crash-safe draft if present for this video
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          setTitle(String(parsed.title || `${item.title} · 我的沉淀`));
          setSummary(String(parsed.summary || ''));
          setCategory(String(parsed.category || item.category || '知识沉淀'));
          setMaturity(['seed', 'refining', 'distilled'].includes(parsed.maturity) ? parsed.maturity : 'distilled');
          setTags(Array.isArray(parsed.tags) ? parsed.tags : (item.tags || []).slice(0, 4));
          setContentMd(String(parsed.contentMd || ''));
          setSavedFrames(Array.isArray(parsed.savedFrames) ? parsed.savedFrames : []);
          setIsDirty(Boolean(parsed.contentMd || parsed.summary));
          return;
        }
      }
    } catch {}

    setTitle(`${item.title}`);
    setSummary(item.tldr ? `我的核心收获：${item.tldr}` : '');
    setCategory(item.category || '知识沉淀');
    setMaturity('distilled');
    setTags((item.tags || []).slice(0, 4));
    setContentMd('');
    setSavedFrames([]);
    setIsDirty(false);
  }, [targetMode, selectedNoteId, item.id]);

  // Report dirty state up to ReadingDrawer for exit protection
  React.useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Persist local crash-safe draft in browser storage while editing a new note
  React.useEffect(() => {
    if (targetMode !== 'new' || !isDirty) return;
    try {
      localStorage.setItem(
        draftStorageKey,
        JSON.stringify({ title, summary, category, maturity, tags, contentMd, savedFrames })
      );
    } catch {}
  }, [targetMode, isDirty, draftStorageKey, title, summary, category, maturity, tags, contentMd, savedFrames]);

  const insertAtCursor = (snippet: string) => {
    const el = textareaRef.current;
    setIsDirty(true);
    if (!el || previewMd) {
      setContentMd((prev) => (prev.trim() ? `${prev.trimEnd()}\n${snippet}` : snippet));
      return;
    }
    const start = el.selectionStart ?? contentMd.length;
    const end = el.selectionEnd ?? contentMd.length;
    const next = `${contentMd.slice(0, start)}${snippet}${contentMd.slice(end)}`;
    setContentMd(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleInsertTimecode = () => {
    insertAtCursor(`[${currentTimeLabel}] `);
  };

  const handleInsertQuote = () => {
    const text = (currentQuoteText || item.tldr || item.title || '').trim();
    if (!text) {
      toast.info('当前时间点暂无可引用的讲解/口播句');
      return;
    }
    insertAtCursor(`\n> [${currentTimeLabel}] ${text}\n\n我的思考：`);
  };

  const handleCopyKeyframePermanent = async () => {
    const targetSrc = activeKeyframe?.src || item.cover_url;
    if (!targetSrc) {
      toast.info('当前视频暂无本地关键帧或封面可嵌入');
      return;
    }
    setCopyingFrame(true);
    try {
      const res = await api.copyFrameToDistillery({
        src: targetSrc,
        timestamp: activeKeyframe?.timestamp || currentTimeLabel,
        caption: activeKeyframe?.caption || item.title,
        video_key: item.video_key,
        video_title: item.title,
      });
      if (res.ok && res.frame) {
        setSavedFrames((prev) =>
          prev.some((f) => f.src === res.frame.src) ? prev : [...prev, res.frame]
        );
        setIsDirty(true);
        toast.success('已永久拷贝关键帧到沉淀池（后续删掉原视频也不会丢失配图）');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '嵌入关键帧失败');
    } finally {
      setCopyingFrame(false);
    }
  };

  const addTag = () => {
    const tokens = tagDraft
      .split(/[,，\s#]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!tokens.length) return;
    const next = [...tags];
    for (const t of tokens) {
      if (!next.includes(t) && next.length < 10) next.push(t);
    }
    setTags(next);
    setTagDraft('');
    setIsDirty(true);
  };

  const buildSourceVideoSnapshot = (): DistilledNoteSourceVideo => ({
    video_id: item.id,
    video_key: item.video_key,
    title: item.title,
    author: item.author || '',
    platform: item.platform || 'douyin',
    url: item.url || '',
    collected_at: item.collected_at || '',
    released: false,
  });

  const handleRequestCommit = () => {
    if (!title.trim()) {
      toast.error('请先给这篇沉淀笔记起一个标题');
      return;
    }
    if (!contentMd.trim() && !summary.trim()) {
      toast.error('请至少写下一点你的总结或核心结论后再入池');
      return;
    }
    setConfirmSaveOpen(true);
  };

  const handleConfirmedSave = async () => {
    setSaving(true);
    try {
      let saved: DistilledNote;
      if (targetMode === 'existing' && selectedNoteId > 0) {
        const res = await api.updateDistilledNote(selectedNoteId, {
          title: title.trim(),
          summary: summary.trim(),
          content_md: contentMd,
          category: category.trim() || '知识沉淀',
          tags,
          maturity,
          add_source_video: buildSourceVideoSnapshot(),
          saved_frames: savedFrames,
        });
        saved = res.note;
      } else {
        const res = await api.createDistilledNote({
          title: title.trim(),
          summary: summary.trim(),
          content_md: contentMd,
          category: category.trim() || '知识沉淀',
          tags,
          maturity,
          source_video: buildSourceVideoSnapshot(),
          saved_frames: savedFrames,
        });
        saved = res.note;
        setTargetMode('existing');
        setSelectedNoteId(saved.id);
        try {
          localStorage.removeItem(draftStorageKey);
        } catch {}
      }
      setLastSavedNote(saved);
      setIsDirty(false);
      setConfirmSaveOpen(false);
      await onNoteSaved(saved);
      toast.success(`已确认写入个人沉淀池：《${saved.title}》（同步落盘为本地 Markdown）`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '写入沉淀池失败');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmedReleaseMedia = async () => {
    if (!onReleaseVideoMedia) return;
    setReleasingMedia(true);
    try {
      await onReleaseVideoMedia(item);
      setConfirmReleaseOpen(false);
    } finally {
      setReleasingMedia(false);
    }
  };

  return (
    <div
      data-distill-composer="open"
      className="flex flex-col h-full min-h-0 bg-[var(--cv-surface-elevated)] border-l border-[var(--cv-border)]"
    >
      {/* Top Studio Header */}
      <div className="px-4 py-3 border-b border-[var(--cv-border)] bg-gradient-to-r from-emerald-500/8 via-cyan-500/6 to-transparent flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7.5 h-7.5 rounded-[9px] bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <Gem className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[13.5px] font-bold text-[var(--cv-ink)] truncate">个人沉淀笔记栏</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                永久独立资产
              </span>
              {isDirty && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                  待确认入池
                </span>
              )}
            </div>
            <div className="text-[11px] text-[var(--cv-ink-muted)] truncate">
              原视频可随时删除腾空间，这里的笔记与配图永远留给你自己
            </div>
          </div>
        </div>
        <Button size="sm" variant="ghost" onClick={onExitDistillMode} className="h-7.5 px-2 text-[11.5px] shrink-0">
          退出沉淀
        </Button>
      </div>

      {/* Mode Switcher: New Note vs Merge into Existing Note */}
      <div className="px-4 py-2.5 border-b border-[var(--cv-border)] bg-[var(--cv-inset)]/65 flex items-center gap-2 flex-wrap shrink-0">
        <div className="inline-flex p-0.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] shrink-0">
          <button
            type="button"
            onClick={() => setTargetMode('new')}
            className={cn(
              'px-2.5 py-1 rounded-[6px] text-[11.5px] font-medium cursor-pointer transition-colors',
              targetMode === 'new'
                ? 'bg-[var(--cv-ink)] text-[var(--cv-surface)] font-semibold'
                : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
            )}
          >
            新建沉淀笔记
          </button>
          <button
            type="button"
            disabled={allNotes.length === 0}
            onClick={() => setTargetMode('existing')}
            className={cn(
              'px-2.5 py-1 rounded-[6px] text-[11.5px] font-medium cursor-pointer transition-colors disabled:opacity-45',
              targetMode === 'existing'
                ? 'bg-[var(--cv-ink)] text-[var(--cv-surface)] font-semibold'
                : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
            )}
          >
            并入已有沉淀 ({allNotes.length})
          </button>
        </div>

        {targetMode === 'existing' && allNotes.length > 0 && (
          <select
            aria-label="选择要并入的已有沉淀笔记"
            value={selectedNoteId}
            onChange={(e) => setSelectedNoteId(Number(e.target.value))}
            className="flex-1 min-w-[160px] h-8 px-2.5 rounded-[8px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
          >
            {linkedNotes.length > 0 && (
              <optgroup label="已关联本视频的沉淀">
                {linkedNotes.map((n) => (
                  <option key={n.id} value={n.id}>
                    💎 {n.title}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="全部沉淀笔记（支持多视频合写）">
              {allNotes
                .filter((n) => !linkedNotes.some((ln) => ln.id === n.id))
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}（{n.category}）
                  </option>
                ))}
            </optgroup>
          </select>
        )}
      </div>

      {/* Main Independent Scrollable Note Authoring Area */}
      <div className="cv-scroller flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
        {/* Title + Summary */}
        <div className="space-y-2">
          <input
            type="text"
            aria-label="沉淀笔记标题"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setIsDirty(true);
            }}
            placeholder="给这篇属于你的沉淀笔记起个清晰标题..."
            className="w-full h-10 px-3 rounded-[10px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface)] font-editorial text-[15px] font-bold text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)] focus:ring-2 focus:ring-[var(--cv-accent)]/20"
          />

          <input
            type="text"
            aria-label="一句话核心结论"
            value={summary}
            onChange={(e) => {
              setSummary(e.target.value);
              setIsDirty(true);
            }}
            placeholder="一句话写下你的核心收获 / 底层规律（以后扫一眼就能想起来）..."
            className="w-full h-8.5 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12.5px] text-[var(--cv-ink)] placeholder:text-[var(--cv-ink-muted)] outline-none focus:border-[var(--cv-accent)]"
          />
        </div>

        {/* Category + Maturity + Quick Tags */}
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="text"
            list="cv-distill-cats"
            aria-label="沉淀分类"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setIsDirty(true);
            }}
            placeholder="沉淀分类"
            className="w-[120px] h-7.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[11.5px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
          />
          <datalist id="cv-distill-cats">
            <option value="知识沉淀" />
            <option value="认知心法" />
            <option value="实操方法论" />
            <option value="创作灵感" />
            {CATEGORIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>

          <div className="inline-flex p-0.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
            {MATURITY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setMaturity(opt.id);
                  setIsDirty(true);
                }}
                className={cn(
                  'px-2 py-0.5 rounded-[6px] text-[11px] font-medium cursor-pointer transition-colors',
                  maturity === opt.id
                    ? 'bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] font-semibold shadow-xs border border-[var(--cv-border)]'
                    : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)]'
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* One-Click Citation & Clipping Toolbar */}
        <div className="p-2 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-1.5 flex-wrap">
          <div className="flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={handleInsertTimecode}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-[7px] bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[11.5px] font-medium text-[var(--cv-ink)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] cursor-pointer transition-colors"
            >
              <Clock className="w-3 h-3" />
              <span>插入 [{currentTimeLabel}]</span>
            </button>
            <button
              type="button"
              onClick={handleInsertQuote}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-[7px] bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[11.5px] font-medium text-[var(--cv-ink)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] cursor-pointer transition-colors"
            >
              <Quote className="w-3 h-3" />
              <span>引用当前口播/重点</span>
            </button>
            <button
              type="button"
              disabled={copyingFrame}
              onClick={() => void handleCopyKeyframePermanent()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-[7px] bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[11.5px] font-medium text-[var(--cv-ink)] hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-300 cursor-pointer transition-colors disabled:opacity-50"
            >
              {copyingFrame ? <Loader2 className="w-3 h-3 animate-spin" /> : <ImageIcon className="w-3 h-3" />}
              <span>永久保存当前帧</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setPreviewMd((p) => !p)}
            className={cn(
              'inline-flex items-center gap-1 px-2 py-1 rounded-[7px] text-[11px] font-semibold cursor-pointer border',
              previewMd
                ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] border-[var(--cv-accent)]'
                : 'bg-[var(--cv-surface)] text-[var(--cv-ink-2)] border-[var(--cv-border)] hover:text-[var(--cv-ink)]'
            )}
          >
            {previewMd ? <Pencil className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            <span>{previewMd ? '回到写作' : '预览'}</span>
          </button>
        </div>

        {/* Markdown Editor / Preview Surface */}
        {previewMd ? (
          <div className="min-h-[240px] p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-1">
            {contentMd.trim() ? (
              renderSimpleMarkdown(contentMd)
            ) : (
              <div className="text-[12.5px] text-[var(--cv-ink-muted)] py-10 text-center">
                正文为空，切回「写作」记下你的核心提炼吧。
              </div>
            )}
          </div>
        ) : (
          <textarea
            ref={textareaRef}
            aria-label="沉淀笔记正文"
            rows={10}
            value={contentMd}
            onChange={(e) => {
              setContentMd(e.target.value);
              setIsDirty(true);
            }}
            placeholder={`一边看左侧堆叠面板的视频和口播，一边在这里写下真正属于你自己的沉淀：\n\n## 我的核心提炼\n- 这段真正有价值的观点/方法是什么？\n- 我准备怎么用在自己的工作/项目里？\n\n（点上方按钮可一键插入时间码、引用口播或永久备份关键帧）`}
            className="cv-autosize-lg w-full min-h-[240px] p-3.5 rounded-[12px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface)] text-[13px] leading-[1.75] text-[var(--cv-ink)] placeholder:text-[var(--cv-ink-muted)] outline-none focus:border-[var(--cv-accent)] focus:ring-2 focus:ring-[var(--cv-accent)]/20"
          />
        )}

        {/* Permanent Saved Keyframes Strip (Survives Video Deletion!) */}
        {savedFrames.length > 0 && (
          <div className="p-3 rounded-[11px] border border-emerald-500/30 bg-emerald-500/6 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>已独立备份的精华关键帧（{savedFrames.length} 张 · 删原视频不丢）</span>
              </span>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1 cv-scroller">
              {savedFrames.map((fr) => (
                <div
                  key={fr.id}
                  className="relative w-[112px] shrink-0 rounded-[8px] overflow-hidden border border-[var(--cv-border)] bg-[var(--cv-surface)]"
                >
                  <div className="aspect-video bg-[var(--cv-inset)]">
                    <img src={safeMediaSrc(fr.src)} alt={fr.caption || ''} className="w-full h-full object-cover" />
                  </div>
                  <div className="px-1.5 py-1 text-[10px] text-[var(--cv-ink-2)] truncate font-mono-num">
                    {fr.timestamp || '截图'} {fr.caption ? `· ${fr.caption}` : ''}
                  </div>
                  <button
                    type="button"
                    aria-label="移除该配图"
                    onClick={() => {
                      setSavedFrames((prev) => prev.filter((x) => x.id !== fr.id));
                      setIsDirty(true);
                    }}
                    className="absolute top-1 right-1 w-4.5 h-4.5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer hover:bg-rose-600"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tags */}
        <div className="flex items-center gap-1.5 flex-wrap pt-1">
          <Tag className="w-3.5 h-3.5 text-[var(--cv-ink-muted)] shrink-0" />
          {tags.map((tg, idx) => (
            <span
              key={`${tg}-${idx}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-[var(--cv-inset)] border border-[var(--cv-border)] text-[var(--cv-ink-2)]"
            >
              #{tg}
              <button
                type="button"
                onClick={() => {
                  setTags(tags.filter((_, i) => i !== idx));
                  setIsDirty(true);
                }}
                className="hover:text-[var(--cv-danger)] cursor-pointer"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}
          <input
            type="text"
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                addTag();
              }
            }}
            placeholder="+ 标签回车"
            className="w-24 h-6 px-2 rounded-full border border-dashed border-[var(--cv-border-strong)] bg-transparent text-[11px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
          />
        </div>

        {/* Post-Save Success Ribbon + Optional Release Heavy MP4 Shortcut */}
        {lastSavedNote && !isDirty && (
          <div className="p-3 rounded-[11px] border border-emerald-500/35 bg-emerald-500/10 space-y-2 text-[12px]">
            <div className="flex items-center justify-between gap-2 text-emerald-700 dark:text-emerald-300 font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>已安全沉淀至个人沉淀池</span>
              </span>
              {onOpenDistillery && (
                <button
                  type="button"
                  onClick={() => onOpenDistillery(lastSavedNote.id)}
                  className="text-[11.5px] underline cursor-pointer"
                >
                  进入沉淀池查看 ↗
                </button>
              )}
            </div>
            {item.local_video_path && onReleaseVideoMedia && (
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-emerald-500/20 text-[11.5px] text-[var(--cv-ink-2)]">
                <span className="inline-flex items-center gap-1 truncate">
                  <HardDrive className="w-3.5 h-3.5 shrink-0" />
                  <span>既然精华已沉淀，可释放本片本地 MP4 腾空间</span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="subtle"
                  className="h-7 px-2 text-[11px] shrink-0"
                  onClick={() => setConfirmReleaseOpen(true)}
                >
                  释放视频文件
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sticky Bottom Commit Bar (Explicit Confirmation Required!) */}
      <footer className="px-4 py-2.5 border-t border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-2 shrink-0">
        <div className="text-[11px] text-[var(--cv-ink-muted)] inline-flex items-center gap-1.5 truncate">
          <Layers className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <span className="truncate">
            {contentMd.replace(/\s+/g, '').length} 字 · {savedFrames.length} 帧配图 · 写入前将再次确认
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={saving}
          onClick={handleRequestCommit}
          className="h-8 px-3.5 shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{targetMode === 'existing' ? '确认更新沉淀池' : '确认沉淀入池'}</span>
        </Button>
      </footer>

      {/* Explicit Confirmation Dialog before writing to Personal Distillery */}
      <ConfirmDialog
        open={confirmSaveOpen}
        tone="primary"
        title={targetMode === 'existing' ? '确认更新这篇个人沉淀笔记？' : '确认将这篇笔记写入个人沉淀池？'}
        description={`《${title.trim()}》将作为你独有的长期知识资产保存，同步写入本地独立 Markdown 文件。`}
        details={[
          `归类：${category || '知识沉淀'} ｜ 成熟度：${MATURITY_OPTIONS.find((m) => m.id === maturity)?.label}`,
          `正文约 ${contentMd.replace(/\s+/g, '').length} 字，包含 ${savedFrames.length} 张永久备份的关键帧配图`,
          '即使未来你清理或彻底删除原视频释放硬盘空间，这篇沉淀笔记也绝不会被连带删除；外部 Agent 仅可只读检索。',
        ]}
        confirmLabel={targetMode === 'existing' ? '确认更新' : '确认沉淀入池'}
        cancelLabel="再改改"
        busy={saving}
        onConfirm={handleConfirmedSave}
        onCancel={() => setConfirmSaveOpen(false)}
      />

      {/* Explicit Confirmation Dialog before releasing heavy local MP4 */}
      <ConfirmDialog
        open={confirmReleaseOpen}
        tone="warning"
        title="确认仅释放该视频的本地 MP4 缓存？"
        description={`将删除《${item.title}》占用的本地视频文件以释放硬盘空间。`}
        details={[
          '你在沉淀池写好的个人笔记、文字摘录与备份关键帧 100% 保留',
          '主库中的文字卡片与 AI 摘要依然保留，后续如需再看仍可重新缓存或打开原链接',
        ]}
        confirmLabel="确认释放视频缓存"
        cancelLabel="先留着"
        busy={releasingMedia}
        onConfirm={handleConfirmedReleaseMedia}
        onCancel={() => setConfirmReleaseOpen(false)}
      />
    </div>
  );
}
