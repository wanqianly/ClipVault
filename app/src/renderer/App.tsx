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
  type ReaderProfile,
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
import { formatVersionIterationLabel } from './lib/buildMeta';
import { SegmentedControl } from './components/ui/segmented-control';
import { Sidebar } from './components/Sidebar';
import { HeroDigest } from './components/HeroDigest';
import { VideoCard } from './components/VideoCard';
import { VaultFilterBar } from './components/VaultFilterBar';
import { VaultViewport } from './components/VaultViewport';
import {
  getFxPreferences,
  hasAnyParticleScene,
  resolveSceneFx,
  useFxPreferencesValue,
} from './lib/fxPreferences';
import type { CinemaParticleHandle, CinemaParticleTrigger, ParticleRect, RawBgraBitmap } from './components/CinemaParticleField';
import type { SettingsTabId } from './components/SettingsModal';
import { BulkActionBar } from './components/BulkActionBar';
import { ChannelsDropOverlay } from './components/ChannelsDropOverlay';
import { SyncLiveBanner } from './components/SyncLiveBanner';
import { ViewingFocusPopover } from './components/ViewingFocusPopover';
import type { OnboardingMode } from './components/OnboardingGuide';
import {
  findMotionTarget,
  getLastPointerOrigin,
  measureFinalLayoutRect,
  pulseMotionElement,
  rememberMotionOrigin,
} from './lib/motionOrigin';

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
const ClipProHubModal = React.lazy(() =>
  import('./components/ClipProHubModal').then((m) => ({ default: m.ClipProHubModal }))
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
  const [readerProfile, setReaderProfile] = React.useState<ReaderProfile | null>(null);

  const [selectedId, setSelectedId] = React.useState<number | null>(null);
  const [drawerFallbackItem, setDrawerFallbackItem] = React.useState<VideoItem | null>(null);
  const [drawerDetailItem, setDrawerDetailItem] = React.useState<VideoItem | null>(null);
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
  const [vaultRevision, setVaultRevision] = React.useState(0);
  const [recentDeletedIds, setRecentDeletedIds] = React.useState<number[]>([]);
  const bumpVaultRevision = React.useCallback(() => setVaultRevision((n) => n + 1), []);
  const [aiEditingOpen, setAiEditingOpen] = React.useState(false);
  const [clipProHubOpen, setClipProHubOpen] = React.useState(false);
  const clipProHubMounted = useStickyMounted(clipProHubOpen);
  const [distilledNotes, setDistilledNotes] = React.useState<DistilledNote[]>([]);
  const [drawerListOverride, setDrawerListOverride] = React.useState<VideoItem[] | null>(null);
  const [progress, setProgress] = React.useState<PenetrationProgress | null>(null);
  const [syncLiveStatus, setSyncLiveStatus] = React.useState<SyncLiveStatus | null>(null);
  const [activeSeekSec, setActiveSeekSec] = React.useState<number | null>(null);
  const [selectionMode, setSelectionMode] = React.useState(false);
  const [bulkSelectedIds, setBulkSelectedIds] = React.useState<number[]>([]);
  const effectiveBulkSelectedRef = React.useRef<number[]>([]);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [updateInfo, setUpdateInfo] = React.useState<UpdateCheckResult | null>(null);
  const [updateBannerHidden, setUpdateBannerHidden] = React.useState(false);
  const [updatePreviewOpen, setUpdatePreviewOpen] = React.useState(false);
  const [feedbackStatus, setFeedbackStatus] = React.useState<FeedbackStatus | null>(null);
  const [starDialogOpen, setStarDialogOpen] = React.useState(false);
  const [quickDigestOpen, setQuickDigestOpen] = React.useState(false);
  const [quickDigestItems, setQuickDigestItems] = React.useState<VideoItem[]>([]);
  const [quickDigestLoading, setQuickDigestLoading] = React.useState(false);
  const itemsRef = React.useRef<VideoItem[]>(items);
  itemsRef.current = items;
  const drawerFallbackIdRef = React.useRef<number | null>(null);
  drawerFallbackIdRef.current = drawerFallbackItem?.id ?? null;

  const handleOpenQuickDigest = React.useCallback(async () => {
    rememberMotionOrigin('quick-digest');
    const localInbox = itemsRef.current.filter((it) => !it.is_demo && it.status === 'inbox');
    setQuickDigestItems(localInbox);
    setQuickDigestLoading(true);
    setQuickDigestOpen(true);
    try {
      const fresh = await api.listItems({ ...DEFAULT_FILTERS, status: 'inbox' }, { compact: true });
      setQuickDigestItems(fresh.items.filter((it) => !it.is_demo && it.status === 'inbox'));
    } catch {
      // Keep local snapshot if offline
    } finally {
      setQuickDigestLoading(false);
    }
  }, []);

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

  const viewingFocusRef = React.useRef(viewingFocus);
  viewingFocusRef.current = viewingFocus;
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

  const fxPrefs = useFxPreferencesValue();
  const anyParticleEnabled = hasAnyParticleScene(fxMode, fxPrefs);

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
    (rect?: ParticleRect | null, shellEl?: HTMLElement | null, styleOverride?: 'classic' | 'experimental') => {
      restorePreviewShell();
      const prefs = getFxPreferences();
      const previewStyle =
        styleOverride ??
        (prefs.scenes.drawer === 'experimental' || prefs.scenes.modals === 'experimental'
          ? 'experimental'
          : 'classic');
      const isDark = theme === 'starry-obsidian';
      const accentHex = theme === 'warm-paper' ? '#EA580C' : isDark ? '#A78BFA' : '#0071E3';
      const desktop = (
        window as unknown as {
          clipvaultDesktop?: { captureRect?: (r: ParticleRect) => Promise<RawBgraBitmap | null> };
        }
      ).clipvaultDesktop;

      const runSequence = (rawBitmap: RawBgraBitmap | null) => {
        const originPt = getLastPointerOrigin();
        const finalRect = measureFinalLayoutRect(shellEl) || rect;
        if (shellEl && rawBitmap) {
          previewShellRef.current = shellEl;
          shellEl.style.opacity = '0';
        }
        if (previewStyle === 'classic') {
          particleFieldRef.current?.trigger({
            mode: 'close',
            rect: finalRect,
            radius: 18,
            accentHex,
            isDark,
            rawBitmap: rawBitmap || undefined,
            layout: 'modal',
            durationMs: 700,
          });
          previewTimerRef.current = window.setTimeout(() => {
            previewTimerRef.current = null;
            particleFieldRef.current?.trigger({
              mode: 'classic-open',
              rect: finalRect,
              radius: 18,
              accentHex,
              isDark,
              rawBitmap: rawBitmap || undefined,
              revealEl: shellEl && rawBitmap ? shellEl : undefined,
              layout: 'modal',
              durationMs: 660,
            });
          }, 710);
          return;
        }
        particleFieldRef.current?.trigger({
          mode: 'return',
          rect: finalRect,
          radius: 18,
          accentHex,
          isDark,
          target: { x: originPt.x, y: originPt.y },
          rawBitmap: rawBitmap || undefined,
          layout: 'modal',
          durationMs: 700,
        });
        previewTimerRef.current = window.setTimeout(() => {
          previewTimerRef.current = null;
          particleFieldRef.current?.trigger({
            mode: 'open',
            rect: finalRect,
            radius: 18,
            accentHex,
            isDark,
            origin: { x: originPt.x, y: originPt.y },
            rawBitmap: rawBitmap || undefined,
            revealEl: shellEl && rawBitmap ? shellEl : undefined,
            layout: 'modal',
            durationMs: 640,
          });
        }, 710);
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
    api.getStyleMemory()
      .then((sm) => {
        if (sm?.reader_profile) setReaderProfile(sm.reader_profile);
      })
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    try {
      localStorage.setItem('clipvault-view', view);
    } catch {}
  }, [view]);

  const filtersRef = React.useRef(filters);
  filtersRef.current = filters;
  const itemsAbortRef = React.useRef<AbortController | null>(null);
  const itemsReqSeqRef = React.useRef(0);
  const sseRefreshTimerRef = React.useRef<number | null>(null);
  const freshTimerRef = React.useRef<number | null>(null);
  const syncFlashTimerRef = React.useRef<number | null>(null);

  const fetchItemsOnly = React.useCallback(async (overrideFilters?: FilterState) => {
    const activeFilters = overrideFilters ?? filtersRef.current;
    itemsAbortRef.current?.abort();
    const ctrl = new AbortController();
    itemsAbortRef.current = ctrl;
    const seq = ++itemsReqSeqRef.current;
    try {
      const itemsRes = await api.listItems(activeFilters, { compact: true, signal: ctrl.signal });
      if (seq !== itemsReqSeqRef.current) return;
      setItems(itemsRes.items || []);
      setGlobalMatchCount(itemsRes.global_match_count ?? (itemsRes.items?.length || 0));
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      throw err;
    }
  }, []);

  const fetchVaultMeta = React.useCallback(async () => {
    const [statsRes, notesRes] = await Promise.all([
      api.getStats(),
      api.listDistilledNotes().catch(() => ({ ok: true, notes: [] as DistilledNote[], total: 0 })),
    ]);
    setStats(statsRes);
    setDistilledNotes(notesRes.notes || []);
  }, []);

  const fetchAll = React.useCallback(
    async (overrideFilters?: FilterState) => {
      await Promise.all([fetchItemsOnly(overrideFilters), fetchVaultMeta()]);
    },
    [fetchItemsOnly, fetchVaultMeta]
  );

  // Initial load of stats + distilled notes once; subsequent filter typing ONLY re-queries items!
  React.useEffect(() => {
    void fetchVaultMeta().catch(() => {});
    // Preload ReadingDrawer chunk during idle time so first card click opens with zero Suspense stall
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
      .requestIdleCallback;
    const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
    if (typeof ric === 'function') {
      const id = ric(() => void import('./components/ReadingDrawer').catch(() => {}), { timeout: 1200 });
      return () => cic?.(id);
    }
    const tid = window.setTimeout(() => void import('./components/ReadingDrawer').catch(() => {}), 1200);
    return () => window.clearTimeout(tid);
  }, [fetchVaultMeta]);

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      fetchItemsOnly(filters).catch((err) => {
        if ((err as { name?: string })?.name !== 'AbortError') toast.error(err.message);
      });
    }, filters.q ? 160 : 0);
    return () => window.clearTimeout(t);
  }, [filters, fetchItemsOnly]);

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
      rememberMotionOrigin('settings');
      setSettingsTab('platforms');
      setSettingsOpen(true);
      return;
    }
    rememberMotionOrigin('hub');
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
          if (freshTimerRef.current !== null) window.clearTimeout(freshTimerRef.current);
          freshTimerRef.current = window.setTimeout(() => {
            freshTimerRef.current = null;
            setFreshIds(new Set());
          }, 2500);
        }
        const silentReasons = new Set([
          'demo_load',
          'demo_clear',
          'video_cached',
          'storage_pruned',
          'item_deleted',
          'batch_delete',
          'batch_status',
          'batch_category',
          'batch_release_media',
          'batch_to_benchmark',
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
            if (syncFlashTimerRef.current !== null) window.clearTimeout(syncFlashTimerRef.current);
            syncFlashTimerRef.current = window.setTimeout(() => {
              syncFlashTimerRef.current = null;
              setSyncFlash(null);
            }, 3200);
          }
        }
      } catch {}
      if (sseRefreshTimerRef.current !== null) window.clearTimeout(sseRefreshTimerRef.current);
      sseRefreshTimerRef.current = window.setTimeout(() => {
        sseRefreshTimerRef.current = null;
        fetchAll().catch(() => {});
        bumpVaultRevision();
        void refreshStorage();
      }, 320);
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
    return () => {
      es.close();
      if (sseRefreshTimerRef.current !== null) window.clearTimeout(sseRefreshTimerRef.current);
      if (freshTimerRef.current !== null) window.clearTimeout(freshTimerRef.current);
      if (syncFlashTimerRef.current !== null) window.clearTimeout(syncFlashTimerRef.current);
    };
  }, [fetchAll, refreshStorage, bumpVaultRevision]);

  // Global keyboard shortcuts: Ctrl+K (Command Palette), Ctrl+I (Import), Ctrl+, (Settings)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (tourPhase !== 'closed') return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || (document.activeElement as HTMLElement | null)?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
        if (isTyping) return;
        e.preventDefault();
        setImportOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tourPhase]);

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
      setDrawerListOverride((prev) => {
        if (!prev) return prev;
        if (patch.status === 'trash' && (creatorZoneOpen || compoundStudioOpen)) {
          return prev.filter((it) => it.id !== id);
        }
        return prev.map((it) => (it.id === id ? { ...it, ...updated } : it));
      });
      setDrawerDetailItem((prev) => (prev?.id === id ? { ...prev, ...updated } : prev));
      if (drawerFallbackIdRef.current === id) setDrawerFallbackItem(updated);
      if (patch.status !== undefined) {
        await fetchAll();
      } else {
        await fetchVaultMeta();
      }
      bumpVaultRevision();
      return updated;
    },
    [fetchAll, fetchVaultMeta, creatorZoneOpen, compoundStudioOpen, bumpVaultRevision]
  );

  const handleHardDelete = React.useCallback(
    async (id: number) => {
      const res = await api.deleteItem(id);
      setItems((prev) => prev.filter((it) => it.id !== id));
      setSelectedId(null);
      setDrawerFallbackItem(null);
      setDrawerDetailItem(null);
      setDrawerListOverride((prev) => (prev ? prev.filter((it) => it.id !== id) : prev));
      setRecentDeletedIds([id]);
      bumpVaultRevision();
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
    [fetchAll, refreshStorage, bumpVaultRevision]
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
      bumpVaultRevision();
      const mb = ((res.freed_bytes || 0) / (1024 * 1024)).toFixed(1);
      toast.success(`已释放本地视频缓存（腾出 ${mb} MB），文字卡片与沉淀笔记完整保留`);
    },
    [drawerFallbackItem?.id, refreshStorage, bumpVaultRevision]
  );

  const handleLoadDemo = React.useCallback(
    async (openCinema = true) => {
      const res = await api.loadDemo();
      await fetchAll();
      bumpVaultRevision();
      if (openCinema && res.demo_item) {
        demoOpenedForTourRef.current = true;
        setCreatorZoneOpen(false);
        setCompoundStudioOpen(false);
        setDistilleryOpen(false);
        setDrawerFallbackItem(res.demo_item);
        setSelectedId(res.demo_item.id);
      } else {
        toast.success('已载入内置演示视频，点开即可体验双栏放映室');
      }
      return res.demo_item ?? null;
    },
    [fetchAll, bumpVaultRevision]
  );

  const handleClearDemo = React.useCallback(async () => {
    const res = await api.clearDemo();
    demoOpenedForTourRef.current = false;
    setSelectedId(null);
    setDrawerFallbackItem(null);
    toast.success(`已关闭并移除演示视频（共 ${res.deleted} 条），知识库保持清爽`);
    await fetchAll();
    bumpVaultRevision();
  }, [fetchAll, bumpVaultRevision]);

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
      const cur = viewingFocusRef.current;
      const alreadySnoozed = cur.snoozedVideoIds.includes(target.id);
      updateViewingFocus((prev) => toggleSnoozeVideo(prev, target.id));
      if (alreadySnoozed) {
        toast.success(`已恢复显示《${target.title.slice(0, 18)}》`);
      } else {
        const modeHint = cur.persistMode === 'session' ? '下次重启自动复原' : '已按设置记住';
        toast.success(`已先收起《${target.title.slice(0, 18)}》（${modeHint}）`, {
          action: {
            label: '撤销',
            onClick: () => updateViewingFocus((prev) => toggleSnoozeVideo(prev, target.id)),
          },
        });
      }
    },
    [updateViewingFocus]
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
    rememberMotionOrigin('drawer');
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
      const targetIds = effectiveBulkSelectedRef.current;
      if (!targetIds.length || bulkBusy) return;
      setBulkBusy(true);
      try {
        // Trigger v3.5 directional particle & Q-bounce feedback for bulk trash / benchmark / delete
        const firstCardHit = findMotionTarget(`video:${targetIds[0]}`);
        const fallbackBar = document.querySelector<HTMLElement>('[data-bulk-action-bar="true"]')?.getBoundingClientRect();
        const srcRect =
          firstCardHit?.rect ??
          (fallbackBar && fallbackBar.width > 20
            ? { left: fallbackBar.left, top: fallbackBar.top, width: fallbackBar.width, height: fallbackBar.height }
            : null);
        const isDark = theme === 'starry-obsidian';

        const actionFx = resolveSceneFx(fxMode, getFxPreferences(), 'actions');
        if (payload.action === 'status' && payload.status === 'trash') {
          const trashHit = findMotionTarget('trash');
          if (actionFx.mode === 'particle' && actionFx.particleStyle === 'experimental' && srcRect) {
            handleParticleTrigger({
              mode: 'trash',
              rect: srcRect,
              radius: 14,
              accentHex: '#F43F5E',
              isDark,
              target: trashHit?.point ?? { x: 112, y: 420 },
              targetEl: trashHit?.el,
              targetKey: 'trash',
              layout: 'modal',
              onImpact: () => pulseMotionElement(trashHit?.el ?? 'trash', 'trash'),
            });
          } else if (actionFx.mode !== 'basic') {
            pulseMotionElement(trashHit?.el ?? 'trash', 'trash');
          }
        } else if (payload.action === 'to_benchmark') {
          const benchHit = findMotionTarget('benchmark');
          if (actionFx.mode === 'particle' && actionFx.particleStyle === 'experimental' && srcRect) {
            handleParticleTrigger({
              mode: 'flow',
              rect: srcRect,
              radius: 14,
              accentHex: '#F59E0B',
              isDark,
              target: benchHit?.point ?? { x: 120, y: 180 },
              targetEl: benchHit?.el,
              targetKey: 'benchmark',
              layout: 'modal',
              onImpact: () => pulseMotionElement(benchHit?.el ?? 'benchmark', 'amber'),
            });
          } else if (actionFx.mode !== 'basic') {
            pulseMotionElement(benchHit?.el ?? 'benchmark', 'amber');
          }
        } else if (payload.action === 'delete' && actionFx.mode === 'particle' && srcRect) {
          handleParticleTrigger({
            mode: 'delete',
            rect: srcRect,
            radius: 14,
            accentHex: '#F97316',
            isDark,
            layout: 'modal',
          });
        }

        const res = await api.batchUpdateVideos({ ids: targetIds, ...payload });
        if (payload.action === 'release_media') {
          const mb = (res.freed_bytes / (1024 * 1024)).toFixed(1);
          toast.success(`已释放 ${res.affected} 条本地视频缓存（腾出 ${mb} MB，文字卡片与沉淀池 100% 保留）`);
        } else if (payload.action === 'delete') {
          const delSet = new Set(targetIds);
          setItems((prev) => prev.filter((it) => !delSet.has(it.id)));
          setDrawerListOverride((prev) => (prev ? prev.filter((it) => !delSet.has(it.id)) : prev));
          setRecentDeletedIds(targetIds);
          if (selectedIdRef.current !== null && delSet.has(selectedIdRef.current)) {
            setSelectedId(null);
            setDrawerFallbackItem(null);
            setDrawerDetailItem(null);
          }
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
        bumpVaultRevision();
        await fetchAll();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '批量操作失败');
      } finally {
        setBulkBusy(false);
      }
    },
    [bulkBusy, fetchAll, bumpVaultRevision, fxMode, theme, handleParticleTrigger]
  );

  const handleToggleStarCard = React.useCallback(
    async (item: VideoItem) => {
      try {
        await handlePatchItem(item.id, { starred: !item.starred });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '标星操作失败');
      }
    },
    [handlePatchItem]
  );

  const handleQuickStatusCard = React.useCallback(
    async (id: number, st: VideoItem['status']) => {
      try {
        await handlePatchItem(id, { status: st });
        toast.success(`已标记为「${STATUS_LABELS[st]}」`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '状态更新失败');
      }
    },
    [handlePatchItem]
  );

  const handleFilterAuthorCard = React.useCallback(
    (author: string) => {
      updateFilters({ author });
    },
    [updateFilters]
  );

  const handleQuickSendCardToPro = React.useCallback(
    async (target: VideoItem) => {
      if (target.pro_linked) {
        const bridge = (window as unknown as {
          clipproBridge?: { openClipProDesktop?: (tab?: string) => Promise<{ ok?: boolean }> };
        }).clipproBridge;
        const tab = target.pro_role === 'benchmark' ? 'benchmark' : 'studio';
        if (bridge?.openClipProDesktop) {
          await bridge.openClipProDesktop(tab);
          toast.success('已切至 ClipPro 桌面工作台');
        } else {
          window.open(`/clippro-studio/#${tab}`, '_blank', 'noopener');
        }
        return;
      }
      try {
        const res = await api.ingestVideoToPro({
          video_id: target.id,
          role: 'material',
          hide_from_vault: false,
        });
        if (res.video) {
          setItems((prev) => prev.map((it) => (it.id === res.video.id ? { ...it, ...res.video } : it)));
        }
        void fetchVaultMeta();
        bumpVaultRevision();
        toast.success(`已将《${target.title.slice(0, 18)}》送入 ClipPro（知识库照常保留）`, {
          action: {
            label: '打开 Pro',
            onClick: () => {
              const bridge = (window as unknown as {
                clipproBridge?: { openClipProDesktop?: (tab?: string) => Promise<{ ok?: boolean }> };
              }).clipproBridge;
              if (bridge?.openClipProDesktop) void bridge.openClipProDesktop('benchmark');
              else window.open('/clippro-studio/#benchmark', '_blank', 'noopener');
            },
          },
        });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '送入 ClipPro 失败');
      }
    },
    [fetchVaultMeta, bumpVaultRevision]
  );

  const handleExportMd = React.useCallback(async () => {
    const qs = buildQuery(filtersRef.current);
    try {
      const resp = await fetch(`/api/export/markdown${qs ? `?${qs}` : ''}`);
      if (!resp.ok) throw new Error(`导出失败（HTTP ${resp.status}）`);
      const blob = await resp.blob();
      const disp = resp.headers.get('content-disposition') || '';
      const fnMatch = disp.match(/filename="?([^"]+)"?/i);
      const filename = fnMatch ? fnMatch[1] : `clipvault-${new Date().toISOString().slice(0, 10)}.md`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`已导出 ${filename}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '导出 Markdown 失败');
    }
  }, []);

  const handleOpenCreatorZone = React.useCallback((creatorId: number | null = null) => {
    rememberMotionOrigin('creator-zone');
    setCompoundStudioOpen(false);
    setDistilleryOpen(false);
    setCreatorZoneInitId(creatorId);
    setCreatorZoneOpen(true);
  }, []);

  const handleOpenCompoundStudio = React.useCallback(() => {
    rememberMotionOrigin('compound-studio');
    setCreatorZoneOpen(false);
    setDistilleryOpen(false);
    setCompoundStudioOpen(true);
  }, []);

  const handleOpenDistillery = React.useCallback((noteId: number | null = null) => {
    rememberMotionOrigin('distillery');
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
          setDrawerListOverride((prev) => {
            if (!prev) return prev;
            if (!compoundStudioOpen) return prev.filter((x) => x.id !== movedItem.id);
            return prev.map((x) => (x.id === movedItem.id ? movedItem : x));
          });
        }
        await fetchAll();
        bumpVaultRevision();
        toast.success(
          movedItem?.deconstruct_status === 'done'
            ? '已移入「复利视频工作站」并完成首版爆款拆解（已从主库与重点博主区隔离）'
            : '已移入「复利视频工作站」并排入立即拆解（已从主库与重点博主区隔离）'
        );
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '移入工作站失败');
      }
    },
    [compoundStudioOpen, fetchAll, bumpVaultRevision]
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
        bumpVaultRevision();
        toast.success('已移回主知识库并退出对标隔离区');
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '移回普通库失败');
      }
    },
    [compoundStudioOpen, fetchAll, bumpVaultRevision]
  );

  const handleDeconstructUpdated = React.useCallback(
    (updated: VideoItem) => {
      setDrawerFallbackItem((prev) => (prev?.id === updated.id ? updated : prev));
      setDrawerListOverride((prev) =>
        prev ? prev.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)) : prev
      );
      setItems((prev) => prev.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)));
      bumpVaultRevision();
    },
    [bumpVaultRevision]
  );

  const handleFollowAuthorName = React.useCallback(
    async (authorName: string, platform = 'douyin') => {
      try {
        const res = await api.addCreator({ platform, nickname: authorName, initial_top_n: 15, recent_hours: 48 });
        toast.success(`已重点关注 @${res.creator.nickname}，可进入「重点博主专区」查看`);
        await fetchAll();
        bumpVaultRevision();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '关注失败');
      }
    },
    [fetchAll, bumpVaultRevision]
  );

  const handleToggleFollowCreator = React.useCallback(
    async (target: VideoItem) => {
      if (!target.author) return;
      const targetPlat = (target.platform || 'douyin').toLowerCase();
      const existing = (stats?.followed_creators || []).find(
        (c) =>
          (c.platform || 'douyin').toLowerCase() === targetPlat &&
          ((target.author_sec_uid && c.sec_uid && c.sec_uid === target.author_sec_uid) ||
            c.nickname.toLowerCase() === target.author.toLowerCase())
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
        bumpVaultRevision();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '操作失败');
      }
    },
    [stats?.followed_creators, fetchAll, bumpVaultRevision]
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
  const visibleIdSet = React.useMemo(() => new Set(visibleItems.map((it) => it.id)), [visibleItems]);
  const effectiveBulkSelectedIds = React.useMemo(
    () => bulkSelectedIds.filter((id) => visibleIdSet.has(id)),
    [bulkSelectedIds, visibleIdSet]
  );
  effectiveBulkSelectedRef.current = effectiveBulkSelectedIds;

  const filterScopeKey = React.useMemo(
    () =>
      JSON.stringify({
        status: filters.status,
        platform: filters.platform,
        source_list: filters.source_list,
        penetration_level: filters.penetration_level,
        category: filters.category,
        content_type: filters.content_type,
        author: filters.author,
        tag: filters.tag,
        date_range: filters.date_range,
        date_field: filters.date_field,
        day: filters.day,
        min_rating: filters.min_rating,
        hide_ads: filters.hide_ads,
        q: filters.q.trim(),
      }),
    [filters]
  );
  const prevFilterScopeKeyRef = React.useRef(filterScopeKey);
  React.useEffect(() => {
    if (prevFilterScopeKeyRef.current !== filterScopeKey) {
      prevFilterScopeKeyRef.current = filterScopeKey;
      setBulkSelectedIds((prev) => {
        if (prev.length > 0) {
          toast.info('已切换筛选范围，为防误操作已自动清空此前多选');
          return [];
        }
        return prev;
      });
    }
  }, [filterScopeKey]);

  React.useEffect(() => {
    setBulkSelectedIds((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.filter((id) => visibleIdSet.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [visibleIdSet]);

  const snoozedRulesCount = countSnoozedRules(viewingFocus);
  const pinnedRulesCount = countPinnedRules(viewingFocus);

  const activeDrawerList = drawerListOverride ?? visibleItems;

  const selectedItem = React.useMemo(() => {
    if (selectedId === null) return null;
    const base = activeDrawerList.find((x) => x.id === selectedId) ?? items.find((x) => x.id === selectedId) ?? drawerFallbackItem;
    if (drawerDetailItem && drawerDetailItem.id === selectedId) {
      return base ? { ...base, ...drawerDetailItem } : drawerDetailItem;
    }
    return base;
  }, [activeDrawerList, items, selectedId, drawerFallbackItem, drawerDetailItem]);
  selectedItemRef.current = selectedItem;

  // Seamless full-item hydration when opening a compact list card (fetches full transcript & related on demand)
  const detailReqSeqRef = React.useRef(0);
  React.useEffect(() => {
    if (selectedId === null) {
      setDrawerDetailItem(null);
      return;
    }
    const base = activeDrawerList.find((x) => x.id === selectedId) ?? items.find((x) => x.id === selectedId) ?? drawerFallbackItem;
    if (drawerDetailItem && drawerDetailItem.id === selectedId) return;
    if (base && (base.transcript || !base.has_transcript) && Array.isArray(base.related) && base.related.length > 0) return;
    const ctrl = new AbortController();
    const seq = ++detailReqSeqRef.current;
    api
      .getItem(selectedId, ctrl.signal)
      .then((full) => {
        if (seq === detailReqSeqRef.current && selectedIdRef.current === selectedId) {
          setDrawerDetailItem(full);
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [selectedId]);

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
      try {
        const fetched = await api.getItem(id);
        setDrawerDetailItem(fetched);
        setDrawerFallbackItem(fetched);
        setSelectedId(fetched.id);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '无法加载关联视频');
      }
    },
    []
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

  const bulkSelectedSet = React.useMemo(() => new Set(effectiveBulkSelectedIds), [effectiveBulkSelectedIds]);
  const distilledKeySet = React.useMemo(
    () => new Set(stats?.distillery_stats?.distilled_video_keys ?? []),
    [stats?.distillery_stats?.distilled_video_keys]
  );
  const distilledIdSet = React.useMemo(
    () => new Set(stats?.distillery_stats?.distilled_video_ids ?? []),
    [stats?.distillery_stats?.distilled_video_ids]
  );

  const totalInDb = (stats?.counts.all ?? 0) + (stats?.counts.trash ?? 0);
  const overlayOpen = creatorZoneOpen || compoundStudioOpen || distilleryOpen;
  const anyModalOpen =
    selectedId !== null ||
    settingsOpen ||
    cmdOpen ||
    hubOpen ||
    importOpen ||
    aiEditingOpen ||
    starDialogOpen ||
    quickDigestOpen ||
    tourPhase !== 'closed';
  const updateDialogOpen = Boolean(
    updatePreviewOpen ||
      (!overlayOpen &&
        selectedId === null &&
        updateInfo?.should_prompt &&
        !updateBannerHidden &&
        updateInfo?.auto_push_enabled !== false)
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
  const particleMounted = useStickyMounted(anyParticleEnabled || settingsOpen);

  const renderVaultCard = React.useCallback(
    (it: VideoItem, idx: number) => (
      <VideoCard
        key={it.id}
        index={idx}
        item={it}
        selected={it.id === selectedId}
        selectionMode={selectionMode}
        bulkSelected={bulkSelectedSet.has(it.id)}
        onToggleBulkSelect={handleToggleBulkSelect}
        isFreshArrival={freshIds.has(it.id)}
        isPinned={focusResult.pinnedIds.has(it.id)}
        isDistilled={distilledKeySet.has(it.video_key) || distilledIdSet.has(it.id)}
        onOpen={handleOpenVideoCard}
        onToggleStar={handleToggleStarCard}
        onQuickStatus={handleQuickStatusCard}
        onFilterAuthor={handleFilterAuthorCard}
        onSnoozeVideo={handleToggleSnoozeVideoItem}
        onSendToPro={handleQuickSendCardToPro}
      />
    ),
    [
      selectedId,
      selectionMode,
      bulkSelectedSet,
      freshIds,
      focusResult.pinnedIds,
      distilledKeySet,
      distilledIdSet,
      handleToggleBulkSelect,
      handleOpenVideoCard,
      handleToggleStarCard,
      handleQuickStatusCard,
      handleFilterAuthorCard,
      handleToggleSnoozeVideoItem,
      handleQuickSendCardToPro,
    ]
  );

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
          fxMode={fxMode}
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
          onOpenClipProHub={() => {
            rememberMotionOrigin('benchmark');
            setClipProHubOpen(true);
          }}
          onOpenDistillery={handleOpenDistillery}
          onOpenAiEditing={() => {
            rememberMotionOrigin('ai-editing');
            setAiEditingOpen(true);
          }}
          onFollowAuthor={handleFollowAuthorName}
          onOpenPlatformHub={() => openHubTab('strategy')}
          onOpenSettings={(tab = 'appearance') => {
            rememberMotionOrigin('settings');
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
                onClick={() => {
                  rememberMotionOrigin('cmd');
                  setCmdOpen(true);
                }}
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
                <span>
                  {syncFlash ||
                    (config?.schedule.enabled && config.schedule.frequency !== 'manual'
                      ? config.schedule.frequency === 'every_3_days'
                        ? `每 3 天 ${config.schedule.time} 自动穿透`
                        : config.schedule.frequency === 'weekly'
                          ? `每周 ${config.schedule.time} 自动穿透`
                          : `每晚 ${config.schedule.time} 自动穿透`
                      : 'Agent 自动直连')}
                </span>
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

              <Button
                variant="subtle"
                onClick={() => {
                  rememberMotionOrigin('import');
                  setImportOpen(true);
                }}
                title="备用手动补录 (Ctrl+I)"
              >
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

            <VaultFilterBar
              filters={filters}
              stats={stats}
              view={view}
              onViewChange={setView}
              selectionMode={selectionMode}
              bulkSelectedCount={effectiveBulkSelectedIds.length}
              onToggleSelectionMode={() => {
                setSelectionMode((v) => {
                  const next = !v;
                  if (!next) setBulkSelectedIds([]);
                  return next;
                });
              }}
              focusPopoverOpen={focusPopoverOpen}
              onSetFocusPopoverOpen={setFocusPopoverOpen}
              viewingFocus={viewingFocus}
              updateViewingFocus={updateViewingFocus}
              snoozedRulesCount={snoozedRulesCount}
              pinnedRulesCount={pinnedRulesCount}
              hiddenCountInView={focusResult.hiddenCount}
              hiddenByPinFocus={focusResult.hiddenByPinFocus}
              visibleCount={visibleItems.length}
              itemsCount={items.length}
              globalMatchCount={globalMatchCount}
              activeChips={activeChips}
              onUpdateFilters={updateFilters}
              onResetAllFilters={resetAllFilters}
              onSwitchGlobalSearch={() => setFilters({ ...DEFAULT_FILTERS, q: filters.q })}
              onToggleSnoozeCategory={handleToggleSnoozeCat}
              onToggleSnoozeAuthor={handleToggleSnoozeAuth}
              onTogglePinCategory={handleTogglePinCat}
              onTogglePinAuthor={handleTogglePinAuth}
            />

            <VaultViewport
              view={view}
              visibleItems={visibleItems}
              timelineGroups={timelineGroups}
              totalInDb={totalInDb}
              hiddenCountInView={focusResult.hiddenCount}
              focusPinnedOnly={viewingFocus.focusPinnedOnly}
              hiddenByPinFocus={focusResult.hiddenByPinFocus}
              scrollContainerRef={mainScrollRef}
              renderCard={renderVaultCard}
              onSelectItem={(it) => {
                setDrawerFallbackItem(null);
                setSelectedId(it.id);
              }}
              onOpenHub={() => setHubOpen(true)}
              onLoadDemo={() => void handleLoadDemo(true)}
              onRestoreFocus={() =>
                updateViewingFocus((prev) => ({ ...restoreAllSnoozed(prev), focusPinnedOnly: false }))
              }
              onResetFilters={resetAllFilters}
            />
          </div>

          <footer
            data-vault-footer="true"
            className="mt-8 pt-3 pb-5 px-4 sm:px-6 border-t border-[var(--cv-border)]/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--cv-ink-muted)] font-mono-num select-none"
          >
            <span>{formatVersionIterationLabel()} · 100% 本地优先</span>
            <span>MIT Open Source · GitHub: wanqianly/ClipVault</span>
          </footer>

          {/* Gentle Q-Bounce Back-to-Top Floating Button when scrolling deep into the vault */}
          <AnimatePresence>
            {showBackTop && !overlayOpen && selectedId === null && (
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
          <React.Suspense key="creator-zone-suspense" fallback={null}>
            <CreatorZoneView
              stats={stats}
              initialCreatorId={creatorZoneInitId}
              vaultRevision={vaultRevision}
              recentDeletedIds={recentDeletedIds}
              fxMode={fxMode}
              onParticleTrigger={handleParticleTrigger}
              backgroundPaused={anyModalOpen}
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
              onRefreshVault={async () => {
                await fetchAll();
                bumpVaultRevision();
              }}
            />
          </React.Suspense>
        )}
      </AnimatePresence>

      {/* v3.0 Isolated Compound Video Studio (复利视频工作站 · 对标博主与爆款拆解隔离区) */}
      <AnimatePresence>
        {compoundStudioOpen && (
          <React.Suspense key="compound-studio-suspense" fallback={null}>
            <CompoundStudioView
              fxMode={fxMode}
              onParticleTrigger={handleParticleTrigger}
              vaultRevision={vaultRevision}
              backgroundPaused={anyModalOpen}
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
              onRefreshVault={async () => {
                await fetchAll();
                bumpVaultRevision();
              }}
            />
          </React.Suspense>
        )}
      </AnimatePresence>

      {/* Personal Knowledge Distillery (个人知识沉淀池 · 永久独立资产域) */}
      <AnimatePresence>
        {distilleryOpen && (
          <React.Suspense key="distillery-suspense" fallback={null}>
            <DistilleryView
              initialNoteId={distilleryInitNoteId}
              vaultRevision={vaultRevision}
              backgroundPaused={anyModalOpen}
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
                bumpVaultRevision();
                void refreshStorage();
              }}
              onOpenExternal={(url) => {
                const desktop = (window as unknown as { clipvaultDesktop?: { openExternal?: (u: string) => void } }).clipvaultDesktop;
                if (desktop?.openExternal) desktop.openExternal(url);
                else window.open(url, '_blank', 'noopener,noreferrer');
              }}
            />
          </React.Suspense>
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
            onVideoIngestedToPro={(updated, hideFromVault) => {
              setDrawerFallbackItem(updated);
              if (hideFromVault) {
                setItems((prev) => prev.filter((x) => x.id !== updated.id));
              } else {
                setItems((prev) => prev.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)));
              }
              void fetchAll();
              bumpVaultRevision();
            }}
            onDeconstructUpdated={handleDeconstructUpdated}
            readerProfile={readerProfile}
            onOpenPersonalization={() => {
              setSettingsTab('memory');
              setSettingsOpen(true);
            }}
            distilledNotes={distilledNotes}
            onDistilledNoteSaved={async () => {
              await fetchAll();
              bumpVaultRevision();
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
              bumpVaultRevision();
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
            fxMode={fxMode}
            onParticleTrigger={handleParticleTrigger}
            onOpenChange={setCmdOpen}
            items={items}
            onSelectItem={(id) => {
              setDrawerListOverride(null);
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
            fxMode={fxMode}
            onParticleTrigger={handleParticleTrigger}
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
        selectedIds={overlayOpen || selectedId !== null ? [] : effectiveBulkSelectedIds}
        totalVisible={visibleItems.length}
        selectedWithVideoCount={
          visibleItems.filter((it) => effectiveBulkSelectedIds.includes(it.id) && Boolean(it.local_video_path) && !it.is_demo).length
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
      <ChannelsDropOverlay
        onUploaded={async () => {
          await fetchAll();
          bumpVaultRevision();
        }}
      />

      {/* Backup Manual Import Modal */}
      {importMounted && (
        <React.Suspense fallback={null}>
          <ImportModal
            open={importOpen}
            fxMode={fxMode}
            onParticleTrigger={handleParticleTrigger}
            onOpenChange={setImportOpen}
            onImported={async () => {
              await fetchAll();
              bumpVaultRevision();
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
                basic: '普通效果（极速零闪屏）',
                smooth: '流畅效果（全域 Q 弹推荐）',
                particle: '粒子特效（零马赛克粒子 + 完整 Q 弹）',
              };
              toast.success(`动效档位已切换为「${names[m]}」`);
            }}
            onParticleTrigger={handleParticleTrigger}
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
            onReaderProfileSaved={(p) => setReaderProfile(p)}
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
            fxMode={fxMode}
            onParticleTrigger={handleParticleTrigger}
            context={{ kind: 'setup' }}
            onClose={() => setAiEditingOpen(false)}
            onOpenExternal={openExternalLink}
          />
        </React.Suspense>
      )}

      {/* Unified ClipPro Shared Hub (Ideas Box + Shared Assets + Compound Studio & AI Editing Bridges) */}
      {clipProHubMounted && (
        <React.Suspense fallback={null}>
          <ClipProHubModal
            open={clipProHubOpen}
            stats={stats}
            fxMode={fxMode}
            onParticleTrigger={handleParticleTrigger}
            onClose={() => setClipProHubOpen(false)}
            onOpenCompoundStudio={handleOpenCompoundStudio}
            onOpenAiEditing={() => {
              rememberMotionOrigin('ai-editing');
              setAiEditingOpen(true);
            }}
            onRefreshVault={async () => {
              await fetchVaultMeta();
            }}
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
            loading={quickDigestLoading}
            fxMode={fxMode}
            onParticleTrigger={handleParticleTrigger}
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
          <CinemaParticleField ref={particleFieldRef} enabled={anyParticleEnabled} />
        </React.Suspense>
      )}
    </>
  );
}
