import * as React from 'react';
import { Dialog, Tabs } from 'radix-ui';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUpCircle,
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  Gauge,
  HardDrive,
  Heart,
  Info,
  MessageSquareHeart,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  type AppConfig,
  type FeedbackStatus,
  type IntegrationInfo,
  type StorageStatus,
  type StyleMemory,
  type UpdateCheckResult,
} from '@/lib/api';
import { cn, copyToClipboard, type ThemeId, type VisualEffectsMode } from '@/lib/utils';
import { Button } from './ui/button';
import type { ParticleRect } from './CinemaParticleField';

interface DesktopBridge {
  isDesktop?: boolean;
  getAppInfo?: () => Promise<{ version: string; dataDir: string; isPackaged: boolean }>;
  openDataDir?: () => Promise<void>;
  openExternal?: (url: string) => Promise<void>;
  getAutoLaunch?: () => Promise<boolean>;
  setAutoLaunch?: (enabled: boolean) => Promise<boolean>;
}

interface SettingsModalProps {
  open: boolean;
  defaultTab?: 'appearance' | 'storage' | 'guide' | 'memory' | 'about';
  onOpenChange: (open: boolean) => void;
  theme: ThemeId;
  onThemeChange: (t: ThemeId) => void;
  fxMode: VisualEffectsMode;
  onFxModeChange: (m: VisualEffectsMode) => void;
  onPreviewParticles?: (rect?: ParticleRect | null, shellEl?: HTMLElement | null) => void;
  config: AppConfig | null;
  storage: StorageStatus | null;
  onSaveConfig: (next: AppConfig) => Promise<void>;
  onRefreshStorage: () => Promise<void>;
  integration: IntegrationInfo | null;
  updateInfo?: UpdateCheckResult | null;
  onCheckUpdate?: (force?: boolean) => Promise<UpdateCheckResult | null>;
  feedbackStatus?: FeedbackStatus | null;
  onOpenStarDialog?: () => void;
  onStartTour?: (mode: 'brief' | 'detailed') => void;
  onLaunchDemoVideo?: () => void;
}

const THEMES: Array<{
  id: ThemeId;
  name: string;
  subtitle: string;
  swatches: [string, string, string];
}> = [
  {
    id: 'liquid-glass',
    name: '苹果液态玻璃',
    subtitle: '通透折射导航栏 + 高清晰纯净卡片表面',
    swatches: ['#EBF3FE', '#FFFFFF', '#0071E3'],
  },
  {
    id: 'warm-paper',
    name: '高级暖白纸感',
    subtitle: '亚麻质感纸底 + 矿物色标，久读不累眼',
    swatches: ['#F6F1E7', '#FFFDF8', '#9A5B2C'],
  },
  {
    id: 'starry-obsidian',
    name: '黑色星空',
    subtitle: '午夜星幕 + 高对比深灰卡片，夜间沉浸阅读',
    swatches: ['#0B0F1A', '#161C2C', '#38BDF8'],
  },
];

const FX_MODES: Array<{
  id: VisualEffectsMode;
  name: string;
  badge: string;
  subtitle: string;
  icon: 'zap' | 'wind' | 'sparkles';
}> = [
  {
    id: 'basic',
    name: '普通效果',
    badge: '快速 · 低负载',
    subtitle: '关闭透明模糊、背景光波与弹簧动画，响应最快，电脑资源紧张时丝毫不卡。',
    icon: 'zap',
  },
  {
    id: 'smooth',
    name: '流畅效果',
    badge: '均衡 · 推荐',
    subtitle: '保留柔和 Q 弹手感、玻璃顶栏与 120Hz 博主堆叠滑轨，兼顾高级感与流畅度。',
    icon: 'wind',
  },
  {
    id: 'particle',
    name: '粒子特效',
    badge: '最高 · 流沙聚散',
    subtitle: '双栏放映室实帧万级微粒流沙聚拢合成与流体旋涡消散（鸿蒙 7 / 苹果风）+ 完整棱镜光波。',
    icon: 'sparkles',
  },
];

function formatAssetMb(bytes?: number): string {
  const n = Number(bytes || 0);
  if (!n || n <= 0) return '';
  return `${(n / 1048576).toFixed(1)} MB`;
}

export function SettingsModal({
  open,
  defaultTab = 'appearance',
  onOpenChange,
  theme,
  onThemeChange,
  fxMode,
  onFxModeChange,
  onPreviewParticles,
  config,
  storage,
  onSaveConfig,
  onRefreshStorage,
  integration,
  updateInfo,
  onCheckUpdate,
  feedbackStatus,
  onOpenStarDialog,
  onStartTour,
  onLaunchDemoVideo,
}: SettingsModalProps) {
  const [tab, setTab] = React.useState<'appearance' | 'storage' | 'guide' | 'memory' | 'about'>(defaultTab);
  const [styleMem, setStyleMem] = React.useState<StyleMemory>({ rules: [], examples: [] });
  const [ruleInput, setRuleInput] = React.useState('');
  const [autoLaunch, setAutoLaunch] = React.useState(false);
  const [appVersion, setAppVersion] = React.useState('2.6.1');
  const [dataDir, setDataDir] = React.useState('');
  const [savingStorage, setSavingStorage] = React.useState(false);
  const [pruning, setPruning] = React.useState(false);
  const [checkingUpdate, setCheckingUpdate] = React.useState(false);
  const [customLimitInput, setCustomLimitInput] = React.useState('10');
  const modalShellRef = React.useRef<HTMLDivElement | null>(null);

  const desktop = (window as unknown as { clipvaultDesktop?: DesktopBridge }).clipvaultDesktop;
  const isDesktop = Boolean(desktop?.isDesktop);

  const openExternal = React.useCallback(
    (url: string) => {
      if (desktop?.openExternal) {
        desktop.openExternal(url).catch(() => window.open(url, '_blank', 'noopener,noreferrer'));
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    },
    [desktop]
  );

  const loadStyleMemory = React.useCallback(async () => {
    try {
      const data = await api.getStyleMemory();
      setStyleMem(data);
    } catch {}
  }, []);

  React.useEffect(() => {
    if (!open) return;
    setTab(defaultTab);
    void loadStyleMemory();
    void onRefreshStorage();
    if (config?.storage?.max_limit_gb) {
      setCustomLimitInput(String(config.storage.max_limit_gb));
    }
    if (desktop?.getAppInfo) {
      desktop.getAppInfo().then((info) => {
        if (info?.version) setAppVersion(info.version);
        if (info?.dataDir) setDataDir(info.dataDir);
      }).catch(() => {});
    } else {
      api.getHealth().then((h) => {
        if (h?.version) setAppVersion(h.version);
        if (h?.data_dir) setDataDir(h.data_dir);
      }).catch(() => {});
    }
    if (desktop?.getAutoLaunch) {
      desktop.getAutoLaunch().then((v) => setAutoLaunch(Boolean(v))).catch(() => {});
    }
  }, [open, defaultTab, loadStyleMemory, onRefreshStorage, config?.storage?.max_limit_gb, desktop]);

  const handleManualUpdateCheck = async () => {
    if (!onCheckUpdate) return;
    setCheckingUpdate(true);
    try {
      const info = await onCheckUpdate(true);
      if (!info) {
        toast.error('检查更新失败，请检查网络连接');
      } else if (!info.ok && info.error) {
        toast.error(`暂时无法连接 GitHub：${info.error}`);
      } else if (info.has_update) {
        toast.success(`发现新版本 v${info.latest_version}！可点击下方按钮直接下载更新`);
      } else {
        toast.success(`当前 v${info.current_version} 已是 GitHub 最新正式版`);
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const storageCfg = config?.storage ?? {
    video_cache_enabled: true,
    video_codec_preset: 'h264_balanced' as const,
    max_limit_gb: 10,
    warn_thresholds_gb: [1, 3, 5, 8],
    auto_prune: true,
  };

  const patchStorageCfg = async (patch: Partial<NonNullable<AppConfig['storage']>>, toastMsg?: string) => {
    if (!config) return;
    setSavingStorage(true);
    try {
      const next: AppConfig = {
        ...config,
        storage: {
          ...storageCfg,
          ...patch,
        },
      };
      await onSaveConfig(next);
      await onRefreshStorage();
      if (toastMsg) toast.success(toastMsg);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存存储设置失败');
    } finally {
      setSavingStorage(false);
    }
  };

  const handleToggleThreshold = (gb: number) => {
    const set = new Set(storageCfg.warn_thresholds_gb || [1, 3, 5, 8]);
    if (set.has(gb)) set.delete(gb);
    else set.add(gb);
    const nextList = [...set].sort((a, b) => a - b);
    void patchStorageCfg({ warn_thresholds_gb: nextList }, `已更新提醒阈值：${nextList.length ? nextList.map((n) => `${n}G`).join(' / ') : '已关闭提醒'}`);
  };

  const handlePruneVideos = async (clearAll: boolean) => {
    if (clearAll && !window.confirm('确认清空全部本地缓存视频吗？（所有文字总结、要点、热评和关键帧都会完整保留，后续仍可一键重新缓存）')) {
      return;
    }
    setPruning(true);
    try {
      const res = await api.pruneStorage(clearAll);
      await onRefreshStorage();
      toast.success(
        res.pruned_count > 0
          ? `已清理 ${res.pruned_count} 条视频缓存，释放 ${res.freed_label} 空间`
          : clearAll
            ? '当前没有可清理的本地视频缓存'
            : '当前总占用仍在安全上限内，无需清理'
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '清理缓存失败');
    } finally {
      setPruning(false);
    }
  };

  const handleToggleAutoLaunch = async (checked: boolean) => {
    if (!desktop?.setAutoLaunch) return;
    try {
      const next = await desktop.setAutoLaunch(checked);
      setAutoLaunch(next);
      toast.success(next ? '已开启开机静默托盘自启' : '已关闭开机自启');
    } catch {
      toast.error('设置开机自启失败');
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = ruleInput.trim();
    if (!val) return;
    const next = await api.addStyleRule(val);
    setStyleMem(next);
    setRuleInput('');
    toast.success('已记入你的专属整理偏好，下次 Agent 整理将自动遵守');
  };

  const mcpSnippet = React.useMemo(() => {
    const script = integration?.mcp_server || '<ClipVault>/app/src/mcp/mcp-server.mjs';
    return JSON.stringify(
      {
        mcpServers: {
          clipvault: {
            command: 'node',
            args: [script],
          },
        },
      },
      null,
      2
    );
  }, [integration?.mcp_server]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[5px]"
              />
            </Dialog.Overlay>
            <Dialog.Content asChild aria-describedby={undefined}>
              <motion.div
                ref={modalShellRef}
                initial={{ opacity: 0, scale: 0.94, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                transition={{ type: 'spring', stiffness: 400, damping: 24, mass: 0.8 }}
                className="cv-chrome cv-dialog-contain fixed left-1/2 top-1/2 z-50 w-[min(760px,94vw)] max-h-[86dvh] -translate-x-1/2 -translate-y-1/2 flex flex-col rounded-[18px] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] shadow-2xl overflow-hidden outline-none"
              >
                <header className="px-5 py-4 border-b border-[var(--cv-border)] flex items-center justify-between gap-4 shrink-0">
                  <div>
                    <Dialog.Title className="font-editorial text-[18px] font-bold m-0">
                      设置与操作指南
                    </Dialog.Title>
                    <p className="text-[12px] text-[var(--cv-ink-muted)] mt-0.5 mb-0">
                      主题风格、使用指南、AI 风格记忆与版本信息（ClipVault v{appVersion}）
                    </p>
                  </div>
                  <Dialog.Close asChild>
                    <Button size="icon" variant="ghost" aria-label="关闭设置">
                      <X className="w-4 h-4" />
                    </Button>
                  </Dialog.Close>
                </header>

                <Tabs.Root
                  value={tab}
                  onValueChange={(v) => setTab(v as 'appearance' | 'storage' | 'guide' | 'memory' | 'about')}
                  className="flex flex-col flex-1 min-h-0"
                >
                  <Tabs.List className="px-5 pt-3 pb-2 border-b border-[var(--cv-border)] flex items-center gap-2 shrink-0 bg-[var(--cv-inset)] flex-wrap">
                    {[
                      { id: 'appearance', label: '界面风格', icon: <Palette className="w-3.5 h-3.5" /> },
                      { id: 'storage', label: '视频与存储守护', icon: <HardDrive className="w-3.5 h-3.5" /> },
                      { id: 'guide', label: '操作指南', icon: <BookOpen className="w-3.5 h-3.5" /> },
                      { id: 'memory', label: 'AI 风格记忆', icon: <Sparkles className="w-3.5 h-3.5" /> },
                      { id: 'about', label: '版本与关于', icon: <Info className="w-3.5 h-3.5" /> },
                    ].map((t) => (
                      <Tabs.Trigger
                        key={t.id}
                        value={t.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[var(--cv-ink-2)] data-[state=active]:bg-[var(--cv-surface)] data-[state=active]:text-[var(--cv-ink)] data-[state=active]:font-semibold data-[state=active]:shadow-xs border border-transparent data-[state=active]:border-[var(--cv-border)] cursor-pointer transition-all"
                      >
                        {t.icon}
                        <span>{t.label}</span>
                      </Tabs.Trigger>
                    ))}
                  </Tabs.List>

                  {/* TAB 1: Appearance & Startup */}
                  <Tabs.Content value="appearance" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-5 outline-none">
                    <section className="space-y-2.5">
                      <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                        视觉主题（三套阅读优先精装风格）
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {THEMES.map((item) => {
                          const active = theme === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => onThemeChange(item.id)}
                              className={cn(
                                'p-3.5 rounded-[12px] border text-left transition-all cursor-pointer space-y-2.5',
                                active
                                  ? 'border-[var(--cv-accent)] bg-[var(--cv-accent-soft)]/45 shadow-xs'
                                  : 'border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-border-strong)]'
                              )}
                            >
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5">
                                  {item.swatches.map((hex, i) => (
                                    <span
                                      key={i}
                                      className="w-4 h-4 rounded-full border border-black/15"
                                      style={{ backgroundColor: hex }}
                                    />
                                  ))}
                                </div>
                                {active && (
                                  <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--cv-accent)]">
                                    <Check className="w-3.5 h-3.5" /> 当前
                                  </span>
                                )}
                              </div>
                              <div>
                                <div className="font-semibold text-[13.5px] text-[var(--cv-ink)]">{item.name}</div>
                                <div className="text-[11.5px] text-[var(--cv-ink-muted)] mt-0.5 leading-relaxed">
                                  {item.subtitle}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    <section className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0 inline-flex items-center gap-1.5">
                          <Gauge className="w-3.5 h-3.5" />
                          <span>动效与视效档位（按电脑负载随时切换）</span>
                        </h3>
                        {onPreviewParticles && (
                          <Button
                            size="sm"
                            variant="subtle"
                            onClick={() => {
                              const el = modalShellRef.current;
                              const r = el?.getBoundingClientRect();
                              onPreviewParticles(
                                r ? { left: r.left, top: r.top, width: r.width, height: r.height } : null,
                                el
                              );
                            }}
                            title="预览双栏放映室的彩色粒子聚拢与消散特效"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-pink-500" />
                            <span>预览粒子聚散</span>
                          </Button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {FX_MODES.map((opt) => {
                          const active = fxMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              data-fx-option={opt.id}
                              onClick={() => onFxModeChange(opt.id)}
                              className={cn(
                                'p-3.5 rounded-[12px] border text-left transition-all cursor-pointer space-y-2',
                                active
                                  ? 'border-[var(--cv-accent)] bg-[var(--cv-accent-soft)]/45 shadow-xs'
                                  : 'border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-border-strong)]'
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold',
                                    opt.id === 'particle'
                                      ? 'bg-pink-500/15 text-pink-600 dark:text-pink-300'
                                      : opt.id === 'smooth'
                                        ? 'bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]'
                                        : 'bg-[var(--cv-done-soft)] text-[var(--cv-done)]'
                                  )}
                                >
                                  {opt.icon === 'zap' && <Zap className="w-3 h-3" />}
                                  {opt.icon === 'wind' && <Wind className="w-3 h-3" />}
                                  {opt.icon === 'sparkles' && <Sparkles className="w-3 h-3" />}
                                  <span>{opt.badge}</span>
                                </span>
                                {active && (
                                  <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--cv-accent)] shrink-0">
                                    <Check className="w-3.5 h-3.5" /> 当前
                                  </span>
                                )}
                              </div>
                              <div>
                                <div className="font-semibold text-[13.5px] text-[var(--cv-ink)]">{opt.name}</div>
                                <div className="text-[11.5px] text-[var(--cv-ink-muted)] mt-0.5 leading-relaxed">
                                  {opt.subtitle}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    <section className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-4">
                      <div>
                        <div className="font-semibold text-[13.5px] text-[var(--cv-ink)]">
                          Windows 开机自启（静默藏在托盘）
                        </div>
                        <p className="text-[12px] text-[var(--cv-ink-muted)] m-0 mt-0.5">
                          {isDesktop
                            ? '默认关闭。开启后开机自动隐藏到右下角托盘，不弹窗口打扰，便于每日 23:00 漏跑补跑提醒。'
                            : '当前在浏览器中打开；请从桌面 ClipVault 原生应用打开即可切换开机自启。'}
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-2 shrink-0 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!isDesktop}
                          checked={autoLaunch}
                          onChange={(e) => handleToggleAutoLaunch(e.target.checked)}
                          className="w-4 h-4 cursor-pointer disabled:opacity-40"
                        />
                        <span className="text-[12.5px] font-medium">{autoLaunch ? '已开启' : '已关闭'}</span>
                      </label>
                    </section>
                  </Tabs.Content>

                  {/* TAB 2: Video Cache & Disk Threshold Guard */}
                  <Tabs.Content value="storage" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-4 outline-none">
                    {/* Live Total Footprint Banner (App + Cached Videos + Knowledge DB) */}
                    <section className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3">
                      <div className="flex items-start justify-between gap-3 flex-wrap">
                        <div>
                          <div className="text-[11.5px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                            视频 + 软件本体 + 知识库共占用（真实磁盘统计）
                          </div>
                          <div className="mt-1 flex items-baseline gap-2">
                            <span className="font-mono-num text-[24px] font-bold text-[var(--cv-ink)]">
                              {storage?.total_label || '计算中...'}
                            </span>
                            <span className="font-mono-num text-[13px] text-[var(--cv-ink-muted)]">
                              / 上限 {storageCfg.max_limit_gb} GB
                            </span>
                            {storage?.over_limit && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--cv-danger-soft)] text-[var(--cv-danger)]">
                                <AlertTriangle className="w-3 h-3" /> 已达上限
                              </span>
                            )}
                            {!storage?.over_limit && (storage?.crossed_threshold_gb || 0) > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--cv-todo-soft)] text-[var(--cv-todo)]">
                                已过 {storage?.crossed_threshold_gb}G 提醒线
                              </span>
                            )}
                          </div>
                        </div>
                        <Button size="sm" variant="subtle" disabled={pruning} onClick={() => void onRefreshStorage()}>
                          刷新占用
                        </Button>
                      </div>

                      {/* Segmented Usage Bar with Threshold Markers */}
                      <div className="space-y-1.5">
                        <div className="relative h-3 rounded-full bg-[var(--cv-surface)] border border-[var(--cv-border)] overflow-hidden flex">
                          {storage && storage.max_limit_gb > 0 && (
                            <>
                              <div
                                title={`软件本体：${storage.app_label}`}
                                className="h-full bg-slate-400/75"
                                style={{ width: `${Math.min(100, (storage.app_bytes / (storage.max_limit_gb * 1073741824)) * 100)}%` }}
                              />
                              <div
                                title={`本地精压视频：${storage.video_label}`}
                                className="h-full bg-[var(--cv-accent)]"
                                style={{ width: `${Math.min(100, (storage.video_bytes / (storage.max_limit_gb * 1073741824)) * 100)}%` }}
                              />
                              <div
                                title={`关键帧与数据库：${storage.data_other_label}`}
                                className="h-full bg-[var(--cv-done)]"
                                style={{ width: `${Math.min(100, (storage.data_other_bytes / (storage.max_limit_gb * 1073741824)) * 100)}%` }}
                              />
                            </>
                          )}
                          {(storageCfg.warn_thresholds_gb || []).map((th) => {
                            if (th >= storageCfg.max_limit_gb) return null;
                            const pct = (th / storageCfg.max_limit_gb) * 100;
                            return (
                              <span
                                key={th}
                                title={`${th} GB 提醒线`}
                                className="pointer-events-none absolute inset-y-0 w-px bg-[var(--cv-ink)]/35"
                                style={{ left: `${pct}%` }}
                              />
                            );
                          })}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--cv-ink-2)] tabular-nums">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full bg-slate-400/80" />
                              软件本体 {storage?.app_label || '-'}
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full bg-[var(--cv-accent)]" />
                              本地视频 {storage?.video_label || '0 B'}（{storage?.cached_video_count || 0} 条）
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full bg-[var(--cv-done)]" />
                              关键帧与知识库 {storage?.data_other_label || '-'}
                            </span>
                          </div>
                          <span className="text-[var(--cv-ink-muted)]">
                            提醒线：{(storageCfg.warn_thresholds_gb || []).filter((n) => n < storageCfg.max_limit_gb).map((n) => `${n}G`).join(' · ') || '无'} · 上限 {storageCfg.max_limit_gb}G
                          </span>
                        </div>
                      </div>
                    </section>

                    {/* Visually-Lossless Video Compression Preset */}
                    <section className="space-y-2">
                      <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                        本地视频视觉无损压制档位
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {[
                          {
                            id: 'h264_balanced' as const,
                            title: 'H.264 视觉无损精压（推荐）',
                            desc: '720p 短边锐利保真 + faststart，体积省 ~75%，全平台 0 黑屏秒播秒拖。',
                          },
                          {
                            id: 'hevc_compact' as const,
                            title: 'H.265 极致省空间',
                            desc: '同等清晰度再省约 25% 空间（需显卡/系统支持 HEVC 硬解）。',
                          },
                          {
                            id: 'off' as const,
                            title: '仅存关键帧（不自动缓存）',
                            desc: '穿透时不留视频，仅在放映室点「一键缓存本片」时按需下载。',
                          },
                        ].map((opt) => {
                          const active = (storageCfg.video_cache_enabled ? storageCfg.video_codec_preset : 'off') === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={savingStorage}
                              onClick={() =>
                                void patchStorageCfg(
                                  {
                                    video_cache_enabled: opt.id !== 'off',
                                    video_codec_preset: opt.id,
                                  },
                                  `已切换为「${opt.title}」`
                                )
                              }
                              className={cn(
                                'p-3 rounded-[11px] border text-left cursor-pointer transition-all space-y-1',
                                active
                                  ? 'border-[var(--cv-accent)] bg-[var(--cv-accent-soft)]/50 shadow-xs'
                                  : 'border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-border-strong)]'
                              )}
                            >
                              <div className="flex items-center justify-between gap-1 text-[12.5px] font-semibold text-[var(--cv-ink)]">
                                <span className="inline-flex items-center gap-1.5">
                                  <Film className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                                  {opt.title}
                                </span>
                              </div>
                              <p className="m-0 text-[11.5px] text-[var(--cv-ink-muted)] leading-relaxed">{opt.desc}</p>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* Ceiling Limit & Tiered Alert Thresholds (1G / 3G / 5G / 8G / Max 10G adjustable) */}
                    <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2.5">
                        <div className="text-[12.5px] font-semibold text-[var(--cv-ink)]">
                          总空间上限（默认 10G，随时可调）
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {[3, 5, 8, 10, 15, 20].map((gb) => {
                            const active = storageCfg.max_limit_gb === gb;
                            return (
                              <button
                                key={gb}
                                type="button"
                                disabled={savingStorage}
                                onClick={() => {
                                  setCustomLimitInput(String(gb));
                                  void patchStorageCfg({ max_limit_gb: gb }, `总空间上限已设为 ${gb} GB`);
                                }}
                                className={cn(
                                  'h-7.5 px-2.5 rounded-[7px] font-mono-num text-[12px] border cursor-pointer transition-colors',
                                  active
                                    ? 'bg-[var(--cv-accent)] border-[var(--cv-accent)] text-[var(--cv-accent-ink)] font-bold'
                                    : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-accent)]'
                                )}
                              >
                                {gb}G
                              </button>
                            );
                          })}
                        </div>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const v = Math.max(1, Math.min(100, Number(customLimitInput) || 10));
                            setCustomLimitInput(String(v));
                            void patchStorageCfg({ max_limit_gb: v }, `总空间上限已设为 ${v} GB`);
                          }}
                          className="flex items-center gap-1.5 pt-0.5"
                        >
                          <input
                            type="number"
                            min={1}
                            max={100}
                            step={1}
                            value={customLimitInput}
                            onChange={(e) => setCustomLimitInput(e.target.value)}
                            className="w-20 h-8 px-2.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)] font-mono-num text-[12.5px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                          />
                          <span className="text-[12px] text-[var(--cv-ink-muted)]">GB</span>
                          <Button type="submit" size="sm" variant="subtle" disabled={savingStorage}>
                            应用自定义上限
                          </Button>
                        </form>
                      </div>

                      <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2.5">
                        <div className="text-[12.5px] font-semibold text-[var(--cv-ink)]">
                          分级阈值提醒（跨过勾选档位时温和提醒一次）
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {[1, 3, 5, 8, 12, 15].filter((n) => n <= Math.max(10, storageCfg.max_limit_gb)).map((gb) => {
                            const checked = (storageCfg.warn_thresholds_gb || []).includes(gb);
                            return (
                              <button
                                key={gb}
                                type="button"
                                disabled={savingStorage}
                                onClick={() => handleToggleThreshold(gb)}
                                className={cn(
                                  'inline-flex items-center gap-1 h-7.5 px-2.5 rounded-[7px] font-mono-num text-[12px] border cursor-pointer transition-colors',
                                  checked
                                    ? 'bg-[var(--cv-todo-soft)] border-[var(--cv-todo)]/55 text-[var(--cv-todo)] font-bold'
                                    : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)]'
                                )}
                              >
                                {checked && <Check className="w-3 h-3" />}
                                <span>{gb}G</span>
                              </button>
                            );
                          })}
                        </div>
                        <p className="m-0 text-[11.5px] text-[var(--cv-ink-muted)] leading-relaxed">
                          提醒口径为「软件本体 + 本地精压视频 + 知识库」总大小，每个档位只提醒一次，绝不刷屏。
                        </p>
                      </div>
                    </section>

                    {/* Auto-Prune Guard & Manual Cleanup */}
                    <section className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={storageCfg.auto_prune !== false}
                          disabled={savingStorage}
                          onChange={(e) =>
                            void patchStorageCfg(
                              { auto_prune: e.target.checked },
                              e.target.checked ? '已开启达到上限自动守护清理' : '已关闭自动清理（达到上限将仅提醒）'
                            )
                          }
                          className="mt-0.5 w-4 h-4 accent-[var(--cv-accent)] cursor-pointer"
                        />
                        <span className="text-[12px] text-[var(--cv-ink-2)] leading-relaxed">
                          <strong className="text-[var(--cv-ink)] block">达到 {storageCfg.max_limit_gb}G 上限时自动清理旧视频缓存</strong>
                          优先清理最久没看过且<strong>未标星、非重点博主</strong>的 MP4 缓存；所有文字笔记、逐字稿与关键帧永久保留。
                        </span>
                      </label>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button size="sm" variant="subtle" disabled={pruning} onClick={() => void handlePruneVideos(false)}>
                          清理超限缓存
                        </Button>
                        <Button size="sm" variant="subtle" disabled={pruning} onClick={() => void handlePruneVideos(true)}>
                          清空视频缓存
                        </Button>
                      </div>
                    </section>

                    <p className="m-0 px-1 text-[11.5px] text-[var(--cv-ink-muted)] leading-relaxed">
                      💡 懒得手动点？直接对你接入的 Agent 说「帮我把最近 5 条旧视频也缓存成可播放」或「把空间上限改成 15G」即可自动完成。
                    </p>
                  </Tabs.Content>

                  {/* TAB 3: User Guide */}
                  <Tabs.Content value="guide" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-4 outline-none">
                    {/* Interactive Pink-Heart Spotlight Onboarding & Built-in 2.0 Demo Launcher */}
                    {(onStartTour || onLaunchDemoVideo) && (
                      <section className="p-4 rounded-[14px] border border-pink-400/35 bg-gradient-to-r from-pink-500/[0.06] via-[var(--cv-inset)] to-sky-500/[0.05] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 text-[13px] font-bold text-[var(--cv-ink)]">
                            <Heart className="w-4 h-4 text-pink-500 fill-pink-500/70" />
                            <span>交互式新手引导 & 实机 2.0 演示视频</span>
                          </div>
                          <p className="m-0 text-[11.5px] text-[var(--cv-ink-2)] leading-relaxed">
                            随时重温灰雾粉边爱心聚焦引导，或直接点开内置 1 分钟中文口播演示片体验双栏放映室（体验后可一键移除）。
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                          {onStartTour && (
                            <>
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => {
                                  onOpenChange(false);
                                  window.setTimeout(() => onStartTour('brief'), 120);
                                }}
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                                <span>简短引导</span>
                              </Button>
                              <Button
                                size="sm"
                                variant="subtle"
                                onClick={() => {
                                  onOpenChange(false);
                                  window.setTimeout(() => onStartTour('detailed'), 120);
                                }}
                              >
                                <span>详细引导</span>
                              </Button>
                            </>
                          )}
                          {onLaunchDemoVideo && (
                            <Button
                              size="sm"
                              variant="subtle"
                              onClick={() => {
                                onOpenChange(false);
                                window.setTimeout(() => onLaunchDemoVideo(), 120);
                              }}
                            >
                              <Play className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                              <span>看演示视频</span>
                            </Button>
                          )}
                        </div>
                      </section>
                    )}

                    <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {[
                        {
                          step: '01 一次扫码',
                          title: '登录你选的平台',
                          desc: '点顶栏「每晚自动穿透」→ 选抖音/范围/定时 → 点「扫码登录」一次即可长期免登。',
                        },
                        {
                          step: '02 放映室边播边看',
                          title: '视频秒播 + 重点高亮',
                          desc: '新视频自动视觉无损缓存本地，点开卡片即享双栏放映室：播到哪段右侧重点就亮哪段。',
                        },
                        {
                          step: '03 全权交给 Agent',
                          title: '一切运维一句话搞定',
                          desc: '点重点关注后由 Agent 精选近 1 年 15 精品 + 48h 新作；补缓存、改定时、调空间上限直接说。',
                        },
                      ].map((g) => (
                        <div key={g.step} className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-1">
                          <span className="font-mono-num text-[11px] font-bold text-[var(--cv-accent)]">{g.step}</span>
                          <div className="font-semibold text-[13.5px] text-[var(--cv-ink)]">{g.title}</div>
                          <p className="text-[12px] text-[var(--cv-ink-2)] m-0 leading-relaxed">{g.desc}</p>
                        </div>
                      ))}
                    </section>

                    {/* 1-Click Copy 2.0 Agent Full Playbook Prompt */}
                    {integration?.agent_prompt && (
                      <section
                        className="p-4 rounded-[12px] border space-y-2"
                        style={{
                          borderColor: 'color-mix(in oklab, var(--cv-accent) 35%, var(--cv-border))',
                          backgroundColor: 'color-mix(in oklab, var(--cv-accent) 6%, var(--cv-inset))',
                        }}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <h3 className="text-[12.5px] font-bold text-[var(--cv-ink)] m-0">
                              一键教会你的 Agent 干活（发给豆包 / Claude / Codex / OpenClaw 等）
                            </h3>
                            <p className="text-[11.5px] text-[var(--cv-ink-2)] m-0 mt-0.5">
                              已内置 2.2 分批强制注入（每批 3 条 + 服务端硬质检防偷懒）：默认仅扫收藏并先确认范围、新视频必可播、带 [MM:SS] 同步时间码、评论热评、重点博主免贴链接自动搜人（1 年 15 精品+48h 新作）与存储守护。
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="primary"
                            className="shrink-0"
                            onClick={async () => {
                              await copyToClipboard(integration.agent_prompt);
                              toast.success('已复制 ClipVault 2.2 完整 Agent 调度指令，直接粘贴发给你的 Agent 即可');
                            }}
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>一键复制 2.2 指令</span>
                          </Button>
                        </div>
                        <pre className="m-0 p-2.5 max-h-[112px] overflow-y-auto cv-scroller rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] font-mono text-[11px] whitespace-pre-wrap leading-relaxed text-[var(--cv-ink-2)]">
                          {integration.agent_prompt}
                        </pre>
                      </section>
                    )}

                    <section className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2">
                      <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                        放映室与工作台键盘快捷键
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[12px]">
                        {[
                          ['Space', '播放 / 暂停视频'],
                          ['← / →', '快退 / 快进 5 秒'],
                          ['M / F', '静音 / 全屏观看'],
                          ['J / K', '放映室切下/上一条'],
                          ['S / D', '标星 / 标记已吸收'],
                          ['Ctrl + K', '全局搜索与快捷面板'],
                        ].map(([k, d]) => (
                          <div key={k} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--cv-surface)] border border-[var(--cv-border)]">
                            <kbd className="font-mono text-[11px] font-bold text-[var(--cv-ink)]">{k}</kbd>
                            <span className="text-[var(--cv-ink-2)]">{d}</span>
                          </div>
                        ))}
                      </div>
                    </section>

                    <section className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                          接入支持 MCP 的 Agent（15 个全权运维工具）
                        </h3>
                        <Button
                          size="sm"
                          variant="subtle"
                          onClick={async () => {
                            await copyToClipboard(mcpSnippet);
                            toast.success('已复制 ClipVault 2.6 MCP 配置 JSON');
                          }}
                        >
                          <Copy className="w-3 h-3" />
                          <span>复制 MCP 配置</span>
                        </Button>
                      </div>
                      <p className="text-[12px] text-[var(--cv-ink-2)] m-0 leading-relaxed">
                        • <strong>任意 Agent 通用（如豆包）</strong>：直接让它读本地目录索引{' '}
                        <code className="font-mono text-[11px]">{integration?.catalog_index_path || 'data/catalog_index.md'}</code>{' '}
                        或运行 <code className="font-mono text-[11px]">node search-cli.mjs search "关键词"</code>。<br />
                        • <strong>支持 MCP 的 Agent（Antigravity / Claude / Cursor / OpenClaw）</strong>：贴入下方配置即可获得 15 个全权工具（分批领活 <code className="font-mono text-[11px]">clipvault_next_batch</code>、自主定点抽帧 <code className="font-mono text-[11px]">clipvault_extract_frames</code>、失败自动补录 <code className="font-mono text-[11px]">clipvault_repair_queue</code>、查库、重点博主、补缓存旧视频、查/清存储、改配置与风格记忆）。
                      </p>
                      <pre className="m-0 p-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] font-mono text-[11px] overflow-x-auto">
                        {mcpSnippet}
                      </pre>
                    </section>
                  </Tabs.Content>

                  {/* TAB 3: Style Memory (AI Learns From User Edits) */}
                  <Tabs.Content value="memory" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-4 outline-none">
                    <section className="space-y-2">
                      <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                        我的常驻写作偏好（直接告诉 AI 以后怎么写）
                      </h3>
                      <form onSubmit={handleAddRule} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={ruleInput}
                          onChange={(e) => setRuleInput(e.target.value)}
                          placeholder="例如：标题不要用感叹号 / 实操步骤优先写 Windows 命令 / 少用英文缩写..."
                          className="flex-1 h-9 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                        />
                        <Button type="submit" variant="primary" size="sm" className="h-9 px-3.5">
                          <Plus className="w-3.5 h-3.5" />
                          <span>添加偏好</span>
                        </Button>
                      </form>
                      {styleMem.rules.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          {styleMem.rules.map((r, i) => (
                            <div
                              key={i}
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12.5px]"
                            >
                              <span>{r}</span>
                              <button
                                type="button"
                                onClick={async () => {
                                  const next = await api.deleteStyleRule(i);
                                  setStyleMem(next);
                                }}
                                className="text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] cursor-pointer p-1"
                                title="删除此偏好"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    <section className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                          从你手改卡片中自动学到的范例（改前 → 改后）
                        </h3>
                        {(styleMem.examples.length > 0 || styleMem.rules.length > 0) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              const next = await api.clearStyleMemory();
                              setStyleMem(next);
                              toast.success('已清空 AI 风格记忆');
                            }}
                          >
                            清空全部
                          </Button>
                        )}
                      </div>
                      {styleMem.examples.length === 0 ? (
                        <div className="p-5 rounded-[12px] border border-dashed border-[var(--cv-border)] text-center text-[12px] text-[var(--cv-ink-muted)]">
                          暂无手改对照。只要你在任意卡片抽屉里点「编辑」修改标题或记忆钩子，系统会自动把“改前 → 改后”记在这里，下次 AI 整理新视频时自动对齐你的手感。
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {styleMem.examples.map((ex, idx) => (
                            <div
                              key={idx}
                              className="p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12px] space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[var(--cv-accent)]">
                                  {ex.field} {ex.date ? `· ${ex.date}` : ''}
                                </span>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const next = await api.deleteStyleExample(idx);
                                    setStyleMem(next);
                                  }}
                                  className="text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] cursor-pointer"
                                  title="移除此范例"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              <div className="text-[var(--cv-ink-muted)] line-through">{ex.before}</div>
                              <div className="text-[var(--cv-ink)] font-medium">→ {ex.after}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  </Tabs.Content>

                  {/* TAB 4: Version & About */}
                  <Tabs.Content value="about" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-4 outline-none">
                    <div className="p-5 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center gap-4">
                      <img
                        src="./clipvault-icon.png"
                        alt="ClipVault"
                        className="w-16 h-16 rounded-[16px] shadow-md shrink-0"
                      />
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-editorial text-[20px] font-bold m-0">ClipVault</h3>
                          <span className="font-mono-num px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]">
                            v{appVersion}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-ink-2)]">
                            MIT Open Source
                          </span>
                        </div>
                        <p className="text-[12.5px] text-[var(--cv-ink-2)] m-0">
                          轻量、纯净的本地短视频知识策展台 · 支持多模态关键帧穿透、可插拔平台接口与任意 Agent 自动定时整理。
                        </p>
                      </div>
                    </div>

                    {/* GitHub Release Update Checker Card */}
                    <section className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3">
                      <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13px] font-bold text-[var(--cv-ink)]">GitHub 版本更新检测</span>
                            {updateInfo?.has_update ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--cv-done-soft)] text-[var(--cv-done)]">
                                <ArrowUpCircle className="w-3 h-3" /> 发现新版本 v{updateInfo.latest_version}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-ink-muted)]">
                                当前 v{appVersion} 已是最新
                              </span>
                            )}
                          </div>
                          <div className="text-[11.5px] text-[var(--cv-ink-muted)]">
                            源仓库：https://github.com/wanqianly/ClipVault
                            {updateInfo?.checked_at
                              ? ` · 上次检查 ${new Date(updateInfo.checked_at).toLocaleString('zh-CN', { hour12: false })}`
                              : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="subtle"
                            disabled={checkingUpdate}
                            onClick={() => void handleManualUpdateCheck()}
                          >
                            <RefreshCw className={cn('w-3.5 h-3.5', checkingUpdate && 'animate-spin')} />
                            <span>{checkingUpdate ? '检查中...' : '检查更新'}</span>
                          </Button>
                          {updateInfo?.has_update && (
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => openExternal(updateInfo.release_url)}
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>前往下载 v{updateInfo.latest_version}</span>
                            </Button>
                          )}
                        </div>
                      </div>

                      {updateInfo?.has_update && updateInfo.release_notes && (
                        <div className="p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink-2)] max-h-[140px] overflow-y-auto cv-scroller whitespace-pre-wrap leading-relaxed">
                          {updateInfo.release_notes}
                        </div>
                      )}

                      {updateInfo?.has_update && Array.isArray(updateInfo.assets) && updateInfo.assets.length > 0 && (
                        <div className="flex items-center gap-2 flex-wrap pt-0.5">
                          <span className="text-[11.5px] font-medium text-[var(--cv-ink-muted)]">直链安装包：</span>
                          {updateInfo.assets.map((asset) => {
                            const isSetup = /setup/i.test(asset.name);
                            const isPortable = /portable/i.test(asset.name);
                            const sizeText = formatAssetMb(asset.size);
                            return (
                              <Button
                                key={asset.name}
                                size="sm"
                                variant={isSetup ? 'primary' : 'subtle'}
                                onClick={() => openExternal(asset.url)}
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>
                                  {isSetup ? '标准安装版 Setup' : isPortable ? '绿色便携版 Portable' : asset.name}
                                  {sizeText ? ` (${sizeText})` : ''}
                                </span>
                              </Button>
                            );
                          })}
                        </div>
                      )}
                    </section>

                    {/* Open Source Support: Rate 1-5 Stars / Go Star / Complaint */}
                    <section className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-3 flex-wrap">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <MessageSquareHeart className="w-4 h-4 text-[var(--cv-accent)] shrink-0" />
                          <span className="text-[13px] font-bold text-[var(--cv-ink)]">喜欢 ClipVault 或有地方想吐槽？</span>
                          {feedbackStatus?.never_prompt_again && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--cv-done-soft)] text-[var(--cv-done)]">
                              <Check className="w-3 h-3" /> 感谢已点 Star
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-[var(--cv-ink-muted)] m-0">
                          给 1~5 星评价、跳转 GitHub 点个 Star，或直接打开吐槽框把卡点提给作者。
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {onOpenStarDialog && (
                          <Button size="sm" variant="primary" onClick={onOpenStarDialog}>
                            <Star className="w-3.5 h-3.5 fill-current" />
                            <span>评分 / 点 Star / 我要吐槽</span>
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="subtle"
                          onClick={() => openExternal(updateInfo?.repo_url || 'https://github.com/wanqianly/ClipVault')}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>GitHub 主页</span>
                        </Button>
                      </div>
                    </section>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
                      <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-1">
                        <div className="text-[var(--cv-ink-muted)]">数据隐私模式</div>
                        <div className="font-semibold text-[var(--cv-ink)]">100% 本地 SQLite · Cookie 不出本机</div>
                      </div>
                      <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-1">
                        <div className="text-[var(--cv-ink-muted)]">当前运行形态</div>
                        <div className="font-semibold text-[var(--cv-ink)]">
                          {isDesktop ? 'Windows 原生桌面应用（托盘守护已启用）' : '本地 Web 服务模式'}
                        </div>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[11.5px] text-[var(--cv-ink-muted)]">本地数据与索引目录</div>
                        <code className="font-mono text-[11.5px] text-[var(--cv-ink)] block truncate mt-0.5">
                          {dataDir || integration?.config_path?.replace(/\\clipvault\.config\.json$/i, '') || 'app/data'}
                        </code>
                      </div>
                      {isDesktop && desktop?.openDataDir && (
                        <Button size="sm" variant="subtle" onClick={() => desktop.openDataDir?.()}>
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>打开目录</span>
                        </Button>
                      )}
                    </div>
                  </Tabs.Content>
                </Tabs.Root>

                <footer className="px-5 py-3 border-t border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-2 shrink-0">
                  <span className="text-[11.5px] text-[var(--cv-ink-muted)]">
                    ClipVault v{appVersion} · 让收藏真正为你所用，而不是制造负担
                  </span>
                  <Dialog.Close asChild>
                    <Button variant="subtle">完成</Button>
                  </Dialog.Close>
                </footer>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
