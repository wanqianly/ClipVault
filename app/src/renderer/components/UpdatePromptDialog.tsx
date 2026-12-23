import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUpCircle,
  BellOff,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FolderOpen,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { UpdateCheckResult } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';

interface DesktopUpdaterBridge {
  getAppInfo?: () => Promise<{ version?: string; isPackaged?: boolean; isPortable?: boolean }>;
  downloadUpdate?: (opts: {
    url: string;
    filename: string;
    version: string;
    useMirror?: boolean;
    routeMode?: 'auto' | 'mirror' | 'direct';
    expectedSha256?: string;
  }) => Promise<{ ok: boolean; filePath?: string; error?: string; cancelled?: boolean; sha256Verified?: boolean; routeLabel?: string }>;
  cancelUpdateDownload?: () => Promise<{ ok: boolean }>;
  switchUpdateRoute?: () => Promise<{ ok: boolean; error?: string }>;
  installDownloadedUpdate?: (opts: { filePath: string }) => Promise<{ ok: boolean; error?: string }>;
  revealPath?: (p: string) => Promise<boolean>;
  onUpdateDownloadProgress?: (cb: (p: UpdateDownloadProgress) => void) => () => void;
}

interface UpdateDownloadProgress {
  status: 'idle' | 'probing' | 'downloading' | 'verifying' | 'ready' | 'error' | 'cancelled';
  filename?: string;
  version?: string;
  filePath?: string;
  receivedBytes?: number;
  totalBytes?: number;
  percent?: number;
  speedBps?: number;
  probedSpeedBps?: number;
  etaSec?: number;
  error?: string;
  sha256?: string;
  sha256Verified?: boolean;
  routeLabel?: string;
}

interface UpdatePromptDialogProps {
  open: boolean;
  updateInfo: UpdateCheckResult | null;
  previewMode?: boolean;
  onCloseSession: () => void;
  onSkipVersion: (version: string) => void;
  onDisableAutoPush: () => void;
  onOpenExternal: (url: string) => void;
  onOpenAboutSettings: () => void;
}

function formatAssetMb(bytes?: number) {
  const n = Number(bytes || 0);
  if (n <= 0) return '';
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function formatSpeed(bps?: number) {
  const n = Number(bps || 0);
  if (n <= 0) return '';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${Math.max(1, Math.round(n / 1024))} KB/s`;
}

function formatReleaseNotesLines(raw?: string): string[] {
  const src = String(raw || '').trim();
  if (!src) {
    return [
      '包含性能稳定性优化与体验打磨，支持应用内直接下载更新（本地数据、收藏库与个人沉淀池完整保留）。',
    ];
  }
  const out: string[] = [];
  for (const rawLine of src.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    // Skip redundant top-level "# / ## ClipVault v..." banner headers
    if (/^#{1,2}\s+ClipVault\s+v?\d/i.test(trimmed)) continue;
    let line = trimmed;
    const h3 = line.match(/^#{3,6}\s+(.+)$/);
    if (h3) {
      line = `【${h3[1].trim()}】`;
    } else if (/^#{1,2}\s+/.test(line)) {
      line = line.replace(/^#{1,2}\s+/, '').trim();
    }
    line = line
      .replace(/^[-*]\s+/, '• ')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim();
    if (line) out.push(line);
  }
  return out.length
    ? out
    : [
        '包含性能稳定性优化与体验打磨，支持应用内直接下载更新（本地数据、收藏库与个人沉淀池完整保留）。',
      ];
}

export function UpdatePromptDialog({
  open,
  updateInfo,
  previewMode = false,
  onCloseSession,
  onSkipVersion,
  onDisableAutoPush,
  onOpenExternal,
  onOpenAboutSettings,
}: UpdatePromptDialogProps) {
  const [expanded, setExpanded] = React.useState(false);
  const [isPortableEnv, setIsPortableEnv] = React.useState(false);
  const [selectedAssetIdx, setSelectedAssetIdx] = React.useState(0);
  const [dlState, setDlState] = React.useState<UpdateDownloadProgress>({ status: 'idle' });
  const [lastUseMirror, setLastUseMirror] = React.useState(false);
  const [confirmInstallOpen, setConfirmInstallOpen] = React.useState(false);
  const [installing, setInstalling] = React.useState(false);

  const desktopBridge =
    typeof window !== 'undefined'
      ? (window as unknown as { clipvaultDesktop?: DesktopUpdaterBridge }).clipvaultDesktop
      : undefined;
  const hasNativeDownloader = Boolean(desktopBridge?.downloadUpdate && desktopBridge?.installDownloadedUpdate);

  const displayInfo: UpdateCheckResult =
    updateInfo && (updateInfo.has_update || !previewMode)
      ? updateInfo
      : {
          ok: true,
          auto_push_enabled: updateInfo?.auto_push_enabled ?? true,
          current_version: updateInfo?.current_version || '4.3.0',
          latest_version: '4.3.1',
          has_update: true,
          should_prompt: true,
          dismissed_version: '',
          release_name: 'ClipVault v4.3.1 · 智能测速直下更新预览',
          release_notes:
            '• 并发测速 7 条下载线路，自动分配最快节点，慢速自动无缝切换（支持断点续传）\n• 原生 WinUI 3 + ClipPro v2.1 双仓一体生态，39 工具全知 MCP 与零缩屏放映室\n• 全局白屏防护与按平台自由关闭/重开抓取范围',
          release_url: updateInfo?.release_url || 'https://github.com/wanqianly/ClipVault/releases',
          repo_url: updateInfo?.repo_url || 'https://github.com/wanqianly/ClipVault',
          published_at: new Date().toISOString(),
          assets: [
            {
              name: 'ClipVault-Setup-4.3.0.exe',
              size: 115 * 1024 * 1024,
              url: 'https://github.com/wanqianly/ClipVault/releases',
            },
            {
              name: 'ClipVault-4.3.0-Portable.exe',
              size: 105 * 1024 * 1024,
              url: 'https://github.com/wanqianly/ClipVault/releases',
            },
          ],
          checked_at: new Date().toISOString(),
        };

  const assets = React.useMemo(
    () => (Array.isArray(displayInfo.assets) ? displayInfo.assets.filter((a) => /\.exe$/i.test(a.name)) : []),
    [displayInfo.assets]
  );

  // Detect Portable vs Setup environment so we pre-select the exact matching binary
  React.useEffect(() => {
    if (!open || !desktopBridge?.getAppInfo) return;
    desktopBridge
      .getAppInfo()
      .then((info) => {
        const portable = Boolean(info?.isPortable);
        setIsPortableEnv(portable);
        if (assets.length > 1) {
          const preferredIdx = assets.findIndex((a) =>
            portable ? /portable/i.test(a.name) : /setup/i.test(a.name)
          );
          if (preferredIdx >= 0) setSelectedAssetIdx(preferredIdx);
        }
      })
      .catch(() => {});
  }, [open, desktopBridge, assets]);

  // Subscribe to Electron main-process live download progress stream
  React.useEffect(() => {
    if (!desktopBridge?.onUpdateDownloadProgress) return;
    return desktopBridge.onUpdateDownloadProgress((payload) => {
      setDlState(payload);
      if (payload.status === 'ready') {
        toast.success('新版本安装包已下载并校验通过，可一键安装重启');
      }
    });
  }, [desktopBridge]);

  const activeAsset = assets[Math.min(selectedAssetIdx, Math.max(0, assets.length - 1))] || assets[0] || null;

  const noteLines = React.useMemo(() => formatReleaseNotesLines(displayInfo.release_notes), [displayInfo.release_notes]);

  const visibleNotes = expanded ? noteLines.slice(0, 14) : noteLines.slice(0, 3);

  const handleStartInAppDownload = async (routeMode: 'auto' | 'mirror' | 'direct' = 'auto') => {
    if (previewMode && !updateInfo?.has_update) {
      toast.info('当前已是最新版本（这是更新推送卡片的效果预览）；未来发现新版时会自动并发测速选最快线路下载');
      return;
    }
    if (!activeAsset) {
      onOpenExternal(displayInfo.release_url);
      return;
    }
    if (!hasNativeDownloader || !desktopBridge?.downloadUpdate) {
      onOpenExternal(activeAsset.url);
      return;
    }
    setLastUseMirror(routeMode === 'mirror');
    setConfirmInstallOpen(false);
    setDlState({
      status: routeMode === 'auto' ? 'probing' : 'downloading',
      filename: activeAsset.name,
      version: displayInfo.latest_version,
      percent: 0,
      receivedBytes: 0,
      totalBytes: activeAsset.size || 0,
      routeLabel: routeMode === 'auto' ? '正在并发测速 7 条线路，自动分配最快节点...' : undefined,
    });
    const res = await desktopBridge.downloadUpdate({
      url: activeAsset.url,
      filename: activeAsset.name,
      version: displayInfo.latest_version,
      useMirror: routeMode === 'mirror',
      routeMode,
      expectedSha256: activeAsset.sha256 || '',
    });
    if (!res.ok && !res.cancelled) {
      setDlState({
        status: 'error',
        filename: activeAsset.name,
        version: displayInfo.latest_version,
        error: res.error || '下载失败，请切换加速线路重试',
      });
    }
  };

  const handleSwitchRouteNow = async () => {
    if (!desktopBridge?.switchUpdateRoute) return;
    await desktopBridge.switchUpdateRoute();
    toast.info('正在无缝切换到下一条最快线路（保留已下进度）');
  };

  const handleCancelDownload = async () => {
    if (desktopBridge?.cancelUpdateDownload) {
      await desktopBridge.cancelUpdateDownload();
    }
    setDlState({ status: 'idle' });
  };

  const handleConfirmInstallNow = async () => {
    if (!dlState.filePath || !desktopBridge?.installDownloadedUpdate || installing) return;
    setInstalling(true);
    const res = await desktopBridge.installDownloadedUpdate({ filePath: dlState.filePath });
    if (!res.ok) {
      setInstalling(false);
      toast.error(res.error || '启动安装失败，可点文件夹图标手动运行安装包');
    } else {
      toast.success('正在关闭后台并启动新版更新，你的本地数据与沉淀池将自动保留...');
    }
  };

  const isBusy = dlState.status === 'probing' || dlState.status === 'downloading' || dlState.status === 'verifying';

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          key="cv-update-push-card"
          role="dialog"
          aria-label="发现 ClipVault 新版本"
          data-update-push-card="open"
          initial={{ opacity: 0, y: -16, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -12, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.85 }}
          className="cv-chrome fixed top-[72px] right-5 z-[60] w-[min(450px,calc(100vw-24px))] rounded-[18px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]/96 shadow-2xl overflow-hidden"
          style={{ boxShadow: '0 22px 54px -16px rgba(0,0,0,0.28), var(--cv-rim-highlight)' }}
        >
          {/* Top prism accent hairline */}
          <div className="h-[3px] w-full bg-gradient-to-r from-[var(--cv-accent)] via-emerald-500 to-amber-500" />

          <div className="p-4 space-y-3">
            {/* Header */}
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-[11px] bg-[var(--cv-done-soft)] text-[var(--cv-done)] flex items-center justify-center shrink-0 border border-[var(--cv-done)]/25">
                  <ArrowUpCircle className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-editorial text-[14.5px] font-bold text-[var(--cv-ink)]">
                      发现新版本 v{displayInfo.latest_version}
                    </span>
                    <span className="font-mono-num px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--cv-inset)] border border-[var(--cv-border)] text-[var(--cv-ink-muted)]">
                      当前 v{displayInfo.current_version}
                    </span>
                    {previewMode && (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                        预览效果
                      </span>
                    )}
                  </div>
                  <div className="text-[11.5px] text-[var(--cv-ink-muted)] truncate mt-0.5">
                    {displayInfo.release_name || '支持应用内直下并校验安装，无需手动去 GitHub 翻找'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onCloseSession}
                aria-label="稍后提醒"
                title="本次先关闭，不打扰"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] hover:bg-[var(--cv-hover)] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Release Notes Highlight Box */}
            <div className="p-2.5 rounded-[11px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--cv-ink-2)]">
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-[var(--cv-accent)]" />
                  <span>本版更新亮点</span>
                </span>
                {noteLines.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setExpanded((e) => !e)}
                    className="inline-flex items-center gap-0.5 text-[10.5px] text-[var(--cv-accent)] hover:underline cursor-pointer"
                  >
                    <span>{expanded ? '收起' : `展开全部 (${noteLines.length} 行)`}</span>
                    {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </button>
                )}
              </div>
              <div className="text-[11.5px] text-[var(--cv-ink-2)] leading-relaxed space-y-0.5 max-h-[140px] overflow-y-auto cv-scroller">
                {visibleNotes.map((line, i) => (
                  <div key={i} className="break-words">
                    {line}
                  </div>
                ))}
              </div>
            </div>

            {/* Package Selector Pills (Setup vs Portable) */}
            {assets.length > 1 && dlState.status !== 'ready' && (
              <div className="grid grid-cols-2 gap-1.5">
                {assets.slice(0, 2).map((asset, idx) => {
                  const isSetup = /setup/i.test(asset.name);
                  const isPortable = /portable/i.test(asset.name);
                  const active = idx === selectedAssetIdx;
                  const recommended = isPortableEnv ? isPortable : isSetup;
                  return (
                    <button
                      key={asset.name}
                      type="button"
                      disabled={isBusy}
                      onClick={() => setSelectedAssetIdx(idx)}
                      className={cn(
                        'px-2.5 py-1.5 rounded-[9px] border text-left transition-all cursor-pointer disabled:opacity-60',
                        active
                          ? 'border-[var(--cv-accent)] bg-[var(--cv-accent-soft)] text-[var(--cv-ink)]'
                          : 'border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-2)] hover:border-[var(--cv-border-strong)]'
                      )}
                    >
                      <div className="flex items-center justify-between gap-1 text-[11.5px] font-semibold">
                        <span className="truncate">{isSetup ? '安装版 Setup' : isPortable ? '便携版 Portable' : asset.name}</span>
                        {recommended && (
                          <span className="px-1 py-0.2 rounded text-[9.5px] bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] shrink-0">
                            匹配
                          </span>
                        )}
                      </div>
                      <div className="font-mono-num text-[10px] text-[var(--cv-ink-muted)] mt-0.5">
                        {formatAssetMb(asset.size) || 'Windows x64'}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Live In-App Download Progress / Ready / Error Stage */}
            {isBusy && (
              <div className="p-3 rounded-[11px] border border-[var(--cv-accent)]/35 bg-[var(--cv-accent-soft)]/50 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--cv-ink)] truncate">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--cv-accent)] shrink-0" />
                    <span className="truncate">
                      {dlState.status === 'probing'
                        ? '正在并发测速 7 条下载线路，自动分配最快节点...'
                        : dlState.status === 'verifying'
                          ? '正在进行 SHA-256 与 PE 完整性校验...'
                          : `正在下载 ${dlState.filename || ''}`}
                    </span>
                  </span>
                  <span className="font-mono-num font-bold text-[var(--cv-accent)] shrink-0">
                    {dlState.status === 'probing' ? '测速中' : `${(dlState.percent ?? 0).toFixed(1)}%`}
                  </span>
                </div>
                {dlState.routeLabel && (
                  <div className="text-[10.5px] text-[var(--cv-ink-muted)] truncate">
                    {dlState.status === 'probing'
                      ? dlState.routeLabel
                      : `当前线路：${dlState.routeLabel} · 已自动优选（<150 KB/s 自动切换并续传）`}
                  </div>
                )}
                <div className="h-2 rounded-full bg-[var(--cv-surface)] overflow-hidden border border-[var(--cv-border)]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[var(--cv-accent)] to-emerald-500 transition-[width] duration-200"
                    style={{ width: `${dlState.status === 'probing' ? 12 : Math.max(4, Math.min(100, dlState.percent || 0))}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10.5px] text-[var(--cv-ink-muted)] font-mono-num">
                  <span>
                    {dlState.status === 'probing'
                      ? '自动比较官方直连与 6 条国内/港澳加速节点...'
                      : `${formatAssetMb(dlState.receivedBytes)}${dlState.totalBytes ? ` / ${formatAssetMb(dlState.totalBytes)}` : ''}${dlState.speedBps ? ` · ${formatSpeed(dlState.speedBps)}` : ''}${dlState.etaSec ? ` · 约剩 ${dlState.etaSec}s` : ''}`}
                  </span>
                  <div className="flex items-center gap-2 font-sans shrink-0">
                    {dlState.status === 'downloading' && desktopBridge?.switchUpdateRoute && (
                      <button
                        type="button"
                        onClick={() => void handleSwitchRouteNow()}
                        className="text-[var(--cv-accent)] hover:underline cursor-pointer"
                      >
                        换更快线路
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleCancelDownload()}
                      className="text-[var(--cv-danger)] hover:underline cursor-pointer"
                    >
                      取消下载
                    </button>
                  </div>
                </div>
              </div>
            )}

            {dlState.status === 'error' && (
              <div className="p-2.5 rounded-[11px] border border-[var(--cv-danger)]/40 bg-[var(--cv-danger-soft)]/60 space-y-2 text-[11.5px]">
                <div className="flex items-start gap-1.5 text-[var(--cv-danger)] font-medium">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{dlState.error || '直连下载失败'}</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Button
                    size="sm"
                    variant="primary"
                    className="h-7 px-2.5 text-[11px]"
                    onClick={() => void handleStartInAppDownload(lastUseMirror ? 'auto' : 'mirror')}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{lastUseMirror ? '重新并发测速重试' : '优先国内镜像重试'}</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="subtle"
                    className="h-7 px-2.5 text-[11px]"
                    onClick={() => onOpenExternal(activeAsset?.mirror_url || activeAsset?.url || displayInfo.release_url)}
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>国内镜像浏览器下载</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => onOpenExternal(displayInfo.release_url)}
                  >
                    <span>打开 Release 页</span>
                  </Button>
                </div>
              </div>
            )}

            {dlState.status === 'ready' && (
              <div className="p-3 rounded-[11px] border border-[var(--cv-done)]/40 bg-[var(--cv-done-soft)]/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-[12px] font-semibold text-[var(--cv-done)]">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      {dlState.sha256Verified ? 'SHA-256 哈希与 PE 校验通过' : '安装包已就绪并通过完整性校验'}
                    </span>
                  </span>
                  <span className="font-mono-num text-[10.5px]">{formatAssetMb(dlState.totalBytes)}</span>
                </div>
                {confirmInstallOpen ? (
                  <div className="p-2 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-2 text-[11.5px]">
                    <p className="m-0 text-[var(--cv-ink)] leading-relaxed">
                      确认立即退出 ClipVault 并启动新版安装吗？你的本地视频库、配置和「个人沉淀池」笔记会 100% 保留。
                    </p>
                    <div className="flex items-center justify-end gap-1.5">
                      <Button size="sm" variant="subtle" className="h-7 px-2.5 text-[11px]" onClick={() => setConfirmInstallOpen(false)}>
                        先不装
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={installing}
                        className="h-7 px-3 text-[11px]"
                        onClick={() => void handleConfirmInstallNow()}
                      >
                        {installing ? <Loader2 className="w-3 h-3 animate-spin" /> : <ShieldCheck className="w-3 h-3" />}
                        <span>{installing ? '正在拉起...' : '确认安装并重启'}</span>
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="primary" className="flex-1 justify-center" onClick={() => setConfirmInstallOpen(true)}>
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>一键安装并重启</span>
                    </Button>
                    {dlState.filePath && desktopBridge?.revealPath && (
                      <Button
                        size="sm"
                        variant="subtle"
                        title="在文件夹中查看已下载安装包"
                        onClick={() => void desktopBridge.revealPath?.(dlState.filePath!)}
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Primary Download Action Row (when idle or cancelled) */}
            {!isBusy && dlState.status !== 'ready' && (
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  size="sm"
                  variant="primary"
                  className="flex-1 min-w-[170px] justify-center"
                  onClick={() => void handleStartInAppDownload('auto')}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {hasNativeDownloader ? '智能测速并下载更新' : '下载新版安装包'}
                  </span>
                </Button>
                {hasNativeDownloader && (
                  <Button
                    size="sm"
                    variant="subtle"
                    title="跳过测速直接从国内镜像线路开始下载"
                    onClick={() => void handleStartInAppDownload('mirror')}
                  >
                    镜像优先
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={onOpenAboutSettings}
                  title="打开设置中的版本与更新页"
                >
                  详情
                </Button>
              </div>
            )}

            {/* Respectful Snooze / Skip / Cancel Auto-Push Controls */}
            <div className="pt-2 border-t border-[var(--cv-border)] flex items-center justify-between gap-2 flex-wrap text-[11px]">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onCloseSession}
                  className="text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer px-1 py-0.5"
                >
                  稍后提醒
                </button>
                <span className="text-[var(--cv-border-strong)]">·</span>
                <button
                  type="button"
                  onClick={() => onSkipVersion(displayInfo.latest_version)}
                  className="text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] cursor-pointer px-1 py-0.5"
                >
                  跳过 v{displayInfo.latest_version}
                </button>
              </div>
              <button
                type="button"
                onClick={onDisableAutoPush}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] hover:bg-[var(--cv-danger-soft)] transition-colors cursor-pointer"
                title="关闭自动推送更新，之后仅在你手动点「检查更新」时检测"
              >
                <BellOff className="w-3 h-3" />
                <span>取消自动推送</span>
              </button>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
