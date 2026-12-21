import * as React from 'react';
import { Dialog } from 'radix-ui';
import { AnimatePresence } from 'motion/react';
import { ClipboardPaste, FileUp, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, type VideoItem } from '@/lib/api';
import { cn, type VisualEffectsMode } from '@/lib/utils';
import { Button } from './ui/button';
import { MotionDialogBackdrop, MotionDialogShell } from './ui/MotionDialogParts';
import type { CinemaParticleTrigger } from './CinemaParticleField';
import { useParticleSurface } from '@/lib/useParticleSurface';

interface ImportModalProps {
  open: boolean;
  fxMode?: VisualEffectsMode;
  onParticleTrigger?: (opts: CinemaParticleTrigger) => void;
  onOpenChange: (open: boolean) => void;
  onImported: () => Promise<void>;
}

export function ImportModal({ open, fxMode = 'smooth', onParticleTrigger, onOpenChange, onImported }: ImportModalProps) {
  const [text, setText] = React.useState('');
  const [dragOver, setDragOver] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [preview, setPreview] = React.useState<{
    total: number;
    will_insert: number;
    will_update: number;
    will_skip: number;
    items: Array<VideoItem & { action: string }>;
  } | null>(null);

  React.useEffect(() => {
    if (!text.trim()) {
      setPreview(null);
      return;
    }
    const t = window.setTimeout(async () => {
      try {
        const res = await api.previewImport(text);
        setPreview(res);
      } catch {
        setPreview(null);
      }
    }, 260);
    return () => window.clearTimeout(t);
  }, [text]);

  const handleCommit = async () => {
    if (!text.trim()) return;
    setSubmitting(true);
    try {
      const res = await api.commitImport(text, 'manual', '手动补录');
      toast.success(`入库完成：+${res.inserted} 新增 / ${res.updated} 更新 / 跳过 ${res.skipped}`);
      setText('');
      setPreview(null);
      onOpenChange(false);
      await onImported();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '导入失败');
    } finally {
      setSubmitting(false);
    }
  };

  const isBasicFx = fxMode === 'basic';
  const { shellRef, requestCloseWithParticles, surfaceVariants, overlayTransition } = useParticleSurface<HTMLDivElement>({
    open,
    originKey: 'import',
    fxMode,
    onParticleTrigger,
    radius: 18,
    layout: 'modal',
  });

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next ? onOpenChange(true) : requestCloseWithParticles(() => onOpenChange(false)))}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <MotionDialogBackdrop
              transition={overlayTransition}
              className={cn('fixed inset-0 z-50', isBasicFx ? 'bg-black/48' : 'bg-black/40 backdrop-blur-[5px]')}
            />
            <Dialog.Content asChild aria-describedby={undefined} onCloseAutoFocus={(e) => e.preventDefault()}>
              <MotionDialogShell
                ref={shellRef}
                variants={surfaceVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="cv-chrome fixed left-1/2 top-1/2 z-50 w-[min(680px,94vw)] max-h-[84dvh] -translate-x-1/2 -translate-y-1/2 flex flex-col rounded-[18px] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] shadow-2xl overflow-hidden outline-none"
              >
                <header className="px-5 py-4 border-b border-[var(--cv-border)] flex items-center justify-between">
                  <div>
                    <Dialog.Title className="font-editorial text-[18px] font-bold m-0">
                      备用手动补录
                    </Dialog.Title>
                    <p className="text-[12px] text-[var(--cv-ink-muted)] mt-0.5 mb-0">
                      日常由 Agent 自动写入，此处仅用于临时粘贴或拖入 .json / .md 文件补录
                    </p>
                  </div>
                  <Dialog.Close asChild>
                    <Button size="icon" variant="ghost" aria-label="关闭">
                      <X className="w-4 h-4" />
                    </Button>
                  </Dialog.Close>
                </header>

                <div className="cv-scroller flex-1 overflow-y-auto p-5 space-y-3.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Button
                      size="sm"
                      variant="subtle"
                      onClick={async () => {
                        try {
                          const clip = await navigator.clipboard.readText();
                          if (!clip.trim()) toast.info('剪贴板为空');
                          else setText(clip);
                        } catch {
                          toast.info('请直接按 Ctrl+V 粘贴');
                        }
                      }}
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      <span>读取剪贴板</span>
                    </Button>

                    <label className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[12px] font-medium border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:bg-[var(--cv-hover)] cursor-pointer">
                      <FileUp className="w-3.5 h-3.5" />
                      <span>选择文件 (.json / .md)</span>
                      <input
                        type="file"
                        accept=".json,.md,.txt"
                        hidden
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) setText(await file.text());
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  <div
                    onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={async (e) => {
                      e.preventDefault();
                      setDragOver(false);
                      const f = e.dataTransfer?.files?.[0];
                      if (f) setText(await f.text());
                    }}
                    className={`rounded-[12px] border-[1.5px] border-dashed p-1 transition-colors ${
                      dragOver
                        ? 'border-[var(--cv-accent)] bg-[var(--cv-accent-soft)]'
                        : 'border-[var(--cv-border-strong)] bg-[var(--cv-inset)]'
                    }`}
                  >
                    <textarea
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      rows={8}
                      placeholder="粘贴 JSON 或 === 分隔的视频总结，或把文件直接拖进这里..."
                      className="cv-scroller w-full p-2.5 bg-transparent font-mono text-[12.5px] leading-relaxed text-[var(--cv-ink)] placeholder:text-[var(--cv-ink-muted)] outline-none resize-y"
                    />
                  </div>

                  {preview && (
                    <div className="rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] overflow-hidden">
                      <div className="px-3.5 py-2 border-b border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12px] font-semibold">
                        已识别 {preview.total} 条：将新增 {preview.will_insert} · 更新 {preview.will_update} · 跳过重复 {preview.will_skip}
                      </div>
                      <div className="cv-scroller max-h-[160px] overflow-y-auto divide-y divide-[var(--cv-border)]">
                        {preview.items.map((it, idx) => (
                          <div key={idx} className="px-3.5 py-2 flex items-center justify-between gap-2 text-[12px]">
                            <span className="truncate font-medium">{it.title}</span>
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--cv-inset)] text-[var(--cv-ink-2)] shrink-0">
                              {it.action === 'insert' ? '新增' : it.action === 'update' ? '更新' : '重复'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <footer className="px-5 py-3 border-t border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between">
                  <span className="text-[11.5px] text-[var(--cv-ink-muted)]">
                    个人批注与步骤进度物理分表保存，永不被覆盖
                  </span>
                  <div className="flex items-center gap-2">
                    <Dialog.Close asChild>
                      <Button variant="subtle">取消</Button>
                    </Dialog.Close>
                    <Button
                      variant="primary"
                      disabled={submitting || !preview || preview.total === 0}
                      onClick={handleCommit}
                    >
                      确认入库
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
