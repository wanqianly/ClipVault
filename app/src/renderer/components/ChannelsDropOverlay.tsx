import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Film, Loader2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { Button } from './ui/button';

interface ChannelsDropOverlayProps {
  onUploaded?: () => void;
}

const VIDEO_FILE_RE = /\.(mp4|mov|mkv|webm)$/i;

/**
 * Window-wide Drag & Drop handler for WeChat Channels / local MP4 files.
 * Users simply drag any saved video file onto ClipVault to drop it straight into
 * `channels_inbox/` with optional title/author metadata.
 */
export function ChannelsDropOverlay({ onUploaded }: ChannelsDropOverlayProps) {
  const [dragging, setDragging] = React.useState(false);
  const [pendingFiles, setPendingFiles] = React.useState<File[]>([]);
  const [titleOverride, setTitleOverride] = React.useState('');
  const [authorOverride, setAuthorOverride] = React.useState('');
  const [uploading, setUploading] = React.useState(false);
  const dragDepthRef = React.useRef(0);

  React.useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types || []).some((t) => t === 'Files');

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setDragging(false);
      const files = Array.from(e.dataTransfer?.files || []).filter((f) => VIDEO_FILE_RE.test(f.name));
      if (!files.length) {
        toast.info('仅支持直接拖入 MP4 / MOV / MKV / WEBM 视频文件进入视频号收件箱');
        return;
      }
      setPendingFiles(files);
      setTitleOverride(files.length === 1 ? files[0].name.replace(VIDEO_FILE_RE, '') : '');
      setAuthorOverride('');
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const handleConfirmUpload = async () => {
    if (!pendingFiles.length || uploading) return;
    setUploading(true);
    let okCount = 0;
    try {
      for (let i = 0; i < pendingFiles.length; i++) {
        const f = pendingFiles[i];
        await api.uploadChannelsInboxVideo(f, {
          title: pendingFiles.length === 1 && titleOverride.trim() ? titleOverride.trim() : f.name.replace(VIDEO_FILE_RE, ''),
          author: authorOverride.trim(),
        });
        okCount += 1;
      }
      toast.success(`已投递 ${okCount} 条视频到微信视频号收件箱，下次 Agent 穿透自动提炼`);
      setPendingFiles([]);
      onUploaded?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '投递视频失败');
    } finally {
      setUploading(false);
    }
  };

  return (
    <>
      <AnimatePresence>
        {dragging && (
          <motion.div
            key="cv-drop-veil"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[95] bg-black/55 backdrop-blur-md flex items-center justify-center p-6 pointer-events-none"
          >
            <div className="rounded-3xl border-2 border-dashed border-emerald-400/90 bg-[var(--cv-surface-elevated)]/95 px-12 py-10 text-center shadow-2xl max-w-md">
              <div className="mx-auto mb-3 h-14 w-14 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                <Upload className="h-7 w-7" />
              </div>
              <h3 className="text-[17px] font-semibold text-[var(--cv-text-primary)]">
                松手即可直投微信视频号 / 本地收件箱
              </h3>
              <p className="mt-1.5 text-[12.5px] text-[var(--cv-text-secondary)] leading-relaxed">
                支持 MP4 / MOV / MKV / WEBM，零风控直通 ClipVault 穿透流水线，交由你的 AI Agent 自动提取字幕、关键帧与干货卡片。
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {pendingFiles.length > 0 && (
          <motion.div
            key="cv-drop-confirm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[96] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.95, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 12 }}
              className="w-full max-w-[440px] rounded-2xl border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                    <Film className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <h3 className="text-[14.5px] font-semibold text-[var(--cv-text-primary)]">
                      直投本地视频到视频号收件箱（{pendingFiles.length} 个文件）
                    </h3>
                    <p className="text-[11.5px] text-[var(--cv-text-secondary)]">
                      存入 data/channels_inbox 后由 Agent 自动转写与总结
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => setPendingFiles([])}
                  className="h-7 w-7 rounded-lg flex items-center justify-center text-[var(--cv-text-tertiary)] hover:bg-[var(--cv-surface-hover)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="max-h-28 overflow-y-auto rounded-xl border border-[var(--cv-border)] bg-[var(--cv-surface-subtle)] p-2.5 space-y-1 text-[11.5px]">
                {pendingFiles.map((f) => (
                  <div key={f.name} className="flex items-center justify-between gap-2">
                    <span className="truncate text-[var(--cv-text-primary)]">{f.name}</span>
                    <span className="shrink-0 font-mono text-[var(--cv-text-tertiary)]">
                      {(f.size / (1024 * 1024)).toFixed(1)} MB
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-2.5">
                {pendingFiles.length === 1 && (
                  <div>
                    <label className="block text-[11.5px] text-[var(--cv-text-secondary)] mb-1">视频标题（可选）</label>
                    <input
                      value={titleOverride}
                      onChange={(e) => setTitleOverride(e.target.value)}
                      placeholder="留空则使用文件名"
                      className="w-full rounded-xl border border-[var(--cv-border)] bg-[var(--cv-surface)] px-3 py-1.5 text-[12.5px] outline-none focus:border-[var(--cv-accent)]"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11.5px] text-[var(--cv-text-secondary)] mb-1">博主 / 来源备注（可选）</label>
                  <input
                    value={authorOverride}
                    onChange={(e) => setAuthorOverride(e.target.value)}
                    placeholder="如：视频号某博主名（留空由 AI 识别）"
                    className="w-full rounded-xl border border-[var(--cv-border)] bg-[var(--cv-surface)] px-3 py-1.5 text-[12.5px] outline-none focus:border-[var(--cv-accent)]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button size="sm" variant="ghost" disabled={uploading} onClick={() => setPendingFiles([])}>
                  取消
                </Button>
                <Button size="sm" disabled={uploading} onClick={handleConfirmUpload} className="gap-1.5">
                  {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  {uploading ? '投递中...' : '确认投递收件箱'}
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
