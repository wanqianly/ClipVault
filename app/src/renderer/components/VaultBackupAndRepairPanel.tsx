import * as React from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, type BackupEntry, type RepairSummary } from '@/lib/api';
import { Button } from './ui/button';

interface VaultBackupAndRepairPanelProps {
  onVaultRestored?: () => void;
}

/**
 * Self-contained Settings panel providing:
 *   1. Full-vault portable ZIP backup & safe one-click restore (auto-excludes auth cookies)
 *   2. Vault health check & one-click lightweight missing-comments backfill
 */
export function VaultBackupAndRepairPanel({ onVaultRestored }: VaultBackupAndRepairPanelProps) {
  const [backups, setBackups] = React.useState<BackupEntry[]>([]);
  const [backupDir, setBackupDir] = React.useState('');
  const [includeMedia, setIncludeMedia] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [restoringTarget, setRestoringTarget] = React.useState<string | null>(null);
  const [confirmRestoreFilename, setConfirmRestoreFilename] = React.useState<string | null>(null);
  const [pendingUploadFile, setPendingUploadFile] = React.useState<File | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const [repair, setRepair] = React.useState<RepairSummary | null>(null);
  const [loadingRepair, setLoadingRepair] = React.useState(false);
  const [backfilling, setBackfilling] = React.useState(false);
  const [backfillLimit, setBackfillLimit] = React.useState<8 | 20 | 30>(8);
  const [backfillLiveText, setBackfillLiveText] = React.useState('');

  const refreshAll = React.useCallback(async () => {
    setLoadingRepair(true);
    try {
      const [bk, rep] = await Promise.all([api.listVaultBackups(), api.getRepairSummary(false)]);
      setBackups(bk.backups || []);
      setBackupDir(bk.backup_dir || '');
      setRepair(rep);
    } catch {
      // Keep UI resilient
    } finally {
      setLoadingRepair(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleExportBackup = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await api.exportVaultBackup(includeMedia);
      setBackups(res.backups || []);
      toast.success(`备份完成：${res.filename}（${res.size_mb} MB，已自动剔除私密 Cookie）`);
      // Trigger browser download immediately for easy off-machine copy
      const a = document.createElement('a');
      a.href = res.download_url;
      a.download = res.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '导出备份失败');
    } finally {
      setExporting(false);
    }
  };

  const handleRestoreByFilename = async (filename: string) => {
    setRestoringTarget(filename);
    setConfirmRestoreFilename(null);
    try {
      await api.restoreVaultBackup({ filename });
      toast.success('整库与沉淀池已安全还原！（还原前已自动留存回滚备份）');
      await refreshAll();
      onVaultRestored?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '还原失败');
    } finally {
      setRestoringTarget(null);
    }
  };

  const handleRestoreUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.zip')) {
      toast.error('请选择 ClipVault 导出的 .zip 备份包');
      return;
    }
    setPendingUploadFile(file);
  };

  const executeRestoreUploadFile = async () => {
    const file = pendingUploadFile;
    if (!file) return;
    setPendingUploadFile(null);
    setRestoringTarget(file.name);
    try {
      await api.restoreVaultBackup({ file });
      toast.success(`已从 ${file.name} 安全还原知识库与沉淀池！`);
      await refreshAll();
      onVaultRestored?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '导入还原失败');
    } finally {
      setRestoringTarget(null);
    }
  };

  React.useEffect(() => {
    if (!backfilling) {
      setBackfillLiveText('');
      return;
    }
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const live = await api.getSyncLiveStatus();
        if (live.progress?.active && live.progress.stage) {
          const title = live.progress.current_title ? ` · ${live.progress.current_title}` : '';
          setBackfillLiveText(`${live.progress.stage}${title}`);
        }
      } catch {}
    }, 1200);
    return () => window.clearInterval(timer);
  }, [backfilling]);

  const handleBackfillComments = async () => {
    if (backfilling) return;
    setBackfilling(true);
    setBackfillLiveText(`准备补齐最多 ${backfillLimit} 条缺失评论...`);
    try {
      const res = await api.backfillComments({ limit: backfillLimit });
      if (res.updated > 0) {
        toast.success(`已成功补齐 ${res.updated} 条视频的热评数据（剩余待查 ${res.remaining_missing} 条）`);
      } else if (res.attempted === 0) {
        toast.info('当前所有待查视频均已有评论或近期已核验');
      } else {
        toast.info(`尝试了 ${res.attempted} 条，本次未拉到新评论（已确认无公开评论的条目 7 天内不再重复扫描）`);
      }
      await refreshAll();
      onVaultRestored?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '补齐评论失败');
    } finally {
      setBackfilling(false);
    }
  };

  const missCmt = repair?.counts.missing_comments ?? 0;
  const skippedEmptyCmt = repair?.counts.checked_empty_skipped ?? 0;
  const missVid = repair?.counts.missing_video ?? 0;
  const l1Cnt = repair?.counts.l1_degraded ?? 0;

  return (
    <div className="space-y-4">
      {/* Section 1: One-Click Full Vault Backup & Restore */}
      <section
        data-backup-panel="true"
        className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3"
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Archive className="w-4 h-4 text-[var(--cv-accent)] shrink-0" />
              <h4 className="m-0 text-[13px] font-bold text-[var(--cv-ink)]">
                一键整库备份 & 换机安全还原
              </h4>
            </div>
            <p className="m-0 text-[11.5px] text-[var(--cv-ink-muted)] leading-relaxed">
              完整打包 SQLite 知识库 +「个人知识沉淀池」Markdown 与永久关键帧 + 风格记忆。
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                {' '}严格剔除 Cookie 登录凭证，可放心存网盘或换电脑秒还原。
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <Button
              size="sm"
              variant="primary"
              disabled={exporting || Boolean(restoringTarget)}
              onClick={() => void handleExportBackup()}
              data-export-backup-btn="true"
            >
              {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>{exporting ? '打包中...' : '一键导出备份 ZIP'}</span>
            </Button>
            <Button
              size="sm"
              variant="subtle"
              disabled={exporting || Boolean(restoringTarget)}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>从 ZIP 还原</span>
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip"
              className="hidden"
              onChange={(e) => void handleRestoreUploadFile(e)}
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-[11.5px] text-[var(--cv-ink-2)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={includeMedia}
            onChange={(e) => setIncludeMedia(e.target.checked)}
            className="w-3.5 h-3.5 accent-[var(--cv-accent)]"
          />
          <span>同时打包本地视频缓存（默认不勾选：核心知识与沉淀池仅几 MB 秒出包；勾选后体积较大）</span>
        </label>

        {pendingUploadFile && (
          <div className="px-3 py-2.5 rounded-[10px] border border-amber-500/45 bg-amber-500/10 flex items-center justify-between gap-2 flex-wrap text-[11.5px]">
            <span className="text-[var(--cv-ink)] truncate">
              确认使用 <strong>{pendingUploadFile.name}</strong> 覆盖还原？（还原前会自动保留回滚点）
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button size="sm" variant="primary" disabled={Boolean(restoringTarget)} onClick={() => void executeRestoreUploadFile()} className="h-7 px-2.5 text-[11px]">
                确认覆盖还原
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPendingUploadFile(null)} className="h-7 px-2 text-[11px]">
                取消
              </Button>
            </div>
          </div>
        )}

        {backups.length > 0 && (
          <div className="rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] divide-y divide-[var(--cv-border)] max-h-[150px] overflow-y-auto cv-scroller">
            {backups.slice(0, 6).map((b) => (
              <div key={b.filename} className="px-3 py-2 flex items-center justify-between gap-2 text-[11.5px]">
                <div className="min-w-0">
                  <div className="font-mono text-[11px] text-[var(--cv-ink)] truncate">
                    {b.filename}
                  </div>
                  <div className="text-[10.5px] text-[var(--cv-ink-muted)]">
                    {b.size_mb} MB · {new Date(b.created_at).toLocaleString('zh-CN', { hour12: false })}
                    {b.is_pre_restore && <span className="ml-1.5 text-amber-600 dark:text-amber-400">还原前自动回滚点</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={`/api/backup/download/${encodeURIComponent(b.filename)}`}
                    download={b.filename}
                    className="px-2 py-1 rounded-md border border-[var(--cv-border)] hover:border-[var(--cv-accent)] text-[11px] text-[var(--cv-ink-2)] hover:text-[var(--cv-accent)]"
                  >
                    下载
                  </a>
                  {confirmRestoreFilename === b.filename ? (
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={Boolean(restoringTarget)}
                      onClick={() => void handleRestoreByFilename(b.filename)}
                      className="h-6 px-2 text-[10.5px]"
                    >
                      确认覆盖还原
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={Boolean(restoringTarget)}
                      onClick={() => setConfirmRestoreFilename(b.filename)}
                      className="h-6 px-2 text-[10.5px] gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      还原
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {backupDir && (
          <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--cv-ink-muted)]">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span className="truncate">本机备份目录：{backupDir}（每次还原前都会先自动留一份回滚点）</span>
          </div>
        )}
      </section>

      {/* Section 2: Data Health & Lightweight One-Click Missing Comments Backfill */}
      <section
        data-repair-panel="true"
        className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="w-4 h-4 text-sky-500 shrink-0" />
            <h4 className="m-0 text-[13px] font-bold text-[var(--cv-ink)]">
              知识库健康度与一键补齐缺失评论
            </h4>
          </div>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="ghost" disabled={loadingRepair} onClick={() => void refreshAll()}>
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRepair ? 'animate-spin' : ''}`} />
              <span>刷新检测</span>
            </Button>
            <div className="inline-flex items-center rounded-lg border border-[var(--cv-border)] bg-[var(--cv-surface)] overflow-hidden">
              <select
                value={backfillLimit}
                onChange={(e) => setBackfillLimit(Number(e.target.value) as 8 | 20 | 30)}
                disabled={backfilling}
                className="h-7 px-2 bg-transparent text-[11px] text-[var(--cv-ink)] outline-none cursor-pointer"
                title="选择单次静默补齐条数"
              >
                <option value={8}>8 条</option>
                <option value={20}>20 条</option>
                <option value={30}>30 条</option>
              </select>
              <button
                type="button"
                disabled={backfilling || missCmt === 0}
                onClick={() => void handleBackfillComments()}
                data-backfill-comments-btn="true"
                className="h-7 px-2.5 text-[11.5px] font-medium border-l border-[var(--cv-border)] hover:bg-[var(--cv-inset)] text-[var(--cv-ink)] inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
              >
                {backfilling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MessageSquarePlus className="w-3.5 h-3.5" />}
                <span>{backfilling ? '正在补齐...' : `静默补齐评论`}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-[11.5px]">
          <div className="p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
            <div className="text-[var(--cv-ink-muted)]">缺失热评</div>
            <div className="font-mono-num text-[15px] font-bold text-[var(--cv-ink)] mt-0.5">{missCmt} 条</div>
          </div>
          <div className="p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
            <div className="text-[var(--cv-ink-muted)]">未缓存原片</div>
            <div className="font-mono-num text-[15px] font-bold text-[var(--cv-ink)] mt-0.5">{missVid} 条</div>
          </div>
          <div className="p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
            <div className="text-[var(--cv-ink-muted)]">L1 降级待修</div>
            <div className="font-mono-num text-[15px] font-bold text-[var(--cv-ink)] mt-0.5 flex items-center gap-1">
              {l1Cnt} 条
              {l1Cnt === 0 && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />}
            </div>
          </div>
        </div>
        {backfilling && backfillLiveText && (
          <div className="px-3 py-2 rounded-[9px] border border-sky-500/30 bg-sky-500/[0.06] text-[11.5px] text-[var(--cv-ink)] flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500 shrink-0" />
            <span className="truncate">{backfillLiveText}</span>
          </div>
        )}
        <p className="m-0 text-[11px] text-[var(--cv-ink-muted)]">
          抖音支持「纯评论轻量补抓」（不重新下载大视频，约 2 秒/条）；遇到安全验证会自动诚实暂停。
          {skippedEmptyCmt > 0 && ` 另有 ${skippedEmptyCmt} 条已确认无公开评论，7 天内自动跳过不重复刷。`}
        </p>
      </section>
    </div>
  );
}
