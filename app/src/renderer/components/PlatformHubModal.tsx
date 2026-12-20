import * as React from 'react';
import { Dialog, Tabs } from 'radix-ui';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  CalendarClock,
  CheckCircle2,
  Copy,
  FolderInput,
  KeyRound,
  Plug,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, type AdapterInfo, type AppConfig, type IntegrationInfo, type VaultStats } from '@/lib/api';
import { cn, copyToClipboard, PLATFORM_META } from '@/lib/utils';
import { Button } from './ui/button';

interface PlatformHubModalProps {
  open: boolean;
  defaultTab?: 'strategy' | 'reports' | 'agent';
  onOpenChange: (open: boolean) => void;
  stats: VaultStats | null;
  config: AppConfig | null;
  integration: IntegrationInfo | null;
  onSaveConfig: (next: AppConfig) => Promise<void>;
}

export function PlatformHubModal({
  open,
  defaultTab = 'strategy',
  onOpenChange,
  stats,
  config,
  integration,
  onSaveConfig,
}: PlatformHubModalProps) {
  const [tab, setTab] = React.useState<'strategy' | 'reports' | 'agent'>(defaultTab);
  const [draft, setDraft] = React.useState<AppConfig | null>(config);
  const [saving, setSaving] = React.useState(false);
  const [adapters, setAdapters] = React.useState<AdapterInfo[]>([]);
  const [adapterSpecPath, setAdapterSpecPath] = React.useState('');
  const [busyAdapter, setBusyAdapter] = React.useState<string | null>(null);

  const loadAdapters = React.useCallback(async () => {
    try {
      const res = await api.getAdapters();
      setAdapters(res.adapters || []);
      setAdapterSpecPath(res.adapter_spec_path || '');
    } catch {}
  }, []);

  React.useEffect(() => {
    if (open) {
      setTab(defaultTab);
      if (config) setDraft(config);
      void loadAdapters();
    }
  }, [open, defaultTab, config, loadAdapters]);

  const handleAdapterAuth = async (e: React.MouseEvent, ad: AdapterInfo, action: 'login' | 'check') => {
    e.stopPropagation();
    setBusyAdapter(`${ad.id}:${action}`);
    try {
      if (action === 'login') {
        const desktop = (window as unknown as {
          clipvaultDesktop?: {
            isDesktop?: boolean;
            openPlatformLogin?: (
              platformId: string,
              loginUrl: string,
              displayName: string
            ) => Promise<{ ok: boolean; connected: boolean; account_label?: string; reason?: string }>;
          };
        }).clipvaultDesktop;

        if (desktop?.isDesktop && desktop.openPlatformLogin) {
          toast.info(`已打开 ${ad.name} 安全登录窗，完成后将自动保存登录态...`);
          const res = await desktop.openPlatformLogin(ad.id, ad.login_url, ad.name);
          if (res.connected) toast.success(`${res.account_label || ad.name} 登录态已安全保存！`);
          else toast.info(res.reason || '登录窗口已关闭');
        } else {
          toast.info('已弹出登录浏览器窗口，请在窗口中完成登录后稍候...');
          const res = await api.loginAdapter(ad.id);
          if (res.connected) toast.success(`${res.account_label || '平台'} 登录态已保存！`);
          else toast.error(res.reason || '登录未完成或超时');
        }
      } else {
        const res = await api.checkAdapterAuth(ad.id);
        if (res.connected) toast.success(`登录态有效：${res.account_label || '已连接'}`);
        else toast.warning(res.reason || '登录态未连接或已过期');
      }
      await loadAdapters();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusyAdapter(null);
    }
  };

  const togglePlatform = (id: string) => {
    if (!draft) return;
    const exists = draft.platforms.includes(id);
    const next = exists ? draft.platforms.filter((p) => p !== id) : [...draft.platforms, id];
    if (!next.length) {
      toast.info('至少保留 1 个视频平台');
      return;
    }
    setDraft({ ...draft, platforms: next });
  };

  const setScopeMode = (mode: 'favorite' | 'like' | 'both') => {
    if (!draft) return;
    const scopes: Array<'favorite' | 'like'> =
      mode === 'both' ? ['favorite', 'like'] : [mode];
    setDraft({ ...draft, scopes });
  };

  const currentScopeMode: 'favorite' | 'like' | 'both' = !draft
    ? 'both'
    : draft.scopes.includes('favorite') && draft.scopes.includes('like')
      ? 'both'
      : draft.scopes.includes('like')
        ? 'like'
        : 'favorite';

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await onSaveConfig(draft);
      toast.success('穿透策略已保存并同步到 clipvault.config.json，所有 Agent 即刻生效');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const runs = stats?.recent_runs ?? [];
  const levels = stats?.levels ?? { L4: 0, L3: 0, L2: 0, L1: 0, L0: 0 };
  const totalPenetrated = levels.L4 + levels.L3 + levels.L2 + levels.L1;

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
                initial={{ opacity: 0, scale: 0.94, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 10 }}
                transition={{ type: 'spring', stiffness: 400, damping: 24, mass: 0.8 }}
                className="cv-chrome cv-dialog-contain fixed left-1/2 top-1/2 z-50 w-[min(800px,95vw)] max-h-[88dvh] -translate-x-1/2 -translate-y-1/2 flex flex-col rounded-[18px] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] shadow-2xl overflow-hidden outline-none"
              >
                <header className="px-5 py-4 border-b border-[var(--cv-border)] flex items-center justify-between gap-4 shrink-0">
                  <div>
                    <Dialog.Title className="font-editorial text-[18px] font-bold m-0">
                      穿透策略、平台与战报中心
                    </Dialog.Title>
                    <p className="text-[12px] text-[var(--cv-ink-muted)] mt-0.5 mb-0">
                      主人一次定好平台、范围、首次 Top N 与定时时间，任意 Agent 读配置自动执行并回报穿透等级
                    </p>
                  </div>
                  <Dialog.Close asChild>
                    <Button size="icon" variant="ghost" aria-label="关闭">
                      <X className="w-4 h-4" />
                    </Button>
                  </Dialog.Close>
                </header>

                <Tabs.Root
                  value={tab}
                  onValueChange={(v) => setTab(v as 'strategy' | 'reports' | 'agent')}
                  className="flex flex-col flex-1 min-h-0"
                >
                  <Tabs.List className="px-5 pt-3 pb-2 border-b border-[var(--cv-border)] flex items-center gap-2 shrink-0 bg-[var(--cv-inset)]">
                    <Tabs.Trigger
                      value="strategy"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[var(--cv-ink-2)] data-[state=active]:bg-[var(--cv-surface)] data-[state=active]:text-[var(--cv-ink)] data-[state=active]:font-semibold data-[state=active]:shadow-xs border border-transparent data-[state=active]:border-[var(--cv-border)] cursor-pointer transition-all"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>穿透策略设置</span>
                    </Tabs.Trigger>
                    <Tabs.Trigger
                      value="reports"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[var(--cv-ink-2)] data-[state=active]:bg-[var(--cv-surface)] data-[state=active]:text-[var(--cv-ink)] data-[state=active]:font-semibold data-[state=active]:shadow-xs border border-transparent data-[state=active]:border-[var(--cv-border)] cursor-pointer transition-all"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      <span>穿透战报与等级</span>
                      {runs.length > 0 && (
                        <span className="font-mono-num text-[10.5px] px-1.5 py-0 rounded-full bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]">
                          {runs.length}
                        </span>
                      )}
                    </Tabs.Trigger>
                    <Tabs.Trigger
                      value="agent"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[12.5px] font-medium text-[var(--cv-ink-2)] data-[state=active]:bg-[var(--cv-surface)] data-[state=active]:text-[var(--cv-ink)] data-[state=active]:font-semibold data-[state=active]:shadow-xs border border-transparent data-[state=active]:border-[var(--cv-border)] cursor-pointer transition-all"
                    >
                      <Terminal className="w-3.5 h-3.5" />
                      <span>Agent 一键对接</span>
                    </Tabs.Trigger>
                  </Tabs.List>

                  {/* TAB 1: Strategy & Preferences */}
                  <Tabs.Content value="strategy" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-5 outline-none">
                    {draft && (
                      <>
                        {/* 1. Target Platforms (Dynamic Adapter Registry) */}
                        <section className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                              1. 已安装的视频平台接口（支持自由扩展）
                            </h3>
                            {adapterSpecPath && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await copyToClipboard(adapterSpecPath);
                                  toast.success('已复制 ADAPTER_SPEC.md 路径，发给你的 Agent 即可新增任意平台');
                                }}
                                className="inline-flex items-center gap-1 text-[11px] text-[var(--cv-accent)] hover:underline cursor-pointer"
                              >
                                <Plug className="w-3 h-3" />
                                <span>复制自定义接口规范路径</span>
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {adapters.map((ad) => {
                              const checked = draft.platforms.includes(ad.id);
                              const isChecking = busyAdapter === `${ad.id}:check`;
                              const isLogging = busyAdapter === `${ad.id}:login`;
                              return (
                                <div
                                  key={ad.id}
                                  onClick={() => togglePlatform(ad.id)}
                                  role="button"
                                  tabIndex={0}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      togglePlatform(ad.id);
                                    }
                                  }}
                                  className={cn(
                                    'p-3.5 rounded-[12px] border text-left transition-all cursor-pointer space-y-2',
                                    checked
                                      ? 'border-[var(--cv-accent)] bg-[var(--cv-accent-soft)]/45'
                                      : 'border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-border-strong)]'
                                  )}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-[13.5px] text-[var(--cv-ink)]">{ad.name}</span>
                                    <span
                                      className={cn(
                                        'px-2 py-0.5 rounded-full text-[10.5px] font-semibold',
                                        checked
                                          ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)]'
                                          : 'bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-ink-muted)]'
                                      )}
                                    >
                                      {checked ? '已启用' : '未启用'}
                                    </span>
                                  </div>
                                  <p className="text-[11.5px] text-[var(--cv-ink-muted)] m-0 line-clamp-2">
                                    {ad.description || '已接入 ClipVault 标准平台协议'}
                                  </p>
                                  {Array.isArray(ad.specialty_tags) && ad.specialty_tags.length > 0 && (
                                    <div className="flex flex-wrap gap-1">
                                      {ad.specialty_tags.map((tag) => (
                                        <span
                                          key={tag}
                                          className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-ink-2)]"
                                        >
                                          {tag}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--cv-border)]/70">
                                    <span
                                      className={cn(
                                        'text-[11px] font-medium truncate',
                                        ad.connected ? 'text-[var(--cv-done)]' : 'text-[var(--cv-ink-2)]'
                                      )}
                                    >
                                      {ad.connected ? `● ${ad.account_label || '已登录'}` : '○ 尚未登录'}
                                    </span>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {ad.id === 'channels' && (
                                        <label
                                          onClick={(e) => e.stopPropagation()}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500 hover:text-white cursor-pointer transition-colors"
                                          title="直接上传微信视频号本地 MP4 零风控入库"
                                        >
                                          <Upload className="w-3 h-3" />
                                          <span>传MP4</span>
                                          <input
                                            type="file"
                                            accept=".mp4,.mov,.mkv,.webm,video/*"
                                            className="hidden"
                                            onChange={async (ev) => {
                                              const f = ev.target.files?.[0];
                                              ev.target.value = '';
                                              if (!f) return;
                                              toast.info(`正在零风控导入视频号文件 ${f.name}...`);
                                              try {
                                                await api.uploadChannelsVideo(f, {
                                                  platform: 'channels',
                                                  workspace_scope: 'vault',
                                                  mode: 'next',
                                                });
                                                toast.success('已零风控导入微信视频号 MP4 到知识库！');
                                                await loadAdapters();
                                              } catch (err) {
                                                toast.error(err instanceof Error ? err.message : '导入失败');
                                              }
                                            }}
                                          />
                                        </label>
                                      )}
                                      <button
                                        type="button"
                                        disabled={Boolean(busyAdapter)}
                                        onClick={(e) => handleAdapterAuth(e, ad, 'login')}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] cursor-pointer disabled:opacity-50"
                                      >
                                        <KeyRound className="w-3 h-3" />
                                        <span>{isLogging ? '等待登录...' : ad.id === 'channels' ? '助手扫码' : '扫码登录'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={Boolean(busyAdapter)}
                                        onClick={(e) => handleAdapterAuth(e, ad, 'check')}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-ink)] cursor-pointer disabled:opacity-50"
                                      >
                                        <RefreshCw className={cn('w-3 h-3', isChecking && 'animate-spin')} />
                                        <span>检测</span>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}

                            {/* Custom Platform Extensibility Card */}
                            <div className="p-3.5 rounded-[12px] border border-dashed border-[var(--cv-border-strong)] bg-[var(--cv-inset)]/60 flex flex-col justify-between gap-2">
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 font-semibold text-[13px] text-[var(--cv-ink)]">
                                  <Plug className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                                  <span>继续扩展更多平台（YouTube / 知乎 / 西瓜…）</span>
                                </div>
                                <p className="text-[11.5px] text-[var(--cv-ink-muted)] m-0 leading-relaxed">
                                  无需改核心代码：把 <code className="font-mono text-[10.5px]">ADAPTER_SPEC.md</code> 发给你自己的 Agent，让它按 3 条标准命令生成插件放入 <code className="font-mono text-[10.5px]">src/adapters/</code> 即可自动出现在这里。
                                </p>
                              </div>
                            </div>
                          </div>
                        </section>

                        {/* 2. Scope + Initial Top N */}
                        <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3">
                            <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                              2. 抓取范围（收藏 / 喜爱）
                            </h3>
                            <div className="grid grid-cols-3 gap-1.5">
                              {[
                                { id: 'favorite', label: '仅收藏' },
                                { id: 'like', label: '仅喜爱' },
                                { id: 'both', label: '都要(自动去重)' },
                              ].map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setScopeMode(opt.id as 'favorite' | 'like' | 'both')}
                                  className={cn(
                                    'py-2 px-2 rounded-[8px] text-[12px] font-medium border transition-colors cursor-pointer',
                                    currentScopeMode === opt.id
                                      ? 'bg-[var(--cv-ink)] border-[var(--cv-ink)] text-[var(--cv-surface)] font-semibold'
                                      : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                                  )}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                            <p className="text-[11.5px] text-[var(--cv-ink-muted)] m-0">
                              选「都要」时，同一视频既赞又藏会自动合并为 1 张卡片并标记为「赞+藏」。
                            </p>
                          </div>

                          <div className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3">
                            <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                              3. 冷启动与日常增量规则
                            </h3>
                            <div className="flex items-center justify-between gap-2 text-[13px]">
                              <span>首次穿透历史最有价值前</span>
                              <div className="inline-flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={100}
                                  value={draft.initial_top_n}
                                  onChange={(e) =>
                                    setDraft({ ...draft, initial_top_n: Math.max(1, Math.min(100, Number(e.target.value) || 15)) })
                                  }
                                  className="w-16 h-8 px-2 rounded-md border border-[var(--cv-border)] bg-[var(--cv-surface)] text-center font-mono-num font-bold text-[var(--cv-ink)]"
                                />
                                <span>条</span>
                              </div>
                            </div>
                            <label className="flex items-center gap-2 text-[12.5px] text-[var(--cv-ink-2)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={draft.incremental_only_after_init}
                                onChange={(e) => setDraft({ ...draft, incremental_only_after_init: e.target.checked })}
                                className="w-4 h-4 cursor-pointer"
                              />
                              <span>首次完成后，以后全量穿透所有新增加的视频（新增多少穿透多少，不设上限）</span>
                            </label>
                          </div>
                        </section>

                        {/* 3. Schedule + Keyframe Penetration Engine Settings */}
                        <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3">
                            <div className="flex items-center justify-between">
                              <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0 inline-flex items-center gap-1.5">
                                <CalendarClock className="w-3.5 h-3.5" />
                                <span>4. 定时自动穿透</span>
                              </h3>
                              <label className="inline-flex items-center gap-1.5 text-[12px] font-semibold cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={draft.schedule.enabled}
                                  onChange={(e) =>
                                    setDraft({ ...draft, schedule: { ...draft.schedule, enabled: e.target.checked } })
                                  }
                                  className="w-4 h-4 cursor-pointer"
                                />
                                <span>{draft.schedule.enabled ? '已开启' : '已暂停'}</span>
                              </label>
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[13px]">
                              <span>每日执行时间（北京时间）</span>
                              <input
                                type="time"
                                value={draft.schedule.time}
                                onChange={(e) =>
                                  setDraft({ ...draft, schedule: { ...draft.schedule, time: e.target.value || '23:00' } })
                                }
                                className="h-8 px-2.5 rounded-md border border-[var(--cv-border)] bg-[var(--cv-surface)] font-mono-num font-semibold text-[var(--cv-ink)] cursor-pointer"
                              />
                            </div>
                            <label className="flex items-center gap-2 text-[12px] text-[var(--cv-ink-2)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={draft.schedule.catch_up_on_boot}
                                onChange={(e) =>
                                  setDraft({ ...draft, schedule: { ...draft.schedule, catch_up_on_boot: e.target.checked } })
                                }
                                className="w-4 h-4 cursor-pointer"
                              />
                              <span>若 23:00 已关机错过，下次开机自动补跑 1 次</span>
                            </label>
                          </div>

                          <div className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2.5">
                            <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                              5. 关键帧率、封面与原视频策略
                            </h3>
                            <div className="flex items-center justify-between gap-2 text-[12.5px]">
                              <span>单条视频关键帧率</span>
                              <select
                                value={draft.penetration.max_keyframes}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    penetration: { ...draft.penetration, max_keyframes: Number(e.target.value) },
                                  })
                                }
                                className="h-7.5 px-2 rounded-md border border-[var(--cv-border)] bg-[var(--cv-surface)] font-mono-num text-[12px] cursor-pointer"
                              >
                                <option value={0}>自适应（推荐 · 3~15 帧）</option>
                                <option value={4}>最多 4 帧（极省 Token）</option>
                                <option value={8}>最多 8 帧（均衡）</option>
                                <option value={12}>最多 12 帧（长教程）</option>
                                <option value={16}>最多 16 帧（高精长片）</option>
                              </select>
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[12.5px]">
                              <span>本地语音转写速度</span>
                              <select
                                value={draft.penetration.whisper_model || 'small'}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    penetration: {
                                      ...draft.penetration,
                                      whisper_model: e.target.value as AppConfig['penetration']['whisper_model'],
                                    },
                                  })
                                }
                                className="h-7.5 px-2 rounded-md border border-[var(--cv-border)] bg-[var(--cv-surface)] font-mono-num text-[12px] cursor-pointer"
                              >
                                <option value="base">base（极快 · 低配电脑）</option>
                                <option value="small">small（推荐 · 快准兼得）</option>
                                <option value="medium">medium（高精度 · 较慢）</option>
                              </select>
                            </div>
                            <label className="flex items-center gap-2 text-[12px] text-[var(--cv-ink-2)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={draft.penetration.prefer_keyframe_cover !== false}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    penetration: { ...draft.penetration, prefer_keyframe_cover: e.target.checked },
                                  })
                                }
                                className="w-4 h-4 cursor-pointer"
                              />
                              <span>优先用高清关键帧当卡片封面（本地永不失效）</span>
                            </label>
                            <label className="flex items-center gap-2 text-[12px] text-[var(--cv-ink-2)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={draft.penetration.contact_sheet}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    penetration: { ...draft.penetration, contact_sheet: e.target.checked },
                                  })
                                }
                                className="w-4 h-4 cursor-pointer"
                              />
                              <span>合成时间码宫格图（Contact Sheet）省 80% 视觉消耗</span>
                            </label>
                            <label className="flex items-center gap-2 text-[12px] text-[var(--cv-ink-2)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={draft.storage?.video_cache_enabled !== false}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    storage: {
                                      video_cache_enabled: e.target.checked,
                                      video_codec_preset: e.target.checked
                                        ? (draft.storage?.video_codec_preset && draft.storage.video_codec_preset !== 'off'
                                            ? draft.storage.video_codec_preset
                                            : 'h264_balanced')
                                        : 'off',
                                      max_limit_gb: draft.storage?.max_limit_gb ?? 10,
                                      warn_thresholds_gb: draft.storage?.warn_thresholds_gb ?? [1, 3, 5, 8],
                                      auto_prune: draft.storage?.auto_prune !== false,
                                    },
                                  })
                                }
                                className="w-4 h-4 cursor-pointer"
                              />
                              <span>新视频自动视觉无损精压缓存（本地秒播 · 空间守护上限 {draft.storage?.max_limit_gb || 10}G，详设在「视频与存储守护」）</span>
                            </label>
                          </div>
                        </section>
                      </>
                    )}
                  </Tabs.Content>

                  {/* TAB 2: Penetration Reports & Level Distribution */}
                  <Tabs.Content value="reports" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-5 outline-none">
                    {/* Level Distribution Summary */}
                    <section className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-[12.5px] font-bold m-0">全库穿透等级分布（客观标尺）</h3>
                        <span className="text-[12px] text-[var(--cv-ink-muted)] tabular-nums">
                          共穿透 {totalPenetrated} 条
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-2.5">
                        {[
                          { code: 'L4', label: 'L4 全息（帧+音文）', count: levels.L4, color: 'var(--cv-done)' },
                          { code: 'L3', label: 'L3 音文（完整逐字）', count: levels.L3, color: 'var(--cv-accent)' },
                          { code: 'L2', label: 'L2 视觉（纯画面帧）', count: levels.L2, color: 'var(--cv-todo)' },
                          { code: 'L1', label: 'L1 轻量（元数据）', count: levels.L1, color: 'var(--cv-ink-muted)' },
                        ].map((b) => (
                          <div
                            key={b.code}
                            className="p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)]"
                          >
                            <div className="font-editorial text-[22px] font-bold tabular-nums" style={{ color: b.color }}>
                              {b.count}
                            </div>
                            <div className="text-[11px] text-[var(--cv-ink-muted)] mt-0.5">{b.label}</div>
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* Recent Batch Runs */}
                    <section className="space-y-2.5">
                      <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                        历次穿透批次战报（豆包 / Agent 实测验收单）
                      </h3>
                      {!runs.length ? (
                        <div className="p-6 rounded-[12px] border border-dashed border-[var(--cv-border)] text-center text-[12.5px] text-[var(--cv-ink-muted)]">
                          暂无穿透批次战报。当 Agent 完成首次 Top 15 或每日 23:00 增量穿透后，战果与 L1–L4 等级分布将自动呈现在这里。
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {runs.map((r) => {
                            const dt = new Date(r.finished_at).toLocaleString('zh-CN', {
                              timeZone: 'Asia/Shanghai',
                              hour12: false,
                            });
                            const modeLabel =
                              r.mode === 'initial_top15'
                                ? '首次优选 Top N'
                                : r.mode === 'incremental'
                                  ? '定时增量穿透'
                                  : '手动穿透';
                            return (
                              <div
                                key={r.id}
                                className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-2"
                              >
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <div className="flex items-center gap-2">
                                    <CheckCircle2 className="w-4 h-4 text-[var(--cv-done)]" />
                                    <strong className="text-[13.5px]">{modeLabel}</strong>
                                    <span className="text-[11.5px] text-[var(--cv-ink-muted)]">
                                      {r.platforms.map((p) => PLATFORM_META[p]?.short || p).join(' / ')}
                                    </span>
                                    {r.is_demo && (
                                      <span className="px-1.5 py-0.5 rounded bg-[var(--cv-todo-soft)] text-[var(--cv-todo)] text-[10.5px] font-semibold">
                                        示例战报
                                      </span>
                                    )}
                                  </div>
                                  <span className="font-mono-num text-[11.5px] text-[var(--cv-ink-muted)]">
                                    {dt} · 耗时 {r.duration_sec}s
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 flex-wrap text-[12px] tabular-nums">
                                  <span className="px-2 py-0.5 rounded-md bg-[var(--cv-done-soft)] text-[var(--cv-done)] font-semibold">
                                    成功 {r.success_count} / {r.target_count}
                                  </span>
                                  {r.failed_count > 0 && (
                                    <span className="px-2 py-0.5 rounded-md bg-[var(--cv-danger-soft)] text-[var(--cv-danger)] font-semibold">
                                      失败 {r.failed_count}
                                    </span>
                                  )}
                                  <span className="px-2 py-0.5 rounded-md bg-[var(--cv-inset)] text-[var(--cv-ink-2)]">
                                    扫描 {r.scanned_count} · 跳过 {r.skipped_count}
                                  </span>
                                  <span className="font-mono-num text-[11.5px] text-[var(--cv-ink-2)] ml-auto">
                                    L4:{r.l4_count} · L3:{r.l3_count} · L2:{r.l2_count} · L1:{r.l1_count}
                                  </span>
                                </div>

                                {r.summary && (
                                  <p className="text-[12px] text-[var(--cv-ink-2)] m-0">{r.summary}</p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  </Tabs.Content>

                  {/* TAB 3: Agent Zero-Touch Integration */}
                  <Tabs.Content value="agent" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-4 outline-none">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2">
                        <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                          <Terminal className="w-4 h-4 text-[var(--cv-accent)]" />
                          <span>主人配置文件（Agent 唯一配置源）</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
                          <code className="font-mono text-[11px] truncate">{integration?.config_path || '-'}</code>
                          <Button
                            size="sm"
                            variant="subtle"
                            onClick={async () => {
                              if (integration?.config_path) {
                                await copyToClipboard(integration.config_path);
                                toast.success('已复制配置文件路径');
                              }
                            }}
                          >
                            <Copy className="w-3 h-3" />
                          </Button>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2">
                        <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                          <FolderInput className="w-4 h-4 text-[var(--cv-done)]" />
                          <span>自动监听目录 inbox / 直写 CLI</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
                          <code className="font-mono text-[11px] truncate">{integration?.inbox_dir || '-'}</code>
                          <Button
                            size="sm"
                            variant="subtle"
                            onClick={async () => {
                              if (integration?.inbox_dir) {
                                await copyToClipboard(integration.inbox_dir);
                                toast.success('已复制 inbox 目录路径');
                              }
                            }}
                          >
                            <Copy className="w-3 h-3" />
                          </Button>
                        </div>
                      </div>
                    </div>

                    {integration?.agent_prompt && (
                      <section className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h3 className="text-[12.5px] font-bold m-0">随当前策略动态生成的 Agent 指令</h3>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={async () => {
                              await copyToClipboard(integration.agent_prompt);
                              toast.success('已复制 Agent 调度指令');
                            }}
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>一键复制</span>
                          </Button>
                        </div>
                        <pre className="m-0 p-3.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)] font-mono text-[12px] whitespace-pre-wrap leading-relaxed">
                          {integration.agent_prompt}
                        </pre>
                      </section>
                    )}
                  </Tabs.Content>
                </Tabs.Root>

                <footer className="px-5 py-3 border-t border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-2 shrink-0">
                  <span className="text-[11.5px] text-[var(--cv-ink-muted)]">
                    修改策略后立即落盘到 clipvault.config.json，所有 Agent 通用
                  </span>
                  <div className="flex items-center gap-2">
                    <Dialog.Close asChild>
                      <Button variant="subtle">关闭</Button>
                    </Dialog.Close>
                    {tab === 'strategy' && (
                      <Button variant="primary" disabled={saving || !draft} onClick={handleSave}>
                        <Save className="w-3.5 h-3.5" />
                        <span>{saving ? '保存中...' : '保存策略'}</span>
                      </Button>
                    )}
                  </div>
                </footer>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
