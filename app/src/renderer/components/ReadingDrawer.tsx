import * as React from 'react';
import { Dialog } from 'radix-ui';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BookOpenText,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  Film,
  Grid2x2,
  Heart,
  Image as ImageIcon,
  Link,
  Maximize2,
  MessageSquare,
  Pencil,
  Play,
  Save,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { KeyframeItem, VideoItem } from '@/lib/api';
import {
  CATEGORIES,
  cn,
  CONTENT_TYPES,
  copyToClipboard,
  formatCompactNum,
  formatContentType,
  getCategorySlot,
  parseTimecodeToSeconds,
  PENETRATION_META,
  PLATFORM_META,
  safeHttpUrl,
  safeMediaSrc,
  splitTimecodes,
  STATUS_LABELS,
} from '@/lib/utils';
import { Button } from './ui/button';

interface ReadingDrawerProps {
  item: VideoItem | null;
  positionLabel: string;
  onClose: () => void;
  onStep: (delta: -1 | 1) => void;
  onPatch: (id: number, patch: Partial<VideoItem> & { record_style_learning?: boolean }) => Promise<VideoItem | void>;
  onHardDelete: (id: number) => Promise<void>;
  onJumpRelated: (id: number) => void;
}

function formatItemMarkdown(it: VideoItem): string {
  const lines = [`# ${it.title}`];
  const meta = [
    `平台：${PLATFORM_META[it.platform]?.label || it.platform}`,
    `穿透等级：${it.penetration_level}`,
    it.author ? `博主：@${it.author}` : '',
    `领域：${it.category}`,
    `体裁：${it.content_type}`,
    it.rating ? `含金量：${it.rating}/5` : '',
    it.collected_at ? `收藏：${it.collected_at}` : '',
  ].filter(Boolean);
  lines.push(meta.join(' | '));
  if (it.url) lines.push(`原视频：${it.url}`);
  lines.push('');
  if (it.tldr) lines.push(`> ${it.tldr}`, '');
  if (it.pitfalls) lines.push('## 前提限制与避坑提醒', it.pitfalls, '');
  if (it.key_points.length) lines.push('## 核心要点', ...it.key_points.map((x) => `- ${x}`), '');
  if (it.steps.length) {
    lines.push('## 实操步骤', ...it.steps.map((x, idx) => `- [${it.checklist_done.includes(idx) ? 'x' : ' '}] ${idx + 1}. ${x}`), '');
  }
  if (it.resources.length) lines.push('## 提及资源', ...it.resources.map((x) => `- ${x}`), '');
  if (it.plain_explainer) lines.push('## 通俗解读与背景补充', it.plain_explainer, '');
  if (it.user_notes) lines.push('## 我的批注', it.user_notes, '');
  if (it.transcript) lines.push('## 逐字稿', it.transcript, '');
  return lines.join('\n');
}

export function ReadingDrawer({
  item,
  positionLabel,
  onClose,
  onStep,
  onPatch,
  onHardDelete,
  onJumpRelated,
}: ReadingDrawerProps) {
  const [notesDraft, setNotesDraft] = React.useState('');
  const [saveState, setSaveState] = React.useState<'' | 'saving' | 'saved'>('');
  const [transcriptOpen, setTranscriptOpen] = React.useState(false);
  const [lightboxFrame, setLightboxFrame] = React.useState<KeyframeItem | null>(null);
  const [showSheetMode, setShowSheetMode] = React.useState(false);
  const [editMode, setEditMode] = React.useState(false);
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [rememberStyle, setRememberStyle] = React.useState(true);
  const [editForm, setEditForm] = React.useState({
    title: '',
    tldr: '',
    category: '未分类',
    content_type: '观点金句',
    tagsText: '',
    pitfalls: '',
    keyPointsText: '',
    stepsText: '',
    resourcesText: '',
    plain_explainer: '',
  });
  const saveTimer = React.useRef<number | null>(null);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const [catInputDraft, setCatInputDraft] = React.useState('');

  const jumpToVideoTime = React.useCallback((tc: string) => {
    const secs = parseTimecodeToSeconds(tc);
    if (videoRef.current) {
      videoRef.current.currentTime = secs;
      videoRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      videoRef.current.play().catch(() => {});
      toast.success(`已定位本地原片 ${tc}`);
    } else {
      toast.info(`对应原视频时间点：${tc}（若需内置秒跳播放，可在穿透策略里关闭“自动删原 MP4”）`);
    }
  }, []);

  const openEditMode = React.useCallback((target: VideoItem) => {
    setEditForm({
      title: target.title || '',
      tldr: target.tldr || '',
      category: target.category || '未分类',
      content_type: target.content_type || '观点金句',
      tagsText: (target.tags || []).join(', '),
      pitfalls: target.pitfalls || '',
      keyPointsText: (target.key_points || []).join('\n'),
      stepsText: (target.steps || []).join('\n'),
      resourcesText: (target.resources || []).join('\n'),
      plain_explainer: target.plain_explainer || '',
    });
    setEditMode(true);
  }, []);

  const handleSaveEdit = async () => {
    if (!item) return;
    setSavingEdit(true);
    try {
      const splitLines = (s: string) =>
        s.split(/\r?\n/).map((x) => x.trim().replace(/^\d+[.、]\s*/, '').replace(/^[-*•]\s*/, '')).filter(Boolean);
      const parsedTags = editForm.tagsText
        .split(/[,，、;\s]+/)
        .map((x) => x.trim().replace(/^#+/, ''))
        .filter(Boolean)
        .slice(0, 8);
      const updated = await onPatch(item.id, {
        title: editForm.title.trim() || item.title,
        tldr: editForm.tldr.trim(),
        category: editForm.category,
        content_type: editForm.content_type,
        tags: parsedTags,
        pitfalls: editForm.pitfalls.trim(),
        key_points: splitLines(editForm.keyPointsText),
        steps: splitLines(editForm.stepsText),
        resources: splitLines(editForm.resourcesText),
        plain_explainer: editForm.plain_explainer.trim(),
        record_style_learning: rememberStyle,
      });
      setEditMode(false);
      if (updated && (updated as VideoItem)._style_learned) {
        toast.success('已保存修改，并已记入 AI 风格记忆（下次整理将参考你的风格）');
      } else {
        toast.success('已保存你的修改（重导不会被覆盖）');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingEdit(false);
    }
  };

  React.useEffect(() => {
    setNotesDraft(item?.user_notes ?? '');
    setCatInputDraft(item?.category ?? '');
    setSaveState('');
    setTranscriptOpen(false);
    setLightboxFrame(null);
    setShowSheetMode(false);
    setEditMode(false);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [item?.id]);

  React.useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (lightboxFrame) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setLightboxFrame(null);
        }
        return;
      }
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        onStep(1);
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        onStep(-1);
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        onPatch(item.id, { starred: !item.starred });
      } else if (e.key.toLowerCase() === 'd') {
        e.preventDefault();
        onPatch(item.id, { status: item.status === 'done' ? 'inbox' : 'done' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, lightboxFrame, onStep, onPatch]);

  const handleNotesChange = (val: string) => {
    setNotesDraft(val);
    if (!item) return;
    setSaveState('saving');
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    const id = item.id;
    saveTimer.current = window.setTimeout(async () => {
      await onPatch(id, { user_notes: val });
      setSaveState('saved');
    }, 450);
  };

  const toggleStep = async (stepIdx: number) => {
    if (!item) return;
    const set = new Set(item.checklist_done);
    if (set.has(stepIdx)) set.delete(stepIdx);
    else set.add(stepIdx);
    await onPatch(item.id, { checklist_done: [...set].sort((a, b) => a - b) });
  };

  const cleanUrl = safeHttpUrl(item?.url);
  const coverUrl = safeMediaSrc(item?.cover_url);
  const localVideoUrl = safeMediaSrc(item?.local_video_path);
  const contactSheetUrl = safeMediaSrc(item?.contact_sheet_path);
  const doneSet = new Set(item?.checklist_done ?? []);
  const plat = item ? PLATFORM_META[item.platform]?.label || item.platform : '';
  const catSlot = getCategorySlot(item?.category);
  const pMeta = item ? PENETRATION_META[item.penetration_level] || PENETRATION_META.L1 : PENETRATION_META.L1;

  return (
    <Dialog.Root
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) {
          if (lightboxFrame) setLightboxFrame(null);
          else onClose();
        }
      }}
    >
      <AnimatePresence>
        {item && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[5px]"
              />
            </Dialog.Overlay>

            <Dialog.Content asChild aria-describedby={undefined}>
              <motion.div
                initial={{ opacity: 0, x: 48 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 48 }}
                transition={{ type: 'spring', stiffness: 390, damping: 34, mass: 0.85 }}
                className="cv-chrome fixed top-0 right-0 z-50 h-dvh w-[min(690px,95vw)] flex flex-col border-l border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] shadow-2xl outline-none"
              >
                {/* Top Reading Toolbar */}
                <header className="px-5 py-3.5 border-b border-[var(--cv-border)] flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-1.5">
                    <Button size="icon" variant="subtle" onClick={() => onStep(-1)} title="上一条 (K)">
                      <ChevronUp className="w-4 h-4" />
                    </Button>
                    <Button size="icon" variant="subtle" onClick={() => onStep(1)} title="下一条 (J)">
                      <ChevronDown className="w-4 h-4" />
                    </Button>
                    <span className="ml-1.5 text-[12px] text-[var(--cv-ink-muted)] tabular-nums">
                      {positionLabel}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {!editMode ? (
                      <Button
                        size="sm"
                        variant="subtle"
                        onClick={() => openEditMode(item)}
                        title="直接修改标题、记忆钩子、步骤与通俗解读"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>编辑</span>
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={savingEdit}
                        onClick={handleSaveEdit}
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{savingEdit ? '保存中...' : '保存修改'}</span>
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="subtle"
                      onClick={() => onPatch(item.id, { starred: !item.starred })}
                      title="快捷键 S"
                    >
                      <Star className={cn('w-3.5 h-3.5', item.starred && 'fill-amber-500 text-amber-500')} />
                      <span>{item.starred ? '已标星' : '标星'}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="subtle"
                      onClick={async () => {
                        await copyToClipboard(formatItemMarkdown(item));
                        toast.success('已复制 Markdown 笔记');
                      }}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>复制 MD</span>
                    </Button>
                    {cleanUrl && (
                      <>
                        <Button
                          size="icon"
                          variant="subtle"
                          title="复制原视频链接"
                          onClick={async () => {
                            await copyToClipboard(cleanUrl);
                            toast.success('已复制原视频链接');
                          }}
                        >
                          <Link className="w-3.5 h-3.5" />
                        </Button>
                        <a
                          href={cleanUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-[12px] font-medium border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:bg-[var(--cv-hover)] text-[var(--cv-ink)]"
                        >
                          <span>原视频</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </>
                    )}
                    <Dialog.Close asChild>
                      <Button size="icon" variant="ghost" aria-label="关闭抽屉" title="关闭 (Esc)">
                        <X className="w-4 h-4" />
                      </Button>
                    </Dialog.Close>
                  </div>
                </header>

                {/* Scrollable Reading or Direct-Edit Canvas */}
                <div className="cv-scroller flex-1 overflow-y-auto px-6 py-5 space-y-5">
                  {editMode ? (
                    <div className="space-y-4">
                      <div className="p-3.5 rounded-[12px] border border-[var(--cv-accent)]/35 bg-[var(--cv-accent-soft)]/35 flex items-center justify-between gap-3 flex-wrap">
                        <div className="text-[12.5px] text-[var(--cv-ink)]">
                          <strong>编辑模式</strong> · 改成你最顺眼的样子，重导不会被覆盖
                        </div>
                        <div className="flex items-center gap-2">
                          <Button size="sm" variant="subtle" onClick={() => setEditMode(false)}>
                            取消
                          </Button>
                          <Button size="sm" variant="primary" disabled={savingEdit} onClick={handleSaveEdit}>
                            <Save className="w-3.5 h-3.5" />
                            <span>{savingEdit ? '保存中...' : '保存修改'}</span>
                          </Button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11.5px] font-bold text-[var(--cv-ink-muted)]">事件 / 主题名称（建议 8~18 字）</label>
                        <input
                          type="text"
                          value={editForm.title}
                          onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                          className="w-full h-9 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[14px] font-semibold text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11.5px] font-bold text-[var(--cv-ink-muted)]">中间记忆钩子（建议 ≤2 行，12~26 字）</label>
                        <textarea
                          rows={2}
                          value={editForm.tldr}
                          onChange={(e) => setEditForm({ ...editForm, tldr: e.target.value })}
                          className="w-full p-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13.5px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)] resize-y"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11.5px] font-bold text-[var(--cv-ink-muted)]">分类（可自由输入新建）</label>
                          <input
                            type="text"
                            list="clipvault-cat-suggestions"
                            value={editForm.category}
                            onChange={(e) => setEditForm({ ...editForm, category: e.target.value })}
                            placeholder="输入自然人话分类，如 AI编程"
                            className="w-full h-9 px-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11.5px] font-bold text-[var(--cv-ink-muted)]">体裁</label>
                          <select
                            value={editForm.content_type}
                            onChange={(e) => setEditForm({ ...editForm, content_type: e.target.value })}
                            className="w-full h-9 px-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13px] text-[var(--cv-ink)]"
                          >
                            {Array.from(new Set([...CONTENT_TYPES, editForm.content_type])).map((t) => (
                              <option key={t} value={t}>{t}</option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11.5px] font-bold text-[var(--cv-ink-muted)]">标签（逗号分隔）</label>
                          <input
                            type="text"
                            value={editForm.tagsText}
                            onChange={(e) => setEditForm({ ...editForm, tagsText: e.target.value })}
                            className="w-full h-9 px-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13px] text-[var(--cv-ink)]"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11.5px] font-bold text-[var(--cv-todo)]">前提限制与易错避坑（抽屉顶部警示条，无则留空）</label>
                        <textarea
                          rows={2}
                          value={editForm.pitfalls}
                          onChange={(e) => setEditForm({ ...editForm, pitfalls: e.target.value })}
                          placeholder="如：仅支持 Windows / 需先安装 FFmpeg / 某参数必须打开..."
                          className="w-full p-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)] resize-y"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11.5px] font-bold text-[var(--cv-ink-muted)]">实操步骤（每行一步）</label>
                        <textarea
                          rows={4}
                          value={editForm.stepsText}
                          onChange={(e) => setEditForm({ ...editForm, stepsText: e.target.value })}
                          className="w-full p-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)] resize-y"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11.5px] font-bold text-[var(--cv-ink-muted)]">核心要点（每行一条，支持 [MM:SS] 时间码）</label>
                        <textarea
                          rows={4}
                          value={editForm.keyPointsText}
                          onChange={(e) => setEditForm({ ...editForm, keyPointsText: e.target.value })}
                          className="w-full p-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)] resize-y"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11.5px] font-bold text-[var(--cv-ink-muted)]">提及工具与资源（每行一项）</label>
                        <textarea
                          rows={2}
                          value={editForm.resourcesText}
                          onChange={(e) => setEditForm({ ...editForm, resourcesText: e.target.value })}
                          className="w-full p-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)] resize-y"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11.5px] font-bold text-[var(--cv-ink-muted)]">通俗解读与背景补充</label>
                        <textarea
                          rows={3}
                          value={editForm.plain_explainer}
                          onChange={(e) => setEditForm({ ...editForm, plain_explainer: e.target.value })}
                          className="w-full p-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)] resize-y"
                        />
                      </div>

                      <label className="flex items-center gap-2 text-[12.5px] text-[var(--cv-ink-2)] cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={rememberStyle}
                          onChange={(e) => setRememberStyle(e.target.checked)}
                          className="w-4 h-4 cursor-pointer"
                        />
                        <span>保存时记住我改前 → 改后的偏好，让 AI 下次整理自动贴合我的写法</span>
                      </label>
                    </div>
                  ) : (
                    <>
                  {localVideoUrl ? (
                    <section className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                        <span className="inline-flex items-center gap-1.5">
                          <Film className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                          <span>本地留存原视频（点下方时间码或关键帧可精准秒跳）</span>
                        </span>
                      </div>
                      <video
                        ref={videoRef}
                        src={localVideoUrl}
                        poster={coverUrl || undefined}
                        controls
                        preload="metadata"
                        className="w-full max-h-[300px] rounded-[12px] border border-[var(--cv-border)] bg-black"
                      />
                    </section>
                  ) : coverUrl ? (
                    <img
                      src={coverUrl}
                      alt=""
                      className="w-full max-h-[240px] object-cover rounded-[12px] border border-[var(--cv-border)]"
                    />
                  ) : null}

                  {/* Mineral Editorial Hero Band */}
                  <div
                    data-cat={item.category}
                    data-cat-slot={catSlot}
                    className="cat-tone cv-plate-pattern rounded-[14px] p-4 border space-y-2.5"
                    style={{ borderColor: 'color-mix(in srgb, var(--pigment) 24%, var(--cv-border))' }}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--pigment)', color: 'var(--pigment-ink)' }}
                      >
                        {item.category}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[var(--cv-surface)] border border-[var(--cv-border)]">
                        {formatContentType(item.content_type)}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] text-[var(--cv-ink-2)] bg-[var(--cv-surface)]/80 border border-[var(--cv-border)]">
                        {plat} · {item.source_list}
                      </span>
                      {item.ad_flag !== '无' && (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--cv-danger-soft)] text-[var(--cv-danger)]">
                          {item.ad_flag}
                        </span>
                      )}
                      {item.user_edited && (
                        <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]">
                          已手工润色
                        </span>
                      )}
                    </div>

                    <Dialog.Title className="font-editorial text-[21px] font-bold leading-snug text-[var(--cv-ink)] m-0">
                      {item.title}
                    </Dialog.Title>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-[var(--cv-ink-2)] tabular-nums">
                      {item.author && <span>博主 <strong className="text-[var(--cv-ink)]">@{item.author}</strong></span>}
                      {item.digg_count > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Heart className="w-3.5 h-3.5 opacity-70" />
                          {formatCompactNum(item.digg_count)}
                        </span>
                      )}
                      {item.comment_count > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <MessageSquare className="w-3.5 h-3.5 opacity-70" />
                          {formatCompactNum(item.comment_count)}
                        </span>
                      )}
                      {item.collected_at && <span>收藏 {item.collected_at}</span>}
                      {item.published_at && <span>原发 {item.published_at}</span>}
                      {item.duration && <span>时长 {item.duration}</span>}
                    </div>

                    {/* Transparent Penetration Level Strip */}
                    <div className="pt-2 mt-1 border-t border-[var(--cv-border)]/70 flex items-center justify-between gap-2 flex-wrap text-[12px]">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--cv-ink)]">
                        <ShieldCheck className="w-3.5 h-3.5 text-[var(--cv-done)]" />
                        <span>穿透等级：{pMeta.label}</span>
                        <span className="font-normal text-[var(--cv-ink-2)]">
                          — {item.penetration_note || pMeta.desc}
                        </span>
                      </span>
                      {item.value_score > 0 && (
                        <span className="font-mono-num text-[11px] px-2 py-0.5 rounded-full bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-ink-2)]">
                          价值分 {item.value_score}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Quick Metadata Controls (Supports Free Custom Categories!) */}
                  <datalist id="clipvault-cat-suggestions">
                    {Array.from(new Set([...CATEGORIES, item.category])).map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                  <div className="flex flex-wrap items-center gap-3 px-3.5 py-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
                    <label className="inline-flex items-center gap-1.5 text-[12px]">
                      <span className="text-[var(--cv-ink-muted)]">分类</span>
                      <input
                        type="text"
                        list="clipvault-cat-suggestions"
                        value={catInputDraft}
                        onChange={(e) => setCatInputDraft(e.target.value)}
                        onBlur={() => {
                          const val = catInputDraft.trim();
                          if (val && val !== item.category) {
                            onPatch(item.id, { category: val });
                            toast.success(`分类已改为「${val}」`);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            (e.currentTarget as HTMLInputElement).blur();
                          }
                        }}
                        title="可下拉选择或直接输入自定义人话分类后回车"
                        className="w-28 h-7 px-2 rounded-md border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                      />
                    </label>

                    <div className="inline-flex items-center gap-1.5 text-[12px]">
                      <span className="text-[var(--cv-ink-muted)]">含金量</span>
                      <div className="inline-flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <motion.button
                            key={n}
                            type="button"
                            whileHover={{ scale: 1.25 }}
                            whileTap={{ scale: 0.9 }}
                            onClick={() => onPatch(item.id, { rating: n })}
                            title={`评为 ${n} 星`}
                            className="p-0.5 cursor-pointer"
                          >
                            <Star
                              className={cn(
                                'w-4 h-4 transition-colors',
                                item.rating >= n
                                  ? 'fill-[var(--cv-accent)] text-[var(--cv-accent)]'
                                  : 'text-[var(--cv-border-strong)]'
                              )}
                            />
                          </motion.button>
                        ))}
                      </div>
                    </div>

                    {item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {item.tags.map((t) => (
                          <span
                            key={t}
                            className="px-2 py-0.5 rounded-full text-[11px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-2)]"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* TL;DR Callout */}
                  {item.tldr && (
                    <section className="space-y-2">
                      <h3 className="text-[11px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)] m-0">
                        核心记忆钩子
                      </h3>
                      <p className="m-0 px-4 py-3 rounded-r-[10px] border-l-[3px] border-[var(--cv-accent)] bg-[var(--cv-inset)] font-editorial text-[15.5px] font-semibold leading-relaxed text-[var(--cv-ink)]">
                        {item.tldr}
                      </p>
                    </section>
                  )}

                  {/* Prerequisites & Pitfalls Alert Strip (Anti-Trap Guardrail) */}
                  {item.pitfalls && (
                    <section className="p-3.5 rounded-[12px] border border-[var(--cv-todo)]/35 bg-[var(--cv-todo-soft)]/70 space-y-1.5">
                      <h3 className="text-[11.5px] font-bold tracking-wider uppercase text-[var(--cv-todo)] m-0 inline-flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>前提限制与易错避坑</span>
                      </h3>
                      <p className="m-0 whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--cv-ink)]">
                        {item.pitfalls}
                      </p>
                    </section>
                  )}

                  {/* AI Keyframes Gallery & Contact Sheet Viewer */}
                  {(item.keyframes?.length > 0 || contactSheetUrl) && (
                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[11px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)] m-0 inline-flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                          <span>AI 视觉穿透关键帧（{item.keyframes.length} 帧 · 点击看大图）</span>
                        </h3>
                        {contactSheetUrl && item.keyframes.length > 0 && (
                          <Button
                            size="sm"
                            variant="subtle"
                            onClick={() => setShowSheetMode((s) => !s)}
                          >
                            <Grid2x2 className="w-3.5 h-3.5" />
                            <span>{showSheetMode ? '切回分帧画廊' : '看 AI 宫格拼图'}</span>
                          </Button>
                        )}
                      </div>

                      {showSheetMode && contactSheetUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxFrame({
                              timestamp: 'AI 宫格拼图',
                              src: contactSheetUrl,
                              caption: '供多模态 Agent 一次通览全片画面的 Contact Sheet',
                            })
                          }
                          className="group relative w-full rounded-[12px] overflow-hidden border border-[var(--cv-border)] bg-[var(--cv-inset)] cursor-pointer"
                        >
                          <img src={contactSheetUrl} alt="AI 宫格拼图" className="w-full h-auto block" />
                          <span className="absolute right-2.5 bottom-2.5 px-2 py-1 rounded-md bg-black/60 text-white text-[11px] inline-flex items-center gap-1">
                            <Maximize2 className="w-3 h-3" /> 放大检查
                          </span>
                        </button>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          {item.keyframes.map((kf, idx) => {
                            const src = safeMediaSrc(kf.src);
                            if (!src) return null;
                            const isCover = item.cover_url === kf.src;
                            return (
                              <div
                                key={idx}
                                className="group flex flex-col rounded-[10px] overflow-hidden border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-accent)] text-left transition-all"
                              >
                                <div className="relative aspect-video w-full overflow-hidden bg-black/10">
                                  <button
                                    type="button"
                                    onClick={() => setLightboxFrame(kf)}
                                    className="w-full h-full block cursor-pointer"
                                    title="点击查看大图"
                                  >
                                    <img
                                      src={src}
                                      alt={kf.caption || `关键帧 ${kf.timestamp}`}
                                      loading="lazy"
                                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                    />
                                  </button>
                                  {kf.timestamp && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        jumpToVideoTime(kf.timestamp);
                                      }}
                                      title={localVideoUrl ? `跳转到原片 ${kf.timestamp}` : `时间点 ${kf.timestamp}`}
                                      className="font-mono-num absolute left-1.5 top-1.5 px-1.5 py-0.5 rounded bg-black/68 hover:bg-[var(--cv-accent)] text-white text-[10px] font-semibold inline-flex items-center gap-0.5 cursor-pointer transition-colors"
                                    >
                                      {localVideoUrl && <Play className="w-2.5 h-2.5 fill-current" />}
                                      <span>{kf.timestamp}</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      await onPatch(item.id, { cover_url: kf.src, record_style_learning: false });
                                      toast.success(`已将第 ${idx + 1} 帧设为卡片封面`);
                                    }}
                                    title="将此关键帧设为卡片封面（本地永不失效）"
                                    className={cn(
                                      'absolute right-1.5 top-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold backdrop-blur-md transition-all cursor-pointer inline-flex items-center gap-0.5',
                                      isCover
                                        ? 'bg-emerald-500/90 text-white opacity-100'
                                        : 'bg-black/62 text-white/95 opacity-0 group-hover:opacity-100 hover:bg-[var(--cv-accent)]'
                                    )}
                                  >
                                    {isCover ? (
                                      <>
                                        <Check className="w-2.5 h-2.5" />
                                        <span>封面</span>
                                      </>
                                    ) : (
                                      <span>设封面</span>
                                    )}
                                  </button>
                                </div>
                                {kf.caption && (
                                  <span className="px-2 py-1.5 text-[11px] text-[var(--cv-ink-2)] line-clamp-1">
                                    {kf.caption}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  )}

                  {/* Interactive Checklist */}
                  {item.steps.length > 0 && (
                    <section className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)]">
                        <span>实操步骤清单</span>
                        <span className="tabular-nums text-[var(--cv-done)]">
                          {doneSet.size} / {item.steps.length}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {item.steps.map((step, i) => {
                          const checked = doneSet.has(i);
                          return (
                            <label
                              key={i}
                              className={cn(
                                'flex items-start gap-2.5 px-3 py-2.5 rounded-[10px] border transition-all duration-150 cursor-pointer',
                                checked
                                  ? 'bg-[var(--cv-done-soft)] border-[var(--cv-done)]/30 text-[var(--cv-ink-muted)] line-through'
                                  : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink)] hover:border-[var(--cv-border-strong)]'
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleStep(i)}
                                className="mt-0.5 w-4 h-4 accent-[var(--cv-done)] cursor-pointer"
                              />
                              <span className="text-[13.5px] leading-snug">
                                {i + 1}. {step}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {/* Key Points with Timecode Pills */}
                  {item.key_points.length > 0 && (
                    <section className="space-y-2">
                      <h3 className="text-[11px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)] m-0">
                        核心要点
                      </h3>
                      <ul className="m-0 pl-5 space-y-2 text-[13.5px] leading-relaxed text-[var(--cv-ink)] list-disc">
                        {item.key_points.map((kp, i) => (
                          <li key={i}>
                            {splitTimecodes(kp).map((seg, si) =>
                              seg.type === 'timecode' ? (
                                <button
                                  key={si}
                                  type="button"
                                  onClick={() => jumpToVideoTime(seg.value)}
                                  title={localVideoUrl ? `点击跳播 ${seg.value}` : `原片时间点 ${seg.value}`}
                                  className="font-mono-num inline-block px-1.5 py-0 mr-1.5 rounded text-[11px] font-semibold bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] hover:bg-[var(--cv-accent)] hover:text-white transition-colors cursor-pointer"
                                >
                                  {seg.value}
                                </button>
                              ) : (
                                <React.Fragment key={si}>{seg.value}</React.Fragment>
                              )
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {/* Copyable Resources */}
                  {item.resources.length > 0 && (
                    <section className="space-y-2">
                      <h3 className="text-[11px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)] m-0">
                        提及工具与资源
                      </h3>
                      <div className="space-y-1.5">
                        {item.resources.map((r) => {
                          const m = r.match(/https?:\/\/[^\s)）]+/i);
                          const href = m ? safeHttpUrl(m[0]) : '';
                          return (
                            <div
                              key={r}
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[13px]"
                            >
                              <span className="truncate">{r}</span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {href && (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2 py-0.5 rounded-md border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[11.5px] hover:text-[var(--cv-accent)]"
                                  >
                                    打开 ↗
                                  </a>
                                )}
                                <Button
                                  size="sm"
                                  variant="subtle"
                                  onClick={async () => {
                                    await copyToClipboard(r);
                                    toast.success(`已复制：${r}`);
                                  }}
                                >
                                  复制
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {/* Personal Notes */}
                  <section className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)]">
                      <span>我的批注与行动笔记（重导不覆盖）</span>
                      {saveState === 'saving' && <span className="text-[var(--cv-ink-muted)] normal-case">保存中...</span>}
                      {saveState === 'saved' && <span className="text-[var(--cv-done)] normal-case">✓ 已自动保存</span>}
                    </div>
                    <textarea
                      value={notesDraft}
                      onChange={(e) => handleNotesChange(e.target.value)}
                      placeholder="记下你的思考、待验证点或应用计划，自动持久化在本地..."
                      className="w-full min-h-[92px] p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13.5px] leading-relaxed text-[var(--cv-ink)] placeholder:text-[var(--cv-ink-muted)] resize-y focus:border-[var(--cv-accent)] focus:outline-none"
                    />
                  </section>

                  {/* Plain-Language Explainer (Relaxed Drawer Zone to Prevent Confusion) */}
                  {item.plain_explainer && (
                    <section className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-1.5">
                      <h3 className="text-[11.5px] font-bold tracking-wider uppercase text-[var(--cv-accent)] m-0 inline-flex items-center gap-1.5">
                        <BookOpenText className="w-3.5 h-3.5" />
                        <span>通俗解读与背景补充</span>
                      </h3>
                      <p className="m-0 whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--cv-ink)]">
                        {item.plain_explainer}
                      </p>
                    </section>
                  )}

                  {item.extra_notes && (
                    <section className="space-y-1.5">
                      <h3 className="text-[11px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)] m-0">
                        补充说明
                      </h3>
                      <p className="m-0 whitespace-pre-wrap text-[13px] text-[var(--cv-ink-2)] leading-relaxed">
                        {item.extra_notes}
                      </p>
                    </section>
                  )}

                  {Boolean(item.related?.length) && (
                    <section className="space-y-2">
                      <h3 className="text-[11px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)] m-0">
                        库中关联收藏
                      </h3>
                      <div className="space-y-1.5">
                        {item.related!.map((rel) => (
                          <button
                            key={rel.id}
                            type="button"
                            onClick={() => onJumpRelated(rel.id)}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] text-left text-[12.5px] transition-colors cursor-pointer"
                          >
                            <span className="truncate font-medium text-[var(--cv-ink)]">{rel.title}</span>
                            <span className="text-[11.5px] text-[var(--cv-ink-muted)] shrink-0 tabular-nums">
                              {rel.author ? `@${rel.author} ` : ''}{rel.rating ? `★${rel.rating}` : ''}
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {item.transcript && (
                    <details
                      open={transcriptOpen}
                      onToggle={(e) => setTranscriptOpen((e.currentTarget as HTMLDetailsElement).open)}
                      className="rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)] px-3.5 py-2.5"
                    >
                      <summary className="cursor-pointer text-[12.5px] font-semibold text-[var(--cv-ink-2)] flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5" />
                        <span>{transcriptOpen ? '收起原视频逐字稿 / 时间码笔记' : '展开原视频逐字稿 / 时间码笔记'}</span>
                      </summary>
                      <pre className="mt-3 mb-0 whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-[var(--cv-ink-2)]">
                        {item.transcript}
                      </pre>
                    </details>
                  )}
                    </>
                  )}
                </div>

                {/* Lightbox Overlay for Enlarged Keyframe Inspection */}
                <AnimatePresence>
                  {lightboxFrame && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      onClick={() => setLightboxFrame(null)}
                      className="absolute inset-0 z-20 bg-black/82 backdrop-blur-md flex flex-col items-center justify-center p-6 gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => setLightboxFrame(null)}
                        aria-label="关闭大图"
                        className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <X className="w-5 h-5" />
                      </button>
                      <img
                        src={safeMediaSrc(lightboxFrame.src)}
                        alt={lightboxFrame.caption || '关键帧大图'}
                        onClick={(e) => e.stopPropagation()}
                        className="max-w-full max-h-[75dvh] rounded-[12px] shadow-2xl border border-white/15"
                      />
                      <div className="flex items-center gap-3 text-white/90 text-[13px]">
                        {lightboxFrame.timestamp && (
                          <span className="font-mono-num px-2 py-0.5 rounded bg-white/15 font-semibold">
                            {lightboxFrame.timestamp}
                          </span>
                        )}
                        <span>{lightboxFrame.caption || '点击空白处或按 Esc 关闭大图'}</span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Drawer Footer */}
                <footer className="px-5 py-3 border-t border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(['inbox', 'todo', 'done', 'trash'] as const).map((st) => {
                      const active = item.status === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => {
                            onPatch(item.id, { status: st });
                            toast.success(`状态已设为「${STATUS_LABELS[st]}」`);
                          }}
                          className={cn(
                            'h-7.5 px-3 rounded-[8px] text-[12px] font-medium border transition-colors cursor-pointer',
                            active
                              ? st === 'trash'
                                ? 'bg-[var(--cv-danger)] border-[var(--cv-danger)] text-white'
                                : 'bg-[var(--cv-ink)] border-[var(--cv-ink)] text-[var(--cv-surface)]'
                              : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                          )}
                        >
                          {STATUS_LABELS[st]}
                        </button>
                      );
                    })}
                  </div>

                  {item.status === 'trash' && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        if (window.confirm('确认永久删除这条收藏记录？删除后无法恢复。')) {
                          onHardDelete(item.id);
                        }
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>彻底删除</span>
                    </Button>
                  )}
                </footer>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
