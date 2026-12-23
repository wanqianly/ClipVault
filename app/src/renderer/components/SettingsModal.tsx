import * as React from 'react';
import { Dialog, Tabs } from 'radix-ui';
import { AnimatePresence } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowUpCircle,
  Bell,
  BellOff,
  BookOpen,
  CalendarClock,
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
  KeyRound,
  Loader2,
  MessageSquareHeart,
  Palette,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Save,
  Scissors,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  type AdapterInfo,
  type AppConfig,
  type ClipProPrefs,
  type FeedbackStatus,
  type IntegrationInfo,
  type ReaderProfile,
  type StorageStatus,
  type StyleMemory,
  type UpdateCheckResult,
} from '@/lib/api';
import {
  cn,
  copyToClipboard,
  formatPlatformScopesBrief,
  getPlatformScopeMode,
  PLATFORM_META,
  PLATFORM_SCOPE_LABELS,
  type ThemeId,
  type VisualEffectsMode,
} from '@/lib/utils';
import { Button } from './ui/button';
import { MotionDialogBackdrop, MotionDialogShell } from './ui/MotionDialogParts';
import { VaultBackupAndRepairPanel } from './VaultBackupAndRepairPanel';
import { AgentHelpPromptsCard } from './AgentHelpPromptsCard';
import { EnvSetupWizardCard } from './EnvSetupWizardCard';
import { AdapterUrlProbeCard } from './AdapterUrlProbeCard';
import { ConfirmDialog } from './ConfirmDialog';
import type { CinemaParticleTrigger, ParticleRect } from './CinemaParticleField';
import { useParticleSurface } from '@/lib/useParticleSurface';
import {
  applyFxPreset,
  detectFxPreset,
  updateSceneFx,
  updateSmoothStyle,
  useFxPreferencesValue,
  type SceneFxChoice,
  type SceneFxKey,
} from '@/lib/fxPreferences';
import { CLIPVAULT_BUILD_META, formatVersionIterationLabel } from '@/lib/buildMeta';

interface DesktopBridge {
  isDesktop?: boolean;
  getAppInfo?: () => Promise<{ version: string; dataDir: string; isPackaged: boolean }>;
  openDataDir?: () => Promise<void>;
  openExternal?: (url: string) => Promise<void>;
  getAutoLaunch?: () => Promise<boolean>;
  setAutoLaunch?: (enabled: boolean) => Promise<boolean>;
  openPlatformLogin?: (
    platformId: string,
    loginUrl: string,
    displayName: string
  ) => Promise<{ ok: boolean; connected: boolean; account_label?: string; reason?: string }>;
}

export type SettingsTabId = 'appearance' | 'platforms' | 'storage' | 'guide' | 'memory' | 'about';

interface SettingsModalProps {
  open: boolean;
  defaultTab?: SettingsTabId;
  onOpenChange: (open: boolean) => void;
  theme: ThemeId;
  onThemeChange: (t: ThemeId) => void;
  fxMode: VisualEffectsMode;
  onFxModeChange: (m: VisualEffectsMode) => void;
  onParticleTrigger?: (opts: CinemaParticleTrigger) => void;
  onPreviewParticles?: (rect?: ParticleRect | null, shellEl?: HTMLElement | null, styleOverride?: 'classic' | 'experimental') => void;
  config: AppConfig | null;
  storage: StorageStatus | null;
  onSaveConfig: (next: AppConfig) => Promise<void>;
  onRefreshStorage: () => Promise<void>;
  integration: IntegrationInfo | null;
  updateInfo?: UpdateCheckResult | null;
  onCheckUpdate?: (force?: boolean) => Promise<UpdateCheckResult | null>;
  onToggleUpdateAutoPush?: (enabled: boolean) => Promise<void>;
  onPreviewUpdatePush?: () => void;
  onOpenPenetrationReports?: () => void;
  feedbackStatus?: FeedbackStatus | null;
  onOpenStarDialog?: () => void;
  onStartTour?: (mode: 'brief' | 'detailed') => void;
  onLaunchDemoVideo?: () => void;
  onOpenAiEditing?: () => void;
  onReaderProfileSaved?: (profile: ReaderProfile) => void;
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
    badge: '极速 · 零闪屏',
    subtitle: '关闭模糊、背景光波与弹簧过冲，切换稳态零闪屏，低配或资源紧张时丝毫不卡。',
    icon: 'zap',
  },
  {
    id: 'smooth',
    name: '流畅效果',
    badge: '苹果缩放 · 推荐',
    subtitle: '点开从点击处一点点放大展开，关闭缩回原位并轻弹回位，叠加毛玻璃与 120Hz 堆叠滑轨。',
    icon: 'wind',
  },
  {
    id: 'particle',
    name: '粒子特效',
    badge: '满配 · 粒子+Q弹',
    subtitle: '完整保留全部 Q 弹手感，叠加零马赛克点击涌入、实时追随回流重组、流入回收站与熔金消散。',
    icon: 'sparkles',
  },
];

const FX_SCENES: Array<{
  key: SceneFxKey;
  label: string;
  desc: string;
  choices: Array<{ id: SceneFxChoice; label: string }>;
}> = [
  {
    key: 'drawer',
    label: '双栏放映室',
    desc: '打开/关闭视频详情',
    choices: [
      { id: 'off', label: '关闭' },
      { id: 'smooth', label: '流畅' },
      { id: 'classic', label: '经典整页' },
      { id: 'experimental', label: '点击聚散' },
    ],
  },
  {
    key: 'studios',
    label: '全屏专区',
    desc: '重点博主 / 复利 / 沉淀池',
    choices: [
      { id: 'off', label: '关闭' },
      { id: 'smooth', label: '流畅' },
      { id: 'classic', label: '经典整页' },
      { id: 'experimental', label: '点击聚散' },
    ],
  },
  {
    key: 'modals',
    label: '普通弹窗',
    desc: '设置 / 平台 / 速览 / 补录 / 命令',
    choices: [
      { id: 'off', label: '关闭' },
      { id: 'smooth', label: '流畅' },
      { id: 'classic', label: '经典整页' },
      { id: 'experimental', label: '点击聚散' },
    ],
  },
  {
    key: 'actions',
    label: '删除与流向',
    desc: '彻底删除 / 回收 / 复利 / 沉淀',
    choices: [
      { id: 'off', label: '关闭' },
      { id: 'smooth', label: '轻弹' },
      { id: 'classic', label: '经典熔金' },
      { id: 'experimental', label: '全流向粒子' },
    ],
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
  onParticleTrigger,
  onPreviewParticles,
  config,
  storage,
  onSaveConfig,
  onRefreshStorage,
  integration,
  updateInfo,
  onCheckUpdate,
  onToggleUpdateAutoPush,
  onPreviewUpdatePush,
  onOpenPenetrationReports,
  feedbackStatus,
  onOpenStarDialog,
  onStartTour,
  onLaunchDemoVideo,
  onOpenAiEditing,
  onReaderProfileSaved,
}: SettingsModalProps) {
  const [tab, setTab] = React.useState<SettingsTabId>(defaultTab);
  const [styleMem, setStyleMem] = React.useState<StyleMemory>({ rules: [], examples: [] });
  const [profileDraft, setProfileDraft] = React.useState<ReaderProfile>({
    identity: '',
    current_focus: '',
    knowledge_level: 'intermediate',
    reading_depth: 'balanced',
    preferred_lenses: ['底层原理', '实操落地', '反例避坑'],
    anti_preferences: '',
    custom_prompt_note: '',
  });
  const [lensesInput, setLensesInput] = React.useState('底层原理，实操落地，反例避坑');
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [ruleInput, setRuleInput] = React.useState('');
  const [autoLaunch, setAutoLaunch] = React.useState(false);
  const [appVersion, setAppVersion] = React.useState<string>(CLIPVAULT_BUILD_META.version);
  const [dataDir, setDataDir] = React.useState('');
  const [savingStorage, setSavingStorage] = React.useState(false);
  const [pruning, setPruning] = React.useState(false);
  const [confirmClearAllCacheOpen, setConfirmClearAllCacheOpen] = React.useState(false);
  const [checkingUpdate, setCheckingUpdate] = React.useState(false);
  const [customLimitInput, setCustomLimitInput] = React.useState('10');
  const [adapters, setAdapters] = React.useState<AdapterInfo[]>([]);
  const [adapterSpecPath, setAdapterSpecPath] = React.useState('');
  const [busyAdapter, setBusyAdapter] = React.useState<string | null>(null);
  const [platformDraft, setPlatformDraft] = React.useState<AppConfig | null>(config);
  const [savingPlatforms, setSavingPlatforms] = React.useState(false);
  const [clipproPrefs, setClipproPrefs] = React.useState<ClipProPrefs | null>(null);
  const [savingClipProPrefs, setSavingClipProPrefs] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    api.getClipProPrefs().then((r) => setClipproPrefs(r.prefs)).catch(() => {});
  }, [open]);

  const handlePatchClipProPrefs = React.useCallback(async (patch: Partial<ClipProPrefs>, msg: string) => {
    setSavingClipProPrefs(true);
    try {
      const res = await api.saveClipProPrefs(patch);
      setClipproPrefs(res.prefs);
      toast.success(msg);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存偏好失败');
    } finally {
      setSavingClipProPrefs(false);
    }
  }, []);
  const {
    shellRef: modalShellRef,
    requestCloseWithParticles,
    surfaceVariants,
    overlayTransition,
  } = useParticleSurface<HTMLDivElement>({
    open,
    originKey: 'settings',
    targetKey: 'settings',
    fxMode,
    onParticleTrigger,
    radius: 18,
    layout: 'modal',
  });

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
      if (data.reader_profile) {
        setProfileDraft({
          identity: data.reader_profile.identity || '',
          current_focus: data.reader_profile.current_focus || '',
          knowledge_level: data.reader_profile.knowledge_level || 'intermediate',
          reading_depth: data.reader_profile.reading_depth || 'balanced',
          preferred_lenses: Array.isArray(data.reader_profile.preferred_lenses) ? data.reader_profile.preferred_lenses : [],
          anti_preferences: data.reader_profile.anti_preferences || '',
          custom_prompt_note: data.reader_profile.custom_prompt_note || '',
        });
        setLensesInput((data.reader_profile.preferred_lenses || []).join('，'));
      }
    } catch {}
  }, []);

  const handleSaveProfile = async (override?: Partial<ReaderProfile>) => {
    setSavingProfile(true);
    try {
      const nextLenses = override?.preferred_lenses
        ? override.preferred_lenses
        : lensesInput
            .split(/[,，、;\n]+/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 8);
      const payload: Partial<ReaderProfile> = {
        ...profileDraft,
        ...override,
        preferred_lenses: nextLenses,
      };
      const res = await api.saveReaderProfile(payload);
      setStyleMem(res);
      if (res.reader_profile) {
        setProfileDraft(res.reader_profile);
        setLensesInput((res.reader_profile.preferred_lenses || []).join('，'));
        onReaderProfileSaved?.(res.reader_profile);
      }
      toast.success('已保存 Agent 个性化画像，后续精读与复制指令将自动对齐');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存画像失败');
    } finally {
      setSavingProfile(false);
    }
  };

  const loadAdapters = React.useCallback(async () => {
    try {
      const res = await api.getAdapters();
      setAdapters(res.adapters || []);
      setAdapterSpecPath(res.adapter_spec_path || '');
    } catch {}
  }, []);

  React.useEffect(() => {
    if (!open) return;
    setTab(defaultTab);
    void loadStyleMemory();
    void loadAdapters();
    void onRefreshStorage();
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
  }, [open, defaultTab, loadStyleMemory, loadAdapters, onRefreshStorage, desktop]);

  // Keep draft inputs in sync when config updates WITHOUT jumping the user back to defaultTab!
  React.useEffect(() => {
    if (!open || !config) return;
    setPlatformDraft(config);
    if (config.storage?.max_limit_gb) {
      setCustomLimitInput(String(config.storage.max_limit_gb));
    }
  }, [open, config]);

  const toggleDraftPlatform = (id: string) => {
    if (!platformDraft) return;
    const has = platformDraft.platforms.includes(id);
    const next = has
      ? platformDraft.platforms.filter((p) => p !== id)
      : [...platformDraft.platforms, id];
    setPlatformDraft({ ...platformDraft, platforms: next });
  };

  const setDraftScopeMode = (mode: 'off' | 'favorite' | 'like' | 'both') => {
    if (!platformDraft) return;
    const targetIds = platformDraft.platforms.length > 0 ? platformDraft.platforms : adapters.map((a) => a.id);
    const nextMap: Record<string, Array<'favorite' | 'like'>> = { ...(platformDraft.platform_scopes || {}) };
    if (mode === 'off') {
      for (const pid of targetIds) nextMap[pid] = [];
      setPlatformDraft({
        ...platformDraft,
        platform_scopes: nextMap,
        scope_confirmed: true,
      });
      return;
    }
    const scopes: Array<'favorite' | 'like'> = mode === 'both' ? ['favorite', 'like'] : [mode];
    for (const pid of targetIds) {
      nextMap[pid] = pid === 'channels' ? ['favorite'] : [...scopes];
    }
    const union = ['favorite', 'like'].filter((s) =>
      targetIds.some((pid) => (nextMap[pid] || []).includes(s as 'favorite' | 'like'))
    ) as Array<'favorite' | 'like'>;
    setPlatformDraft({
      ...platformDraft,
      scopes: union.length ? union : ['favorite'],
      platform_scopes: nextMap,
      scope_confirmed: true,
    });
  };

  const setPlatformDraftScope = (platformId: string, mode: 'off' | 'favorite' | 'like' | 'both') => {
    if (!platformDraft) return;
    const pid = String(platformId || '').trim().toLowerCase();
    const scopes: Array<'favorite' | 'like'> =
      mode === 'off'
        ? []
        : pid === 'channels'
          ? ['favorite']
          : mode === 'both'
            ? ['favorite', 'like']
            : [mode];
    const nextMap: Record<string, Array<'favorite' | 'like'>> = {
      ...(platformDraft.platform_scopes || {}),
      [pid]: scopes,
    };
    const union = ['favorite', 'like'].filter((s) =>
      platformDraft.platforms.some((p) => {
        const hasKey = Object.prototype.hasOwnProperty.call(nextMap, p) && Array.isArray(nextMap[p]);
        const eff = hasKey ? nextMap[p] : platformDraft.scopes;
        return p === 'channels' ? eff.length > 0 && s === 'favorite' : eff.includes(s as 'favorite' | 'like');
      })
    ) as Array<'favorite' | 'like'>;
    setPlatformDraft({
      ...platformDraft,
      scopes: union.length ? union : (platformDraft.scopes?.length ? platformDraft.scopes : ['favorite']),
      platform_scopes: nextMap,
      scope_confirmed: true,
    });
  };

  const platformDraftDirty = React.useMemo(() => {
    if (!platformDraft || !config) return false;
    return JSON.stringify({
      p: platformDraft.platforms,
      s: platformDraft.scopes,
      ps: platformDraft.platform_scopes || {},
      sc: platformDraft.schedule,
      top: platformDraft.initial_top_n,
    }) !== JSON.stringify({
      p: config.platforms,
      s: config.scopes,
      ps: config.platform_scopes || {},
      sc: config.schedule,
      top: config.initial_top_n,
    });
  }, [platformDraft, config]);

  const handleSavePlatformDraft = async () => {
    if (!platformDraft) return;
    setSavingPlatforms(true);
    try {
      await onSaveConfig({ ...platformDraft, scope_confirmed: true });
      toast.success('平台、收藏/喜爱范围与定时穿透策略已保存，Agent 下次自动生效');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingPlatforms(false);
    }
  };

  const handleSettingsAdapterAuth = async (e: React.MouseEvent, ad: AdapterInfo, action: 'login' | 'check') => {
    e.stopPropagation();
    setBusyAdapter(`${ad.id}:${action}`);
    try {
      if (action === 'login') {
        if (desktop?.isDesktop && desktop.openPlatformLogin) {
          toast.info(`已打开内置${ad.name}登录窗，请完成登录（成功后自动保存并关闭）`);
          const res = await desktop.openPlatformLogin(ad.id, ad.login_url, ad.name);
          if (res.connected) {
            toast.success(`${ad.name}登录成功！已保存持久登录态`);
          } else {
            toast.warning(res.reason || '登录未完成或窗口已提前关闭');
          }
        } else {
          toast.info(`正在唤起${ad.name}登录窗口，请扫码登录...`);
          const res = await api.loginAdapter(ad.id);
          if (res.connected) toast.success(`${ad.name}登录成功！`);
          else toast.warning(res.reason || '登录未完成，请重试');
        }
      } else {
        const res = await api.checkAdapterAuth(ad.id);
        if (res.connected) toast.success(`${ad.name}登录态正常`);
        else toast.warning(res.reason || `${ad.name}尚未登录或登录态已过期`);
      }
      await loadAdapters();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '平台操作失败');
    } finally {
      setBusyAdapter(null);
    }
  };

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

  const executePruneVideos = async (clearAll: boolean) => {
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
      setConfirmClearAllCacheOpen(false);
    }
  };

  const handlePruneVideos = async (clearAll: boolean) => {
    if (clearAll) {
      setConfirmClearAllCacheOpen(true);
      return;
    }
    await executePruneVideos(false);
  };

  const handleToggleAutoLaunch = async (checked: boolean) => {
    if (!desktop?.setAutoLaunch) return;
    try {
      const next = Boolean(await desktop.setAutoLaunch(checked));
      setAutoLaunch(next);
      if (next === checked) {
        toast.success(next ? '已开启开机静默托盘自启' : '已关闭开机自启');
      } else {
        toast.warning('Windows 拒绝写入开机自启项（可能被系统安全策略拦截），当前仍为关闭状态');
      }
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

  const fxPrefs = useFxPreferencesValue();
  const fxPreset = detectFxPreset(fxPrefs);
  const previewParticleStyle: 'classic' | 'experimental' =
    fxPrefs.scenes.drawer === 'experimental' || fxPrefs.scenes.modals === 'experimental'
      ? 'experimental'
      : 'classic';
  const isBasicFx = fxMode === 'basic';

  return (
    <Dialog.Root open={open} onOpenChange={(next) => (next ? onOpenChange(true) : requestCloseWithParticles(() => onOpenChange(false)))}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <MotionDialogBackdrop
              transition={overlayTransition}
              className={cn(
                'fixed inset-0 z-50',
                isBasicFx ? 'bg-black/48' : 'bg-black/40 backdrop-blur-[5px]'
              )}
            />
            <Dialog.Content asChild aria-describedby={undefined} onCloseAutoFocus={(e) => e.preventDefault()}>
              <MotionDialogShell
                ref={modalShellRef}
                variants={surfaceVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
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
                  onValueChange={(v) => setTab(v as SettingsTabId)}
                  className="flex flex-col flex-1 min-h-0"
                >
                  <Tabs.List className="px-5 pt-3 pb-2 border-b border-[var(--cv-border)] flex items-center gap-1.5 shrink-0 bg-[var(--cv-inset)] flex-wrap">
                    {[
                      { id: 'appearance', label: '界面风格', icon: <Palette className="w-3.5 h-3.5" /> },
                      { id: 'platforms', label: '平台与抓取', icon: <Plug className="w-3.5 h-3.5" /> },
                      { id: 'storage', label: '视频与存储', icon: <HardDrive className="w-3.5 h-3.5" /> },
                      { id: 'guide', label: '操作指南', icon: <BookOpen className="w-3.5 h-3.5" /> },
                      { id: 'memory', label: 'Agent 个性化', icon: <Sparkles className="w-3.5 h-3.5" /> },
                      { id: 'about', label: '版本与更新', icon: <Info className="w-3.5 h-3.5" /> },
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
                                el,
                                previewParticleStyle
                              );
                            }}
                            title={
                              previewParticleStyle === 'classic'
                                ? '预览 v3.3.0 经典整页斜向流沙聚散特效'
                                : '预览实验版点击位置涌入与旋涡回流粒子特效'
                            }
                          >
                            <Sparkles className="w-3.5 h-3.5 text-pink-500" />
                            <span>
                              {previewParticleStyle === 'classic' ? '预览经典整页' : '预览点击聚散'}
                            </span>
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
                      <div
                        data-fx-customizer="true"
                        className={cn(
                          'mt-3 p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3.5 transition-opacity',
                          isBasicFx && 'opacity-60'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="text-[12px] font-semibold text-[var(--cv-ink)]">
                            动效引擎预设与分场景自定义
                          </div>
                          {fxPreset === 'custom' && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                              已自定义
                            </span>
                          )}
                        </div>

                        {isBasicFx && (
                          <p className="text-[11.5px] text-[var(--cv-ink-muted)] m-0">
                            当前为极速普通档，切至「流畅效果」或「粒子特效」即可启用以下自定义。
                          </p>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            data-fx-preset-btn="classic"
                            onClick={() => {
                              applyFxPreset('classic');
                              if (isBasicFx) onFxModeChange('particle');
                            }}
                            className={cn(
                              'p-3 rounded-[10px] border text-left transition-colors cursor-pointer space-y-1',
                              fxPreset === 'classic'
                                ? 'border-[var(--cv-done)] bg-[var(--cv-done-soft)]/55'
                                : 'border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-border-strong)]'
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12.5px] font-semibold text-[var(--cv-ink)]">
                                经典整页 · 稳定
                              </span>
                              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--cv-done-soft)] text-[var(--cv-done)]">
                                稳定
                              </span>
                            </div>
                            <p className="text-[11px] text-[var(--cv-ink-muted)] m-0 leading-relaxed">
                              整页斜向流沙开合 + 仅彻底删除熔金，无点击点涌入与旋涡回流。
                            </p>
                          </button>

                          <button
                            type="button"
                            data-fx-preset-btn="experimental"
                            onClick={() => {
                              applyFxPreset('experimental');
                              if (isBasicFx) onFxModeChange('particle');
                            }}
                            className={cn(
                              'p-3 rounded-[10px] border text-left transition-colors cursor-pointer space-y-1',
                              fxPreset === 'experimental'
                                ? 'border-pink-500/70 bg-pink-500/10'
                                : 'border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-border-strong)]'
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12.5px] font-semibold text-[var(--cv-ink)]">
                                点击聚散 · 实验
                              </span>
                              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-pink-500/15 text-pink-600 dark:text-pink-300">
                                实验
                              </span>
                            </div>
                            <p className="text-[11px] text-[var(--cv-ink-muted)] m-0 leading-relaxed">
                              点击处径向涌入、追随卡片多向旋涡回流、苹果缩放与全流向粒子。
                            </p>
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-3 flex-wrap pt-1 border-t border-[var(--cv-border)]/70">
                          <div>
                            <div className="text-[12px] font-medium text-[var(--cv-ink)]">流畅缩放手感</div>
                            <div className="text-[11px] text-[var(--cv-ink-muted)]">控制流畅档及流畅场景的开合动画</div>
                          </div>
                          <div className="inline-flex items-center p-0.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
                            {([
                              ['classic', '经典柔和（稳定）'],
                              ['apple', '苹果点击缩放（实验）'],
                            ] as const).map(([styleId, label]) => {
                              const active = fxPrefs.smoothStyle === styleId;
                              return (
                                <button
                                  key={styleId}
                                  type="button"
                                  disabled={isBasicFx}
                                  data-fx-smooth-style={styleId}
                                  onClick={() => updateSmoothStyle(styleId)}
                                  className={cn(
                                    'px-2.5 py-1 rounded-[6px] text-[11px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed',
                                    active
                                      ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] font-semibold'
                                      : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                                  )}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-2 pt-1 border-t border-[var(--cv-border)]/70">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[12px] font-medium text-[var(--cv-ink)]">按场景自选特效</span>
                            {fxMode === 'smooth' && (
                              <span className="text-[10.5px] text-[var(--cv-ink-muted)]">
                                选「经典整页 / 点击聚散 / 熔金 / 全流向」将自动切至「粒子特效」档
                              </span>
                            )}
                          </div>
                          <div className="space-y-1.5">
                            {FX_SCENES.map((scene) => (
                              <div
                                key={scene.key}
                                data-fx-scene={scene.key}
                                className="flex items-center justify-between gap-2.5 py-1.5 px-2.5 rounded-[9px] bg-[var(--cv-surface)] border border-[var(--cv-border)]/75 flex-wrap"
                              >
                                <div className="min-w-[140px]">
                                  <div className="text-[12px] font-semibold text-[var(--cv-ink)]">{scene.label}</div>
                                  <div className="text-[10.5px] text-[var(--cv-ink-muted)]">{scene.desc}</div>
                                </div>
                                <div className="inline-flex items-center p-0.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex-wrap">
                                  {scene.choices.map((ch) => {
                                    const active = fxPrefs.scenes[scene.key] === ch.id;
                                    const isParticleChoice = ch.id === 'classic' || ch.id === 'experimental';
                                    return (
                                      <button
                                        key={ch.id}
                                        type="button"
                                        data-fx-choice={ch.id}
                                        onClick={() => {
                                          updateSceneFx(scene.key, ch.id);
                                          if (isParticleChoice && fxMode !== 'particle') {
                                            onFxModeChange('particle');
                                          }
                                        }}
                                        className={cn(
                                          'px-2 py-0.5 rounded-[5px] text-[11px] font-medium transition-colors cursor-pointer',
                                          active
                                            ? ch.id === 'experimental'
                                              ? 'bg-pink-500 text-white font-semibold'
                                              : ch.id === 'classic'
                                                ? 'bg-[var(--cv-done)] text-white font-semibold'
                                                : 'bg-[var(--cv-ink)] text-[var(--cv-surface)] font-semibold'
                                            : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                                        )}
                                      >
                                        {ch.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </section>

                    <section className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-[13.5px] text-[var(--cv-ink)]">
                            知识模式与 ClipPro 工作模式联动偏好
                          </div>
                          <p className="text-[12px] text-[var(--cv-ink-muted)] m-0 mt-0.5">
                            ClipVault 默认专注于「知识模式」（纯净收集与沉淀）；以下开关决定视频「入 Pro / 设为对标」时如何与 ClipPro 联动。
                          </p>
                        </div>
                        {savingClipProPrefs && <Loader2 className="w-4 h-4 animate-spin text-[var(--cv-ink-muted)] shrink-0" />}
                      </div>

                      {clipproPrefs && (
                        <div className="space-y-2.5 pt-1">
                          <div className="flex items-center justify-between gap-3 p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-semibold text-[var(--cv-ink)]">设为「对标视频」时从知识库隐身</div>
                              <div className="text-[11px] text-[var(--cv-ink-muted)]">
                                开启：对标视频只在 ClipPro 显示，不污染日常知识阅读；关闭：双端共存并打上 Pro 徽章。
                              </div>
                            </div>
                            <label className="inline-flex items-center gap-1.5 shrink-0 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={clipproPrefs.hide_from_vault_on_benchmark}
                                onChange={(e) =>
                                  void handlePatchClipProPrefs(
                                    { hide_from_vault_on_benchmark: e.target.checked },
                                    e.target.checked ? '已设为：对标视频严格隔离（从知识库隐身）' : '已设为：知识库与 ClipPro 双端共存'
                                  )
                                }
                                className="w-4 h-4 accent-amber-500 cursor-pointer"
                              />
                              <span className="text-[11.5px] font-medium">
                                {clipproPrefs.hide_from_vault_on_benchmark ? '严格隔离' : '双端共存'}
                              </span>
                            </label>
                          </div>

                          <div className="flex items-center justify-between gap-3 p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-semibold text-[var(--cv-ink)]">视频「入 Pro」时自动同步穿透音乐与强拍</div>
                              <div className="text-[11px] text-[var(--cv-ink-muted)]">
                                自动把原视频的真实本地音频、BPM 与强拍卡点推入 ClipPro 热门音乐专区。
                              </div>
                            </div>
                            <label className="inline-flex items-center gap-1.5 shrink-0 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={clipproPrefs.auto_promote_music}
                                onChange={(e) =>
                                  void handlePatchClipProPrefs(
                                    { auto_promote_music: e.target.checked },
                                    e.target.checked ? '已开启入 Pro 自动同步音乐' : '已关闭自动同步音乐'
                                  )
                                }
                                className="w-4 h-4 accent-amber-500 cursor-pointer"
                              />
                              <span className="text-[11.5px] font-medium">
                                {clipproPrefs.auto_promote_music ? '已开启' : '已关闭'}
                              </span>
                            </label>
                          </div>

                          <div className="flex items-center justify-between gap-3 p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex-wrap">
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-semibold text-[var(--cv-ink)]">打开 ClipPro 时默认进入的专区</div>
                              <div className="text-[11px] text-[var(--cv-ink-muted)]">按你的创作习惯选择开机第一屏</div>
                            </div>
                            <select
                              value={clipproPrefs.default_pro_tab}
                              onChange={(e) =>
                                void handlePatchClipProPrefs(
                                  { default_pro_tab: e.target.value as ClipProPrefs['default_pro_tab'] },
                                  '已保存 ClipPro 默认首屏专区'
                                )
                              }
                              className="h-8 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12px] text-[var(--cv-ink)] outline-none cursor-pointer"
                            >
                              <option value="benchmark">对标博主剖析</option>
                              <option value="ppt">PPT 专区</option>
                              <option value="motion">实时动效</option>
                              <option value="music">热门音乐</option>
                              <option value="templates">视频模板</option>
                              <option value="studio">可视化剪辑室</option>
                            </select>
                          </div>
                        </div>
                      )}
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

                  {/* TAB 1.5: Native Platforms, Favorite/Like Scope & Schedule (All in Settings!) */}
                  <Tabs.Content value="platforms" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-5 outline-none">
                    {platformDraft && (
                      <>
                        {/* Scope & Schedule Top Bar — Impossible to miss! */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <section className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2.5">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                                1. 各平台独立抓取范围总览
                              </div>
                              <div className="inline-flex items-center gap-1 flex-wrap">
                                <button
                                  type="button"
                                  data-scope-preset="off"
                                  onClick={() => setDraftScopeMode('off')}
                                  className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-muted)] hover:border-rose-500/60 hover:text-rose-600 cursor-pointer transition-colors"
                                >
                                  全部关闭
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDraftScopeMode('favorite')}
                                  className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-2)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] cursor-pointer transition-colors"
                                >
                                  全部仅收藏
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDraftScopeMode('both')}
                                  className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-2)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] cursor-pointer transition-colors"
                                >
                                  全部收藏+赞
                                </button>
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5 min-h-[34px] items-center">
                              {platformDraft.platforms.length === 0 ? (
                                <span className="inline-flex items-center px-2.5 py-1 rounded-[8px] text-[11.5px] font-medium bg-[var(--cv-surface)] border border-dashed border-[var(--cv-border-strong)] text-[var(--cv-ink-muted)]">
                                  已暂停全部平台抓取（可随时点下方卡片重新启用）
                                </span>
                              ) : platformDraft.platforms.map((pid) => {
                                const pMeta = PLATFORM_META[pid] || { short: pid, label: pid };
                                const scMode = getPlatformScopeMode(platformDraft, pid);
                                const scMeta = PLATFORM_SCOPE_LABELS[pid] || {
                                  favorite: '仅收藏',
                                  like: '仅喜爱',
                                  both: '收藏+喜爱',
                                };
                                const scText =
                                  scMode === 'off'
                                    ? '已关闭'
                                    : scMode === 'both'
                                      ? scMeta.both
                                      : scMode === 'like'
                                        ? scMeta.like
                                        : scMeta.favorite;
                                return (
                                  <span
                                    key={pid}
                                    className={cn(
                                      'inline-flex items-center gap-1 px-2 py-1 rounded-[8px] text-[11.5px] font-medium border',
                                      scMode === 'off'
                                        ? 'bg-[var(--cv-surface)]/70 border-dashed border-[var(--cv-border)] text-[var(--cv-ink-muted)]'
                                        : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink)]'
                                    )}
                                  >
                                    <span className="font-semibold">{pMeta.short}</span>
                                    <span className="text-[var(--cv-ink-muted)]">·</span>
                                    <span className={cn(scMode === 'both' ? 'text-[var(--cv-accent)] font-semibold' : scMode === 'off' ? 'text-[var(--cv-ink-muted)]' : 'text-[var(--cv-ink-2)]')}>
                                      {scText}
                                    </span>
                                  </span>
                                );
                              })}
                            </div>
                            <p className="text-[11px] text-[var(--cv-ink-muted)] m-0 leading-relaxed">
                              在下方每个平台卡片内可<strong>单独</strong>选择收藏 / 点赞 / 都要，互不干扰；选「都要」时同条视频自动合并去重并标为「赞+藏」。
                            </p>
                          </section>

                          <section className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2.5">
                            <div className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] inline-flex items-center gap-1.5">
                              <CalendarClock className="w-3.5 h-3.5" />
                              <span>2. 同步节奏与 Agent 询问护栏</span>
                            </div>
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <select
                                value={
                                  platformDraft.schedule.frequency ||
                                  (platformDraft.schedule.enabled ? 'daily' : 'manual')
                                }
                                onChange={(e) => {
                                  const freq = e.target.value as 'daily' | 'every_3_days' | 'weekly' | 'manual';
                                  setPlatformDraft({
                                    ...platformDraft,
                                    schedule: {
                                      ...platformDraft.schedule,
                                      frequency: freq,
                                      enabled: freq !== 'manual',
                                    },
                                  });
                                }}
                                className="h-8 px-2 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] font-medium cursor-pointer"
                              >
                                <option value="daily">每日提醒（不强制）</option>
                                <option value="every_3_days">每 3 天提醒</option>
                                <option value="weekly">每周提醒</option>
                                <option value="manual">仅手动 · 不催收</option>
                              </select>
                              {(platformDraft.schedule.frequency || (platformDraft.schedule.enabled ? 'daily' : 'manual')) !== 'manual' && (
                                <input
                                  type="time"
                                  value={platformDraft.schedule.time}
                                  onChange={(e) =>
                                    setPlatformDraft({
                                      ...platformDraft,
                                      schedule: { ...platformDraft.schedule, time: e.target.value || '23:00' },
                                    })
                                  }
                                  className="h-8 px-2 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] font-mono-num text-[12.5px] font-semibold"
                                />
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-2 flex-wrap text-[11.5px] text-[var(--cv-ink-2)]">
                              <label className="inline-flex items-center gap-1">
                                <span>新源冷启动 Top</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={100}
                                  value={platformDraft.initial_top_n}
                                  onChange={(e) =>
                                    setPlatformDraft({
                                      ...platformDraft,
                                      initial_top_n: Math.max(1, Math.min(100, Number(e.target.value) || 15)),
                                    })
                                  }
                                  className="w-12 h-7 px-1 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface)] font-mono-num text-[12px] font-bold text-center"
                                />
                              </label>
                              <label className="inline-flex items-center gap-1">
                                <span>未看满</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={500}
                                  value={platformDraft.schedule.inbox_backlog_ask_threshold ?? 40}
                                  onChange={(e) =>
                                    setPlatformDraft({
                                      ...platformDraft,
                                      schedule: {
                                        ...platformDraft.schedule,
                                        inbox_backlog_ask_threshold: Math.max(0, Math.min(500, Math.round(Number(e.target.value) || 0))),
                                      },
                                    })
                                  }
                                  className="w-12 h-7 px-1 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface)] font-mono-num text-[12px] font-bold text-center"
                                />
                                <span>问我</span>
                              </label>
                              <label className="inline-flex items-center gap-1">
                                <span>单次超</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={200}
                                  value={platformDraft.schedule.large_batch_ask_threshold ?? 25}
                                  onChange={(e) =>
                                    setPlatformDraft({
                                      ...platformDraft,
                                      schedule: {
                                        ...platformDraft.schedule,
                                        large_batch_ask_threshold: Math.max(0, Math.min(200, Math.round(Number(e.target.value) || 0))),
                                      },
                                    })
                                  }
                                  className="w-12 h-7 px-1 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface)] font-mono-num text-[12px] font-bold text-center"
                                />
                                <span>问我</span>
                              </label>
                            </div>
                            <p className="text-[11px] text-[var(--cv-ink-muted)] m-0 leading-relaxed">
                              {platformDraft.initial_completed || (platformDraft.initialized_scopes?.length ?? 0) > 0
                                ? `已进入新增全量模式（升级不会重算 Top ${platformDraft.initial_top_n}）；Top ${platformDraft.initial_top_n} 仅用于以后新开平台/新范围的首次冷启动。询问线填 0 可关闭。`
                                : `首次冷启动挑 Top ${platformDraft.initial_top_n} 条精华，之后按新增全量同步；未看积压或单次过多时 Agent 会先问你。`}
                            </p>
                          </section>
                        </div>

                        {/* 6 Native Specialized Platforms + Add Custom Platform */}
                        <section className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <h3 className="text-[12px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] m-0">
                              3. 原生专精平台（已内置 {adapters.length} 大平台 · 点击卡片启用/停用）
                            </h3>
                            <div className="flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setPlatformDraft({ ...platformDraft, platforms: adapters.map((a) => a.id) })}
                                className="px-2 py-0.5 rounded-md text-[11px] font-medium border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-2)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] cursor-pointer"
                              >
                                全部开启
                              </button>
                              <button
                                type="button"
                                onClick={() => setPlatformDraft({ ...platformDraft, platforms: [] })}
                                className="px-2 py-0.5 rounded-md text-[11px] font-medium border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-muted)] hover:border-rose-500/60 hover:text-rose-600 cursor-pointer"
                              >
                                全部停用
                              </button>
                              {onOpenPenetrationReports && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenChange(false);
                                    onOpenPenetrationReports();
                                  }}
                                  className="inline-flex items-center gap-1 text-[11.5px] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer"
                                >
                                  <Activity className="w-3.5 h-3.5" />
                                  <span>查看历史战报</span>
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {adapters.map((ad) => {
                              const checked = platformDraft.platforms.includes(ad.id);
                              const isChecking = busyAdapter === `${ad.id}:check`;
                              const isLogging = busyAdapter === `${ad.id}:login`;
                              return (
                                <div
                                  key={ad.id}
                                  onClick={() => toggleDraftPlatform(ad.id)}
                                  role="button"
                                  tabIndex={0}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      toggleDraftPlatform(ad.id);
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
                                    {ad.description}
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
                                  {/* Per-Platform Independent Capture Scope Selector (Always Closable / Re-openable) */}
                                  <div
                                    data-platform-scope={ad.id}
                                    onClick={(e) => e.stopPropagation()}
                                    className="pt-1.5 border-t border-[var(--cv-border)]/60 flex items-center justify-between gap-2 flex-wrap"
                                  >
                                    <span className="text-[10.5px] font-semibold text-[var(--cv-ink-muted)] shrink-0">
                                      抓取范围
                                    </span>
                                    {(ad.scopes || []).includes('like') ? (
                                      <div className="inline-flex items-center p-0.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex-wrap">
                                        {(['off', 'favorite', 'like', 'both'] as const).map((scVal) => {
                                          const curSc = getPlatformScopeMode(platformDraft, ad.id);
                                          const active = curSc === scVal;
                                          const lbls = PLATFORM_SCOPE_LABELS[ad.id] || {
                                            favorite: '仅收藏',
                                            like: '仅喜爱',
                                            both: '都要',
                                          };
                                          const txt = scVal === 'off' ? '关闭' : lbls[scVal];
                                          return (
                                            <button
                                              key={scVal}
                                              type="button"
                                              data-scope-choice={scVal}
                                              onClick={() => setPlatformDraftScope(ad.id, scVal)}
                                              className={cn(
                                                'px-2 py-0.5 rounded-[5px] text-[10.5px] font-medium transition-colors cursor-pointer',
                                                active
                                                  ? scVal === 'off'
                                                    ? 'bg-slate-500 text-white font-semibold'
                                                    : 'bg-[var(--cv-ink)] text-[var(--cv-surface)] font-semibold'
                                                  : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                                              )}
                                            >
                                              {txt}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    ) : (
                                      <div className="inline-flex items-center gap-1.5 flex-wrap">
                                        <span className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-ink-muted)]">
                                          仅本地 MP4 / 收件箱
                                        </span>
                                        <button
                                          type="button"
                                          data-scope-toggle={ad.id}
                                          onClick={() => {
                                            const curSc = getPlatformScopeMode(platformDraft, ad.id);
                                            setPlatformDraftScope(ad.id, curSc === 'off' ? 'favorite' : 'off');
                                          }}
                                          className={cn(
                                            'px-2 py-0.5 rounded-[6px] text-[10.5px] font-semibold border cursor-pointer transition-colors',
                                            getPlatformScopeMode(platformDraft, ad.id) === 'off'
                                              ? 'bg-slate-500/15 border-slate-400/50 text-[var(--cv-ink-muted)]'
                                              : 'bg-[var(--cv-done-soft)] border-[var(--cv-done)]/40 text-[var(--cv-done)]'
                                          )}
                                        >
                                          {getPlatformScopeMode(platformDraft, ad.id) === 'off' ? '已关闭' : '已开启'}
                                        </button>
                                      </div>
                                    )}
                                  </div>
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
                                              setBusyAdapter('channels:upload');
                                              try {
                                                await api.uploadChannelsVideo(f, { platform: 'channels', workspace_scope: 'vault', mode: 'next' });
                                                toast.success(`已导入视频号《${f.name}》到主知识库`);
                                                await loadAdapters();
                                              } catch (err) {
                                                toast.error(err instanceof Error ? err.message : '导入失败');
                                              } finally {
                                                setBusyAdapter(null);
                                              }
                                            }}
                                          />
                                        </label>
                                      )}
                                      <button
                                        type="button"
                                        disabled={Boolean(busyAdapter)}
                                        onClick={(e) => handleSettingsAdapterAuth(e, ad, 'login')}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] cursor-pointer disabled:opacity-50"
                                      >
                                        <KeyRound className="w-3 h-3" />
                                        <span>{isLogging ? '登录中...' : ad.id === 'channels' ? '助手扫码' : ad.id === 'youtube' ? '账号登录' : '扫码登录'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={Boolean(busyAdapter)}
                                        onClick={(e) => handleSettingsAdapterAuth(e, ad, 'check')}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] cursor-pointer disabled:opacity-50"
                                      >
                                        <RefreshCw className={cn('w-3 h-3', isChecking && 'animate-spin')} />
                                        <span>检测</span>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}

                            {/* Single-URL 6-Platform Adapter Probe Card */}
                            <div className="sm:col-span-2">
                              <AdapterUrlProbeCard
                                adapters={adapters}
                                onTriggerLogin={(ad) => {
                                  void handleSettingsAdapterAuth(
                                    { stopPropagation: () => {} } as React.MouseEvent,
                                    ad,
                                    'login'
                                  );
                                }}
                                onOpenEnvGuide={() => setTab('guide')}
                              />
                            </div>

                            {/* Add Custom Platform Card */}
                            <div className="p-3.5 rounded-[12px] border border-dashed border-[var(--cv-border-strong)] bg-[var(--cv-inset)]/60 flex flex-col justify-between gap-2.5 sm:col-span-2">
                              <div className="flex items-start justify-between gap-3 flex-wrap">
                                <div className="space-y-0.5">
                                  <div className="font-semibold text-[13px] text-[var(--cv-ink)] inline-flex items-center gap-1.5">
                                    <Plus className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                                    <span>需要添加其他平台（如知乎 / 西瓜 / TikTok / X）？</span>
                                  </div>
                                  <p className="text-[11.5px] text-[var(--cv-ink-muted)] m-0">
                                    无需改核心代码：复制下面指令发给你的 Agent（豆包 / Codex / Claude），按标准 3 命令协议生成新适配器放入 <code className="font-mono">src/adapters/</code> 后重启即自动出现。
                                  </p>
                                </div>
                                <Button
                                  size="sm"
                                  variant="subtle"
                                  onClick={async () => {
                                    const prompt = `请帮我为 ClipVault 新增一个自定义视频平台适配器：先读取规范文件 ${adapterSpecPath || 'app/src/adapters/ADAPTER_SPEC.md'}，按照 3 命令标准协议在 src/adapters/<平台id>/ 下生成 adapter.json 与采集脚本，并做语法和 check-auth 自检。我想新增的平台是：【在这里写平台名】`;
                                    await copyToClipboard(prompt);
                                    toast.success('已复制「添加新平台」指令，粘贴发给你的 Agent 并填上平台名即可！');
                                  }}
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>复制「让 Agent 添加新平台」指令</span>
                                </Button>
                              </div>
                            </div>
                          </div>
                        </section>

                        <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--cv-border)] flex-wrap">
                          <span className="text-[11.5px] text-[var(--cv-ink-muted)] inline-flex items-center gap-2 flex-wrap">
                            <span>
                              当前已选：{platformDraft.platforms.length} 个平台 · {formatPlatformScopesBrief(platformDraft)}
                            </span>
                            {platformDraftDirty && (
                              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                有未保存修改
                              </span>
                            )}
                          </span>
                          <Button variant="primary" size="sm" disabled={savingPlatforms} onClick={() => void handleSavePlatformDraft()}>
                            <Save className="w-3.5 h-3.5" />
                            <span>{savingPlatforms ? '保存中...' : '保存平台与抓取策略'}</span>
                          </Button>
                        </div>
                      </>
                    )}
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
                      <label className="mt-2.5 flex items-start justify-between gap-3 p-3 rounded-[11px] border border-[var(--cv-border)] bg-[var(--cv-inset)] cursor-pointer">
                        <div className="space-y-0.5">
                          <div className="text-[12.5px] font-semibold text-[var(--cv-ink)]">
                            穿透时同步提取真实音乐与节拍点
                          </div>
                          <p className="m-0 text-[11px] text-[var(--cv-ink-muted)] leading-relaxed">
                            提取独立音轨（audio.m4a，约 0.9 MB/分钟）并计算 BPM、高能卡点时间戳与能量波形，供 ClipPro 直接复用；删除原视频时同步清理。
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          data-extract-music-toggle="true"
                          checked={config?.penetration?.extract_music !== false}
                          disabled={savingStorage || !config}
                          onChange={async (e) => {
                            if (!config) return;
                            const enabled = e.target.checked;
                            setSavingStorage(true);
                            try {
                              await onSaveConfig({
                                ...config,
                                penetration: {
                                  ...config.penetration,
                                  extract_music: enabled,
                                },
                              });
                              toast.success(enabled ? '已开启穿透时同步提取真实音乐与节拍' : '已关闭自动提取音乐（仍可在放映室按需提取）');
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : '保存设置失败');
                            } finally {
                              setSavingStorage(false);
                            }
                          }}
                          className="mt-0.5 w-4 h-4 accent-[var(--cv-accent)] shrink-0"
                        />
                      </label>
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

                    <VaultBackupAndRepairPanel onVaultRestored={() => void onRefreshStorage()} />

                    <p className="m-0 px-1 text-[11.5px] text-[var(--cv-ink-muted)] leading-relaxed">
                      💡 懒得手动点？直接对你接入的 Agent 说「帮我把最近 5 条旧视频也缓存成可播放」或「把空间上限改成 15G」即可自动完成。
                    </p>
                  </Tabs.Content>

                  {/* TAB 3: User Guide */}
                  <Tabs.Content value="guide" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-4 outline-none">
                    {/* Interactive Pink-Heart Spotlight Onboarding & Built-in 3.1 Demo Launcher */}
                    {(onStartTour || onLaunchDemoVideo) && (
                      <section className="p-4 rounded-[14px] border border-pink-400/35 bg-gradient-to-r from-pink-500/[0.06] via-[var(--cv-inset)] to-sky-500/[0.05] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 text-[13px] font-bold text-[var(--cv-ink)]">
                            <Heart className="w-4 h-4 text-pink-500 fill-pink-500/70" />
                            <span>交互式新手引导 & 实机 3.1 演示视频</span>
                          </div>
                          <p className="m-0 text-[11.5px] text-[var(--cv-ink-2)] leading-relaxed">
                            随时重温灰雾粉边爱心聚焦引导，或直接点开内置 3.1 中文口播实机演示片体验双栏放映室与沉淀池（体验后可一键移除）。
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
                                <span>3.1 简短引导</span>
                              </Button>
                              <Button
                                size="sm"
                                variant="subtle"
                                onClick={() => {
                                  onOpenChange(false);
                                  window.setTimeout(() => onStartTour('detailed'), 120);
                                }}
                              >
                                <span>详细全览</span>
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
                              <span>看 3.2 演示片</span>
                            </Button>
                          )}
                        </div>
                      </section>
                    )}

                    {/* Open AI Editing Tools Hub Entry Banner */}
                    {onOpenAiEditing && (
                      <section className="p-4 rounded-[14px] border border-violet-500/35 bg-gradient-to-r from-violet-500/[0.08] via-[var(--cv-inset)] to-amber-500/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 text-[13px] font-bold text-[var(--cv-ink)]">
                            <Scissors className="w-4 h-4 text-violet-500" />
                            <span>接入 AI 剪辑工具（推荐豆包 / Codex 剪辑 · 阿杜导演等）</span>
                          </div>
                          <p className="m-0 text-[11.5px] text-[var(--cv-ink-2)] leading-relaxed">
                            ClipVault 负责上游拆解与知识沉淀，下游剪辑零捆绑：一键复制接入指令发给你的 Agent，即可打通本机自动剪辑或阿杜导演 .motion 生态。
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="primary"
                          className="shrink-0"
                          onClick={() => {
                            onOpenChange(false);
                            window.setTimeout(() => onOpenAiEditing(), 120);
                          }}
                        >
                          <Scissors className="w-3.5 h-3.5" />
                          <span>打开 AI 剪辑接入</span>
                        </Button>
                      </section>
                    )}

                    {/* v3.1 Upgrade & Quick Tutorial Card */}
                    <section className="p-4 rounded-[14px] border border-emerald-500/30 bg-emerald-500/[0.05] space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="text-[12.5px] font-bold text-emerald-700 dark:text-emerald-300">
                          ✦ ClipVault 3.2 更新速览教程（旧版 2.x/3.1 无损升级指南）
                        </div>
                        <span className="text-[11px] text-[var(--cv-ink-muted)]">数据 100% 保留 · 升级后给 Agent 发一遍 3.2 指令即可</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px] text-[var(--cv-ink-2)] leading-relaxed">
                        <div className="p-2.5 rounded-[10px] bg-[var(--cv-surface)] border border-[var(--cv-border)]">
                          <strong className="text-[var(--cv-ink)]">① 6 大原生平台全齐：</strong>在「设置 → 平台与抓取」启用抖音、微信视频号、B站、小红书、快手与 YouTube，可自由勾选仅收藏 / 仅喜爱 / 都要。
                        </div>
                        <div className="p-2.5 rounded-[10px] bg-[var(--cv-surface)] border border-[var(--cv-border)]">
                          <strong className="text-[var(--cv-ink)]">② 双栏「✦ 沉淀笔记」精密堆叠：</strong>在放映室点顶栏「沉淀笔记」，左栏视频与伴读精密双层堆叠（点顶部露出条上浮切换、播片不中断），右栏写完即永久留存，删原视频不丢笔记。
                        </div>
                        <div className="p-2.5 rounded-[10px] bg-[var(--cv-surface)] border border-[var(--cv-border)]">
                          <strong className="text-[var(--cv-ink)]">③ 复利工作站 + 接入 AI 剪辑工具：</strong>把对标视频隔离拆解出黄金 3 秒钩子与分镜，点「接入 AI 剪辑工具」一键发给豆包 / Codex 或阿杜导演成片。
                        </div>
                        <div className="p-2.5 rounded-[10px] bg-[var(--cv-surface)] border border-[var(--cv-border)]">
                          <strong className="text-[var(--cv-ink)]">④ 4-Tab 结构化编辑 + 应用内直下更新：</strong>编辑卡片分 4 大分区再也不迷路；所有重要写入与删除均需二次确认；后续新版本支持应用内直下安装。
                        </div>
                      </div>
                    </section>

                    <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {[
                        {
                          step: '01 选平台 + 一次登录',
                          title: '6 大原生平台任选',
                          desc: '点「设置 → 平台与抓取」勾平台与收藏/喜爱范围，扫码登录一次（视频号支持 MP4 零风控拖入），每晚 23:00 自动穿透。',
                        },
                        {
                          step: '02 放映室边播边沉淀',
                          title: '精密堆叠 · 删片保笔记',
                          desc: '点开卡片秒播本地原片；点「✦ 沉淀笔记」边看边总结精华入「个人沉淀池」，看完即可释放大体积 MP4 腾空间。',
                        },
                        {
                          step: '03 复利拆解 + AI 剪辑',
                          title: '全权交给 Agent 闭环',
                          desc: '把爆款送进独立「复利视频工作站」拆出钩子与分镜，再点「接入 AI 剪辑工具」一键交给豆包 / Codex 或阿杜导演成片。',
                        },
                      ].map((g) => (
                        <div key={g.step} className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-1">
                          <span className="font-mono-num text-[11px] font-bold text-[var(--cv-accent)]">{g.step}</span>
                          <div className="font-semibold text-[13.5px] text-[var(--cv-ink)]">{g.title}</div>
                          <p className="text-[12px] text-[var(--cv-ink-2)] m-0 leading-relaxed">{g.desc}</p>
                        </div>
                      ))}
                    </section>

                    {/* Quick "Ask Your Agent" Help Card */}
                    <AgentHelpPromptsCard />

                    {/* Visual Environment Doctor & One-Click Mirror Setup Wizard */}
                    <EnvSetupWizardCard />

                    {/* 1-Click Copy 3.2 Agent Full Playbook Prompt */}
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
                              一键连接你的 Agent（连 ClipVault 即一并联通 ClipPro · 没用 Pro 先静默待命）
                            </h3>
                            <p className="text-[11.5px] text-[var(--cv-ink-2)] m-0 mt-0.5">
                              发给豆包 / 腾讯 WorkBuddy / Codex / Claude / Antigravity 一次即全知：6 大平台日常穿透 + 音乐与爆火高潮提取 + 个人沉淀池只读保护 + ClipPro 对标拆解/原子视频片段拆封（#S）/视频蓝图/多平台热歌雷达/私有动效源码/复刻包导出全部 32 个 MCP 工具。没开 ClipPro 时 Pro 能力自动静默放着不打扰。
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="primary"
                            className="shrink-0"
                            onClick={async () => {
                              await copyToClipboard(integration.agent_prompt);
                              toast.success('已复制 ClipVault + ClipPro 全生态一体指令，直接贴给豆包或你的 Agent 即可');
                            }}
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>一键复制全生态指令</span>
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
                          ['Alt + S', '沉淀模式下翻转双层堆叠'],
                          ['J / K', '放映室切下/上一条'],
                          ['Ctrl + S', '保存卡片编辑 / 确认沉淀'],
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
                          接入支持 MCP 的 Agent（32 个全生态工具 · ClipVault + ClipPro 一并联通）
                        </h3>
                        <Button
                          size="sm"
                          variant="subtle"
                          onClick={async () => {
                            await copyToClipboard(mcpSnippet);
                            toast.success('已复制 ClipVault + ClipPro 统一 MCP 配置 JSON');
                          }}
                        >
                          <Copy className="w-3 h-3" />
                          <span>复制 MCP 配置</span>
                        </Button>
                      </div>
                      <p className="text-[12px] text-[var(--cv-ink-2)] m-0 leading-relaxed">
                        • <strong>任意 Agent 通用（如豆包 / 腾讯 WorkBuddy）</strong>：复制上方全生态指令一次即可；日常可直读索引{' '}
                        <code className="font-mono text-[11px]">{integration?.catalog_index_path || 'data/catalog_index.md'}</code>{' '}
                        或运行 <code className="font-mono text-[11px]">node search-cli.mjs search "关键词"</code>。<br />
                        • <strong>支持 MCP 的 Agent（Antigravity / Claude / Codex / 腾讯 WorkBuddy / Cursor / OpenClaw）</strong>：贴入下方唯一配置即一次拥有 39 个全生态工具——首调 <code className="font-mono text-[11px]">clip_ecosystem_manifest</code> 即可知晓 ClipVault 与 ClipPro 的一切并自动在后台干重活（含 AI 拼装剪辑台配方读取 <code className="font-mono text-[11px]">clippro_get_studio_recipe</code>、音乐纯音乐/人声双轨分离 <code className="font-mono text-[11px]">clippro_separate_audio</code>、AI 自动拆精华片段 <code className="font-mono text-[11px]">clippro_auto_unpack_fragments</code>、对标博主归纳 <code className="font-mono text-[11px]">clippro_update_benchmark_creator</code>、4 维人设读写 <code className="font-mono text-[11px]">clippro_creator_persona</code>、多平台做视频 BGM/风向榜雷达与私有动效源码）。未用 ClipPro 时 Pro 工具自动静默待命。
                      </p>
                      <pre className="m-0 p-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] font-mono text-[11px] overflow-x-auto">
                        {mcpSnippet}
                      </pre>
                    </section>

                    <section className="p-3.5 rounded-[12px] border border-amber-500/30 bg-amber-500/[0.06] space-y-1 text-[12px]">
                      <div className="font-semibold text-[var(--cv-ink)]">
                        🛡️ Windows 安装提示（SmartScreen 未知发布者说明）
                      </div>
                      <p className="m-0 text-[var(--cv-ink-2)] leading-relaxed">
                        ClipVault 是 100% 透明 MIT 个人开源项目，未购买昂贵的商业 EV 代码签名证书。首次下载 GitHub Release 安装包（Setup / Portable）若弹出 Windows「已保护你的电脑」，点击弹窗上的<strong>「更多信息」→「仍要运行」</strong>即可正常安装；3.2 起应用内直下升级已内置 <strong>SHA-256 哈希校验</strong> 保障文件完整。
                      </p>
                    </section>
                  </Tabs.Content>

                  {/* TAB 3: Agent Personalization Profile + Style Memory */}
                  <Tabs.Content value="memory" className="cv-scroller flex-1 overflow-y-auto p-5 space-y-4 outline-none">
                    <section
                      data-reader-profile-card="true"
                      className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div>
                          <h3 className="text-[13px] font-bold text-[var(--cv-ink)] m-0">
                            我的读者画像（个性化深度精读与 Agent 协作）
                          </h3>
                          <p className="text-[11.5px] text-[var(--cv-ink-muted)] m-0 mt-0.5">
                            告诉 Agent 你是谁、看视频最关心什么，系统会自动注入「深度精读」追问与复制提示词。
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={savingProfile}
                          onClick={() => void handleSaveProfile()}
                        >
                          {savingProfile ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                          <span>保存画像</span>
                        </Button>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {([
                          {
                            label: 'AI 开发者',
                            preset: {
                              identity: 'AI 应用开发者 / 独立工程师',
                              current_focus: '架构选型、降本增效与开源工具落地',
                              knowledge_level: 'advanced' as const,
                              reading_depth: 'deep' as const,
                              preferred_lenses: ['底层原理', '工程实现', '性能成本', '开源工具'],
                              anti_preferences: '不要空泛营销话术和基础术语重复解释',
                              custom_prompt_note: '优先给出可立即落地的技术方案、参数对比与坑点',
                            },
                          },
                          {
                            label: '自媒体创作者',
                            preset: {
                              identity: '短视频创作者 / 内容操盘手',
                              current_focus: '爆款选题、黄金钩子拆解与高效二创复刻',
                              knowledge_level: 'intermediate' as const,
                              reading_depth: 'balanced' as const,
                              preferred_lenses: ['钩子结构', '情绪共鸣', '传播机制', '复刻模板'],
                              anti_preferences: '不要枯燥学术长文',
                              custom_prompt_note: '输出可直接套用的开头钩子、分镜骨架与衍生选题',
                            },
                          },
                          {
                            label: '深度研究者',
                            preset: {
                              identity: '深度学习者 / 知识管理者',
                              current_focus: '第一性原理、证据核验与跨领域知识连接',
                              knowledge_level: 'advanced' as const,
                              reading_depth: 'deep' as const,
                              preferred_lenses: ['底层机制', '反方边界', '心智模型', '跨界关联'],
                              anti_preferences: '不要未经核实的绝对化结论',
                              custom_prompt_note: '区分事实与观点，主动补充反例与失效边界',
                            },
                          },
                          {
                            label: '效率实战派',
                            preset: {
                              identity: '效率控 / 职场实战派',
                              current_focus: '快速上手工具、省时避坑与行动清单',
                              knowledge_level: 'beginner' as const,
                              reading_depth: 'concise' as const,
                              preferred_lenses: ['结论先行', '最小动作', '避坑提醒'],
                              anti_preferences: '不要冗长铺垫',
                              custom_prompt_note: '提炼 3 条内立即可做的第一步动作与预期收益',
                            },
                          },
                        ]).map((itemPreset) => (
                          <button
                            key={itemPreset.label}
                            type="button"
                            onClick={() => {
                              setProfileDraft(itemPreset.preset);
                              setLensesInput(itemPreset.preset.preferred_lenses.join('，'));
                            }}
                            className="px-2.5 py-1 rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] text-[11.5px] font-medium cursor-pointer transition-colors"
                          >
                            预设：{itemPreset.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[12px]">
                        <label className="space-y-1">
                          <span className="font-semibold text-[var(--cv-ink)]">你的身份 / 领域</span>
                          <input
                            type="text"
                            value={profileDraft.identity}
                            onChange={(e) => setProfileDraft((p) => ({ ...p, identity: e.target.value }))}
                            placeholder="例如：AI 开发者 / 大学生 / 产品经理"
                            className="w-full h-8.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold text-[var(--cv-ink)]">当前重点关注方向</span>
                          <input
                            type="text"
                            value={profileDraft.current_focus}
                            onChange={(e) => setProfileDraft((p) => ({ ...p, current_focus: e.target.value }))}
                            placeholder="例如：工具落地、变现思路、避坑复盘"
                            className="w-full h-8.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold text-[var(--cv-ink)]">偏好解读深度</span>
                          <select
                            value={profileDraft.reading_depth}
                            onChange={(e) =>
                              setProfileDraft((p) => ({
                                ...p,
                                reading_depth: e.target.value as ReaderProfile['reading_depth'],
                              }))
                            }
                            className="w-full h-8.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)] cursor-pointer"
                          >
                            <option value="concise">精简速读（直给结论）</option>
                            <option value="balanced">均衡实用（逻辑+步骤）</option>
                            <option value="deep">深度拆解（原理+反方+边界）</option>
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold text-[var(--cv-ink)]">优先分析视角（逗号分隔）</span>
                          <input
                            type="text"
                            value={lensesInput}
                            onChange={(e) => setLensesInput(e.target.value)}
                            placeholder="例如：底层原理，实操落地，反例避坑"
                            className="w-full h-8.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                          />
                        </label>
                      </div>
                      <label className="block space-y-1 text-[12px]">
                        <span className="font-semibold text-[var(--cv-ink)]">不希望看到的内容 / 额外给 Agent 的提示</span>
                        <input
                          type="text"
                          value={profileDraft.custom_prompt_note}
                          onChange={(e) => setProfileDraft((p) => ({ ...p, custom_prompt_note: e.target.value }))}
                          placeholder="例如：不要讲废话，直接给可执行清单与风险边界"
                          className="w-full h-8.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                        />
                      </label>
                    </section>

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
                            GitHub 第 {CLIPVAULT_BUILD_META.gitUpdates} 次更新 · 本机第 {CLIPVAULT_BUILD_META.localIterations} 次迭代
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
                          {onPreviewUpdatePush && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                onOpenChange(false);
                                onPreviewUpdatePush();
                              }}
                              title="预览右上角自动推送更新卡片效果"
                            >
                              <span>预览推送卡片</span>
                            </Button>
                          )}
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
                              onClick={() => {
                                if (onPreviewUpdatePush) {
                                  onOpenChange(false);
                                  onPreviewUpdatePush();
                                } else {
                                  openExternal(updateInfo.release_url);
                                }
                              }}
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>应用内直下 v{updateInfo.latest_version}</span>
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Persistent Auto-Push Update Toggle (User can cancel/re-enable anytime) */}
                      {onToggleUpdateAutoPush && (
                        <div className="pt-2.5 border-t border-[var(--cv-border)] flex items-center justify-between gap-3 flex-wrap">
                          <div className="flex items-center gap-2 min-w-0">
                            {updateInfo?.auto_push_enabled === false ? (
                              <BellOff className="w-4 h-4 text-[var(--cv-ink-muted)] shrink-0" />
                            ) : (
                              <Bell className="w-4 h-4 text-[var(--cv-accent)] shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-semibold text-[var(--cv-ink)]">
                                启动时自动推送新版本提醒
                              </div>
                              <div className="text-[11px] text-[var(--cv-ink-muted)]">
                                {updateInfo?.auto_push_enabled === false
                                  ? '已取消自动推送；不会主动弹窗，随时可点击上方「检查更新」手动检测。'
                                  : '开启后发现 GitHub 新版本会在右上角温和推送，可随时跳过或一键取消自动推送。'}
                              </div>
                            </div>
                          </div>
                          <label className="inline-flex items-center gap-2 shrink-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={updateInfo?.auto_push_enabled !== false}
                              onChange={(e) => void onToggleUpdateAutoPush(e.target.checked)}
                              className="w-4 h-4 cursor-pointer"
                            />
                            <span className="text-[12px] font-medium">
                              {updateInfo?.auto_push_enabled === false ? '已取消推送' : '自动推送'}
                            </span>
                          </label>
                        </div>
                      )}

                      {updateInfo?.has_update && updateInfo.release_notes && (
                        <div className="p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink-2)] max-h-[140px] overflow-y-auto cv-scroller whitespace-pre-wrap leading-relaxed">
                          {updateInfo.release_notes}
                        </div>
                      )}

                      {updateInfo?.has_update && Array.isArray(updateInfo.assets) && updateInfo.assets.some((a) => /\.exe$/i.test(a.name)) && (
                        <div className="flex items-center gap-2 flex-wrap pt-0.5">
                          <span className="text-[11.5px] font-medium text-[var(--cv-ink-muted)]">安装包下载：</span>
                          {updateInfo.assets
                            .filter((asset) => /\.exe$/i.test(asset.name))
                            .map((asset) => {
                              const isSetup = /setup/i.test(asset.name);
                              const isPortable = /portable/i.test(asset.name);
                              const sizeText = formatAssetMb(asset.size);
                              return (
                                <React.Fragment key={asset.name}>
                                  <Button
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
                                  {asset.mirror_url && (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      title="通过国内加速镜像在浏览器下载此安装包"
                                      onClick={() => openExternal(asset.mirror_url!)}
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      <span>{isSetup ? 'Setup 镜像' : isPortable ? 'Portable 镜像' : '镜像下载'}</span>
                                    </Button>
                                  )}
                                </React.Fragment>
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
                  <span className="text-[11.5px] text-[var(--cv-ink-muted)] font-mono-num">
                    {formatVersionIterationLabel()} · 让收藏真正为你所用，而不是制造负担
                  </span>
                  <Dialog.Close asChild>
                    <Button variant="subtle">完成</Button>
                  </Dialog.Close>
                </footer>
              </MotionDialogShell>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>

      <ConfirmDialog
        open={confirmClearAllCacheOpen}
        tone="warning"
        title="确认清空全部本地视频缓存？"
        description="将清理本地精压 MP4 缓存文件以快速释放硬盘占用空间。"
        details={[
          '你在「个人沉淀池」写下的所有笔记与独立备份的关键帧 100% 永久保留',
          '主知识库的所有文字总结、时间轴要点、热评与原关键帧均完整保留，后续需要观看仍可一键重缓存',
        ]}
        confirmLabel="确认清空视频缓存"
        cancelLabel="先保留"
        busy={pruning}
        onConfirm={() => executePruneVideos(true)}
        onCancel={() => setConfirmClearAllCacheOpen(false)}
      />
    </Dialog.Root>
  );
}
