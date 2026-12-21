import * as React from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Toaster, toast } from 'sonner';
import {
  ArrowUp,
  Calendar,
  CalendarRange,
  CheckSquare,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Heart,
  LayoutGrid,
  List,
  Radio,
  Search,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  api,
  buildQuery,
  type AppConfig,
  type DistilledNote,
  type FeedbackStatus,
  type FilterState,
  type IntegrationInfo,
  type PenetrationProgress,
  type StorageStatus,
  type SyncLiveStatus,
  type UpdateCheckResult,
  type VaultStats,
  type VideoItem,
} from './lib/api';
import {
  cn,
  CONTENT_TYPES,
  formatCompactNum,
  FX_MODE_STORAGE_KEY,
  getCategorySlot,
  PLATFORM_META,
  readSavedFxMode,
  safeHttpUrl,
  STATUS_LABELS,
  type ThemeId,
  type VisualEffectsMode,
} from './lib/utils';
import { Button } from './components/ui/button';
import { SegmentedControl } from './components/ui/segmented-control';
import { Sidebar } from './components/Sidebar';
import { HeroDigest } from './components/HeroDigest';
import { VideoCard } from './components/VideoCard';
import type { CinemaParticleHandle, CinemaParticleTrigger, ParticleRect, RawBgraBitmap } from './components/CinemaParticleField';
import type { SettingsTabId } from './components/SettingsModal';
import { BulkActionBar } from './components/BulkActionBar';
import { ChannelsDropOverlay } from './components/ChannelsDropOverlay';
import { SyncLiveBanner } from './components/SyncLiveBanner';
import { ViewingFocusPopover } from './components/ViewingFocusPopover';
import type { OnboardingMode } from './components/OnboardingGuide';

const ReadingDrawer = React.lazy(() => import('./components/ReadingDrawer').then((m) => ({ default: m.ReadingDrawer })));
const CinemaParticleField = React.lazy(() =>
  import('./components/CinemaParticleField').then((m) => ({ default: m.CinemaParticleField }))
);
const CommandPalette = React.lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const PlatformHubModal = React.lazy(() =>
  import('./components/PlatformHubModal').then((m) => ({ default: m.PlatformHubModal }))
);
const ImportModal = React.lazy(() => import('./components/ImportModal').then((m) => ({ default: m.ImportModal })));
const SettingsModal = React.lazy(() => import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })));
const CreatorZoneView = React.lazy(() =>
  import('./components/CreatorZoneView').then((m) => ({ default: m.CreatorZoneView }))
);
const CompoundStudioView = React.lazy(() =>
  import('./components/CompoundStudioView').then((m) => ({ default: m.CompoundStudioView }))
);
const DistilleryView = React.lazy(() =>
  import('./components/DistilleryView').then((m) => ({ default: m.DistilleryView }))
);
const AiEditingHandoffModal = React.lazy(() =>
  import('./components/AduDirectorHandoffModal').then((m) => ({ default: m.AiEditingHandoffModal }))
);
const StarFeedbackDialog = React.lazy(() =>
  import('./components/StarFeedbackDialog').then((m) => ({ default: m.StarFeedbackDialog }))
);
const UpdatePromptDialog = React.lazy(() =>
  import('./components/UpdatePromptDialog').then((m) => ({ default: m.UpdatePromptDialog }))
);
const OnboardingGuide = React.lazy(() =>
  import('./components/OnboardingGuide').then((m) => ({ default: m.OnboardingGuide }))
);
const QuickDigestModal = React.lazy(() =>
  import('./components/QuickDigestModal').then((m) => ({ default: m.QuickDigestModal }))
);

function useStickyMounted(active: boolean) {
  const [mounted, setMounted] = React.useState(active);
  React.useEffect(() => {
    if (active) setMounted(true);
  }, [active]);
  return mounted;
}
import {
  applyViewingFocus,
  countPinnedRules,
  countSnoozedRules,
  loadBrowserViewingFocus,
  resetAllFocus,
  restoreAllSnoozed,
  saveBrowserViewingFocus,
  togglePinAuthor,
  togglePinCategory,
  toggleSnoozeAuthor,
  toggleSnoozeCategory,
  toggleSnoozeVideo,
  type ViewingFocusPersistMode,
  type ViewingFocusState,
} from './lib/curationPrefs';

const ONBOARDING_DONE_KEY = 'clipvault:onboarding:v22_done';

const DEFAULT_FILTERS: FilterState = {
  status: 'all',
  platform: 'all',
  source_list: 'all',
  penetration_level: 'all',
  category: 'all',
  content_type: 'all',
  author: 'all',
  tag: 'all',
  date_range: 'all',
  date_field: 'collected_at',
  day: '',
  min_rating: '0',
  hide_ads: false,
  sort: 'collected_desc',
  q: '',
};

type ViewMode = 'grid' | 'table' | 'timeline';

function readSavedTheme(): ThemeId {
  try {
    const t = localStorage.getItem('clipvault-theme');
    if (t === 'liquid-glass' || t === 'warm-paper' || t === 'starry-obsidian') return t;
  } catch {}
  return 'warm-paper';
}

export default function App() {
  const [theme, setTheme] = React.useState<ThemeId>(readSavedTheme);
  const [fxMode, setFxMode] = React.useState<VisualEffectsMode>(readSavedFxMode);
  const particleFieldRef = React.useRef<CinemaParticleHandle | null>(null);
  const [view, setView] = React.useState<ViewMode>(() => {
    try {
      const v = localStorage.getItem('clipvault-view');
      if (v === 'grid' || v === 'table' || v === 'timeline') return v;
    } catch {}
    return 'grid';
  });
  const [showHeatmap, setShowHeatmap] = React.useState(true);
  const [filters, setFilters] = React.useState<FilterState>(DEFAULT_FILTERS);
  const [items, setItems] = React.useState<VideoItem[]>([]);
  const [globalMatchCount, setGlobalMatchCount] = React.useState<number>(0);
  const [stats, setStats] = React.useState<VaultStats | null>(null);
  const [config, setConfig] = React.useState<AppConfig | null>(null);
  const [integration, setIntegration] = React.useState<IntegrationInfo | null>(null);

  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [drawerFallbackItem, setDrawerFallbackItem] = React.useState<VideoItem | null>(null);
  const [freshIds, setFreshIds] = React.useState<Set<number>>(new Set());
  const [syncFlash, setSyncFlash] = React.useState<string | null>(null);

  const [cmdOpen, setCmdOpen] = React.useState(false);
  const [hubOpen, setHubOpen] = React.useState(false);
  const [hubTab, setHubTab] = React.useState<'strategy' | 'reports' | 'agent'>('strategy');
  const [importOpen, setImportOpen] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [settingsTab, setSettingsTab] = React.useState<SettingsTabId>('appearance');
  const [storage, setStorage] = React.useState<StorageStatus | null>(null);
  const [creatorZoneOpen, setCreatorZoneOpen] = React.useState(false);
  const [creatorZoneInitId, setCreatorZoneInitId] = React.useState<number | null>(null);
  const [compoundStudioOpen, setCompoundStudioOpen] = React.useState(false);
  const [distilleryOpen, setDistilleryOpen] = React.useState(false);
  const [distilleryInitNoteId, setDistilleryInitNoteId] = React.useState<number | null>(null);
  const [aiEditingOpen, setAiEditingOpen] = React.useState(false);
  const [distilledNotes, setDistilledNotes] = React.useState<DistilledNote[]>([]);
  const [drawerListOverride, setDrawerListOverride] = React.useState<VideoItem[] | null>(null);
  const [progress, setProgress] = React.useState<PenetrationProgress | null>(null);
  const [syncLiveStatus, setSyncLiveStatus] = React.useState<SyncLiveStatus | null>(null);
  const [activeSeekSec, setActiveSeekSec] = React.useState<number | null>(null);
  const [selectionMode, setSelectionMode] = React.useState(false);
  const [bulkSelectedIds, setBulkSelectedIds] = React.useState<number[]>([]);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [updateInfo, setUpdateInfo] = React.useState<UpdateCheckResult | null>(null);
  const [updateBannerHidden, setUpdateBannerHidden] = React.useState(false);
  const [updatePreviewOpen, setUpdatePreviewOpen] = React.useState(false);
  const [feedbackStatus, setFeedbackStatus] = React.useState<FeedbackStatus | null>(null);
  const [starDialogOpen, setStarDialogOpen] = React.useState(false);
  const [quickDigestOpen, setQuickDigestOpen] = React.useState(false);
  const [quickDigestItems, setQuickDigestItems] = React.useState<VideoItem[]>([]);

  const handleOpenQuickDigest = React.useCallback(async () => {
    const localInbox = items.filter((it) => !it.is_demo && it.status === 'inbox');
    setQuickDigestItems(localInbox);
    setQuickDigestOpen(true);
    try {
      const fresh = await api.listItems({ ...DEFAULT_FILTERS, status: 'inbox' });
      setQuickDigestItems(fresh.items.filter((it) => !it.is_demo && it.status === 'inbox'));
    } catch {}
  }, [items]);

  // Foreground Viewing Focus (选片口味 / 先收起，默认重启自动回归原样，可切换记住设置)
  const [viewingFocus, setViewingFocus] = React.useState<ViewingFocusState>(() => loadBrowserViewingFocus());
  const [focusPopoverOpen, setFocusPopoverOpen] = React.useState(false);

  // Smooth Back-to-Top floating cue for long vault reading sessions
  const mainScrollRef = React.useRef<HTMLDivElement | null>(null);
  const [showBackTop, setShowBackTop] = React.useState(false);

  // First-run Interactive Spotlight Onboarding & Built-in 2.0 Showcase Demo Video
  const [tourPhase, setTourPhase] = React.useState<'closed' | 'welcome' | 'tour' | 'demo-cleanup'>('closed');
  const [tourMode, setTourMode] = React.useState<OnboardingMode>('brief');
  const [tourStepIndex, setTourStepIndex] = React.useState(0);
  const onboardingCheckedRef = React.useRef(false);
  const demoOpenedForTourRef = React.useRef(false);

  const updateViewingFocus = React.useCallback((updater: (prev: ViewingFocusState) => ViewingFocusState) => {
    setViewingFocus((prev) => saveBrowserViewingFocus(updater(prev)));
  }, []);

  const starPromptedRef = React.useRef(false);
  const pendingStarPromptRef = React.useRef(false);
  const lastTrackedOpenIdRef = React.useRef<number | null>(null);
  const selectedIdRef = React.useRef<number | null>(null);
  selectedIdRef.current = selectedId;
  const selectedItemRef = React.useRef<VideoItem | null>(null);

  // Sync theme to document root + meta color-scheme + localStorage
  React.useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', theme === 'starry-obsidian' ? 'dark' : 'light');
    try {
      localStorage.setItem('clipvault-theme', theme);
    } catch {}
  }, [theme]);

  // Sync 3-tier Visual Effects Mode (basic / smooth / particle) to <html data-fx="..."> + localStorage
  React.useEffect(() => {
    document.documentElement.dataset.fx = fxMode;
    try {
      localStorage.setItem(FX_MODE_STORAGE_KEY, fxMode);
    } catch {}
  }, [fxMode]);

  const handleParticleTrigger = React.useCallback((opts: CinemaParticleTrigger) => {
    particleFieldRef.current?.trigger(opts);
  }, []);

  const previewTimerRef = React.useRef<number | null>(null);
  const previewShellRef = React.useRef<HTMLElement | null>(null);

  const restorePreviewShell = React.useCallback(() => {
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    const el = previewShellRef.current;
    if (el) {
      el.style.opacity = '';
      el.style.maskImage = '';
      el.style.webkitMaskImage = '';
      previewShellRef.current = null;
    }
  }, []);

  const handlePreviewParticles = React.useCallback(
    (rect?: ParticleRect | null, shellEl?: HTMLElement | null) => {
      restorePreviewShell();
      const isDark = theme === 'starry-obsidian';
      const accentHex = theme === 'warm-paper' ? '#EA580C' : isDark ? '#A78BFA' : '#0071E3';
      const desktop = (
        window as unknown as {
          clipvaultDesktop?: { captureRect?: (r: ParticleRect) => Promise<RawBgraBitmap | null> };
        }
      ).clipvaultDesktop;

      const runSequence = (rawBitmap: RawBgraBitmap | null) => {
        if (shellEl && rawBitmap) {
          previewShellRef.current = shellEl;
          shellEl.style.opacity = '0';
        }
        particleFieldRef.current?.trigger({
          mode: 'close',
          rect,
          radius: 18,
          accentHex,
          isDark,
          rawBitmap: rawBitmap || undefined,
          layout: 'modal',
        });
        previewTimerRef.current = window.setTimeout(() => {
          previewTimerRef.current = null;
          particleFieldRef.current?.trigger({
            mode: 'open',
            rect,
            radius: 18,
            accentHex,
            isDark,
            rawBitmap: rawBitmap || undefined,
            revealEl: shellEl && rawBitmap ? shellEl : undefined,
            layout: 'modal',
          });
        }, 880);
      };

      if (desktop?.captureRect && rect) {
        void Promise.race([
          desktop.captureRect(rect).catch(() => null),
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 110)),
        ]).then((rawBitmap) => runSequence(rawBitmap));
      } else {
        runSequence(null);
      }
    },
    [theme, restorePreviewShell]
  );

  React.useEffect(() => {
    if (!settingsOpen && (previewTimerRef.current !== null || previewShellRef.current)) {
      restorePreviewShell();
      particleFieldRef.current?.clear();
    }
  }, [settingsOpen, restorePreviewShell]);

  React.useEffect(() => {
    try {
      localStorage.setItem('clipvault-view', view);
    } catch {}
  }, [view]);

  const filtersRef = React.useRef(filters);
  filtersRef.current = filters;

  const fetchAll = React.useCallback(async (overrideFilters?: FilterState) => {
    const activeFilters = overrideFilters ?? filtersRef.current;
    const [itemsRes, statsRes, notesRes] = await Promise.all([
      api.listItems(activeFilters),
      api.getStats(),
      api.listDistilledNotes().catch(() => ({ ok: true, notes: [] as DistilledNote[], total: 0 })),
    ]);
    setItems(itemsRes.items || []);
    setGlobalMatchCount(itemsRes.global_match_count ?? (itemsRes.items?.length || 0));
    setStats(statsRes);
    setDistilledNotes(notesRes.notes || []);
  }, []);

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      fetchAll(filters).catch((err) => toast.error(err.message));
    }, filters.q ? 140 : 0);
    return () => window.clearTimeout(t);
  }, [filters, fetchAll]);

  const refreshStorage = React.useCallback(async () => {
    try {
      const st = await api.getStorage();
      setStorage(st);
      if (st.should_alert && st.crossed_threshold_gb > 0) {
        toast.warning(
          st.over_limit
            ? `ClipVault（视频+软件）共占用 ${st.total_label}，已达 ${st.max_limit_gb}GB 上限`
            : `ClipVault（视频+软件）共占用 ${st.total_label}，已跨过 ${st.crossed_threshold_gb}GB 提醒阈值`,
          {
            duration: 8000,
            action: {
              label: '查看存储守护',
              onClick: () => {
                setSettingsTab('storage');
                setSettingsOpen(true);
              },
            },
          }
        );
        api.ackStorageAlert(st.crossed_threshold_gb).then(setStorage).catch(() => {});
      }
    } catch {}
  }, []);

  const refreshUpdate = React.useCallback(async (force = false) => {
    try {
      const info = await api.checkUpdate(force);
      setUpdateInfo(info);
      if (force) setUpdateBannerHidden(false);
      return info;
    } catch {
      return null;
    }
  }, []);

  React.useEffect(() => {
    api.getConfig().then(setConfig).catch(() => {});
    api.getIntegration().then(setIntegration).catch(() => {});
    api.getProgress().then((p) => { if (p?.active) setProgress(p); }).catch(() => {});
    api.getSyncLiveStatus().then(setSyncLiveStatus).catch(() => {});
    void refreshStorage();
    void refreshUpdate(false);

    let starTimer: number | null = null;
    api
      .getFeedbackStatus()
      .then((fb) => {
        setFeedbackStatus(fb);
        if (fb.should_prompt && !starPromptedRef.current) {
          starTimer = window.setTimeout(() => {
            if (!starPromptedRef.current && selectedIdRef.current === null) {
              starPromptedRef.current = true;
              setStarDialogOpen(true);
            } else if (!starPromptedRef.current) {
              pendingStarPromptRef.current = true;
            }
          }, 1800);
        }
      })
      .catch(() => {});

    return () => {
      if (starTimer !== null) window.clearTimeout(starTimer);
    };
  }, [refreshStorage, refreshUpdate]);

  const openExternalLink = React.useCallback((url: string) => {
    const desktop = (window as unknown as { clipvaultDesktop?: { openExternal?: (u: string) => Promise<void> } }).clipvaultDesktop;
    if (desktop?.openExternal) {
      desktop.openExternal(url).catch(() => window.open(url, '_blank', 'noopener,noreferrer'));
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }, []);

  const openHubTab = React.useCallback((tab: 'strategy' | 'reports' | 'agent' = 'strategy') => {
    if (tab === 'strategy') {
      // Directly open Settings -> 平台与抓取 so users always find platforms & 收藏/喜爱 in one familiar home!
      setSettingsTab('platforms');
      setSettingsOpen(true);
      return;
    }
    setHubTab(tab);
    setHubOpen(true);
  }, []);

  const handleToggleUpdateAutoPush = React.useCallback(async (enabled: boolean) => {
    try {
      await api.setUpdateAutoPush(enabled, enabled);
      setUpdateInfo((prev) =>
        prev
          ? {
              ...prev,
              auto_push_enabled: enabled,
              should_prompt: enabled && prev.has_update && prev.dismissed_version !== prev.latest_version,
            }
          : prev
      );
      if (!enabled) {
        setUpdateBannerHidden(true);
        setUpdatePreviewOpen(false);
        toast.success('已取消自动推送更新；以后仅当你手动点「检查更新」时才会检测');
      } else {
        toast.success('已重新开启新版本自动推送提醒');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更新提醒偏好保存失败');
    }
  }, []);

  const handleSaveConfig = React.useCallback(async (next: AppConfig) => {
    const saved = await api.saveConfig(next);
    setConfig(saved);
    const freshInt = await api.getIntegration();
    setIntegration(freshInt);
  }, []);

  // SSE live updates when Agent pushes via CLI or inbox
  React.useEffect(() => {
    const es = new EventSource('/api/events');
    es.addEventListener('vault_updated', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data || '{}');
        if (Array.isArray(data.touched_ids) && data.touched_ids.length > 0) {
          const ids = data.touched_ids.map(Number);
          setFreshIds(new Set(ids));
          window.setTimeout(() => setFreshIds(new Set()), 2500);
        }
        const silentReasons = new Set([
          'demo_load',
          'demo_clear',
          'video_cached',
          'storage_pruned',
          'config_updated',
          'creator_added',
          'creator_removed',
          'creator_resolved',
          'adapter_login',
          'adapter_check-auth',
          'compound_running',
          'compound_deconstructed',
          'compound_failed',
          'compound_creator_added',
          'compound_creator_removed',
          'compound_creator_ready',
          'compound_videos_moved',
          'compound_url_added',
          'compound_queued_next',
          'compound_task_removed',
          'channels_uploaded',
          'distillery_updated',
          'distillery_deleted',
        ]);
        if (data.reason && !silentReasons.has(data.reason)) {
          const ins = Number(data.inserted || 0);
          const upd = Number(data.updated || 0);
          if (ins > 0 || upd > 0) {
            setSyncFlash(ins > 0 ? `刚收到 +${ins} 条` : `已更新 ${upd} 条`);
            toast.success(
              ins > 0 && upd > 0
                ? `Agent 自动送达：+${ins} 新增 / ${upd} 更新`
                : ins > 0
                  ? `Agent 自动送达：新增 ${ins} 条视频卡片`
                  : `Agent 已更新 ${upd} 条视频卡片`
            );
            window.setTimeout(() => setSyncFlash(null), 3200);
          }
        }
      } catch {}
      fetchAll().catch(() => {});
      void refreshStorage();
    });
    es.addEventListener('config_updated', () => {
      api.getConfig().then(setConfig).catch(() => {});
      api.getIntegration().then(setIntegration).catch(() => {});
      void refreshStorage();
    });
    es.addEventListener('penetration_progress', (ev) => {
      try {
        const p = JSON.parse((ev as MessageEvent).data || '{}') as PenetrationProgress;
        setProgress(p.active ? p : null);
        api.getSyncLiveStatus().then(setSyncLiveStatus).catch(() => {});
      } catch {}
    });
    return () => es.close();
  }, [fetchAll, refreshStorage]);

  // Global keyboard shortcuts: Ctrl+K (Command Palette), Ctrl+I (Import), Ctrl+, (Settings)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setImportOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const updateFilters = React.useCallback((patch: Partial<FilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetAllFilters = React.useCallback(() => {
    setFilters((prev) => ({ ...DEFAULT_FILTERS, status: prev.status }));
  }, []);

  const handlePatchItem = React.useCallback(
    async (id: number, patch: Partial<VideoItem> & { record_style_learning?: boolean }) => {
      const updated = await api.patchItem(id, patch);
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...updated } : it)));
      if (drawerFallbackItem?.id === id) setDrawerFallbackItem(updated);
      const statsRes = await api.getStats();
      setStats(statsRes);
      if (patch.status !== undefined) {
        await fetchAll();
      }
      return updated;
    },
    [drawerFallbackItem?.id, fetchAll]
  );

  const handleHardDelete = React.useCallback(
    async (id: number) => {
      const res = await api.deleteItem(id);
      setSelectedId(null);
      setDrawerFallbackItem(null);
      const parts: string[] = ['已彻底删除该视频'];
      if (res.freed_bytes && res.freed_bytes > 0) {
        parts.push(`释放 ${(res.freed_bytes / (1024 * 1024)).toFixed(1)} MB 空间`);
      }
      if (res.preserved_notes_count && res.preserved_notes_count > 0) {
        parts.push(`关联的 ${res.preserved_notes_count} 篇个人沉淀笔记已永久保留`);
      }
      toast.success(parts.join(' · '));
      await fetchAll();
      void refreshStorage();
    },
    [fetchAll, refreshStorage]
  );

  const handleReleaseVideoMedia = React.useCallback(
    async (target: VideoItem) => {
      const res = await api.releaseItemMedia(target.id);
      if (res.item) {
        setItems((prev) => prev.map((it) => (it.id === res.item.id ? { ...it, ...res.item } : it)));
        setDrawerListOverride((prev) => (prev ? prev.map((it) => (it.id === res.item.id ? { ...it, ...res.item } : it)) : prev));
        if (drawerFallbackItem?.id === res.item.id) setDrawerFallbackItem(res.item);
      }
      if (res.storage) setStorage(res.storage);
      else void refreshStorage();
      const mb = ((res.freed_bytes || 0) / (1024 * 1024)).toFixed(1);
      toast.success(`已释放本地视频缓存（腾出 ${mb} MB），文字卡片与沉淀笔记完整保留`);
    },
    [drawerFallbackItem?.id, refreshStorage]
  );

  const handleLoadDemo = React.useCallback(
    async (openCinema = true) => {
      const res = await api.loadDemo();
      await fetchAll();
      if (openCinema && res.demo_item) {
        demoOpenedForTourRef.current = true;
        setCreatorZoneOpen(false);
        setCompoundStudioOpen(false);
        setDistilleryOpen(false);
        setDrawerFallbackItem(res.demo_item);
        setSelectedId(res.demo_item.id);
      } else {
        toast.success('已载入内置 3.1 实机演示视频，点开即可体验双栏放映室');
      }
      return res.demo_item ?? null;
    },
    [fetchAll]
  );

  const handleClearDemo = React.useCallback(async () => {
    const res = await api.clearDemo();
    demoOpenedForTourRef.current = false;
    setSelectedId(null);
    setDrawerFallbackItem(null);
    toast.success(`已关闭并移除演示视频（共 ${res.deleted} 条），知识库保持清爽`);
    await fetchAll();
  }, [fetchAll]);

  // First-run onboarding check: gently prompt new users once (real items <= 3 and not dismissed before)
  React.useEffect(() => {
    if (!stats || onboardingCheckedRef.current) return;
    onboardingCheckedRef.current = true;
    try {
      if (localStorage.getItem(ONBOARDING_DONE_KEY)) return;
    } catch {}
    const realCount = Math.max(0, (stats.counts?.all || 0) - (stats.counts?.demo || 0));
    if (realCount <= 3) {
      window.setTimeout(() => setTourPhase('welcome'), 420);
    } else {
      try {
        localStorage.setItem(ONBOARDING_DONE_KEY, 'existing-user');
      } catch {}
    }
  }, [stats]);

  const markOnboardingSeen = React.useCallback((status: string) => {
    try {
      localStorage.setItem(ONBOARDING_DONE_KEY, status);
    } catch {}
  }, []);

  const handleStartTour = React.useCallback((mode: OnboardingMode) => {
    setCreatorZoneOpen(false);
    setCompoundStudioOpen(false);
    setDistilleryOpen(false);
    setSelectedId(null);
    setDrawerFallbackItem(null);
    setTourMode(mode);
    setTourStepIndex(0);
    setTourPhase('tour');
  }, []);

  const handleSkipTour = React.useCallback(() => {
    markOnboardingSeen('skipped');
    if (demoOpenedForTourRef.current) {
      setTourPhase('demo-cleanup');
    } else {
      setTourPhase('closed');
    }
  }, [markOnboardingSeen]);

  const handleFinishTour = React.useCallback(() => {
    markOnboardingSeen('completed');
    if (demoOpenedForTourRef.current) {
      setTourPhase('demo-cleanup');
    } else {
      setTourPhase('closed');
      toast.success('新手引导已完成，随时可在「设置 → 操作指南」重新回看');
    }
  }, [markOnboardingSeen]);

  const handleEnsureDemoCinemaForTour = React.useCallback(async () => {
    // Already open on the demo cinema video: keep playback & drawer state completely intact!
    if (selectedItemRef.current?.is_demo) {
      demoOpenedForTourRef.current = true;
      return;
    }
    const existingDemo = items.find((x) => x.is_demo);
    if (existingDemo) {
      demoOpenedForTourRef.current = true;
      setCreatorZoneOpen(false);
      setCompoundStudioOpen(false);
      setDrawerFallbackItem(existingDemo);
      setSelectedId(existingDemo.id);
      return;
    }
    await handleLoadDemo(true);
  }, [items, handleLoadDemo]);

  const handleEnsureMainViewForTour = React.useCallback(() => {
    setCreatorZoneOpen(false);
    setCompoundStudioOpen(false);
    setDistilleryOpen(false);
    setSelectedId(null);
    setDrawerFallbackItem(null);
  }, []);

  const handleToggleSnoozeVideoItem = React.useCallback(
    (target: VideoItem) => {
      if (target.is_demo) return;
      const alreadySnoozed = viewingFocus.snoozedVideoIds.includes(target.id);
      updateViewingFocus((prev) => toggleSnoozeVideo(prev, target.id));
      if (alreadySnoozed) {
        toast.success(`已恢复显示《${target.title.slice(0, 18)}》`);
      } else {
        const modeHint = viewingFocus.persistMode === 'session' ? '下次重启自动复原' : '已按设置记住';
        toast.success(`已先收起《${target.title.slice(0, 18)}》（${modeHint}）`, {
          action: {
            label: '撤销',
            onClick: () => updateViewingFocus((prev) => toggleSnoozeVideo(prev, target.id)),
          },
        });
      }
    },
    [viewingFocus.snoozedVideoIds, viewingFocus.persistMode, updateViewingFocus]
  );

  const handleToggleSnoozeCat = React.useCallback(
    (cat: string) => {
      const already = viewingFocus.snoozedCategories.some((x) => x.toLowerCase() === cat.toLowerCase());
      updateViewingFocus((prev) => toggleSnoozeCategory(prev, cat));
      if (already) {
        toast.success(`已恢复显示分类「${cat}」`);
      } else {
        const modeHint = viewingFocus.persistMode === 'session' ? '重启后自动恢复' : '已记住设置';
        toast.success(`已先收起分类「${cat}」（${modeHint}，绝不影响后台收录）`, {
          action: {
            label: '撤销',
            onClick: () => updateViewingFocus((prev) => toggleSnoozeCategory(prev, cat)),
          },
        });
      }
    },
    [viewingFocus.snoozedCategories, viewingFocus.persistMode, updateViewingFocus]
  );

  const handleToggleSnoozeAuth = React.useCallback(
    (author: string) => {
      const already = viewingFocus.snoozedAuthors.some((x) => x.toLowerCase() === author.toLowerCase());
      updateViewingFocus((prev) => toggleSnoozeAuthor(prev, author));
      if (already) {
        toast.success(`已恢复显示 @${author}`);
      } else {
        const modeHint = viewingFocus.persistMode === 'session' ? '重启后自动恢复' : '已记住设置';
        toast.success(`已先收起 @${author}（${modeHint}，不取消关注）`, {
          action: {
            label: '撤销',
            onClick: () => updateViewingFocus((prev) => toggleSnoozeAuthor(prev, author)),
          },
        });
      }
    },
    [viewingFocus.snoozedAuthors, viewingFocus.persistMode, updateViewingFocus]
  );

  const handleTogglePinCat = React.useCallback(
    (cat: string) => {
      const already = viewingFocus.pinnedCategories.some((x) => x.toLowerCase() === cat.toLowerCase());
      updateViewingFocus((prev) => togglePinCategory(prev, cat));
      toast.success(already ? `已取消置顶分类「${cat}」` : `已将分类「${cat}」置顶先看`);
    },
    [viewingFocus.pinnedCategories, updateViewingFocus]
  );

  const handleTogglePinAuth = React.useCallback(
    (author: string) => {
      const already = viewingFocus.pinnedAuthors.some((x) => x.toLowerCase() === author.toLowerCase());
      updateViewingFocus((prev) => togglePinAuthor(prev, author));
      toast.success(already ? `已取消置顶 @${author}` : `已将 @${author} 置顶先看`);
    },
    [viewingFocus.pinnedAuthors, updateViewingFocus]
  );

  // Stable callbacks so React.memo(VideoCard) avoids re-rendering 50+ cards on unrelated App state ticks
  const handleOpenVideoCard = React.useCallback((id: number, seekSec?: number | null) => {
    setDrawerFallbackItem(null);
    setActiveSeekSec(seekSec !== undefined && seekSec !== null && seekSec >= 0 ? seekSec : null);
    setSelectedId(id);
  }, []);

  const handleToggleBulkSelect = React.useCallback((id: number) => {
    setBulkSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const handleBulkAction = React.useCallback(
    async (payload: {
      action: 'status' | 'category' | 'release_media' | 'to_benchmark' | 'delete';
      status?: string;
      category?: string;
    }) => {
      if (!bulkSelectedIds.length || bulkBusy) return;
      setBulkBusy(true);
      try {
        const res = await api.batchUpdateVideos({ ids: bulkSelectedIds, ...payload });
        if (payload.action === 'release_media') {
          const mb = (res.freed_bytes / (1024 * 1024)).toFixed(1);
          toast.success(`已释放 ${res.affected} 条本地视频缓存（腾出 ${mb} MB，文字卡片与沉淀池 100% 保留）`);
        } else if (payload.action === 'delete') {
          toast.success(`已删除 ${res.affected} 条视频卡片（沉淀池个人笔记不受影响）`);
        } else if (payload.action === 'to_benchmark') {
          toast.success(`已移入 ${res.affected} 条至「复利视频工作站」排期拆解`);
        } else if (payload.action === 'category') {
          toast.success(`已将 ${res.affected} 条统一归类到「${payload.category}」`);
        } else {
          toast.success(`已批量更新 ${res.affected} 条视频状态`);
        }
        if (res.storage) setStorage(res.storage);
        setBulkSelectedIds([]);
        await fetchAll();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '批量操作失败');
      } finally {
        setBulkBusy(false);
      }
    },
    [bulkSelectedIds, bulkBusy, fetchAll]
  );

  const handleToggleStarCard = React.useCallback(
    (item: VideoItem) => {
      void handlePatchItem(item.id, { starred: !item.starred });
    },
    [handlePatchItem]
  );

  const handleQuickStatusCard = React.useCallback(
    (id: number, st: VideoItem['status']) => {
      void handlePatchItem(id, { status: st });
      toast.success(`已标记为「${STATUS_LABELS[st]}」`);
    },
    [handlePatchItem]
  );

  const handleFilterAuthorCard = React.useCallback(
    (author: string) => {
      updateFilters({ author });
    },
    [updateFilters]
  );

  const handleExportMd = () => {
    const qs = buildQuery(filters);
    window.location.href = `/api/export/markdown${qs ? `?${qs}` : ''}`;
  };

  const handleOpenCreatorZone = React.useCallback((creatorId: number | null = null) => {
    setCompoundStudioOpen(false);
    setDistilleryOpen(false);
    setCreatorZoneInitId(creatorId);
    setCreatorZoneOpen(true);
  }, []);

  const handleOpenCompoundStudio = React.useCallback(() => {
    setCreatorZoneOpen(false);
    setDistilleryOpen(false);
    setCompoundStudioOpen(true);
  }, []);

  const handleOpenDistillery = React.useCallback((noteId: number | null = null) => {
    setCreatorZoneOpen(false);
    setCompoundStudioOpen(false);
    setDistilleryInitNoteId(noteId);
    setDistilleryOpen(true);
  }, []);

  const handleMoveVideoToBenchmark = React.useCallback(
    async (target: VideoItem) => {
      try {
        const res = await api.moveVideosWorkspace({ ids: [target.id], scope: 'benchmark', mode: 'now' });
        const movedItem = res.items?.[0];
        if (movedItem) {
          setDrawerFallbackItem(movedItem);
          setDrawerListOverride((prev) =>
            prev ? prev.map((x) => (x.id === movedItem.id ? movedItem : x)) : prev
          );
        }
        await fetchAll();
        toast.success(
          movedItem?.deconstruct_status === 'done'
            ? '已移入「复利视频工作站」并完成首版爆款拆解（已从主库与重点博主区隔离）'
            : '已移入「复利视频工作站」并排入立即拆解（已从主库与重点博主区隔离）'
        );
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '移入工作站失败');
      }
    },
    [fetchAll]
  );

  const handleMoveVideoToVault = React.useCallback(
    async (target: VideoItem) => {
      try {
        await api.moveVideosWorkspace({ ids: [target.id], scope: 'vault' });
        if (compoundStudioOpen) {
          setDrawerListOverride((prev) => (prev ? prev.filter((x) => x.id !== target.id) : prev));
          setSelectedId(null);
          setDrawerFallbackItem(null);
        } else {
          const fresh = await api.getItem(target.id).catch(() => null);
          if (fresh) setDrawerFallbackItem(fresh);
        }
        await fetchAll();
        toast.success('已移回主知识库并退出对标隔离区');
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '移回普通库失败');
      }
    },
    [compoundStudioOpen, fetchAll]
  );

  const handleDeconstructUpdated = React.useCallback((updated: VideoItem) => {
    setDrawerFallbackItem((prev) => (prev?.id === updated.id ? updated : prev));
    setDrawerListOverride((prev) =>
      prev ? prev.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)) : prev
    );
    setItems((prev) => prev.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)));
  }, []);

  const handleFollowAuthorName = React.useCallback(
    async (authorName: string) => {
      try {
        const res = await api.addCreator({ platform: 'douyin', nickname: authorName, initial_top_n: 15, recent_hours: 48 });
        toast.success(`已重点关注 @${res.creator.nickname}，可进入「重点博主专区」查看`);
        await fetchAll();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '关注失败');
      }
    },
    [fetchAll]
  );

  const handleToggleFollowCreator = React.useCallback(
    async (target: VideoItem) => {
      if (!target.author) return;
      const existing = (stats?.followed_creators || []).find(
        (c) =>
          (target.author_sec_uid && c.sec_uid && c.sec_uid === target.author_sec_uid) ||
          c.nickname.toLowerCase() === target.author.toLowerCase()
      );
      try {
        if (existing) {
          await api.removeCreator(existing.id);
          toast.success(`已取消重点关注 @${existing.nickname}`);
        } else {
          await api.addCreator({
            platform: target.platform || 'douyin',
            nickname: target.author,
            sec_uid: target.author_sec_uid || undefined,
            avatar_url: target.author_avatar || undefined,
            initial_top_n: 15,
            recent_hours: 48,
          });
          toast.success(`已将 @${target.author} 加入重点关注博主专区`);
        }
        await fetchAll();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '操作失败');
      }
    },
    [stats?.followed_creators, fetchAll]
  );

  const focusResult = React.useMemo(
    () =>
      applyViewingFocus(items, viewingFocus, {
        explicitCategory: filters.category,
        explicitAuthor: filters.author,
      }),
    [items, viewingFocus, filters.category, filters.author]
  );
  const visibleItems = focusResult.visibleItems;
  const snoozedRulesCount = countSnoozedRules(viewingFocus);
  const pinnedRulesCount = countPinnedRules(viewingFocus);

  const activeDrawerList = drawerListOverride ?? visibleItems;

  const selectedItem = React.useMemo(() => {
    if (selectedId === null) return null;
    return activeDrawerList.find((x) => x.id === selectedId) ?? items.find((x) => x.id === selectedId) ?? drawerFallbackItem;
  }, [activeDrawerList, items, selectedId, drawerFallbackItem]);
  selectedItemRef.current = selectedItem;

  // Gently record real video opens for usage-milestone Star prompt (never interrupts reading)
  React.useEffect(() => {
    if (!selectedItem || selectedItem.is_demo) return;
    if (lastTrackedOpenIdRef.current === selectedItem.id) return;
    lastTrackedOpenIdRef.current = selectedItem.id;
    api
      .submitFeedbackAction({ action: 'opened_video' })
      .then((fb) => {
        setFeedbackStatus(fb);
        if (fb.should_prompt && !starPromptedRef.current) {
          pendingStarPromptRef.current = true;
        }
      })
      .catch(() => {});
  }, [selectedItem]);

  const selectedIdx = selectedId !== null ? activeDrawerList.findIndex((x) => x.id === selectedId) : -1;
  const positionLabel = selectedIdx >= 0 ? `${selectedIdx + 1} / ${activeDrawerList.length}` : '详情';

  const handleStepDrawer = React.useCallback(
    (delta: -1 | 1) => {
      if (selectedIdx < 0) return;
      const next = selectedIdx + delta;
      if (next >= 0 && next < activeDrawerList.length) {
        setDrawerFallbackItem(null);
        setSelectedId(activeDrawerList[next].id);
      }
    },
    [activeDrawerList, selectedIdx]
  );

  const handleJumpRelated = React.useCallback(
    async (id: number) => {
      const inList = items.find((x) => x.id === id);
      if (inList) {
        setDrawerFallbackItem(null);
        setSelectedId(id);
      } else {
        const fetched = await api.getItem(id);
        setDrawerFallbackItem(fetched);
        setSelectedId(fetched.id);
      }
    },
    [items]
  );

  // Build active filter pills
  const activeChips = React.useMemo(() => {
    const list: Array<{ label: string; clear: () => void }> = [];
    if (filters.platform !== 'all') {
      list.push({
        label: `平台：${PLATFORM_META[filters.platform]?.label || filters.platform}`,
        clear: () => updateFilters({ platform: 'all' }),
      });
    }
    if (filters.source_list !== 'all') {
      list.push({ label: `来源：${filters.source_list}`, clear: () => updateFilters({ source_list: 'all' }) });
    }
    if (filters.penetration_level !== 'all') {
      list.push({ label: `穿透等级：${filters.penetration_level}`, clear: () => updateFilters({ penetration_level: 'all' }) });
    }
    if (filters.category !== 'all') {
      list.push({ label: `领域：${filters.category}`, clear: () => updateFilters({ category: 'all' }) });
    }
    if (filters.content_type !== 'all') {
      list.push({ label: `体裁：${filters.content_type}`, clear: () => updateFilters({ content_type: 'all' }) });
    }
    if (filters.author !== 'all') {
      list.push({ label: `博主：@${filters.author}`, clear: () => updateFilters({ author: 'all' }) });
    }
    if (filters.tag !== 'all') {
      list.push({ label: `标签：#${filters.tag}`, clear: () => updateFilters({ tag: 'all' }) });
    }
    if (filters.day) {
      list.push({ label: `单日：${filters.day}`, clear: () => updateFilters({ day: '' }) });
    } else if (filters.date_range !== 'all') {
      const map: Record<string, string> = { today: '今天', '7d': '近7天', '30d': '近30天', older: '更早' };
      list.push({ label: `时间：${map[filters.date_range] || filters.date_range}`, clear: () => updateFilters({ date_range: 'all' }) });
    }
    if (filters.min_rating !== '0') {
      list.push({ label: `含金量 ≥ ${filters.min_rating}★`, clear: () => updateFilters({ min_rating: '0' }) });
    }
    if (filters.hide_ads) {
      list.push({ label: '已过滤推广/水视频', clear: () => updateFilters({ hide_ads: false }) });
    }
    if (filters.q.trim()) {
      list.push({ label: `检索：${filters.q.trim()}`, clear: () => updateFilters({ q: '' }) });
    }
    return list;
  }, [filters, updateFilters]);

  // Group items for Timeline view
  const timelineGroups = React.useMemo(() => {
    if (view !== 'timeline') return [];
    const map = new Map<string, VideoItem[]>();
    const field = filters.date_field === 'published_at' ? 'published_at' : 'collected_at';
    for (const it of visibleItems) {
      const key = it[field] || '未标日期';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(it);
    }
    return [...map.entries()];
  }, [visibleItems, view, filters.date_field]);

  const totalInDb = (stats?.counts.all ?? 0) + (stats?.counts.trash ?? 0);
  const updateDialogOpen = Boolean(
    updatePreviewOpen || (updateInfo?.should_prompt && !updateBannerHidden && updateInfo?.auto_push_enabled !== false)
  );
  const drawerMounted = useStickyMounted(Boolean(selectedItem));
  const settingsMounted = useStickyMounted(settingsOpen);
  const cmdMounted = useStickyMounted(cmdOpen);
  const hubMounted = useStickyMounted(hubOpen);
  const importMounted = useStickyMounted(importOpen);
  const aiEditingMounted = useStickyMounted(aiEditingOpen);
  const starMounted = useStickyMounted(starDialogOpen);
  const updateMounted = useStickyMounted(updateDialogOpen);
  const tourMounted = useStickyMounted(tourPhase !== 'closed');
  const quickDigestMounted = useStickyMounted(quickDigestOpen);
  const particleMounted = useStickyMounted(fxMode === 'particle' || settingsOpen);

  return (
    <>
      {/* Dedicated Theme Atmospheric Backdrop Layer (Strictly Behind Content) */}
      {theme === 'warm-paper' && <div className="backdrop-paper" aria-hidden="true" />}
      {theme === 'liquid-glass' && <div className="backdrop-liquid" aria-hidden="true" />}
      {theme === 'starry-obsidian' && <div className="backdrop-starry" aria-hidden="true" />}

      <Toaster
        position="bottom-right"
        theme={theme === 'starry-obsidian' ? 'dark' : 'light'}
        toastOptions={{
          style: {
            background: 'var(--cv-surface-elevated)',
            color: 'var(--cv-ink)',
            border: '1px solid var(--cv-border)',
          },
        }}
      />

      <div
        data-receded={creatorZoneOpen || compoundStudioOpen || distilleryOpen ? 'true' : 'false'}
        className="cv-workspace-shell relative z-10 grid grid-cols-[248px_minmax(0,1fr)] max-md:grid-cols-1 h-dvh overflow-hidden"
      >
        <Sidebar
          stats={stats}
          storage={storage}
          hasUpdate={Boolean(updateInfo?.has_update)}
          filters={filters}
          theme={theme}
          onThemeChange={(t) => {
            setTheme(t);
            const names: Record<ThemeId, string> = {
              'liquid-glass': '苹果液态玻璃',
              'warm-paper': '高级暖白纸感',
              'starry-obsidian': '黑色星空',
            };
            toast.success(`已切换至「${names[t]}」`);
          }}
          onUpdateFilters={updateFilters}
          onOpenCreatorZone={handleOpenCreatorZone}
          onOpenCompoundStudio={handleOpenCompoundStudio}
          onOpenDistillery={handleOpenDistillery}
          onOpenAiEditing={() => setAiEditingOpen(true)}
          onFollowAuthor={handleFollowAuthorName}
          onOpenPlatformHub={() => openHubTab('strategy')}
          onOpenSettings={(tab = 'appearance') => {
            setSettingsTab(tab);
            setSettingsOpen(true);
          }}
          onClearDemo={handleClearDemo}
          viewingFocus={viewingFocus}
          onToggleSnoozeCategory={handleToggleSnoozeCat}
          onTogglePinCategory={handleTogglePinCat}
          onToggleSnoozeAuthor={handleToggleSnoozeAuth}
          onTogglePinAuthor={handleTogglePinAuth}
        />

        <main className="flex flex-col h-dvh min-w-0 overflow-hidden">
          {/* Frosted Glass Top Command Bar */}
          <header
            className="cv-chrome h-[60px] px-6 border-b border-[var(--cv-border)] bg-[var(--cv-topbar)] flex items-center justify-between gap-4 shrink-0"
            style={{ boxShadow: 'var(--cv-rim-highlight)' }}
          >
            <div className="cv-prism-search relative flex-1 max-w-[460px] flex items-center rounded-full">
              <Search className="w-4 h-4 text-[var(--cv-ink-muted)] absolute left-3 pointer-events-none z-10" />
              <input
                type="search"
                value={filters.q}
                onChange={(e) => updateFilters({ q: e.target.value })}
                placeholder="搜标题、结论、工具、博主或按 Ctrl+K 唤起面板..."
                className="w-full h-9 pl-9 pr-16 rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[13px] text-[var(--cv-ink)] placeholder:text-[var(--cv-ink-muted)] outline-none focus:border-[var(--cv-accent)] transition-colors"
              />
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                title="打开全局命令面板"
                className="font-mono-num absolute right-2 px-1.5 py-0.5 rounded-[5px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[10.5px] text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] cursor-pointer"
              >
                Ctrl K
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openHubTab('reports')}
                className={cn(
                  'inline-flex items-center gap-2 h-8.5 px-3 rounded-full border text-[12px] font-semibold transition-colors cursor-pointer',
                  syncFlash
                    ? 'bg-[var(--cv-accent-soft)] border-[var(--cv-accent)] text-[var(--cv-accent)]'
                    : 'bg-[var(--cv-done-soft)] border-[var(--cv-done)]/35 text-[var(--cv-done)] hover:border-[var(--cv-done)]'
                )}
              >
                <span className="cv-pulse-ring relative w-2 h-2 rounded-full bg-current" />
                <span>{syncFlash || (config?.schedule.enabled ? `每晚 ${config.schedule.time} 自动穿透` : 'Agent 自动直连')}</span>
              </button>

              <Button
                variant="subtle"
                onClick={() => setShowHeatmap((s) => !s)}
                aria-expanded={showHeatmap}
                title="展开/折叠 84 天时间热力轨迹"
              >
                <CalendarRange className="w-3.5 h-3.5" />
                <span>时间轨迹</span>
              </Button>

              <Button variant="subtle" onClick={handleExportMd} title="导出当前视图为 Markdown">
                <Download className="w-3.5 h-3.5" />
                <span>导出 MD</span>
              </Button>

              <Button variant="subtle" onClick={() => setImportOpen(true)} title="备用手动补录 (Ctrl+I)">
                <Upload className="w-3.5 h-3.5" />
                <span>手动补录</span>
              </Button>
            </div>
          </header>

          {/* Update notifications are now delivered via the sleek floating UpdatePromptDialog (cancelable) */}

          {/* Unified Live Penetration & Batch Progress Ribbon (Only visible while Agent is actively working) */}
          <SyncLiveBanner progress={progress} liveStatus={syncLiveStatus} />

          {/* Main Reading Canvas */}
          <div
            ref={mainScrollRef}
            onScroll={(e) => {
              const scrolled = e.currentTarget.scrollTop > 420;
              if (scrolled !== showBackTop) setShowBackTop(scrolled);
            }}
            className="cv-scroller relative flex-1 overflow-y-auto px-6 py-4 pb-12 space-y-4"
          >
            <HeroDigest
              stats={stats}
              config={config}
              filters={filters}
              showHeatmap={showHeatmap}
              onUpdateFilters={updateFilters}
              onOpenHub={openHubTab}
              onOpenQuickDigest={() => void handleOpenQuickDigest()}
            />

            {/* Filter Ribbon with Motion Sliding Pills (Crisp 2-Row Layout) */}
            <section
              aria-label="多维筛选栏"
              className="cv-card-surface rounded-[14px] px-3.5 py-2.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <SegmentedControl
                    id="source-list"
                    ariaLabel="来源列表"
                    value={filters.source_list}
                    onChange={(v) => updateFilters({ source_list: v })}
                    options={[
                      { value: 'all', label: '全部' },
                      { value: '收藏', label: '收藏' },
                      { value: '喜爱', label: '喜爱' },
                      { value: '赞+藏', label: '赞+藏' },
                    ]}
                  />

                  <SegmentedControl
                    id="date-range"
                    ariaLabel="时间范围"
                    value={filters.date_range}
                    onChange={(v) => updateFilters({ date_range: v, day: '' })}
                    options={[
                      { value: 'all', label: '全部时间' },
                      { value: 'today', label: '今天' },
                      { value: '7d', label: '近7天' },
                      { value: '30d', label: '近30天' },
                      { value: 'older', label: '更早' },
                    ]}
                  />

                  <select
                    value={filters.date_field}
                    onChange={(e) => updateFilters({ date_field: e.target.value as 'collected_at' | 'published_at' })}
                    aria-label="时间维度"
                    className="h-8 px-2 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] cursor-pointer"
                  >
                    <option value="collected_at">按收藏日</option>
                    <option value="published_at">按原发日</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <Button
                    size="sm"
                    variant={selectionMode ? 'primary' : 'subtle'}
                    data-bulk-toggle="true"
                    onClick={() => {
                      setSelectionMode((v) => {
                        const next = !v;
                        if (!next) setBulkSelectedIds([]);
                        return next;
                      });
                    }}
                    className="h-8 px-2.5 text-[12px] gap-1"
                    title="勾选多张卡片批量释放视频空间、改分类或归档"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>{selectionMode ? `退出多选(${bulkSelectedIds.length})` : '多选管理'}</span>
                  </Button>

                  <select
                    value={filters.penetration_level}
                    onChange={(e) => updateFilters({ penetration_level: e.target.value })}
                    aria-label="穿透等级筛选"
                    className="h-8 px-2 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] cursor-pointer"
                  >
                    <option value="all">全部等级</option>
                    <option value="L4">L4 全息（帧+音文）</option>
                    <option value="L3">L3 音文穿透</option>
                    <option value="L2">L2 视觉关键帧</option>
                    <option value="L1">L1 轻量元数据</option>
                  </select>

                  <select
                    value={filters.min_rating}
                    onChange={(e) => updateFilters({ min_rating: e.target.value })}
                    aria-label="含金量筛选"
                    className="h-8 px-2 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] cursor-pointer"
                  >
                    <option value="0">全部星级</option>
                    <option value="5">仅 5★ 必看</option>
                    <option value="4">4★ 及以上</option>
                    <option value="3">3★ 及以上</option>
                  </select>

                  <label className="inline-flex items-center gap-1 text-[12px] text-[var(--cv-ink-2)] cursor-pointer select-none px-1">
                    <input
                      type="checkbox"
                      checked={filters.hide_ads}
                      onChange={(e) => updateFilters({ hide_ads: e.target.checked })}
                      className="w-3.5 h-3.5 cursor-pointer"
                    />
                    <span>去推广</span>
                  </label>

                  <select
                    value={filters.sort}
                    onChange={(e) => updateFilters({ sort: e.target.value })}
                    aria-label="排序方式"
                    className="h-8 px-2 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] cursor-pointer"
                  >
                    <option value="collected_desc">最新收藏</option>
                    <option value="published_desc">最新发布</option>
                    <option value="level_desc">穿透等级最高</option>
                    <option value="rating_desc">含金量最高</option>
                    <option value="digg_desc">点赞热度最高</option>
                    <option value="updated_desc">最近操作</option>
                  </select>
                </div>
              </div>

              {/* Content-Type Wrapping Pill Row + View Mode Switcher */}
              <div className="pt-2 border-t border-[var(--cv-border)] flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="内容体裁">
                  {(['all', ...CONTENT_TYPES] as const).map((t) => {
                    const active = filters.content_type === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => updateFilters({ content_type: t })}
                        className={cn(
                          'h-[27px] px-3 rounded-full text-[12px] border transition-colors cursor-pointer',
                          active
                            ? 'bg-[var(--cv-ink)] border-[var(--cv-ink)] text-[var(--cv-surface)] font-semibold'
                            : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-border-strong)] hover:text-[var(--cv-ink)]'
                        )}
                      >
                        {t === 'all' ? '全部体裁' : t}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="relative">
                    <button
                      type="button"
                      data-tour="viewing-focus"
                      onClick={() => setFocusPopoverOpen((o) => !o)}
                      title="选片口味：置顶想先看的分类/博主，或先收起暂不想看的内容（默认重启自动回归）"
                      className={cn(
                        'inline-flex items-center gap-1.5 h-[28px] px-2.5 rounded-full text-[11.5px] font-medium border transition-colors cursor-pointer',
                        snoozedRulesCount > 0 || pinnedRulesCount > 0 || focusPopoverOpen
                          ? 'bg-[var(--cv-accent-soft)] border-[var(--cv-accent)]/45 text-[var(--cv-accent)] font-semibold'
                          : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-border-strong)] hover:text-[var(--cv-ink)]'
                      )}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>
                        {snoozedRulesCount > 0 && pinnedRulesCount > 0
                          ? `置顶${pinnedRulesCount} · 收起${snoozedRulesCount}`
                          : snoozedRulesCount > 0
                            ? `已收起 ${snoozedRulesCount}`
                            : pinnedRulesCount > 0
                              ? `已置顶 ${pinnedRulesCount}`
                              : '选片口味'}
                      </span>
                    </button>

                    <ViewingFocusPopover
                      open={focusPopoverOpen}
                      onClose={() => setFocusPopoverOpen(false)}
                      state={viewingFocus}
                      stats={stats}
                      hiddenCountInView={focusResult.hiddenCount}
                      onSetPersistMode={(mode: ViewingFocusPersistMode) => {
                        updateViewingFocus((prev) => ({ ...prev, persistMode: mode }));
                        toast.success(
                          mode === 'session'
                            ? '已设为「下次重启自动回归原样」'
                            : '已设为「记住我的收起与置顶设置」'
                        );
                      }}
                      onToggleFocusPinnedOnly={() =>
                        updateViewingFocus((prev) => ({ ...prev, focusPinnedOnly: !prev.focusPinnedOnly }))
                      }
                      onToggleSnoozeCategory={handleToggleSnoozeCat}
                      onToggleSnoozeAuthor={handleToggleSnoozeAuth}
                      onTogglePinCategory={handleTogglePinCat}
                      onTogglePinAuthor={handleTogglePinAuth}
                      onClearSnoozedVideos={() => {
                        updateViewingFocus((prev) => ({ ...prev, snoozedVideoIds: [] }));
                        toast.success('已恢复全部单条略过的视频');
                      }}
                      onRestoreAllSnoozed={() => {
                        updateViewingFocus((prev) => restoreAllSnoozed(prev));
                        toast.success('已全部恢复显示');
                      }}
                      onResetAll={() => {
                        updateViewingFocus((prev) => resetAllFocus(prev));
                        toast.success('已清空全部选片偏好');
                      }}
                    />
                  </div>

                  <span className="text-[12px] text-[var(--cv-ink-muted)] tabular-nums">
                    共 {visibleItems.length} 条
                  </span>
                  <SegmentedControl
                    id="view-mode"
                    ariaLabel="视图模式"
                    value={view}
                    onChange={setView}
                    options={[
                      { value: 'grid', label: '卡片', icon: <LayoutGrid className="w-3.5 h-3.5" /> },
                      { value: 'table', label: '表格', icon: <List className="w-3.5 h-3.5" /> },
                      { value: 'timeline', label: '时间线', icon: <Calendar className="w-3.5 h-3.5" /> },
                    ]}
                  />
                </div>
              </div>

              {/* Subtle Snooze / Focus Recovery Strip when items are tucked away in current view */}
              {(focusResult.hiddenCount > 0 || (viewingFocus.focusPinnedOnly && focusResult.hiddenByPinFocus > 0)) && (
                <div className="pt-2 border-t border-dashed border-[var(--cv-border)] flex items-center justify-between gap-2 flex-wrap text-[11.5px] text-[var(--cv-ink-2)]">
                  <span className="inline-flex items-center gap-1.5">
                    <EyeOff className="w-3.5 h-3.5 text-[var(--cv-ink-muted)]" />
                    <span>
                      {focusResult.hiddenCount > 0 && `当前画面已先收起 ${focusResult.hiddenCount} 条`}
                      {focusResult.hiddenCount > 0 && viewingFocus.focusPinnedOnly && focusResult.hiddenByPinFocus > 0 && ' · '}
                      {viewingFocus.focusPinnedOnly && focusResult.hiddenByPinFocus > 0 && `仅看置顶偏爱（其余 ${focusResult.hiddenByPinFocus} 条已折叠）`}
                      <span className="text-[var(--cv-ink-muted)] ml-1.5">
                        · {viewingFocus.persistMode === 'session' ? '重启后自动回归原样' : '已设为持久记住'}
                      </span>
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setFocusPopoverOpen(true)}
                      className="text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] underline cursor-pointer"
                    >
                      调整保留开关
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateViewingFocus((prev) => ({
                          ...restoreAllSnoozed(prev),
                          focusPinnedOnly: false,
                        }));
                        toast.success('已恢复全部画面显示');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] font-semibold hover:opacity-85 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                      <span>一键全部恢复</span>
                    </button>
                  </span>
                </div>
              )}

              {/* Removable Active Filter Chips */}
              {activeChips.length > 0 && (
                <div className="pt-2 border-t border-dashed border-[var(--cv-border)] flex items-center gap-1.5 flex-wrap">
                  {activeChips.map((chip) => (
                    <span
                      key={chip.label}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]"
                    >
                      <span>{chip.label}</span>
                      <button
                        type="button"
                        onClick={chip.clear}
                        aria-label={`移除 ${chip.label}`}
                        className="hover:opacity-75 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="text-[12px] font-semibold text-[var(--cv-accent)] hover:underline px-1.5 cursor-pointer"
                  >
                    重置全部
                  </button>
                </div>
              )}

              {/* Smart Global Search Hint when active filters hide stronger matches */}
              {filters.q.trim() && globalMatchCount > items.length && (
                <div className="pt-2 border-t border-dashed border-[var(--cv-border)] flex items-center justify-between gap-3 flex-wrap text-[12px]">
                  <span className="text-[var(--cv-ink-2)]">
                    当前筛选范围内找到 <strong className="tabular-nums text-[var(--cv-ink)]">{items.length}</strong> 条，全库共有{' '}
                    <strong className="tabular-nums text-[var(--cv-accent)]">{globalMatchCount}</strong> 条包含「{filters.q.trim()}」
                  </span>
                  <button
                    type="button"
                    onClick={() => setFilters({ ...DEFAULT_FILTERS, q: filters.q })}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] text-[11.5px] font-semibold cursor-pointer hover:opacity-92 shadow-xs"
                  >
                    <Search className="w-3 h-3" />
                    <span>切换全库查看全部 {globalMatchCount} 条</span>
                  </button>
                </div>
              )}
            </section>

            {/* Main Viewport: Empty State / Grid / Table / Timeline */}
            {visibleItems.length === 0 ? (
              <motion.section
                data-tour="card-grid"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="cv-card-surface rounded-[18px] px-8 py-11 max-w-[720px] mx-auto my-5 text-center space-y-5"
              >
                {totalInDb === 0 ? (
                  <>
                    <div className="w-11 h-11 rounded-2xl bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] flex items-center justify-center mx-auto">
                      <Radio className="w-5 h-5" />
                    </div>
                    <div className="space-y-2">
                      <h2 className="font-editorial text-[21px] font-bold m-0">
                        ClipVault 已就绪 · 等待 Agent 自动送达首批总结
                      </h2>
                      <p className="text-[13.5px] text-[var(--cv-ink-2)] max-w-[500px] mx-auto m-0">
                        默认保持纯粹空库，绝不掺杂假数据。完成平台登录或接入豆包/AI Agent 后，所有视频总结会自动归类上墙，你只管轻松阅读。
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                      <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
                        <span className="font-mono-num text-[11px] font-bold text-[var(--cv-accent)]">01</span>
                        <div className="font-semibold text-[13px] mt-1">三套精装主题随心切</div>
                        <div className="text-[12px] text-[var(--cv-ink-muted)] mt-0.5">
                          左下角或 Ctrl+K 一键切换苹果液态玻璃、暖白纸感与黑色星空
                        </div>
                      </div>
                      <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
                        <span className="font-mono-num text-[11px] font-bold text-[var(--cv-accent)]">02</span>
                        <div className="font-semibold text-[13px] mt-1">Agent 无人值守直写</div>
                        <div className="text-[12px] text-[var(--cv-ink-muted)] mt-0.5">
                          CLI 离线直写或 inbox 目录监听，自动去重且保护你的批注
                        </div>
                      </div>
                      <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
                        <span className="font-mono-num text-[11px] font-bold text-[var(--cv-accent)]">03</span>
                        <div className="font-semibold text-[13px] mt-1">键盘连刷与实操闭环</div>
                        <div className="text-[12px] text-[var(--cv-ink-muted)] mt-0.5">
                          右侧弹性抽屉支持 J/K 连刷、时间码定位、步骤打勾与 MD 导出
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-center gap-2.5 flex-wrap">
                      <Button variant="primary" onClick={() => setHubOpen(true)}>
                        查看 Agent 自动直连配置
                      </Button>
                      <Button variant="subtle" onClick={() => void handleLoadDemo(true)}>
                        <Sparkles className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                        <span>点开内置 2.0 实机演示视频体验放映室</span>
                      </Button>
                    </div>
                  </>
                ) : focusResult.hiddenCount > 0 || (viewingFocus.focusPinnedOnly && focusResult.hiddenByPinFocus > 0) ? (
                  <div className="space-y-3">
                    <h2 className="font-editorial text-[19px] font-bold m-0">当前筛选下的视频都被你「先收起」啦</h2>
                    <p className="text-[13px] text-[var(--cv-ink-2)] m-0">
                      视频都完好保存在库里，不会影响后台继续收录。
                    </p>
                    <Button
                      variant="primary"
                      onClick={() =>
                        updateViewingFocus((prev) => ({ ...restoreAllSnoozed(prev), focusPinnedOnly: false }))
                      }
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>一键恢复全部显示</span>
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <h2 className="font-editorial text-[19px] font-bold m-0">当前筛选条件下暂无匹配内容</h2>
                    <p className="text-[13px] text-[var(--cv-ink-2)] m-0">
                      可以放宽时间范围、切换平台或重置筛选条件查看全部沉淀。
                    </p>
                    <Button variant="subtle" onClick={resetAllFilters}>
                      重置全部筛选
                    </Button>
                  </div>
                )}
              </motion.section>
            ) : view === 'table' ? (
              <div data-tour="card-grid" className="cv-card-surface cv-scroller rounded-[16px] overflow-x-auto">
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-[var(--cv-inset)] text-[var(--cv-ink-muted)] text-[11.5px] text-left border-b border-[var(--cv-border)]">
                      <th className="py-2.5 px-3.5 font-semibold">标题与核心结论</th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap">平台 / 领域</th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap">博主</th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap">含金量</th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap">热度</th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap">状态</th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap">收藏日</th>
                      <th className="py-2.5 px-3 font-semibold whitespace-nowrap">原片</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--cv-border)]">
                    {visibleItems.map((it) => {
                      const url = safeHttpUrl(it.url);
                      const likes = formatCompactNum(it.digg_count);
                      return (
                        <tr
                          key={it.id}
                          data-cat={it.category}
                          data-cat-slot={getCategorySlot(it.category)}
                          onClick={() => {
                            setDrawerFallbackItem(null);
                            setSelectedId(it.id);
                          }}
                          className="cat-tone hover:bg-[var(--cv-hover)] transition-colors cursor-pointer"
                        >
                          <td className="py-2.5 px-3.5 max-w-[360px]">
                            <div className="font-editorial font-bold text-[14px] text-[var(--cv-ink)] truncate">
                              {it.title}
                            </div>
                            <div className="text-[12px] text-[var(--cv-ink-muted)] truncate">{it.tldr}</div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold mr-1"
                              style={{ backgroundColor: 'var(--pigment)', color: 'var(--pigment-ink)' }}
                            >
                              {it.category}
                            </span>
                            <span className="text-[11.5px] text-[var(--cv-ink-muted)]">
                              {PLATFORM_META[it.platform]?.short}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-[var(--cv-ink-2)]">
                            {it.author ? `@${it.author}` : '-'}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap tabular-nums font-semibold" style={{ color: 'var(--pigment)' }}>
                            {it.rating > 0 ? `★ ${it.rating}.0` : '未评'}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-[var(--cv-ink-2)]">
                            {likes ? (
                              <span className="inline-flex items-center gap-1">
                                <Heart className="w-3 h-3 opacity-70" />
                                {likes}
                              </span>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-[12px] text-[var(--cv-ink-2)]">
                            {STATUS_LABELS[it.status] || it.status}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-[12px] text-[var(--cv-ink-muted)]">
                            {it.collected_at}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {url ? (
                              <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-0.5 text-[12px] text-[var(--cv-accent)] hover:underline"
                              >
                                <span>原片</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : (
                              '-'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : view === 'timeline' ? (
              <LayoutGroup>
                <div data-tour="card-grid" className="space-y-6">
                  {timelineGroups.map(([day, group]) => (
                    <section key={day} className="space-y-3">
                      <div className="flex items-center gap-3">
                        <span className="font-editorial text-[15.5px] font-bold tabular-nums text-[var(--cv-ink)]">
                          {day}
                        </span>
                        <span className="text-[11.5px] text-[var(--cv-ink-muted)]">{group.length} 条</span>
                        <div className="flex-1 h-px bg-[var(--cv-border)]" />
                      </div>
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(336px,1fr))] gap-4">
                        {group.map((it, idx) => (
                          <VideoCard
                            key={it.id}
                            index={idx}
                            item={it}
                            selected={it.id === selectedId}
                            selectionMode={selectionMode}
                            bulkSelected={bulkSelectedIds.includes(it.id)}
                            onToggleBulkSelect={handleToggleBulkSelect}
                            isFreshArrival={freshIds.has(it.id)}
                            isPinned={focusResult.pinnedIds.has(it.id)}
                            isDistilled={Boolean(stats?.distillery_stats?.distilled_video_keys?.includes(it.video_key) || stats?.distillery_stats?.distilled_video_ids?.includes(it.id))}
                            onOpen={handleOpenVideoCard}
                            onToggleStar={handleToggleStarCard}
                            onQuickStatus={handleQuickStatusCard}
                            onFilterAuthor={handleFilterAuthorCard}
                            onSnoozeVideo={handleToggleSnoozeVideoItem}
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              </LayoutGroup>
            ) : (
              <div data-tour="card-grid" className="grid grid-cols-[repeat(auto-fill,minmax(336px,1fr))] gap-4">
                {visibleItems.map((it, idx) => (
                  <VideoCard
                    key={it.id}
                    index={idx}
                    item={it}
                    selected={it.id === selectedId}
                    selectionMode={selectionMode}
                    bulkSelected={bulkSelectedIds.includes(it.id)}
                    onToggleBulkSelect={handleToggleBulkSelect}
                    isFreshArrival={freshIds.has(it.id)}
                    isPinned={focusResult.pinnedIds.has(it.id)}
                    isDistilled={Boolean(stats?.distillery_stats?.distilled_video_keys?.includes(it.video_key) || stats?.distillery_stats?.distilled_video_ids?.includes(it.id))}
                    onOpen={handleOpenVideoCard}
                    onToggleStar={handleToggleStarCard}
                    onQuickStatus={handleQuickStatusCard}
                    onFilterAuthor={handleFilterAuthorCard}
                    onSnoozeVideo={handleToggleSnoozeVideoItem}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Gentle Q-Bounce Back-to-Top Floating Button when scrolling deep into the vault */}
          <AnimatePresence>
            {showBackTop && !creatorZoneOpen && !compoundStudioOpen && selectedId === null && (
              <motion.button
                key="cv-back-to-top"
                type="button"
                initial={{ opacity: 0, y: 16, scale: 0.82 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.85 }}
                whileHover={{ y: -2, scale: 1.08 }}
                whileTap={{ scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 420, damping: 22 }}
                onClick={() => mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
                title="回到顶部"
                aria-label="回到顶部"
                className="cv-chrome fixed bottom-24 right-6 z-30 w-10 h-10 rounded-full border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)]/92 text-[var(--cv-ink)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] shadow-lg flex items-center justify-center cursor-pointer"
              >
                <ArrowUp className="w-4 h-4" />
              </motion.button>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Immersive Apple Cover Flow Creator Zone (Left = Newest, Right = Oldest) */}
      <AnimatePresence>
        {creatorZoneOpen && (
          <React.Suspense fallback={null}>
            <CreatorZoneView
              stats={stats}
              initialCreatorId={creatorZoneInitId}
              fxMode={fxMode}
              backgroundPaused={selectedId !== null}
              snoozedVideoIds={viewingFocus.snoozedVideoIds}
              onToggleSnoozeVideo={handleToggleSnoozeVideoItem}
              onRestoreSnoozedVideos={() => {
                updateViewingFocus((prev) => ({ ...prev, snoozedVideoIds: [] }));
                toast.success('已恢复显示略过的视频');
              }}
              onToggleStarVideo={async (it) => {
                await handlePatchItem(it.id, { starred: !it.starred });
              }}
              onExit={() => {
                setCreatorZoneOpen(false);
                setDrawerListOverride(null);
              }}
              onOpenItem={(it, list) => {
                setDrawerListOverride(list);
                setDrawerFallbackItem(it);
                setSelectedId(it.id);
              }}
              onRefreshVault={fetchAll}
            />
          </React.Suspense>
        )}
      </AnimatePresence>

      {/* v3.0 Isolated Compound Video Studio (复利视频工作站 · 对标博主与爆款拆解隔离区) */}
      <AnimatePresence>
        {compoundStudioOpen && (
          <React.Suspense fallback={null}>
            <CompoundStudioView
              fxMode={fxMode}
              integration={integration}
              onExit={() => {
                setCompoundStudioOpen(false);
                setDrawerListOverride(null);
              }}
              onOpenItem={(it, list) => {
                setDrawerListOverride(list);
                setDrawerFallbackItem(it);
                setSelectedId(it.id);
              }}
              onRefreshVault={fetchAll}
            />
          </React.Suspense>
        )}
      </AnimatePresence>

      {/* Personal Knowledge Distillery (个人知识沉淀池 · 永久独立资产域) */}
      <AnimatePresence>
        {distilleryOpen && (
          <motion.div
            key="cv-distillery-overlay"
            initial={{ opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.985 }}
            transition={{ duration: fxMode === 'basic' ? 0.1 : 0.22 }}
            className="fixed inset-0 z-40"
          >
            <React.Suspense fallback={null}>
              <DistilleryView
                initialNoteId={distilleryInitNoteId}
                fxMode={fxMode}
                onParticleTrigger={handleParticleTrigger}
                onExit={() => {
                  setDistilleryOpen(false);
                  setDistilleryInitNoteId(null);
                }}
                onJumpToVideo={async (vid) => {
                  const fresh = await api.getItem(vid).catch(() => null);
                  if (fresh) {
                    setDrawerFallbackItem(fresh);
                    setSelectedId(fresh.id);
                  } else {
                    toast.info('该原视频已释放或移除，你的沉淀笔记已安全保存在这里');
                  }
                }}
                onNotesChanged={async () => {
                  await fetchAll();
                  void refreshStorage();
                }}
                onOpenExternal={(url) => {
                  const desktop = (window as unknown as { clipvaultDesktop?: { openExternal?: (u: string) => void } }).clipvaultDesktop;
                  if (desktop?.openExternal) desktop.openExternal(url);
                  else window.open(url, '_blank', 'noopener,noreferrer');
                }}
              />
            </React.Suspense>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Dual-Pane Cinema Study Studio */}
      {drawerMounted && (
        <React.Suspense fallback={null}>
          <ReadingDrawer
            item={selectedItem}
            initialSeekSec={activeSeekSec}
            positionLabel={positionLabel}
            tourActive={tourPhase === 'tour' || tourPhase === 'demo-cleanup'}
            fxMode={fxMode}
            onParticleTrigger={handleParticleTrigger}
            followedCreators={stats?.followed_creators ?? []}
            onToggleFollowCreator={handleToggleFollowCreator}
            onOpenCreatorZone={handleOpenCreatorZone}
            isSnoozed={Boolean(selectedItem && viewingFocus.snoozedVideoIds.includes(selectedItem.id))}
            onToggleSnoozeVideo={handleToggleSnoozeVideoItem}
            onMoveToBenchmark={handleMoveVideoToBenchmark}
            onMoveToVault={handleMoveVideoToVault}
            onDeconstructUpdated={handleDeconstructUpdated}
            distilledNotes={distilledNotes}
            onDistilledNoteSaved={async () => {
              await fetchAll();
            }}
            onOpenDistillery={(noteId) => handleOpenDistillery(noteId ?? null)}
            onReleaseVideoMedia={handleReleaseVideoMedia}
            onClose={() => {
              const closingDemo = Boolean(selectedItem?.is_demo);
              setSelectedId(null);
              setActiveSeekSec(null);
              setDrawerFallbackItem(null);
              if (!creatorZoneOpen && !compoundStudioOpen) setDrawerListOverride(null);
              if (closingDemo && demoOpenedForTourRef.current && (tourPhase === 'closed' || tourPhase === 'tour')) {
                setTourPhase('demo-cleanup');
                return;
              }
              if (pendingStarPromptRef.current && !starPromptedRef.current) {
                pendingStarPromptRef.current = false;
                starPromptedRef.current = true;
                window.setTimeout(() => setStarDialogOpen(true), 450);
              }
            }}
            onStep={handleStepDrawer}
            onPatch={handlePatchItem}
            onVideoCached={(updated, nextStorage) => {
              setItems((prev) => prev.map((it) => (it.id === updated.id ? { ...it, ...updated } : it)));
              setDrawerListOverride((prev) => (prev ? prev.map((it) => (it.id === updated.id ? { ...it, ...updated } : it)) : prev));
              if (drawerFallbackItem?.id === updated.id) setDrawerFallbackItem(updated);
              if (nextStorage) setStorage(nextStorage);
              else void refreshStorage();
            }}
            onHardDelete={handleHardDelete}
            onJumpRelated={handleJumpRelated}
          />
        </React.Suspense>
      )}

      {/* Raycast/Linear Ctrl+K Command Palette */}
      {cmdMounted && (
        <React.Suspense fallback={null}>
          <CommandPalette
            open={cmdOpen}
            onOpenChange={setCmdOpen}
            items={items}
            onSelectItem={(id) => {
              setDrawerFallbackItem(null);
              setSelectedId(id);
            }}
            onThemeChange={(t) => {
              setTheme(t);
              const names: Record<ThemeId, string> = {
                'liquid-glass': '苹果液态玻璃',
                'warm-paper': '高级暖白纸感',
                'starry-obsidian': '黑色星空',
              };
              toast.success(`已切换至「${names[t]}」`);
            }}
            onUpdateFilters={updateFilters}
            onOpenPlatformHub={() => setHubOpen(true)}
            onOpenImport={() => setImportOpen(true)}
            onExportMd={handleExportMd}
          />
        </React.Suspense>
      )}

      {/* Platform Hub & Strategy & Penetration Reports Modal */}
      {hubMounted && (
        <React.Suspense fallback={null}>
          <PlatformHubModal
            open={hubOpen}
            defaultTab={hubTab}
            onOpenChange={setHubOpen}
            stats={stats}
            config={config}
            integration={integration}
            onSaveConfig={handleSaveConfig}
          />
        </React.Suspense>
      )}

      {/* Floating Multi-Select Bulk Action Bar */}
      <BulkActionBar
        selectedIds={bulkSelectedIds}
        totalVisible={visibleItems.length}
        selectedWithVideoCount={
          visibleItems.filter((it) => bulkSelectedIds.includes(it.id) && Boolean(it.local_video_path) && !it.is_demo).length
        }
        categories={(stats?.categories ?? []).map((c) => c.name)}
        busy={bulkBusy}
        onSelectAllVisible={() => setBulkSelectedIds(visibleItems.map((it) => it.id))}
        onClearSelection={() => setBulkSelectedIds([])}
        onExitSelectionMode={() => {
          setSelectionMode(false);
          setBulkSelectedIds([]);
        }}
        onBatchAction={handleBulkAction}
      />

      {/* Window-Wide Drag-and-Drop Overlay for WeChat Channels / Local MP4 */}
      <ChannelsDropOverlay onUploaded={() => void fetchAll()} />

      {/* Backup Manual Import Modal */}
      {importMounted && (
        <React.Suspense fallback={null}>
          <ImportModal
            open={importOpen}
            onOpenChange={setImportOpen}
            onImported={async () => {
              await fetchAll();
            }}
          />
        </React.Suspense>
      )}

      {/* Bottom-Left Settings, Storage Guard, Guide, Style Memory & Version Modal */}
      {settingsMounted && (
        <React.Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            defaultTab={settingsTab}
            onOpenChange={setSettingsOpen}
            theme={theme}
            onThemeChange={(t) => {
              setTheme(t);
              const names: Record<ThemeId, string> = {
                'liquid-glass': '苹果液态玻璃',
                'warm-paper': '高级暖白纸感',
                'starry-obsidian': '黑色星空',
              };
              toast.success(`已切换至「${names[t]}」`);
            }}
            fxMode={fxMode}
            onFxModeChange={(m) => {
              setFxMode(m);
              const names: Record<VisualEffectsMode, string> = {
                basic: '普通效果（极速低负载）',
                smooth: '流畅效果（均衡推荐）',
                particle: '粒子特效（双栏彩色粒子聚散）',
              };
              toast.success(`动效档位已切换为「${names[m]}」`);
            }}
            onPreviewParticles={handlePreviewParticles}
            config={config}
            storage={storage}
            onSaveConfig={handleSaveConfig}
            onRefreshStorage={refreshStorage}
            integration={integration}
            updateInfo={updateInfo}
            onCheckUpdate={refreshUpdate}
            onToggleUpdateAutoPush={handleToggleUpdateAutoPush}
            onPreviewUpdatePush={() => setUpdatePreviewOpen(true)}
            onOpenPenetrationReports={() => {
              setHubTab('reports');
              setHubOpen(true);
            }}
            feedbackStatus={feedbackStatus}
            onOpenStarDialog={() => {
              setSettingsOpen(false);
              window.setTimeout(() => setStarDialogOpen(true), 120);
            }}
            onStartTour={handleStartTour}
            onLaunchDemoVideo={() => void handleLoadDemo(true)}
            onOpenAiEditing={() => setAiEditingOpen(true)}
          />
        </React.Suspense>
      )}

      {/* Global Open AI Editing Tools Hub (Doubao/Codex, AduDirector, Remotion/FFmpeg, Jianying) */}
      {aiEditingMounted && (
        <React.Suspense fallback={null}>
          <AiEditingHandoffModal
            open={aiEditingOpen}
            context={{ kind: 'setup' }}
            onClose={() => setAiEditingOpen(false)}
            onOpenExternal={openExternalLink}
          />
        </React.Suspense>
      )}

      {/* First-Run / On-Demand Pink-Heart Spotlight Onboarding & Post-Demo Cleanup Prompt */}
      {tourMounted && (
        <React.Suspense fallback={null}>
          <OnboardingGuide
            phase={tourPhase}
            mode={tourMode}
            stepIndex={tourStepIndex}
            onChooseMode={(m) => handleStartTour(m)}
            onSkip={handleSkipTour}
            onStepChange={setTourStepIndex}
            onFinishTour={handleFinishTour}
            onCloseDemoAndClear={async () => {
              setTourPhase('closed');
              await handleClearDemo();
            }}
            onKeepDemo={() => {
              demoOpenedForTourRef.current = false;
              setTourPhase('closed');
              toast.info('已为你保留演示视频，随时可在侧栏底部一键清空');
            }}
            onEnsureDemoCinema={handleEnsureDemoCinemaForTour}
            onEnsureMainView={handleEnsureMainViewForTour}
          />
        </React.Suspense>
      )}

      {/* Native <dialog> + <input type="range"> 1-5 Star Rating & GitHub Star / Complaint Modal */}
      {starMounted && (
        <React.Suspense fallback={null}>
          <StarFeedbackDialog
            open={starDialogOpen}
            onOpenChange={setStarDialogOpen}
            feedback={feedbackStatus}
            onFeedbackUpdated={setFeedbackStatus}
          />
        </React.Suspense>
      )}

      {/* 3-Minute Quick Digest Inbox Triage Modal */}
      {quickDigestMounted && (
        <React.Suspense fallback={null}>
          <QuickDigestModal
            open={quickDigestOpen}
            onOpenChange={setQuickDigestOpen}
            inboxItems={quickDigestItems}
            onPatch={async (id, patch) => {
              await handlePatchItem(id, patch);
              if (patch.status && patch.status !== 'inbox') {
                setQuickDigestItems((prev) => prev.filter((it) => it.id !== id));
              }
            }}
            onOpenCinema={(it, seekSec) => {
              setQuickDigestOpen(false);
              setDrawerFallbackItem(it);
              setActiveSeekSec(seekSec ?? null);
              setSelectedId(it.id);
            }}
          />
        </React.Suspense>
      )}

      {/* Sleek Floating Auto-Update Push Card (with Cancel Auto-Push & Skip Version) */}
      {updateMounted && (
        <React.Suspense fallback={null}>
          <UpdatePromptDialog
            open={updateDialogOpen}
            updateInfo={updateInfo}
            previewMode={updatePreviewOpen && !(updateInfo?.has_update)}
            onCloseSession={() => {
              setUpdatePreviewOpen(false);
              setUpdateBannerHidden(true);
            }}
            onSkipVersion={async (ver) => {
              setUpdatePreviewOpen(false);
              setUpdateBannerHidden(true);
              if (updateInfo?.has_update) {
                await api.dismissUpdate(ver).catch(() => {});
                setUpdateInfo((prev) => (prev ? { ...prev, should_prompt: false, dismissed_version: ver } : prev));
              }
              toast.info(`已跳过 v${ver} 更新提醒，随时可在「设置 → 版本与更新」手动检测`);
            }}
            onDisableAutoPush={() => void handleToggleUpdateAutoPush(false)}
            onOpenExternal={openExternalLink}
            onOpenAboutSettings={() => {
              setUpdatePreviewOpen(false);
              setSettingsTab('about');
              setSettingsOpen(true);
            }}
          />
        </React.Suspense>
      )}

      {/* Apple / HarmonyOS-Style Iridescent Dual-Pane Fluid Micro-Sand Engine (Pre-warmed in particle mode, 0% idle cost) */}
      {particleMounted && (
        <React.Suspense fallback={null}>
          <CinemaParticleField ref={particleFieldRef} enabled={fxMode === 'particle'} />
        </React.Suspense>
      )}
    </>
  );
}
