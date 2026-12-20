import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  CheckSquare,
  Flame,
  FolderInput,
  HardDriveDownload,
  Inbox,
  ListTodo,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from './ui/button';

interface BulkActionBarProps {
  selectedIds: number[];
  totalVisible: number;
  selectedWithVideoCount: number;
  categories: string[];
  busy?: boolean;
  onSelectAllVisible: () => void;
  onClearSelection: () => void;
  onExitSelectionMode: () => void;
  onBatchAction: (payload: {
    action: 'status' | 'category' | 'release_media' | 'to_benchmark' | 'delete';
    status?: string;
    category?: string;
  }) => Promise<void> | void;
}

export function BulkActionBar({
  selectedIds,
  totalVisible,
  selectedWithVideoCount,
  categories,
  busy = false,
  onSelectAllVisible,
  onClearSelection,
  onExitSelectionMode,
  onBatchAction,
}: BulkActionBarProps) {
  const [catOpen, setCatOpen] = React.useState(false);
  const [customCat, setCustomCat] = React.useState('');
  const [confirmKind, setConfirmKind] = React.useState<'release_media' | 'delete' | null>(null);

  const count = selectedIds.length;
  React.useEffect(() => {
    if (count === 0) {
      setCatOpen(false);
      setConfirmKind(null);
    }
  }, [count]);

  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          key="cv-bulk-action-bar"
          data-bulk-action-bar="true"
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 420, damping: 30 }}
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[55] max-w-[calc(100vw-24px)]"
        >
          {/* Inline double-confirm popover for destructive / disk-freeing actions */}
          {confirmKind && (
            <div className="mb-2 rounded-2xl border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]/98 p-3.5 shadow-2xl backdrop-blur-xl flex flex-wrap items-center justify-between gap-3">
              <div className="text-[12.5px] text-[var(--cv-text-primary)] leading-snug max-w-[440px]">
                {confirmKind === 'release_media' ? (
                  <>
                    <strong>释放 {selectedWithVideoCount} 条本地视频文件？</strong>
                    <span className="text-[var(--cv-text-secondary)]">
                      {' '}仅删除占用空间的 MP4 原片，文字总结、关键帧与个人沉淀池笔记 100% 保留。
                    </span>
                  </>
                ) : (
                  <>
                    <strong className="text-rose-500">彻底删除选中的 {count} 条视频卡片？</strong>
                    <span className="text-[var(--cv-text-secondary)]">
                      {' '}关联视频将被清理，但已沉淀进「个人沉淀池」的笔记与永久关键帧不受影响。
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmKind(null)}>
                  取消
                </Button>
                <Button
                  size="sm"
                  disabled={busy}
                  className={
                    confirmKind === 'delete'
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-amber-600 hover:bg-amber-700 text-white'
                  }
                  onClick={async () => {
                    const kind = confirmKind;
                    setConfirmKind(null);
                    await onBatchAction({ action: kind });
                  }}
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />}
                  确认执行
                </Button>
              </div>
            </div>
          )}

          {/* Category picker popover */}
          {catOpen && (
            <div className="mb-2 rounded-2xl border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]/98 p-3 shadow-2xl backdrop-blur-xl">
              <div className="flex items-center gap-1.5 flex-wrap mb-2 max-w-[520px]">
                {categories.slice(0, 14).map((c) => (
                  <button
                    key={c}
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setCatOpen(false);
                      await onBatchAction({ action: 'category', category: c });
                    }}
                    className="rounded-lg border border-[var(--cv-border)] bg-[var(--cv-surface-subtle)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] px-2.5 py-1 text-[11.5px] cursor-pointer transition"
                  >
                    {c}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  value={customCat}
                  onChange={(e) => setCustomCat(e.target.value)}
                  placeholder="或输入新分类名后回车..."
                  onKeyDown={async (e) => {
                    if (e.key === 'Enter' && customCat.trim()) {
                      const val = customCat.trim();
                      setCustomCat('');
                      setCatOpen(false);
                      await onBatchAction({ action: 'category', category: val });
                    }
                  }}
                  className="flex-1 rounded-lg border border-[var(--cv-border)] bg-[var(--cv-surface)] px-2.5 py-1.5 text-[12px] outline-none focus:border-[var(--cv-accent)]"
                />
                <Button
                  size="sm"
                  disabled={busy || !customCat.trim()}
                  onClick={async () => {
                    const val = customCat.trim();
                    setCustomCat('');
                    setCatOpen(false);
                    await onBatchAction({ action: 'category', category: val });
                  }}
                >
                  应用分类
                </Button>
              </div>
            </div>
          )}

          {/* Main Floating Capsule */}
          <div className="cv-chrome flex flex-wrap items-center gap-1.5 rounded-2xl border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]/95 px-3 py-2 shadow-2xl backdrop-blur-xl">
            <div className="flex items-center gap-1.5 pr-2 mr-1 border-r border-[var(--cv-border)]">
              <CheckSquare className="h-4 w-4 text-[var(--cv-accent)]" />
              <span className="text-[12.5px] font-semibold text-[var(--cv-text-primary)] whitespace-nowrap">
                已选 <span className="text-[var(--cv-accent)] font-mono">{count}</span> 条
              </span>
              <button
                type="button"
                onClick={count >= totalVisible ? onClearSelection : onSelectAllVisible}
                className="text-[11px] text-[var(--cv-accent)] hover:underline ml-1 cursor-pointer whitespace-nowrap"
              >
                {count >= totalVisible ? '清空' : `全选(${totalVisible})`}
              </button>
            </div>

            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              className="h-7 px-2 text-[11.5px] gap-1"
              onClick={() => onBatchAction({ action: 'status', status: 'done' })}
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              已吸收
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              className="h-7 px-2 text-[11.5px] gap-1"
              onClick={() => onBatchAction({ action: 'status', status: 'todo' })}
            >
              <ListTodo className="h-3.5 w-3.5 text-amber-500" />
              待实操
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              className="h-7 px-2 text-[11.5px] gap-1"
              onClick={() => onBatchAction({ action: 'status', status: 'inbox' })}
            >
              <Inbox className="h-3.5 w-3.5 text-sky-500" />
              待检阅
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              className="h-7 px-2 text-[11.5px] gap-1"
              onClick={() => {
                setConfirmKind(null);
                setCatOpen((v) => !v);
              }}
            >
              <FolderInput className="h-3.5 w-3.5 text-indigo-500" />
              改分类
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              className="h-7 px-2 text-[11.5px] gap-1"
              onClick={() => onBatchAction({ action: 'to_benchmark' })}
              title="移入复利视频工作站拆解（严格隔离不污染主库）"
            >
              <Flame className="h-3.5 w-3.5 text-orange-500" />
              转复利
            </Button>

            {selectedWithVideoCount > 0 && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                className="h-7 px-2 text-[11.5px] gap-1 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
                onClick={() => {
                  setCatOpen(false);
                  setConfirmKind('release_media');
                }}
                title="只删除本地 MP4 省硬盘，保留所有文字总结、关键帧与沉淀笔记"
              >
                <HardDriveDownload className="h-3.5 w-3.5" />
                释原片({selectedWithVideoCount})
              </Button>
            )}

            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              className="h-7 px-2 text-[11.5px] gap-1 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
              onClick={() => {
                setCatOpen(false);
                setConfirmKind('delete');
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除
            </Button>

            <button
              type="button"
              onClick={onExitSelectionMode}
              className="ml-1 h-7 w-7 rounded-lg flex items-center justify-center text-[var(--cv-text-tertiary)] hover:text-[var(--cv-text-primary)] hover:bg-[var(--cv-surface-hover)] cursor-pointer"
              title="退出多选模式"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
