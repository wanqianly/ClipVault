import * as React from 'react';
import {
  CheckCircle2,
  Clock,
  Inbox,
  Layers,
  Link2,
  Settings,
  Star,
  Trash2,
  UserRound,
} from 'lucide-react';
import type { FilterState, VaultStats } from '@/lib/api';
import { cn, getCategorySlot, PLATFORM_META, type ThemeId } from '@/lib/utils';
import { ThemeSwitcher } from './ThemeSwitcher';

interface SidebarProps {
  stats: VaultStats | null;
  filters: FilterState;
  theme: ThemeId;
  onThemeChange: (t: ThemeId) => void;
  onUpdateFilters: (patch: Partial<FilterState>) => void;
  onOpenPlatformHub: () => void;
  onOpenSettings: () => void;
  onClearDemo: () => void;
}

export function Sidebar({
  stats,
  filters,
  theme,
  onThemeChange,
  onUpdateFilters,
  onOpenPlatformHub,
  onOpenSettings,
  onClearDemo,
}: SidebarProps) {
  const c = stats?.counts ?? { all: 0, inbox: 0, todo: 0, done: 0, trash: 0, starred: 0, high_rating: 0, demo: 0 };

  const queues = [
    { id: 'all', label: '全部有效收藏', count: c.all, icon: <Layers className="w-3.5 h-3.5" />, color: 'var(--cv-ink-muted)' },
    { id: 'inbox', label: '待检阅', count: c.inbox, icon: <Inbox className="w-3.5 h-3.5" />, color: 'var(--cv-accent)' },
    { id: 'todo', label: '待实操', count: c.todo, icon: <Clock className="w-3.5 h-3.5" />, color: 'var(--cv-todo)' },
    { id: 'done', label: '已吸收', count: c.done, icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: 'var(--cv-done)' },
    { id: 'starred', label: '标星精选', count: c.starred, icon: <Star className="w-3.5 h-3.5" />, color: '#D97706' },
    { id: 'trash', label: '低质 / 回收站', count: c.trash, icon: <Trash2 className="w-3.5 h-3.5" />, color: 'var(--cv-danger)' },
  ];

  const platforms = [
    { id: 'all', label: '全部平台', count: c.all },
    { id: 'douyin', label: PLATFORM_META.douyin.label, count: stats?.platforms?.douyin ?? 0 },
    { id: 'bilibili', label: PLATFORM_META.bilibili.short, count: stats?.platforms?.bilibili ?? 0 },
    { id: 'xiaohongshu', label: PLATFORM_META.xiaohongshu.label, count: stats?.platforms?.xiaohongshu ?? 0 },
  ];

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
      <div className="cv-scroller flex-1 min-h-0 overflow-y-auto px-2.5 py-3 space-y-4">
        {/* Work Queues */}
        <nav aria-label="阅览队列" className="space-y-0.5">
          <div className="px-2.5 pb-1.5 text-[10.5px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)]">
            阅览队列
          </div>
          {queues.map((q) => {
            const active = filters.status === q.id;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => onUpdateFilters({ status: q.id })}
                className={cn(
                  'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[9px] text-[13px] transition-all duration-150 cursor-pointer border',
                  active
                    ? 'bg-[var(--cv-surface-elevated)] border-[var(--cv-border)] text-[var(--cv-ink)] font-semibold shadow-xs'
                    : 'border-transparent text-[var(--cv-ink-2)] hover:bg-[var(--cv-hover)] hover:text-[var(--cv-ink)]'
                )}
              >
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

        {/* Video Platforms */}
        <section aria-label="视频平台" className="space-y-1">
          <div className="px-2.5 pb-1 text-[10.5px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)]">
            来源平台
          </div>
          <div className="grid grid-cols-2 gap-1 px-1">
            {platforms.map((p) => {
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
        </section>

        {/* Mineral Topic Domains */}
        <section aria-label="主题领域" className="space-y-0.5">
          <div className="px-2.5 pb-1 text-[10.5px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)]">
            主题领域
          </div>
          {!stats?.categories?.length ? (
            <div className="px-2.5 py-1 text-[12px] text-[var(--cv-ink-muted)]">入库后自动归类</div>
          ) : (
            stats.categories.map((cat) => {
              const active = filters.category === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  data-cat={cat.name}
                  data-cat-slot={getCategorySlot(cat.name)}
                  onClick={() => onUpdateFilters({ category: active ? 'all' : cat.name })}
                  className={cn(
                    'cat-tone w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] text-[12.5px] border transition-all cursor-pointer',
                    active
                      ? 'bg-[var(--cv-surface-elevated)] border-[var(--cv-border)] text-[var(--cv-ink)] font-semibold shadow-xs'
                      : 'border-transparent text-[var(--cv-ink-2)] hover:bg-[var(--cv-hover)] hover:text-[var(--cv-ink)]'
                  )}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: 'var(--pigment)' }}
                    />
                    <span className="truncate">{cat.name}</span>
                  </span>
                  <span className="tabular-nums text-[11.5px] text-[var(--cv-ink-muted)]">{cat.count}</span>
                </button>
              );
            })
          )}
        </section>

        {/* High-Signal Creators */}
        <section aria-label="宝藏博主" className="space-y-0.5">
          <div className="px-2.5 pb-1 text-[10.5px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)]">
            宝藏博主
          </div>
          {!stats?.authors?.length ? (
            <div className="px-2.5 py-1 text-[12px] text-[var(--cv-ink-muted)]">暂无博主聚合</div>
          ) : (
            stats.authors.slice(0, 6).map((a) => {
              const active = filters.author === a.name;
              return (
                <button
                  key={a.name}
                  type="button"
                  onClick={() => onUpdateFilters({ author: active ? 'all' : a.name })}
                  className={cn(
                    'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] text-[12.5px] border transition-all cursor-pointer',
                    active
                      ? 'bg-[var(--cv-surface-elevated)] border-[var(--cv-border)] text-[var(--cv-ink)] font-semibold'
                      : 'border-transparent text-[var(--cv-ink-2)] hover:bg-[var(--cv-hover)] hover:text-[var(--cv-ink)]'
                  )}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <UserRound className="w-3.5 h-3.5 shrink-0 opacity-60" />
                    <span className="truncate">{a.name}</span>
                  </span>
                  <span className="tabular-nums text-[11px] text-[var(--cv-ink-muted)] shrink-0">
                    {a.avg_rating ? `★${a.avg_rating} · ` : ''}{a.count}
                  </span>
                </button>
              );
            })
          )}
        </section>

        {/* Tags Cloud (Flex Wrap per ui-ux-pro-max Chip Collection Reflow) */}
        {Boolean(stats?.tags?.length) && (
          <section aria-label="高频标签" className="space-y-1.5">
            <div className="px-2.5 text-[10.5px] font-bold tracking-widest uppercase text-[var(--cv-ink-muted)]">
              高频标签
            </div>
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
          </section>
        )}
      </div>

      {/* Sidebar Footer: Demo banner + Platform Hub + 3-Theme Switcher */}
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

        <ThemeSwitcher theme={theme} onChange={onThemeChange} compact />

        <button
          type="button"
          onClick={onOpenSettings}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:bg-[var(--cv-hover)] text-[12px] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2 font-medium">
            <Settings className="w-3.5 h-3.5" />
            <span>设置与指南</span>
          </span>
          <span className="font-mono-num text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-ink-muted)]">
            v1.0.2
          </span>
        </button>
      </footer>
    </aside>
  );
}
