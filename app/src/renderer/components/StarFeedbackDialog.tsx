import * as React from 'react';
import { Check, Copy, ExternalLink, MessageSquareWarning, Sparkles, Star, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, type FeedbackStatus } from '@/lib/api';
import { cn, copyToClipboard } from '@/lib/utils';
import { Button } from './ui/button';

interface DesktopBridge {
  openExternal?: (url: string) => Promise<void>;
}

interface StarFeedbackDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  feedback: FeedbackStatus | null;
  onFeedbackUpdated: (next: FeedbackStatus) => void;
}

const RATING_LABELS: Record<number, string> = {
  1: '1 星 · 体验卡壳了，我想直接吐槽',
  2: '2 星 · 还有明显短板，想提建议',
  3: '3 星 · 整体够用，可以做得更顺手',
  4: '4 星 · 挺好用，支持继续打磨！',
  5: '5 星 · 超省心，愿去 GitHub 点个 Star！',
};

const COMPLAINT_TAGS = [
  '穿透漏抓/失效',
  '视频缓存/播放',
  'Agent偷懒/不听话',
  '重点博主专区',
  '界面/动效建议',
  '卡顿/Bug报错',
];

function openExternalUrl(url: string) {
  const desktop = (window as unknown as { clipvaultDesktop?: DesktopBridge }).clipvaultDesktop;
  if (desktop?.openExternal) {
    desktop.openExternal(url).catch(() => {
      window.open(url, '_blank', 'noopener,noreferrer');
    });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function StarFeedbackDialog({
  open,
  onOpenChange,
  feedback,
  onFeedbackUpdated,
}: StarFeedbackDialogProps) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const rangeRef = React.useRef<HTMLInputElement>(null);
  const primaryBtnRef = React.useRef<HTMLButtonElement>(null);
  const titleId = React.useId();
  const ratingId = React.useId();

  const [rating, setRating] = React.useState<number>(feedback?.rating && feedback.rating >= 1 ? feedback.rating : 5);
  const [complaintOpen, setComplaintOpen] = React.useState(false);
  const [selectedTags, setSelectedTags] = React.useState<string[]>([]);
  const [complaintText, setComplaintText] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  const repoUrl = feedback?.repo_url || 'https://github.com/wanqianly/ClipVault';
  const issuesNewUrl = feedback?.issues_new_url || 'https://github.com/wanqianly/ClipVault/issues/new';
  const version = feedback?.version || '3.1.0';

  // Sync rating initial state when modal opens
  React.useEffect(() => {
    if (!open) return;
    setRating(feedback?.rating && feedback.rating >= 1 && feedback.rating <= 5 ? feedback.rating : 5);
    setComplaintOpen(false);
  }, [open, feedback?.rating]);

  // Ensure native closedby="any" & autofocus attributes are set (progressive enhancement, TS-safe)
  React.useEffect(() => {
    dialogRef.current?.setAttribute('closedby', 'any');
    primaryBtnRef.current?.setAttribute('autofocus', '');
  }, []);

  // Open/close native <dialog> via showModal() / close()
  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Hook into native close event (reset returnValue so stale values never leak)
  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onClose = () => {
      dialog.returnValue = '';
      onOpenChange(false);
    };
    dialog.addEventListener('close', onClose);
    return () => dialog.removeEventListener('close', onClose);
  }, [onOpenChange]);

  // Fallback for browsers without <dialog closedby="any">
  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) dialog.close();
      pressedOutside = false;
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  // Sync CSS custom properties (--control-value + attr() fallback + hover preview --pointer-x)
  React.useEffect(() => {
    const range = rangeRef.current;
    if (!range) return;
    const syncValue = () => {
      range.style.setProperty('--control-value', String(range.value));
      if (!CSS.supports('width', 'attr(value type(<number>), 0)')) {
        range.style.setProperty('--min', String(range.min || 1));
        range.style.setProperty('--max', String(range.max || 5));
        range.style.setProperty('--step', String(range.step || 1));
      }
    };
    syncValue();

    const clearPreview = () => range.style.removeProperty('--pointer-x');
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || range.disabled) return;
      const { left, right, width } = range.getBoundingClientRect();
      if (width <= 0) return;
      const x = getComputedStyle(range).direction === 'rtl' ? right - event.clientX : event.clientX - left;
      range.style.setProperty('--pointer-x', String(Math.min(1, Math.max(0, x / width))));
    };

    range.addEventListener('pointermove', onPointerMove);
    for (const type of ['pointerleave', 'pointercancel', 'blur', 'input'] as const) {
      range.addEventListener(type, clearPreview);
    }
    window.addEventListener('blur', clearPreview);
    return () => {
      range.removeEventListener('pointermove', onPointerMove);
      for (const type of ['pointerleave', 'pointercancel', 'blur', 'input'] as const) {
        range.removeEventListener(type, clearPreview);
      }
      window.removeEventListener('blur', clearPreview);
    };
  }, [open, rating]);

  const handleGoStar = async () => {
    setSubmitting(true);
    try {
      const next = await api.submitFeedbackAction({ action: 'star_clicked', rating });
      onFeedbackUpdated(next);
      openExternalUrl(repoUrl);
      toast.success('已为你打开 ClipVault GitHub 主页，感谢给开源项目点 Star！');
      dialogRef.current?.close('star_clicked');
    } catch {
      openExternalUrl(repoUrl);
      dialogRef.current?.close('star_clicked');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAlreadyStarred = async () => {
    setSubmitting(true);
    try {
      const next = await api.submitFeedbackAction({ action: 'already_starred', rating });
      onFeedbackUpdated(next);
      toast.success('太感谢支持啦！以后不会再弹出点 Star 提醒了');
      dialogRef.current?.close('already_starred');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存状态失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSnooze = async () => {
    setSubmitting(true);
    try {
      const next = await api.submitFeedbackAction({ action: 'snooze', rating, days: 14 });
      onFeedbackUpdated(next);
      dialogRef.current?.close('snooze');
    } catch {
      dialogRef.current?.close('snooze');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const buildSanitizedIssueBody = () => {
    const tagStr = selectedTags.length > 0 ? selectedTags.join('、') : '使用体验反馈';
    const note = complaintText.trim() || '（请在此补充你遇到的问题或想吐槽的地方）';
    return [
      `### 评分：${rating} / 5 星`,
      `### 吐槽方向：${tagStr}`,
      `### 详细描述`,
      note,
      '',
      '---',
      `- ClipVault 版本：v${version}`,
      `- 运行环境：Windows`,
      `- （已自动脱敏，不包含任何本地视频或隐私数据）`,
    ].join('\n');
  };

  const handleSubmitComplaint = async (openGithub: boolean) => {
    setSubmitting(true);
    const bodyText = buildSanitizedIssueBody();
    try {
      const next = await api.submitFeedbackAction({
        action: 'complain',
        rating,
        tags: selectedTags,
        note: complaintText.trim(),
      });
      onFeedbackUpdated(next);
      if (openGithub) {
        const titlePrefix = selectedTags.length > 0 ? `[反馈:${selectedTags[0]}] ` : '[使用吐槽] ';
        const issueTitle = `${titlePrefix}${complaintText.trim().slice(0, 32) || `${rating}星体验反馈`}`;
        const url = `${issuesNewUrl}?title=${encodeURIComponent(issueTitle)}&body=${encodeURIComponent(bodyText)}`;
        openExternalUrl(url);
        toast.success('已记录吐槽并为你打开 GitHub Issue 页面，感谢直言！');
      } else {
        await copyToClipboard(bodyText);
        toast.success('已保存本地反馈并复制脱敏吐槽文本');
      }
      setComplaintText('');
      setSelectedTags([]);
      dialogRef.current?.close('complain');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '提交反馈失败');
    } finally {
      setSubmitting(false);
    }
  };

  const realCount = feedback?.real_item_count ?? 0;
  const daysUsed = Math.max(1, feedback?.days_used ?? 1);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="cv-native-dialog cv-chrome"
    >
      {/* Top accent strip + close button */}
      <header className="px-6 pt-5 pb-3.5 border-b border-[var(--cv-border)] flex items-start justify-between gap-3 shrink-0">
        <div className="space-y-1.5 min-w-0">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]">
            <Sparkles className="w-3 h-3" />
            <span>
              已陪伴你 {daysUsed} 天{realCount > 0 ? ` · 沉淀 ${realCount} 条知识` : ''}
            </span>
          </div>
          <h1 id={titleId} className="font-editorial text-[19px] font-bold text-[var(--cv-ink)] m-0 leading-snug">
            使用了这么久，去 GitHub 点个 Star 吧
          </h1>
          <p className="text-[12.5px] text-[var(--cv-ink-2)] m-0 leading-relaxed">
            ClipVault 是 100% 本地开源免费工具。如果它帮你的收藏真正派上了用场，欢迎打个分或去 GitHub 点颗星支持继续更新。
          </p>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close('dismiss')}
          aria-label="关闭评分与点 Star 弹窗"
          className="p-1.5 rounded-lg text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] hover:bg-[var(--cv-hover)] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </header>

      {/* Scrollable Body */}
      <div className="cv-scroller overflow-y-auto px-6 py-5 space-y-5">
        {feedback?.never_prompt_again && (
          <div className="px-3.5 py-2 rounded-[10px] border border-[var(--cv-done)]/35 bg-[var(--cv-done-soft)] text-[12px] text-[var(--cv-done)] font-medium flex items-center gap-2">
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span>你已标记过「已点 Star」，系统以后绝不会再自动弹窗打扰；随时可在这里补充吐槽。</span>
          </div>
        )}

        {/* Native 1-5 Star Interactive Range Input */}
        <section className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex flex-col items-center gap-2.5 text-center">
          <label htmlFor={ratingId} className="text-[12.5px] font-semibold text-[var(--cv-ink)]">
            给 ClipVault 打个星（1 ~ 5 星）
          </label>
          <input
            ref={rangeRef}
            id={ratingId}
            type="range"
            min={1}
            max={5}
            step={1}
            value={rating}
            onChange={(e) => setRating(Number(e.target.value))}
            aria-valuetext={`${rating} / 5 星，${RATING_LABELS[rating]}`}
            className="cv-star-rating"
          />
          <output
            htmlFor={ratingId}
            aria-hidden="true"
            className="text-[12.5px] font-semibold text-[var(--cv-ink-2)] min-h-[1.25rem]"
          >
            {RATING_LABELS[rating]}
          </output>
          <div className="text-[11px] font-mono text-[var(--cv-ink-muted)] truncate max-w-full">
            {repoUrl}
          </div>
        </section>

        {/* Primary Action Row */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Button
              ref={primaryBtnRef}
              type="button"
              variant={rating >= 3 ? 'primary' : 'subtle'}
              disabled={submitting}
              onClick={() => void handleGoStar()}
              className="h-10 justify-center text-[13px] font-semibold"
            >
              <Star className="w-4 h-4 fill-current" />
              <span>马上去点 Star</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-80" />
            </Button>

            <Button
              type="button"
              variant="subtle"
              disabled={submitting}
              onClick={() => void handleAlreadyStarred()}
              className="h-10 justify-center text-[13px]"
            >
              <Check className="w-4 h-4 text-[var(--cv-done)]" />
              <span>我已经点过（不再推送）</span>
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => setComplaintOpen((v) => !v)}
              aria-expanded={complaintOpen}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] text-[12.5px] font-semibold border transition-colors cursor-pointer',
                complaintOpen || rating <= 2
                  ? 'border-[var(--cv-todo)]/55 bg-[var(--cv-todo-soft)] text-[var(--cv-todo)]'
                  : 'border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] hover:border-[var(--cv-border-strong)]'
              )}
            >
              <MessageSquareWarning className="w-3.5 h-3.5" />
              <span>{complaintOpen ? '收起吐槽区' : '我要吐槽'}</span>
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSnooze()}
              className="px-2.5 py-1.5 rounded-lg text-[12px] text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] cursor-pointer"
            >
              稍后再说
            </button>
          </div>
        </div>

        {/* Expandable Complaint / Feedback Panel */}
        {complaintOpen && (
          <section className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3">
            <div className="space-y-1">
              <div className="text-[12.5px] font-bold text-[var(--cv-ink)]">哪里不顺手？直接开喷，每一条都会认真修</div>
              <p className="text-[11.5px] text-[var(--cv-ink-muted)] m-0">
                不会上传任何本地收藏或隐私数据，仅附带你的评分、版本号与手写反馈。
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {COMPLAINT_TAGS.map((tag) => {
                const active = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={cn(
                      'px-2.5 py-1 rounded-full text-[11.5px] border cursor-pointer transition-colors',
                      active
                        ? 'bg-[var(--cv-accent-soft)] border-[var(--cv-accent)] text-[var(--cv-accent)] font-semibold'
                        : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                    )}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>

            <textarea
              value={complaintText}
              onChange={(e) => setComplaintText(e.target.value)}
              rows={3}
              placeholder="比如：某个抖音视频漏抓了 / Agent 总结太敷衍 / 放映室某处不好点..."
              className="w-full p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12.5px] text-[var(--cv-ink)] placeholder:text-[var(--cv-ink-muted)] outline-none focus:border-[var(--cv-accent)] resize-none"
            />

            <div className="flex items-center justify-end gap-2 flex-wrap">
              <Button
                type="button"
                size="sm"
                variant="subtle"
                disabled={submitting}
                onClick={() => void handleSubmitComplaint(false)}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>保存并复制吐槽</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={submitting}
                onClick={() => void handleSubmitComplaint(true)}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>去 GitHub 提 Issue 吐槽</span>
              </Button>
            </div>
          </section>
        )}
      </div>
    </dialog>
  );
}
