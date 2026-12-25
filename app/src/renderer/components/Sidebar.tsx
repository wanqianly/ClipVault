import * as React from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Gem,
  Inbox,
  Layers,
  Link2,
  Pin,
  Settings,
  Sparkles,
  Star,
  Trash2,
  UserRound,
} from 'lucide-react';
import type { FilterState, StorageStatus, VaultStats } from '@/lib/api';
import type { ViewingFocusState } from '@/lib/curationPrefs';
import { cn, getCategorySlot, PLATFORM_META, safeMediaSrc, type ThemeId, type VisualEffectsMode } from '@/lib/utils';
import { ThemeSwitcher } from './ThemeSwitcher';

interface SidebarProps {
  stats: VaultStats | null;
  storage?: StorageStatus | null;
  hasUpdate?: boolean;
  filters: FilterState;
  theme: ThemeId;
  fxMode?: VisualEffectsMode;
  onThemeChange: (t: ThemeId) => void;
  onUpdateFilters: (patch: Partial<FilterState>) => void;
  onOpenCreatorZone: (creatorId?: number | null) => void;
  onOpenCompoundStudio: () => void;
  onOpenClipProHub?: () => void;
  onOpenDistillery: (noteId?: number | null) => void;
  onOpenAiEditing?: () => void;
  onFollowAuthor: (authorName: string, platform?: string) => void;
  onOpenPlatformHub: () => void;
  onOpenSettings: (tab?: 'appearance' | 'platforms' | 'storage' | 'guide' | 'memory' | 'about') => void;
  onClearDemo: () => void;
  viewingFocus?: ViewingFocusState;
  onToggleSnoozeCategory?: (cat: string) => void;
  onTogglePinCategory?: (cat: string) => void;
  onToggleSnoozeAuthor?: (author: string) => void;
  onTogglePinAuthor?: (author: string) => void;
}

export const Sidebar = React.memo(function Sidebar({
  stats,
  storage,
  hasUpdate,
  filters,
  theme,
  fxMode = 'smooth',
  onThemeChange,
  onUpdateFilters,
  onOpenCreatorZone,
  onOpenCompoundStudio,
  onOpenClipProHub,
  onOpenDistillery,
  onOpenAiEditing,
  onFollowAuthor,
  onOpenPlatformHub,
  onOpenSettings,
  onClearDemo,
  viewingFocus,
  onToggleSnoozeCategory,
  onTogglePinCategory,
  onToggleSnoozeAuthor,
  onTogglePinAuthor,
}: SidebarProps) {
  const [sidebarMode, setSidebarMode] = React.useState<'normal' | 'all'>(() => {
    try {
      const saved = localStorage.getItem('clipvault-sidebar-mode');
      if (saved === 'all' || saved === 'normal') return saved;
    } catch {}
    return 'normal';
  });
  const [showEmptyPlatforms, setShowEmptyPlatforms] = React.useState(false);
  const [expandAllCategories, setExpandAllCategories] = React.useState(false);
  const [expandAllAuthors, setExpandAllAuthors] = React.useState(false);
  const [collapsedSections, setCollapsedSections] = React.useState<{
    platforms: boolean;
    categories: boolean;
    authors: boolean;
    tags: boolean;
  }>({
    platforms: false,
    categories: false,
    authors: false,
    tags: true,
  });
  const toggleSection = (key: 'platforms' | 'categories' | 'authors' | 'tags') =>
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));

  const handleToggleSidebarMode = (next: 'normal' | 'all') => {
    setSidebarMode(next);
    try {
      localStorage.setItem('clipvault-sidebar-mode', next);
    } catch {}
  };

  const isBasicFx = fxMode === 'basic';
  const c = stats?.counts ?? { all: 0, inbox: 0, todo: 0, done: 0, trash: 0, starred: 0, high_rating: 0, demo: 0 };
  const followedCreators = stats?.followed_creators ?? [];
  const followedSet = React.useMemo(
    () => new Set(followedCreators.map((fc) => `${(fc.platform || 'douyin').toLowerCase()}:${fc.nickname.toLowerCase()}`)),
    [followedCreators]
  );

  const allQueues = [
    { id: 'all', label: '全部有效收藏', count: c.all, icon: <Layers className="w-3.5 h-3.5" />, color: 'var(--cv-ink-muted)', core: true },
    { id: 'inbox', label: '待检阅', count: c.inbox, icon: <Inbox className="w-3.5 h-3.5" />, color: 'var(--cv-accent)', core: true },
    { id: 'todo', label: '待实操', count: c.todo, icon: <Clock className="w-3.5 h-3.5" />, color: 'var(--cv-todo)', core: false },
    { id: 'done', label: '已吸收', count: c.done, icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: 'var(--cv-done)', core: false },
    { id: 'starred', label: '标星精选', count: c.starred, icon: <Star className="w-3.5 h-3.5" />, color: '#D97706', core: true },
    { id: 'trash', label: '低质 / 回收站', count: c.trash, icon: <Trash2 className="w-3.5 h-3.5" />, color: 'var(--cv-danger)', core: false },
  ];
  const visibleQueues = sidebarMode === 'all'
    ? allQueues
    : allQueues.filter((q) => q.core || filters.status === q.id);

  const allPlatforms = [
    { id: 'all', label: '全部平台', count: c.all },
    { id: 'douyin', label: PLATFORM_META.douyin.label, count: stats?.platforms?.douyin ?? 0 },
    { id: 'channels', label: PLATFORM_META.channels.short, count: stats?.platforms?.channels ?? 0 },
    { id: 'bilibili', label: PLATFORM_META.bilibili.short, count: stats?.platforms?.bilibili ?? 0 },
    { id: 'xiaohongshu', label: PLATFORM_META.xiaohongshu.label, count: stats?.platforms?.xiaohongshu ?? 0 },
    { id: 'kuaishou', label: PLATFORM_META.kuaishou.label, count: stats?.platforms?.kuaishou ?? 0 },
    { id: 'youtube', label: PLATFORM_META.youtube.short, count: stats?.platforms?.youtube ?? 0 },
  ];
  const nonZeroPlatformsCount = allPlatforms.slice(1).filter((p) => p.count > 0).length;
  const zeroPlatformsCount = allPlatforms.slice(1).filter((p) => p.count === 0).length;
  const visiblePlatforms = React.useMemo(() => {
    if (showEmptyPlatforms) return allPlatforms;
    return allPlatforms.filter((p) => p.id === 'all' || p.count > 0 || filters.platform === p.id);
  }, [allPlatforms, showEmptyPlatforms, filters.platform]);
  const showPlatformsSection = sidebarMode === 'all' || nonZeroPlatformsCount > 1 || filters.platform !== 'all';

  const allCategories = stats?.categories ?? [];
  const visibleCategories = React.useMemo(() => {
    const limit = sidebarMode === 'all' ? (expandAllCategories ? allCategories.length : 6) : 4;
    const top = allCategories.slice(0, limit);
    if (filters.category !== 'all' && !top.some((cat) => cat.name === filters.category)) {
      const picked = allCategories.find((cat) => cat.name === filters.category);
      if (picked) return [...top, picked];
    }
    return top;
  }, [sidebarMode, allCategories, filters.category, expandAllCategories]);

  const allAuthors = stats?.authors ?? [];
  const visibleAuthors = React.useMemo(() => {
    const limit = sidebarMode === 'all' ? (expandAllAuthors ? Math.min(allAuthors.length, 15) : 5) : 3;
    const top = allAuthors.slice(0, limit);
    if (filters.author !== 'all' && !top.some((a) => a.name === filters.author)) {
      const picked = allAuthors.find((a) => a.name === filters.author);
      if (picked) return [...top, picked];
    }
    return top;
  }, [sidebarMode, allAuthors, filters.author, expandAllAuthors]);

  return (
    <aside
      aria-label="侧边导航"
      className="cv-chrome flex flex-col h-dvh overflow-hidden border-r border-[var(--cv-border)] bg-[var(--cv-sidebar)] min-w-0 select-none"
      style={{ boxShadow: 'var(--cv-rim-highlight)' }}
    >
      {/* Brand Emblem */}
      <div className="h-[60px] px-4 flex items-center gap-2.5 border-b border-[var(--cv-border)] shrink-0">
        <img
          src="./clipvault-icon.png"
          alt="ClipVault"
          className="w-9 h-9 rounded-[10px] shrink-0 shadow-xs"
        />
        <div className="min-w-0">
          <h1 className="font-editorial text-[16px] font-bold leading-tight tracking-wide truncate">
            ClipVault
          </h1>
          <p className="text-[11px] text-[var(--cv-ink-muted)] leading-tight truncate">
            短视频知识策展台
          </p>
        </div>
      </div>

      {/* Scrollable Nav */}
      <div data-motion-target="sidebar-nav" className="cv-scroller flex-1 min-h-0 overflow-y-auto px-2.5 py-3 space-y-4">
        {/* VIP Creator Zone Featured Entry (iOS Stacked Deck Stage) */}
        <motion.button
          type="button"
          data-tour="creator-zone"
          data-motion-target="creator-zone"
          whileHover={isBasicFx ? undefined : { y: -2, scale: 1.015 }}
          whileTap={isBasicFx ? undefined : { scale: 0.96 }}
          transition={isBasicFx ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 21 }}
          onClick={() => onOpenCreatorZone(null)}
          className="cv-prism-rim group w-full p-2.5 rounded-[12px] border border-[var(--cv-accent)]/35 bg-gradient-to-br from-[var(--cv-accent-soft)] to-[var(--cv-surface)] hover:border-[var(--cv-accent)] text-left transition-colors cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--cv-ink)]">
              <Sparkles className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
              <span>重点博主专区</span>
            </span>
            <span className="font-mono-num text-[10.5px] px-1.5 py-0.5 rounded-full bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] font-semibold">
              {stats?.creator_zone_count ?? 0}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--cv-ink-2)] truncate">
              {followedCreators.length > 0
                ? `已追更 ${followedCreators.length} 位 · 堆叠滑览`
                : '近1年15精品+48h新作'}
            </span>
            {followedCreators.length > 0 && (
              <span className="flex -space-x-1.5 shrink-0">
                {followedCreators.slice(0, 3).map((fc) =>
                  fc.avatar_url ? (
                    <img
                      key={fc.id}
                      src={safeMediaSrc(fc.avatar_url)}
                      alt=""
                      className="w-4 h-4 rounded-full object-cover border border-[var(--cv-surface)]"
                    />
                  ) : (
                    <span
                      key={fc.id}
                      className="w-4 h-4 rounded-full bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] text-[9px] font-bold flex items-center justify-center border border-[var(--cv-surface)]"
                    >
                      {fc.nickname.slice(0, 1)}
                    </span>
                  )
                )}
              </span>
            )}
          </div>
        </motion.button>

        {/* Personal Knowledge Distillery Entry (Permanent User-Owned Notes Pool — Survives Video Deletion!) */}
        <motion.button
          type="button"
          data-tour="distillery-pool"
          data-motion-target="distillery"
          whileHover={isBasicFx ? undefined : { y: -2, scale: 1.015 }}
          whileTap={isBasicFx ? undefined : { scale: 0.96 }}
          transition={isBasicFx ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 21 }}
          onClick={() => onOpenDistillery(null)}
          className="group w-full p-2.5 rounded-[12px] border border-emerald-500/35 bg-gradient-to-br from-emerald-500/12 via-cyan-500/8 to-[var(--cv-surface)] hover:border-emerald-500 text-left transition-colors cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--cv-ink)]">
              <Gem className="w-3.5 h-3.5 text-emerald-500" />
              <span>个人沉淀池</span>
            </span>
            <span className="font-mono-num text-[10.5px] px-1.5 py-0.5 rounded-full bg-emerald-600 text-white font-semibold">
              {stats?.distillery_stats?.total_notes ?? 0}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--cv-ink-2)] truncate">
              {(stats?.distillery_stats?.total_notes ?? 0) > 0
                ? `已沉淀 ${stats?.distillery_stats?.distilled_count ?? 0} 篇 · 删视频不丢`
                : '个人笔记精华 · 删视频不丢'}
            </span>
            <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-300 shrink-0">永久资产</span>
          </div>
        </motion.button>

        {/* Unified ClipPro Shared Hub Entry (Merges Compound Studio + AI Editing + Shared Ideas/Assets) */}
        <motion.button
          type="button"
          data-tour="compound-studio"
          data-motion-target="benchmark"
          whileHover={isBasicFx ? undefined : { y: -2, scale: 1.015 }}
          whileTap={isBasicFx ? undefined : { scale: 0.96 }}
          transition={isBasicFx ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 21 }}
          onClick={() => (onOpenClipProHub ? onOpenClipProHub() : onOpenCompoundStudio())}
          className="group w-full p-2.5 rounded-[12px] border border-amber-500/40 bg-gradient-to-br from-amber-500/14 via-orange-500/7 to-[var(--cv-surface)] hover:border-amber-500 text-left transition-colors cursor-pointer shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--cv-ink)]">
              <img
                src="./clippro-icon.png"
                alt=""
                className="w-4 h-4 rounded-[4px] shrink-0"
              />
              <span>ClipPro</span>
            </span>
            <span
              data-tour="ai-editing-entry"
              data-motion-target="ai-editing"
              className="inline-flex items-center gap-1 font-mono-num text-[10.5px] px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 font-bold"
            >
              {(stats?.compound_stats?.queued_now_count ?? 0) > 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-slate-950 animate-pulse" />
              )}
              <span>
                {(stats?.clippro_assets_stats?.ideas_count ?? 0) +
                  (stats?.clippro_assets_stats?.templates_count ?? 0) +
                  (stats?.clippro_assets_stats?.music_assets_count ?? 0) +
                  (stats?.compound_stats?.videos_count ?? 0)}
              </span>
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--cv-ink-2)] truncate">
              {(stats?.clippro_assets_stats?.ideas_count ?? 0) > 0 ||
              (stats?.clippro_assets_stats?.templates_count ?? 0) > 0 ||
              (stats?.clippro_assets_stats?.music_assets_count ?? 0) > 0 ||
              (stats?.compound_stats?.videos_count ?? 0) > 0
                ? `创意 ${stats?.clippro_assets_stats?.ideas_count ?? 0} · 资产 ${(stats?.clippro_assets_stats?.templates_count ?? 0) + (stats?.clippro_assets_stats?.music_assets_count ?? 0)} · 对标 ${stats?.compound_stats?.videos_count ?? 0}`
                : '想法创意 · 模板音乐 · 剪辑直通'}
            </span>
            <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300 shrink-0">
              {onOpenAiEditing ? '共有中枢' : 'ClipPro'}
            </span>
          </div>
        </motion.button>

        {/* Same-Spot Density Toggle: 平常（精简聚焦） / 全部（完整展开） */}
        <div
          role="group"
          aria-label="侧栏显示密度"
          className="relative grid grid-cols-2 p-0.5 rounded-[9px] bg-[var(--cv-inset)] border border-[var(--cv-border)]"
        >
          {(['normal', 'all'] as const).map((modeKey) => {
            const isModeActive = sidebarMode === modeKey;
            return (
              <button
                key={modeKey}
                type="button"
                onClick={() => handleToggleSidebarMode(modeKey)}
                aria-pressed={isModeActive}
                className={cn(
                  'relative z-10 h-7 rounded-[7px] text-[12px] font-medium transition-colors cursor-pointer',
                  isModeActive
                    ? 'text-[var(--cv-ink)] font-semibold'
                    : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)]'
                )}
              >
                {isModeActive && (
                  <motion.span
                    layoutId={isBasicFx ? undefined : 'cv-sidebar-density-pill'}
                    transition={isBasicFx ? { duration: 0 } : { type: 'spring', stiffness: 430, damping: 24, mass: 0.72 }}
                    className="absolute inset-0 -z-10 rounded-[7px] bg-[var(--cv-surface-elevated)] shadow-xs"
                  />
                )}
                <span>{modeKey === 'normal' ? '平常' : '全部'}</span>
              </button>
            );
          })}
        </div>

        {/* Work Queues */}
        <nav aria-label="阅览队列" data-motion-target="queues" className="space-y-0.5">
          <div className="px-2.5 pb-1 text-[10.5px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)]">
            阅览队列
          </div>
          {visibleQueues.map((q) => {
            const active = filters.status === q.id;
            return (
              <button
                key={q.id}
                type="button"
                data-motion-target={q.id === 'trash' ? 'trash' : undefined}
                onClick={() => onUpdateFilters({ status: q.id })}
                className={cn(
                  'relative z-10 w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[9px] text-[13px] transition-colors duration-150 cursor-pointer border border-transparent',
                  active
                    ? 'text-[var(--cv-ink)] font-semibold'
                    : 'text-[var(--cv-ink-2)] hover:bg-[var(--cv-hover)] hover:text-[var(--cv-ink)]'
                )}
              >
                {active && (
                  <motion.span
                    layoutId={isBasicFx ? undefined : 'cv-sidebar-queue-pill'}
                    transition={isBasicFx ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 25, mass: 0.74 }}
                    className="absolute inset-0 -z-10 rounded-[9px] bg-[var(--cv-surface-elevated)] border border-[var(--cv-border)] shadow-xs"
                  />
                )}
                <span className="flex items-center gap-2 min-w-0">
                  <span style={{ color: q.color }} className="shrink-0">{q.icon}</span>
                  <span className="truncate">{q.label}</span>
                </span>
                <span className="tabular-nums text-[11.5px] text-[var(--cv-ink-muted)] shrink-0">
                  {q.count}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Video Platforms (Hides zero-count platforms by default so 全部 mode stays sleek & scannable) */}
        {showPlatformsSection && (
          <section aria-label="视频平台" className="space-y-1">
            <div className="px-2.5 pb-0.5 flex items-center justify-between text-[10.5px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)]">
              <button
                type="button"
                onClick={() => toggleSection('platforms')}
                className="inline-flex items-center gap-1 hover:text-[var(--cv-ink)] cursor-pointer"
              >
                {collapsedSections.platforms ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                <span>来源平台</span>
              </button>
              {!collapsedSections.platforms && zeroPlatformsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowEmptyPlatforms((v) => !v)}
                  className="text-[10px] font-medium tracking-normal normal-case text-[var(--cv-ink-muted)] hover:text-[var(--cv-accent)] cursor-pointer"
                >
                  {showEmptyPlatforms ? '收起空平台' : `+${zeroPlatformsCount} 空平台`}
                </button>
              )}
            </div>
            {!collapsedSections.platforms && (
              <div className="grid grid-cols-2 gap-1 px-1">
                {visiblePlatforms.map((p) => {
                  const active = filters.platform === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onUpdateFilters({ platform: p.id })}
                      className={cn(
                        'flex items-center justify-between px-2.5 py-1.5 rounded-[8px] text-[12px] border transition-all cursor-pointer',
                        active
                          ? 'bg-[var(--cv-accent-soft)] border-[var(--cv-accent)] text-[var(--cv-accent)] font-semibold'
                          : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-border-strong)] hover:text-[var(--cv-ink)]'
                      )}
                    >
                      <span className="truncate">{p.label}</span>
                      <span className="tabular-nums text-[11px] opacity-75">{p.count}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Mineral Topic Domains */}
        <section aria-label="主题领域" className="space-y-0.5">
          <div className="px-2.5 pb-1 flex items-center justify-between text-[10.5px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)]">
            <button
              type="button"
              onClick={() => toggleSection('categories')}
              className="inline-flex items-center gap-1 hover:text-[var(--cv-ink)] cursor-pointer"
            >
              {collapsedSections.categories ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              <span>主题领域</span>
              <span className="tabular-nums text-[10px] font-normal opacity-75">({allCategories.length})</span>
            </button>
            {!collapsedSections.categories && sidebarMode === 'normal' && allCategories.length > visibleCategories.length && (
              <button
                type="button"
                onClick={() => {
                  handleToggleSidebarMode('all');
                  setExpandAllCategories(true);
                }}
                className="text-[10.5px] font-medium tracking-normal normal-case text-[var(--cv-accent)] hover:underline cursor-pointer"
              >
                +{allCategories.length - visibleCategories.length} 项
              </button>
            )}
            {!collapsedSections.categories && sidebarMode === 'all' && allCategories.length > 6 && (
              <button
                type="button"
                onClick={() => setExpandAllCategories((v) => !v)}
                className="text-[10px] font-medium tracking-normal normal-case text-[var(--cv-accent)] hover:underline cursor-pointer"
              >
                {expandAllCategories ? '精简' : `展开 +${allCategories.length - 6}`}
              </button>
            )}
          </div>
          {!collapsedSections.categories && (!allCategories.length ? (
            <div className="px-2.5 py-1 text-[12px] text-[var(--cv-ink-muted)]">入库后自动归类</div>
          ) : (
            visibleCategories.map((cat) => {
              const active = filters.category === cat.name;
              const isPinned = Boolean(
                viewingFocus?.pinnedCategories.some((x) => x.toLowerCase() === cat.name.toLowerCase())
              );
              const isSnoozed = Boolean(
                viewingFocus?.snoozedCategories.some((x) => x.toLowerCase() === cat.name.toLowerCase())
              );
              return (
                <div
                  key={cat.name}
                  data-cat={cat.name}
                  data-cat-slot={getCategorySlot(cat.name)}
                  className={cn(
                    'cat-tone group w-full flex items-center justify-between gap-1 px-2 py-1 rounded-[8px] text-[12.5px] border transition-all',
                    active
                      ? 'bg-[var(--cv-surface-elevated)] border-[var(--cv-border)] text-[var(--cv-ink)] font-semibold shadow-xs'
                      : 'border-transparent text-[var(--cv-ink-2)] hover:bg-[var(--cv-hover)] hover:text-[var(--cv-ink)]',
                    isSnoozed && 'opacity-55'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onUpdateFilters({ category: active ? 'all' : cat.name })}
                    className="flex-1 flex items-center justify-between gap-2 min-w-0 py-0.5 text-left cursor-pointer"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: 'var(--pigment)' }}
                      />
                      <span className={cn('truncate', isSnoozed && 'line-through')}>{cat.name}</span>
                    </span>
                    <span className="tabular-nums text-[11.5px] text-[var(--cv-ink-muted)] shrink-0">
                      {cat.count}
                    </span>
                  </button>
                  {(onTogglePinCategory || onToggleSnoozeCategory) && (
                    <span className="inline-flex items-center gap-0.5 shrink-0">
                      {onTogglePinCategory && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePinCategory(cat.name);
                          }}
                          title={isPinned ? `取消置顶「${cat.name}」` : `置顶先看「${cat.name}」`}
                          className={cn(
                            'p-1 rounded-md cursor-pointer transition-opacity',
                            isPinned
                              ? 'text-[var(--cv-accent)] opacity-100'
                              : 'text-[var(--cv-ink-muted)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-[var(--cv-accent)]'
                          )}
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                      )}
                      {onToggleSnoozeCategory && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSnoozeCategory(cat.name);
                          }}
                          title={isSnoozed ? `恢复显示「${cat.name}」` : `暂不看「${cat.name}」（先收起，不删视频）`}
                          className={cn(
                            'p-1 rounded-md cursor-pointer transition-opacity',
                            isSnoozed
                              ? 'text-[var(--cv-danger)] opacity-100'
                              : 'text-[var(--cv-ink-muted)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-[var(--cv-ink)]'
                          )}
                        >
                          {isSnoozed ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        </button>
                      )}
                    </span>
                  )}
                </div>
              );
            })
          ))}
        </section>

        {/* High-Signal Creators */}
        <section aria-label="宝藏博主" className="space-y-0.5">
          <div className="px-2.5 pb-1 flex items-center justify-between text-[10.5px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)]">
            <button
              type="button"
              onClick={() => toggleSection('authors')}
              className="inline-flex items-center gap-1 hover:text-[var(--cv-ink)] cursor-pointer"
            >
              {collapsedSections.authors ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              <span>宝藏博主</span>
              <span className="tabular-nums text-[10px] font-normal opacity-75">({allAuthors.length})</span>
            </button>
            {!collapsedSections.authors && sidebarMode === 'normal' && allAuthors.length > visibleAuthors.length && (
              <button
                type="button"
                onClick={() => handleToggleSidebarMode('all')}
                className="text-[10.5px] font-medium tracking-normal normal-case text-[var(--cv-accent)] hover:underline cursor-pointer"
              >
                全部
              </button>
            )}
            {!collapsedSections.authors && sidebarMode === 'all' && allAuthors.length > 5 && (
              <button
                type="button"
                onClick={() => setExpandAllAuthors((v) => !v)}
                className="text-[10px] font-medium tracking-normal normal-case text-[var(--cv-accent)] hover:underline cursor-pointer"
              >
                {expandAllAuthors ? '精简' : `展开 +${Math.min(allAuthors.length, 15) - 5}`}
              </button>
            )}
          </div>
          {!collapsedSections.authors && (!allAuthors.length ? (
            <div className="px-2.5 py-1 text-[12px] text-[var(--cv-ink-muted)]">暂无博主聚合</div>
          ) : (
            visibleAuthors.map((a) => {
              const active = filters.author === a.name;
              const authorPlat = (a.platform || 'douyin').toLowerCase();
              const isFollowed = followedSet.has(`${authorPlat}:${a.name.toLowerCase()}`);
              const isAuthorSnoozed = Boolean(
                viewingFocus?.snoozedAuthors.some((x) => x.toLowerCase() === a.name.toLowerCase())
              );
              return (
                <div
                  key={`${authorPlat}:${a.name}`}
                  className={cn(
                    'group w-full flex items-center justify-between gap-1 px-2 py-1 rounded-[8px] text-[12.5px] border transition-all',
                    active
                      ? 'bg-[var(--cv-surface-elevated)] border-[var(--cv-border)] text-[var(--cv-ink)] font-semibold'
                      : 'border-transparent text-[var(--cv-ink-2)] hover:bg-[var(--cv-hover)] hover:text-[var(--cv-ink)]',
                    isAuthorSnoozed && 'opacity-55'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onUpdateFilters({ author: active ? 'all' : a.name })}
                    className="flex-1 flex items-center justify-between gap-2 min-w-0 py-0.5 text-left cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <UserRound className="w-3.5 h-3.5 shrink-0 opacity-60" />
                      <span className={cn('truncate', isAuthorSnoozed && 'line-through')}>{a.name}</span>
                    </span>
                    <span className="tabular-nums text-[11px] text-[var(--cv-ink-muted)] shrink-0">
                      {a.avg_rating ? `★${a.avg_rating} · ` : ''}{a.count}
                    </span>
                  </button>
                  {onToggleSnoozeAuthor && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSnoozeAuthor(a.name);
                      }}
                      title={isAuthorSnoozed ? `恢复显示 @${a.name}` : `暂不看 @${a.name}（先收起，不取消关注）`}
                      className={cn(
                        'p-1 rounded-md cursor-pointer shrink-0 transition-opacity',
                        isAuthorSnoozed
                          ? 'text-[var(--cv-danger)] opacity-100'
                          : 'text-[var(--cv-ink-muted)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-[var(--cv-ink)]'
                      )}
                    >
                      {isAuthorSnoozed ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isFollowed) {
                        const found = followedCreators.find(
                          (fc) =>
                            (fc.platform || 'douyin').toLowerCase() === authorPlat &&
                            fc.nickname.toLowerCase() === a.name.toLowerCase()
                        );
                        onOpenCreatorZone(found?.id ?? null);
                      } else {
                        onFollowAuthor(a.name, authorPlat);
                      }
                    }}
                    title={isFollowed ? `已重点关注 @${a.name}（点击进入博主专区）` : `将 @${a.name} 设为重点关注博主`}
                    className={cn(
                      'p-1 rounded-md cursor-pointer shrink-0 transition-opacity',
                      isFollowed
                        ? 'text-amber-500 opacity-100'
                        : 'text-[var(--cv-ink-muted)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-[var(--cv-accent)]'
                    )}
                  >
                    <Star className={cn('w-3.5 h-3.5', isFollowed && 'fill-amber-500')} />
                  </button>
                </div>
              );
            })
          ))}
        </section>

        {/* Tags Cloud (Collapsible by default so 全部 mode stays crisp; auto-expands if a tag filter is active) */}
        {(sidebarMode === 'all' || filters.tag !== 'all') && Boolean(stats?.tags?.length) && (
          <section aria-label="高频标签" className="space-y-1.5">
            <button
              type="button"
              onClick={() => toggleSection('tags')}
              className="w-full px-2.5 flex items-center justify-between text-[10.5px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1">
                {collapsedSections.tags && filters.tag === 'all' ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                <span>高频标签</span>
                <span className="tabular-nums text-[10px] font-normal opacity-75">({Math.min(stats!.tags.length, 14)})</span>
              </span>
              <span className="text-[10px] font-normal tracking-normal normal-case">
                {collapsedSections.tags && filters.tag === 'all' ? '展开' : '收起'}
              </span>
            </button>
            {(!collapsedSections.tags || filters.tag !== 'all') && (
              <div className="flex flex-wrap gap-1.5 px-1.5">
                {stats!.tags.slice(0, 14).map((t) => {
                  const active = filters.tag === t.name;
                  return (
                    <button
                      key={t.name}
                      type="button"
                      onClick={() => onUpdateFilters({ tag: active ? 'all' : t.name })}
                      className={cn(
                        'px-2 py-0.5 rounded-full text-[11.5px] border transition-colors cursor-pointer',
                        active
                          ? 'bg-[var(--cv-accent-soft)] border-[var(--cv-accent)] text-[var(--cv-accent)] font-semibold'
                          : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-border-strong)] hover:text-[var(--cv-ink)]'
                      )}
                    >
                      #{t.name}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Sidebar Footer: Demo banner + Optional Strategy Button + 3-Theme Switcher */}
      <footer className="p-2.5 border-t border-[var(--cv-border)] space-y-2 shrink-0">
        {c.demo > 0 && (
          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-[8px] bg-[var(--cv-todo-soft)] text-[var(--cv-todo)] text-[11.5px] font-semibold">
            <span>含 {c.demo} 条演示卡片</span>
            <button
              type="button"
              onClick={onClearDemo}
              className="text-[var(--cv-danger)] hover:underline cursor-pointer font-semibold"
            >
              一键清空
            </button>
          </div>
        )}

        {sidebarMode === 'all' && (
          <button
            type="button"
            onClick={onOpenPlatformHub}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:bg-[var(--cv-hover)] text-[12px] text-[var(--cv-ink)] transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 font-medium">
              <Link2 className="w-3.5 h-3.5 text-[var(--cv-done)]" />
              <span>穿透策略与战报</span>
            </span>
            <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--cv-done-soft)] text-[var(--cv-done)] font-semibold">
              L1-L4
            </span>
          </button>
        )}

        <div data-tour="theme-switch">
          <ThemeSwitcher theme={theme} onChange={onThemeChange} compact />
        </div>

        <button
          type="button"
          data-tour="agent-setup"
          data-motion-target="settings"
          onClick={() =>
            onOpenSettings(
              storage?.over_limit
                ? 'storage'
                : hasUpdate
                  ? 'about'
                  : 'appearance'
            )
          }
          className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:bg-[var(--cv-hover)] text-[12px] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2 font-medium shrink-0">
            <span className="relative inline-flex">
              <Settings className="w-3.5 h-3.5" />
              {hasUpdate && (
                <span
                  aria-label="发现新版本"
                  className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[var(--cv-done)] ring-2 ring-[var(--cv-inset)]"
                />
              )}
            </span>
            <span>设置与存储</span>
          </span>
          <span
            title={
              hasUpdate
                ? 'GitHub 发现新版本，点击查看更新'
                : storage
                  ? `软件+视频+知识库共占 ${storage.total_label} / 上限 ${storage.max_limit_gb}G`
                  : 'ClipVault v3.5'
            }
            className={cn(
              'font-mono-num text-[10.5px] px-1.5 py-0.5 rounded border truncate',
              storage?.over_limit
                ? 'bg-[var(--cv-danger-soft)] border-[var(--cv-danger)]/40 text-[var(--cv-danger)] font-bold'
                : hasUpdate
                  ? 'bg-[var(--cv-done-soft)] border-[var(--cv-done)]/40 text-[var(--cv-done)] font-semibold'
                  : (storage?.crossed_threshold_gb || 0) > 0
                    ? 'bg-[var(--cv-todo-soft)] border-[var(--cv-todo)]/40 text-[var(--cv-todo)] font-semibold'
                    : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-muted)]'
            )}
          >
            {hasUpdate ? '有更新' : storage ? `${storage.total_label}/${storage.max_limit_gb}G` : 'v3.5'}
          </span>
        </button>
      </footer>
    </aside>
  );
});
