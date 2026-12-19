import * as React from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { Toaster, toast } from 'sonner';
import {
  ArrowUpCircle,
  Calendar,
  CalendarRange,
  Download,
  ExternalLink,
  Heart,
  LayoutGrid,
  List,
  Radio,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  api,
  buildQuery,
  type AppConfig,
  type FeedbackStatus,
  type FilterState,
  type IntegrationInfo,
  type PenetrationProgress,
  type StorageStatus,
  type UpdateCheckResult,
  type VaultStats,
  type VideoItem,
} from './lib/api';
import {
  cn,
  CONTENT_TYPES,
  formatCompactNum,
  getCategorySlot,
  PLATFORM_META,
  safeHttpUrl,
  STATUS_LABELS,
  type ThemeId,
} from './lib/utils';
import { Button } from './components/ui/button';
import { SegmentedControl } from './components/ui/segmented-control';
import { Sidebar } from './components/Sidebar';
import { HeroDigest } from './components/HeroDigest';
import { VideoCard } from './components/VideoCard';
import { ReadingDrawer } from './components/ReadingDrawer';
import { CommandPalette } from './components/CommandPalette';
import { PlatformHubModal } from './components/PlatformHubModal';
import { ImportModal } from './components/ImportModal';
import { SettingsModal } from './components/SettingsModal';
import { CreatorZoneView } from './components/CreatorZoneView';
import { StarFeedbackDialog } from './components/StarFeedbackDialog';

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
  const [settingsTab, setSettingsTab] = React.useState<'appearance' | 'storage' | 'guide' | 'memory' | 'about'>('appearance');
  const [storage, setStorage] = React.useState<StorageStatus | null>(null);
  const [creatorZoneOpen, setCreatorZoneOpen] = React.useState(false);
  const [creatorZoneInitId, setCreatorZoneInitId] = React.useState<number | null>(null);
  const [drawerListOverride, setDrawerListOverride] = React.useState<VideoItem[] | null>(null);
  const [progress, setProgress] = React.useState<PenetrationProgress | null>(null);
  const [updateInfo, setUpdateInfo] = React.useState<UpdateCheckResult | null>(null);
  const [updateBannerHidden, setUpdateBannerHidden] = React.useState(false);
  const [feedbackStatus, setFeedbackStatus] = React.useState<FeedbackStatus | null>(null);
  const [starDialogOpen, setStarDialogOpen] = React.useState(false);

  const starPromptedRef = React.useRef(false);
  const pendingStarPromptRef = React.useRef(false);
  const lastTrackedOpenIdRef = React.useRef<number | null>(null);
  const selectedIdRef = React.useRef<number | null>(null);
  selectedIdRef.current = selectedId;

  // Sync theme to document root + meta color-scheme + localStorage
  React.useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', theme === 'starry-obsidian' ? 'dark' : 'light');
    try {
      localStorage.setItem('clipvault-theme', theme);
    } catch {}
  }, [theme]);

  React.useEffect(() => {
    try {
      localStorage.setItem('clipvault-view', view);
    } catch {}
  }, [view]);

  const filtersRef = React.useRef(filters);
  filtersRef.current = filters;

  const fetchAll = React.useCallback(async (overrideFilters?: FilterState) => {
    const activeFilters = overrideFilters ?? filtersRef.current;
    const [itemsRes, statsRes] = await Promise.all([api.listItems(activeFilters), api.getStats()]);
    setItems(itemsRes.items || []);
    setGlobalMatchCount(itemsRes.global_match_count ?? (itemsRes.items?.length || 0));
    setStats(statsRes);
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
    setHubTab(tab);
    setHubOpen(true);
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
          'adapter_login',
          'adapter_check-auth',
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
      } catch {}
    });
    return () => es.close();
  }, [fetchAll, refreshStorage]);

  // Global keyboard shortcuts: Ctrl+K (Command Palette), Ctrl+I (Import)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setImportOpen(true);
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
      await api.deleteItem(id);
      setSelectedId(null);
      setDrawerFallbackItem(null);
      toast.success('已彻底删除');
      await fetchAll();
    },
    [fetchAll]
  );

  const handleLoadDemo = async () => {
    await api.loadDemo();
    toast.success('已载入 5 张多平台【示例】策展卡片');
    await fetchAll();
  };

  const handleClearDemo = async () => {
    const res = await api.clearDemo();
    setSelectedId(null);
    setDrawerFallbackItem(null);
    toast.success(`已清空 ${res.deleted} 张示例卡片`);
    await fetchAll();
  };

  const handleExportMd = () => {
    const qs = buildQuery(filters);
    window.location.href = `/api/export/markdown${qs ? `?${qs}` : ''}`;
  };

  const handleOpenCreatorZone = React.useCallback((creatorId: number | null = null) => {
    setCreatorZoneInitId(creatorId);
    setCreatorZoneOpen(true);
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

  const activeDrawerList = drawerListOverride ?? items;

  const selectedItem = React.useMemo(() => {
    if (selectedId === null) return null;
    return activeDrawerList.find((x) => x.id === selectedId) ?? items.find((x) => x.id === selectedId) ?? drawerFallbackItem;
  }, [activeDrawerList, items, selectedId, drawerFallbackItem]);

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
    for (const it of items) {
      const key = it[field] || '未标日期';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(it);
    }
    return [...map.entries()];
  }, [items, view, filters.date_field]);

  const totalInDb = (stats?.counts.all ?? 0) + (stats?.counts.trash ?? 0);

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

      <div className="relative z-10 grid grid-cols-[248px_minmax(0,1fr)] max-md:grid-cols-1 h-dvh overflow-hidden">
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
          onFollowAuthor={handleFollowAuthorName}
          onOpenPlatformHub={() => openHubTab('strategy')}
          onOpenSettings={(tab = 'appearance') => {
            setSettingsTab(tab);
            setSettingsOpen(true);
          }}
          onClearDemo={handleClearDemo}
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

          {/* GitHub Release Update Notification Ribbon (Gentle, Skippable) */}
          <AnimatePresence>
            {updateInfo?.should_prompt && !updateBannerHidden && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden border-b border-[var(--cv-done)]/28 bg-[var(--cv-done-soft)]/75 shrink-0"
              >
                <div className="px-6 py-2 flex items-center justify-between gap-3 flex-wrap text-[12px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <ArrowUpCircle className="w-4 h-4 text-[var(--cv-done)] shrink-0" />
                    <span className="font-bold text-[var(--cv-ink)] shrink-0">
                      发现新版本 v{updateInfo.latest_version}
                    </span>
                    <span className="text-[var(--cv-ink-2)] truncate">
                      当前 v{updateInfo.current_version}
                      {updateInfo.release_name ? ` · ${updateInfo.release_name}` : ' · GitHub 已发布新安装包'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="primary"
                      className="h-7 px-2.5 text-[11.5px]"
                      onClick={() => openExternalLink(updateInfo.release_url)}
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>去 GitHub 更新</span>
                    </Button>
                    <button
                      type="button"
                      onClick={() => {
                        setSettingsTab('about');
                        setSettingsOpen(true);
                      }}
                      className="text-[11.5px] font-semibold text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] px-1.5 py-1 cursor-pointer"
                    >
                      更新内容
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        setUpdateBannerHidden(true);
                        await api.dismissUpdate(updateInfo.latest_version).catch(() => {});
                        setUpdateInfo((prev) => (prev ? { ...prev, should_prompt: false, dismissed_version: prev.latest_version } : prev));
                        toast.info(`已跳过 v${updateInfo.latest_version} 提醒，之后仍可在设置里手动检查更新`);
                      }}
                      className="text-[11.5px] text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] px-1.5 py-1 cursor-pointer"
                    >
                      跳过此版本
                    </button>
                    <button
                      type="button"
                      aria-label="本次收起更新提示"
                      onClick={() => setUpdateBannerHidden(true)}
                      className="p-1 rounded text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Live Penetration Progress Ribbon (Only visible while Agent is actively penetrating) */}
          <AnimatePresence>
            {progress?.active && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden border-b border-[var(--cv-accent)]/25 bg-[var(--cv-accent-soft)]/60 shrink-0"
              >
                <div className="px-6 py-2 flex items-center justify-between gap-4 text-[12px]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="cv-pulse-ring relative w-2 h-2 rounded-full bg-[var(--cv-accent)] shrink-0" />
                    <span className="font-semibold text-[var(--cv-accent)] shrink-0 tabular-nums">
                      正在穿透 {progress.current} / {progress.total || '?'}
                    </span>
                    <span className="text-[var(--cv-ink)] truncate">
                      {progress.stage}
                      {progress.current_title ? ` · ${progress.current_title}` : ''}
                    </span>
                  </div>
                  <div className="w-36 h-1.5 rounded-full bg-[var(--cv-surface)] overflow-hidden shrink-0">
                    <motion.div
                      className="h-full rounded-full bg-[var(--cv-accent)]"
                      animate={{
                        width: `${progress.total > 0 ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : 35}%`,
                      }}
                      transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                    />
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Main Reading Canvas */}
          <div className="cv-scroller flex-1 overflow-y-auto px-6 py-4 pb-12 space-y-4">
            <HeroDigest
              stats={stats}
              config={config}
              filters={filters}
              showHeatmap={showHeatmap}
              onUpdateFilters={updateFilters}
              onOpenHub={openHubTab}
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
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="text-[12px] text-[var(--cv-ink-muted)] tabular-nums">
                    共 {items.length} 条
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
            {items.length === 0 ? (
              <motion.section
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
                      <Button variant="subtle" onClick={handleLoadDemo}>
                        <Sparkles className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                        <span>载入 5 张多平台示例卡片体验三主题</span>
                      </Button>
                    </div>
                  </>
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
              <div className="cv-card-surface cv-scroller rounded-[16px] overflow-x-auto">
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
                    {items.map((it) => {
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
                <div className="space-y-6">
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
                            isFreshArrival={freshIds.has(it.id)}
                            onOpen={(id) => {
                              setDrawerFallbackItem(null);
                              setSelectedId(id);
                            }}
                            onToggleStar={(item) => handlePatchItem(item.id, { starred: !item.starred })}
                            onQuickStatus={(id, st) => {
                              handlePatchItem(id, { status: st });
                              toast.success(`已标记为「${STATUS_LABELS[st]}」`);
                            }}
                            onFilterAuthor={(author) => updateFilters({ author })}
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              </LayoutGroup>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(336px,1fr))] gap-4">
                {items.map((it, idx) => (
                  <VideoCard
                    key={it.id}
                    index={idx}
                    item={it}
                    selected={it.id === selectedId}
                    isFreshArrival={freshIds.has(it.id)}
                    onOpen={(id) => {
                      setDrawerFallbackItem(null);
                      setSelectedId(id);
                    }}
                    onToggleStar={(item) => handlePatchItem(item.id, { starred: !item.starred })}
                    onQuickStatus={(id, st) => {
                      handlePatchItem(id, { status: st });
                      toast.success(`已标记为「${STATUS_LABELS[st]}」`);
                    }}
                    onFilterAuthor={(author) => updateFilters({ author })}
                  />
                ))}
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Immersive Apple Cover Flow Creator Zone (Left = Newest, Right = Oldest) */}
      <AnimatePresence>
        {creatorZoneOpen && (
          <CreatorZoneView
            stats={stats}
            initialCreatorId={creatorZoneInitId}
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
        )}
      </AnimatePresence>

      {/* Dual-Pane Cinema Study Studio */}
      <ReadingDrawer
        item={selectedItem}
        positionLabel={positionLabel}
        followedCreators={stats?.followed_creators ?? []}
        onToggleFollowCreator={handleToggleFollowCreator}
        onOpenCreatorZone={handleOpenCreatorZone}
        onClose={() => {
          setSelectedId(null);
          setDrawerFallbackItem(null);
          if (!creatorZoneOpen) setDrawerListOverride(null);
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

      {/* Raycast/Linear Ctrl+K Command Palette */}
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

      {/* Platform Hub & Strategy & Penetration Reports Modal */}
      <PlatformHubModal
        open={hubOpen}
        defaultTab={hubTab}
        onOpenChange={setHubOpen}
        stats={stats}
        config={config}
        integration={integration}
        onSaveConfig={handleSaveConfig}
      />

      {/* Backup Manual Import Modal */}
      <ImportModal
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={async () => {
          await fetchAll();
        }}
      />

      {/* Bottom-Left Settings, Storage Guard, Guide, Style Memory & Version Modal */}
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
        config={config}
        storage={storage}
        onSaveConfig={handleSaveConfig}
        onRefreshStorage={refreshStorage}
        integration={integration}
        updateInfo={updateInfo}
        onCheckUpdate={refreshUpdate}
        feedbackStatus={feedbackStatus}
        onOpenStarDialog={() => {
          setSettingsOpen(false);
          window.setTimeout(() => setStarDialogOpen(true), 120);
        }}
      />

      {/* Native <dialog> + <input type="range"> 1-5 Star Rating & GitHub Star / Complaint Modal */}
      <StarFeedbackDialog
        open={starDialogOpen}
        onOpenChange={setStarDialogOpen}
        feedback={feedbackStatus}
        onFeedbackUpdated={setFeedbackStatus}
      />
    </>
  );
}
