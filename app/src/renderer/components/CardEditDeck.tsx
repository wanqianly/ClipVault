import * as React from 'react';
import {
  AlertTriangle,
  BookOpenText,
  Clock,
  FileText,
  ListChecks,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { CATEGORIES, cn, CONTENT_TYPES } from '@/lib/utils';
import type { VideoItem } from '@/lib/api';
import { Button } from './ui/button';

export type EditSectionId = 'basic' | 'points' | 'notes' | 'transcript';

export interface CardEditFormState {
  title: string;
  tldr: string;
  category: string;
  content_type: string;
  tags: string[];
  key_points: string[];
  steps: string[];
  pitfalls: string;
  comment_highlights: string;
  plain_explainer: string;
  core_mechanism: string;
  mental_models_text: string;
  counterpoints_text: string;
  action_scenarios_text: string;
  breadth_links_text: string;
  follow_up_questions_text: string;
  resources: string[];
  transcript: string;
}

export function buildInitialEditForm(item: VideoItem): CardEditFormState {
  const di = item.deep_insights;
  return {
    title: item.title || '',
    tldr: item.tldr || '',
    category: item.category || '未分类',
    content_type: item.content_type || '想法观点',
    tags: Array.isArray(item.tags) ? [...item.tags] : [],
    key_points: Array.isArray(item.key_points) ? [...item.key_points] : [],
    steps: Array.isArray(item.steps) ? [...item.steps] : [],
    pitfalls: item.pitfalls || '',
    comment_highlights: item.comment_highlights || '',
    plain_explainer: item.plain_explainer || '',
    core_mechanism: di?.core_mechanism || '',
    mental_models_text: Array.isArray(di?.mental_models) ? di.mental_models.join('\n') : '',
    counterpoints_text: Array.isArray(di?.counterpoints) ? di.counterpoints.join('\n') : '',
    action_scenarios_text: Array.isArray(di?.action_scenarios) ? di.action_scenarios.join('\n') : '',
    breadth_links_text: Array.isArray(di?.breadth_links) ? di.breadth_links.join('\n') : '',
    follow_up_questions_text: Array.isArray(di?.follow_up_questions) ? di.follow_up_questions.join('\n') : '',
    resources: Array.isArray(item.resources) ? [...item.resources] : [],
    transcript: item.transcript || '',
  };
}

export function computeEditDirtySections(a: CardEditFormState, b: CardEditFormState): Record<EditSectionId, boolean> {
  const eqArr = (x: string[], y: string[]) => x.length === y.length && x.every((v, i) => v === y[i]);
  return {
    basic:
      a.title.trim() !== b.title.trim() ||
      a.tldr.trim() !== b.tldr.trim() ||
      a.category.trim() !== b.category.trim() ||
      a.content_type !== b.content_type ||
      !eqArr(a.tags, b.tags),
    points: !eqArr(a.key_points, b.key_points) || !eqArr(a.steps, b.steps),
    notes:
      a.pitfalls.trim() !== b.pitfalls.trim() ||
      a.comment_highlights.trim() !== b.comment_highlights.trim() ||
      a.plain_explainer.trim() !== b.plain_explainer.trim() ||
      a.core_mechanism.trim() !== b.core_mechanism.trim() ||
      a.mental_models_text.trim() !== b.mental_models_text.trim() ||
      a.counterpoints_text.trim() !== b.counterpoints_text.trim() ||
      a.action_scenarios_text.trim() !== b.action_scenarios_text.trim() ||
      a.breadth_links_text.trim() !== b.breadth_links_text.trim() ||
      a.follow_up_questions_text.trim() !== b.follow_up_questions_text.trim(),
    transcript: !eqArr(a.resources, b.resources) || a.transcript.trim() !== b.transcript.trim(),
  };
}

interface CardEditDeckProps {
  initialForm: CardEditFormState;
  form: CardEditFormState;
  section: EditSectionId;
  onSectionChange: (s: EditSectionId) => void;
  onChange: (next: CardEditFormState) => void;
  rememberStyle: boolean;
  onRememberStyleChange: (v: boolean) => void;
  currentTimeLabel: string;
  saving: boolean;
  onRequestSave: () => void;
  onRequestCancel: () => void;
  onResetForm: () => void;
}

export function CardEditDeck({
  initialForm,
  form,
  section,
  onSectionChange,
  onChange,
  rememberStyle,
  onRememberStyleChange,
  currentTimeLabel,
  saving,
  onRequestSave,
  onRequestCancel,
  onResetForm,
}: CardEditDeckProps) {
  const [tagDraft, setTagDraft] = React.useState('');
  const [resourceDraft, setResourceDraft] = React.useState('');

  const dirtyBySec = React.useMemo(() => computeEditDirtySections(form, initialForm), [form, initialForm]);
  const dirtyCount = Object.values(dirtyBySec).filter(Boolean).length;

  // Ctrl+S / Cmd+S quick save
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!saving) onRequestSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saving, onRequestSave]);

  const addTag = () => {
    const tokens = tagDraft
      .split(/[,，\s#]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!tokens.length) return;
    const merged = [...form.tags];
    for (const t of tokens) {
      if (!merged.includes(t) && merged.length < 8) merged.push(t);
    }
    onChange({ ...form, tags: merged });
    setTagDraft('');
  };

  const addResource = () => {
    const val = resourceDraft.trim();
    if (!val) return;
    if (!form.resources.includes(val)) {
      onChange({ ...form, resources: [...form.resources, val] });
    }
    setResourceDraft('');
  };

  const tabs: Array<{ id: EditSectionId; label: string; count?: number; icon: React.ReactNode }> = [
    { id: 'basic', label: '基础卡片', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'points', label: '重点与步骤', count: form.key_points.length + form.steps.length, icon: <ListChecks className="w-3.5 h-3.5" /> },
    { id: 'notes', label: '解读与避坑', icon: <BookOpenText className="w-3.5 h-3.5" /> },
    { id: 'transcript', label: '逐字稿资源', count: form.resources.length || undefined, icon: <FileText className="w-3.5 h-3.5" /> },
  ];

  const inputCls =
    'w-full rounded-[9px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface)] px-3 py-2 text-[13px] text-[var(--cv-ink)] placeholder:text-[var(--cv-ink-muted)] outline-none transition-shadow focus:border-[var(--cv-accent)] focus:ring-2 focus:ring-[var(--cv-accent)]/20';

  return (
    <div className="flex flex-col h-full min-h-0" data-edit-deck="active">
      {/* Sticky Top Bar: Title + Dirty Indicator + 4 Structured Section Tabs */}
      <div className="px-4 pt-3.5 pb-3 border-b border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[14px] font-bold text-[var(--cv-ink)] truncate">编辑卡片内容</span>
            {dirtyCount > 0 ? (
              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 shrink-0">
                有 {dirtyCount} 个分区未保存
              </span>
            ) : (
              <span className="text-[11px] text-[var(--cv-ink-muted)] shrink-0">分区清晰 · 不再迷路</span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button size="sm" variant="ghost" onClick={onRequestCancel} className="h-7.5 px-2.5 text-[11.5px]">
              取消
            </Button>
            <Button size="sm" variant="primary" disabled={saving} onClick={onRequestSave} className="h-7.5 px-3 text-[11.5px]">
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? '保存中...' : '确认保存'}</span>
            </Button>
          </div>
        </div>

        {/* 4 Structured Section Pills */}
        <div
          role="tablist"
          aria-label="编辑分区导航"
          className="grid grid-cols-4 gap-1 p-1 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]"
        >
          {tabs.map((tb) => {
            const active = section === tb.id;
            const isDirty = dirtyBySec[tb.id];
            return (
              <button
                key={tb.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-edit-tab={tb.id}
                onClick={() => onSectionChange(tb.id)}
                className={cn(
                  'relative h-8 px-1.5 rounded-[7px] text-[11.5px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition-all truncate',
                  active
                    ? 'bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] font-semibold border border-[var(--cv-border-strong)] shadow-xs'
                    : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] border border-transparent'
                )}
              >
                {tb.icon}
                <span className="truncate">{tb.label}</span>
                {typeof tb.count === 'number' && tb.count > 0 && (
                  <span className="font-mono-num text-[10px] opacity-70">{tb.count}</span>
                )}
                {isDirty && (
                  <span
                    title="此分区有未保存修改"
                    className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Focused Section Body (One clean section at a time — ZERO blind scrolling!) */}
      <div className="cv-scroller flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
        {section === 'basic' && (
          <>
            <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 space-y-2">
              <div className="flex items-center justify-between text-[11.5px]">
                <label htmlFor="cv-edit-title" className="font-semibold text-[var(--cv-ink)]">
                  事件标题（建议 8~18 字）
                </label>
                <span
                  className={cn(
                    'font-mono-num text-[10.5px]',
                    form.title.trim().length > 22 ? 'text-amber-600 dark:text-amber-300 font-semibold' : 'text-[var(--cv-ink-muted)]'
                  )}
                >
                  {form.title.trim().length} 字
                </span>
              </div>
              <input
                id="cv-edit-title"
                type="text"
                value={form.title}
                onChange={(e) => onChange({ ...form, title: e.target.value })}
                placeholder="一句话说清这个视频的核心事件..."
                className={cn(inputCls, 'h-9.5 font-semibold')}
              />
            </div>

            <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 space-y-2">
              <div className="flex items-center justify-between text-[11.5px]">
                <label htmlFor="cv-edit-tldr" className="font-semibold text-[var(--cv-ink)]">
                  核心记忆钩子（卡片居中显示 · ≤2 行）
                </label>
                <span className="font-mono-num text-[10.5px] text-[var(--cv-ink-muted)]">
                  {form.tldr.trim().length} 字
                </span>
              </div>
              <textarea
                id="cv-edit-tldr"
                rows={2}
                value={form.tldr}
                onChange={(e) => onChange({ ...form, tldr: e.target.value })}
                placeholder="写一句能瞬间勾起回忆的话，不求全面，只求精准..."
                className={cn(inputCls, 'cv-autosize leading-relaxed')}
              />
            </div>

            <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 space-y-3">
              <div className="space-y-1.5">
                <label htmlFor="cv-edit-category" className="block text-[11.5px] font-semibold text-[var(--cv-ink)]">
                  主题分类（可直接输入自定义或点下方常用分类）
                </label>
                <input
                  id="cv-edit-category"
                  type="text"
                  value={form.category}
                  onChange={(e) => onChange({ ...form, category: e.target.value })}
                  className={cn(inputCls, 'h-9')}
                />
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {CATEGORIES.slice(0, 10).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => onChange({ ...form, category: cat })}
                      className={cn(
                        'px-2 py-0.5 rounded-full text-[11px] border cursor-pointer transition-colors',
                        form.category === cat
                          ? 'bg-[var(--cv-accent)] border-[var(--cv-accent)] text-[var(--cv-accent-ink)] font-semibold'
                          : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-accent)]'
                      )}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[11.5px] font-semibold text-[var(--cv-ink)]">内容体裁</span>
                <div className="flex flex-wrap gap-1.5">
                  {CONTENT_TYPES.map((ct) => (
                    <button
                      key={ct}
                      type="button"
                      onClick={() => onChange({ ...form, content_type: ct })}
                      className={cn(
                        'px-2.5 py-1 rounded-[8px] text-[11.5px] border cursor-pointer transition-colors',
                        form.content_type === ct
                          ? 'bg-[var(--cv-ink)] border-[var(--cv-ink)] text-[var(--cv-surface)] font-semibold'
                          : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-border-strong)]'
                      )}
                    >
                      {ct}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Interactive Chip Tag Builder (IME-safe Enter) */}
            <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 space-y-2">
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="font-semibold text-[var(--cv-ink)] inline-flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                  <span>标签（最多 8 个）</span>
                </span>
                <span className="font-mono-num text-[10.5px] text-[var(--cv-ink-muted)]">{form.tags.length} / 8</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {form.tags.map((tg, idx) => (
                  <span
                    key={`${tg}-${idx}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-[var(--cv-surface)] border border-[var(--cv-border-strong)] text-[var(--cv-ink)]"
                  >
                    <span>#{tg}</span>
                    <button
                      type="button"
                      aria-label={`移除标签 ${tg}`}
                      onClick={() => onChange({ ...form, tags: form.tags.filter((_, i) => i !== idx) })}
                      className="text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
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
                  placeholder="输入新标签后按回车添加..."
                  className={cn(inputCls, 'h-8.5 text-[12px] flex-1')}
                />
                <Button type="button" size="sm" variant="subtle" onClick={addTag} className="h-8.5 px-2.5 shrink-0">
                  <Plus className="w-3.5 h-3.5" />
                  <span>添加</span>
                </Button>
              </div>
            </div>
          </>
        )}

        {section === 'points' && (
          <>
            {/* Per-item Structured Timeline Key Points */}
            <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-bold text-[var(--cv-ink)]">
                  时间轴重点讲解（支持 [MM:SS] 秒跳）
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="subtle"
                  className="h-7 px-2 text-[11px]"
                  onClick={() =>
                    onChange({
                      ...form,
                      key_points: [...form.key_points, `[${currentTimeLabel}] `],
                    })
                  }
                >
                  <Plus className="w-3 h-3" />
                  <span>插入 [{currentTimeLabel}] 重点</span>
                </Button>
              </div>

              {form.key_points.length === 0 ? (
                <div className="p-4 rounded-[9px] border border-dashed border-[var(--cv-border)] text-center text-[12px] text-[var(--cv-ink-muted)]">
                  还没有重点讲解，点右上角按钮添加一条带当前时间码的重点。
                </div>
              ) : (
                <div className="space-y-2">
                  {form.key_points.map((pt, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-[10px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface)] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--cv-ink-muted)]">
                        <span className="font-mono-num font-bold text-[var(--cv-accent)]">重点 #{idx + 1}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const cleaned = pt.replace(/^(?:\[|【)\d{1,2}:\d{2}(?::\d{2})?(?:\]|】)\s*/, '');
                              const next = [...form.key_points];
                              next[idx] = `[${currentTimeLabel}] ${cleaned}`;
                              onChange({ ...form, key_points: next });
                            }}
                            title={`设为当前播放时间 [${currentTimeLabel}]`}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--cv-inset)] border border-[var(--cv-border)] text-[10.5px] text-[var(--cv-ink-2)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] cursor-pointer"
                          >
                            <Clock className="w-3 h-3" />
                            <span>标为 {currentTimeLabel}</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`删除第 ${idx + 1} 条重点`}
                            onClick={() =>
                              onChange({ ...form, key_points: form.key_points.filter((_, i) => i !== idx) })
                            }
                            className="p-1 rounded text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] hover:bg-[var(--cv-danger-soft)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <textarea
                        rows={2}
                        value={pt}
                        onChange={(e) => {
                          const next = [...form.key_points];
                          next[idx] = e.target.value;
                          onChange({ ...form, key_points: next });
                        }}
                        className="cv-autosize w-full bg-transparent text-[12.5px] text-[var(--cv-ink)] leading-relaxed outline-none resize-none"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Per-item Actionable Checklist Steps */}
            <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-bold text-[var(--cv-ink)]">实操清单步骤</span>
                <Button
                  type="button"
                  size="sm"
                  variant="subtle"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => onChange({ ...form, steps: [...form.steps, ''] })}
                >
                  <Plus className="w-3 h-3" />
                  <span>新增一步</span>
                </Button>
              </div>
              {form.steps.length === 0 ? (
                <div className="p-3 rounded-[9px] border border-dashed border-[var(--cv-border)] text-center text-[11.5px] text-[var(--cv-ink-muted)]">
                  无实操步骤（如为纯观点类视频可留空）
                </div>
              ) : (
                <div className="space-y-1.5">
                  {form.steps.map((st, idx) => (
                    <div key={idx} className="flex items-start gap-2">
                      <span className="font-mono-num w-6 h-8 rounded-[7px] bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[11.5px] font-bold text-[var(--cv-ink-2)] flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={st}
                        onChange={(e) => {
                          const next = [...form.steps];
                          next[idx] = e.target.value;
                          onChange({ ...form, steps: next });
                        }}
                        placeholder={`第 ${idx + 1} 步具体操作...`}
                        className={cn(inputCls, 'h-8.5 py-1 text-[12.5px] flex-1')}
                      />
                      <button
                        type="button"
                        aria-label={`删除第 ${idx + 1} 步`}
                        onClick={() => onChange({ ...form, steps: form.steps.filter((_, i) => i !== idx) })}
                        className="h-8.5 w-8 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {section === 'notes' && (
          <>
            <div className="p-3.5 rounded-[12px] border border-amber-500/35 bg-amber-500/7 space-y-2">
              <label htmlFor="cv-edit-pitfalls" className="inline-flex items-center gap-1.5 text-[12px] font-bold text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>前提限制与避坑提醒</span>
              </label>
              <textarea
                id="cv-edit-pitfalls"
                rows={3}
                value={form.pitfalls}
                onChange={(e) => onChange({ ...form, pitfalls: e.target.value })}
                placeholder="使用前提、软硬件版本限制、踩坑预警..."
                className={cn(inputCls, 'cv-autosize text-[12.5px] leading-relaxed')}
              />
            </div>

            <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 space-y-2">
              <label htmlFor="cv-edit-explainer" className="block text-[12px] font-bold text-[var(--cv-ink)]">
                通俗解读与背景补充
              </label>
              <textarea
                id="cv-edit-explainer"
                rows={4}
                value={form.plain_explainer}
                onChange={(e) => onChange({ ...form, plain_explainer: e.target.value })}
                placeholder="用通俗大白话解释底层逻辑、术语背景..."
                className={cn(inputCls, 'cv-autosize text-[12.5px] leading-relaxed')}
              />
            </div>

            <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 space-y-2">
              <label htmlFor="cv-edit-comments" className="block text-[12px] font-bold text-[var(--cv-ink)]">
                评论区精华与避坑补充
              </label>
              <textarea
                id="cv-edit-comments"
                rows={3}
                value={form.comment_highlights}
                onChange={(e) => onChange({ ...form, comment_highlights: e.target.value })}
                placeholder="高赞网友纠错、补充技巧、作者置顶回复..."
                className={cn(inputCls, 'cv-autosize text-[12.5px] leading-relaxed')}
              />
            </div>

            <details className="rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] overflow-hidden">
              <summary className="px-3.5 py-2.5 text-[12px] font-bold text-[var(--cv-accent)] cursor-pointer select-none">
                深度精读结构化字段（可选 · 展开编辑底层机制/模型/反方/场景）
              </summary>
              <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 border-t border-[var(--cv-border)]">
                <div className="space-y-1">
                  <label htmlFor="cv-edit-mechanism" className="block text-[11.5px] font-semibold text-[var(--cv-ink)]">
                    底层机制 / 核心原理
                  </label>
                  <textarea
                    id="cv-edit-mechanism"
                    rows={2}
                    value={form.core_mechanism}
                    onChange={(e) => onChange({ ...form, core_mechanism: e.target.value })}
                    placeholder="用 1-2 句话概括视频背后的底层规律..."
                    className={cn(inputCls, 'text-[12px] leading-relaxed')}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="cv-edit-models" className="block text-[11.5px] font-semibold text-[var(--cv-ink)]">
                    可迁移心智模型（每行一条）
                  </label>
                  <textarea
                    id="cv-edit-models"
                    rows={2}
                    value={form.mental_models_text}
                    onChange={(e) => onChange({ ...form, mental_models_text: e.target.value })}
                    className={cn(inputCls, 'text-[12px] leading-relaxed')}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="cv-edit-counter" className="block text-[11.5px] font-semibold text-[var(--cv-ink)]">
                    反方视角与适用边界（每行一条）
                  </label>
                  <textarea
                    id="cv-edit-counter"
                    rows={2}
                    value={form.counterpoints_text}
                    onChange={(e) => onChange({ ...form, counterpoints_text: e.target.value })}
                    className={cn(inputCls, 'text-[12px] leading-relaxed')}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="cv-edit-scenarios" className="block text-[11.5px] font-semibold text-[var(--cv-ink)]">
                    落地应用场景（每行一条）
                  </label>
                  <textarea
                    id="cv-edit-scenarios"
                    rows={2}
                    value={form.action_scenarios_text}
                    onChange={(e) => onChange({ ...form, action_scenarios_text: e.target.value })}
                    className={cn(inputCls, 'text-[12px] leading-relaxed')}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="cv-edit-breadth" className="block text-[11.5px] font-semibold text-[var(--cv-ink)]">
                    跨界关联延展（每行一条）
                  </label>
                  <textarea
                    id="cv-edit-breadth"
                    rows={2}
                    value={form.breadth_links_text}
                    onChange={(e) => onChange({ ...form, breadth_links_text: e.target.value })}
                    className={cn(inputCls, 'text-[12px] leading-relaxed')}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="cv-edit-questions" className="block text-[11.5px] font-semibold text-[var(--cv-ink)]">
                    推荐追问问题（每行一条）
                  </label>
                  <textarea
                    id="cv-edit-questions"
                    rows={2}
                    value={form.follow_up_questions_text}
                    onChange={(e) => onChange({ ...form, follow_up_questions_text: e.target.value })}
                    className={cn(inputCls, 'text-[12px] leading-relaxed')}
                  />
                </div>
              </div>
            </details>
          </>
        )}

        {section === 'transcript' && (
          <>
            <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 space-y-2.5">
              <span className="block text-[12px] font-bold text-[var(--cv-ink)]">提及工具 / 开源仓库 / 链接</span>
              <div className="space-y-1.5">
                {form.resources.map((res, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={res}
                      onChange={(e) => {
                        const next = [...form.resources];
                        next[idx] = e.target.value;
                        onChange({ ...form, resources: next });
                      }}
                      className={cn(inputCls, 'h-8 py-1 text-[12px] flex-1')}
                    />
                    <button
                      type="button"
                      onClick={() => onChange({ ...form, resources: form.resources.filter((_, i) => i !== idx) })}
                      className="h-8 w-8 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={resourceDraft}
                  onChange={(e) => setResourceDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      addResource();
                    }
                  }}
                  placeholder="粘贴工具名或 GitHub 链接后回车添加..."
                  className={cn(inputCls, 'h-8.5 text-[12px] flex-1')}
                />
                <Button type="button" size="sm" variant="subtle" onClick={addResource} className="h-8.5 px-2.5 shrink-0">
                  <Plus className="w-3.5 h-3.5" />
                  <span>添加</span>
                </Button>
              </div>
            </div>

            <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 space-y-2">
              <div className="flex items-center justify-between text-[11.5px]">
                <label htmlFor="cv-edit-transcript" className="font-bold text-[var(--cv-ink)]">
                  同步逐字稿（可直接修正识别错别字）
                </label>
                <span className="font-mono-num text-[10.5px] text-[var(--cv-ink-muted)]">
                  {form.transcript.length} 字
                </span>
              </div>
              <textarea
                id="cv-edit-transcript"
                rows={9}
                value={form.transcript}
                onChange={(e) => onChange({ ...form, transcript: e.target.value })}
                placeholder="[00:00] 口播逐字稿正文..."
                className={cn(inputCls, 'cv-autosize-lg text-[12px] leading-relaxed font-mono')}
              />
            </div>
          </>
        )}
      </div>

      {/* Sticky Bottom Bar: Style Learning + Reset + Explicit Confirm Save */}
      <footer className="px-4 py-2.5 border-t border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-2 flex-wrap shrink-0">
        <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--cv-ink-2)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={rememberStyle}
            onChange={(e) => onRememberStyleChange(e.target.checked)}
            className="accent-[var(--cv-accent)]"
          />
          <span>记住本次改写风格给 Agent</span>
        </label>
        <div className="flex items-center gap-1.5">
          {dirtyCount > 0 && (
            <Button type="button" size="sm" variant="ghost" onClick={onResetForm} className="h-7.5 px-2 text-[11.5px]">
              <RotateCcw className="w-3 h-3" />
              <span>还原</span>
            </Button>
          )}
          <Button type="button" size="sm" variant="primary" disabled={saving} onClick={onRequestSave} className="h-7.5 px-3 text-[11.5px]">
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? '保存中...' : '确认保存 (Ctrl+S)'}</span>
          </Button>
        </div>
      </footer>
    </div>
  );
}
