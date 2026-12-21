import * as React from 'react';
import { motion } from 'motion/react';
import { CalendarClock, ShieldCheck, Zap } from 'lucide-react';
import type { AppConfig, FilterState, VaultStats } from '@/lib/api';
import { cn, PLATFORM_META } from '@/lib/utils';

interface HeroDigestProps {
  stats: VaultStats | null;
  config: AppConfig | null;
  filters: FilterState;
  showHeatmap: boolean;
  onUpdateFilters: (patch: Partial<FilterState>) => void;
  onOpenHub: (tab: 'strategy' | 'reports' | 'agent') => void;
  onOpenQuickDigest?: () => void;
}

export function HeroDigest({
  stats,
  config,
  filters,
  showHeatmap,
  onUpdateFilters,
  onOpenHub,
  onOpenQuickDigest,
}: HeroDigestProps) {
  const c = stats?.counts ?? { all: 0, inbox: 0, todo: 0, done: 0, trash: 0, starred: 0, high_rating: 0, demo: 0 };
  const lv = stats?.levels ?? { L4: 0, L3: 0, L2: 0, L1: 0, L0: 0 };

  const todayFmt = React.useMemo(
    () =>
      new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        weekday: 'long',
      }).format(new Date()),
    []
  );

  let headline = '已接通 Agent 自动通道，静候首批视频总结';
  let sub = '完成一次平台登录后，Agent 后台定时整理抖音 / B站 / 小红书收藏并实时送达，你只管阅读与决策。';
  if (c.all > 0 && c.inbox > 0) {
    headline = `有 ${c.inbox} 条新整理待检阅，共沉淀 ${c.all} 条知识`;
    const latest = stats?.recent_logs?.[0];
    if (latest) {
      const dt = new Date(latest.created_at).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const rawLabel = (latest.summary || latest.source || '自动同步')
        .replace(/管道穿透入库[（(]incremental[)）]/i, '自动增量同步')
        .replace(/管道穿透入库[（(]initial_top15[)）]/i, '首次精选整理')
        .replace(/管道穿透入库[（(]manual[)）]/i, '手动穿透整理')
        .replace(/管道穿透入库/i, '自动整理');
      const deltaText =
        latest.inserted_count > 0 && latest.updated_count > 0
          ? `新增 ${latest.inserted_count} 条、更新 ${latest.updated_count} 条`
          : latest.inserted_count > 0
            ? `新增 ${latest.inserted_count} 条`
            : latest.updated_count > 0
              ? `更新 ${latest.updated_count} 条`
              : '已核对最新收藏';
      sub = `最近整理：${dt} · ${rawLabel}（${deltaText}）· 点开任意卡片即可进入双栏放映室`;
    } else {
      sub = '点开任意卡片即可进入双栏放映室（J / K 连刷切换），边放视频边看重点高亮与批注。';
    }
  } else if (c.all > 0) {
    headline = `收件箱已清零 · 累计沉淀 ${c.all} 条短视频精华`;
    sub = `${c.todo} 条待实操行动队列 · ${c.high_rating} 条 4★ 以上高含金量内容，随时按 Ctrl+K 瞬间直达。`;
  }

  const heatmap = stats?.heatmap ?? [];
  const total84 = heatmap.reduce((s, d) => s + d.count, 0);
  const activeDays = heatmap.filter((d) => d.count > 0).length;

  return (
    <section
      aria-label="今日策展总览"
      className="cv-card-surface rounded-[16px] px-5 py-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <span className="text-[11.5px] font-semibold tracking-wider text-[var(--cv-accent)]">
              {todayFmt} · CLIPVAULT 策展简报
            </span>
            {config && (
              <button
                type="button"
                onClick={() => onOpenHub('strategy')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--cv-inset)] border border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] transition-colors cursor-pointer"
              >
                <CalendarClock className="w-3 h-3" />
                <span>
                  {config.platforms.map((p) => PLATFORM_META[p]?.short || p).join('/')} ·{' '}
                  {config.scopes.length === 2 ? '收藏+喜爱' : config.scopes[0] === 'like' ? '仅喜爱' : '仅收藏'} ·{' '}
                  {config.schedule.enabled ? `每晚 ${config.schedule.time}` : '手动穿透'}
                </span>
              </button>
            )}
            {c.all > 0 && (
              <button
                type="button"
                onClick={() => onOpenHub('reports')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--cv-done-soft)] text-[var(--cv-done)] hover:opacity-85 transition-opacity cursor-pointer"
              >
                <ShieldCheck className="w-3 h-3" />
                <span>L4 全息 {lv.L4} · 战报</span>
              </button>
            )}
            {c.inbox > 0 && onOpenQuickDigest && (
              <button
                type="button"
                onClick={onOpenQuickDigest}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--cv-accent)]/12 text-[var(--cv-accent)] border border-[var(--cv-accent)]/30 hover:bg-[var(--cv-accent)] hover:text-white transition-colors cursor-pointer"
                title="快速刷完一批待检阅视频"
              >
                <Zap className="w-3 h-3" />
                <span>3 分钟速览</span>
              </button>
            )}
          </div>
          <h2 className="font-editorial text-[21px] font-bold leading-snug text-[var(--cv-ink)] m-0">
            {headline}
          </h2>
          <p className="text-[12.5px] text-[var(--cv-ink-muted)] mt-1 mb-0">{sub}</p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => onUpdateFilters({ status: 'inbox', min_rating: '0' })}
            className="min-w-[88px] px-3.5 py-2.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:bg-[var(--cv-surface-elevated)] text-left transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-[var(--cv-ink-muted)] font-medium">待检阅</div>
            <div className="font-editorial text-[22px] font-bold leading-tight tabular-nums text-[var(--cv-ink)]">
              {c.inbox}
            </div>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => onUpdateFilters({ status: 'todo', min_rating: '0' })}
            className="min-w-[88px] px-3.5 py-2.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:bg-[var(--cv-surface-elevated)] text-left transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-[var(--cv-ink-muted)] font-medium">待实操</div>
            <div className="font-editorial text-[22px] font-bold leading-tight tabular-nums text-[var(--cv-todo)]">
              {c.todo}
            </div>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={() =>
              onUpdateFilters({
                status: 'all',
                min_rating: filters.min_rating === '4' ? '0' : '4',
              })
            }
            className="min-w-[88px] px-3.5 py-2.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:bg-[var(--cv-surface-elevated)] text-left transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-[var(--cv-ink-muted)] font-medium">4★+ 精华</div>
            <div className="font-editorial text-[22px] font-bold leading-tight tabular-nums text-[var(--cv-accent)]">
              {c.high_rating}
            </div>
          </motion.button>
        </div>
      </div>

      {showHeatmap && heatmap.length > 0 && (
        <div className="pt-3 border-t border-[var(--cv-border)] space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--cv-ink-muted)]">
            <span>
              {filters.day
                ? `已聚焦单日：${filters.day}（再次点击取消）`
                : `近 84 天共沉淀 ${total84} 条 · 活跃 ${activeDays} 天（点击方块单日聚焦）`}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px]">
              <span>少</span>
              {[0, 1, 2, 3].map((lv) => (
                <i
                  key={lv}
                  className="inline-block w-2.5 h-2.5 rounded-[3px]"
                  style={{ backgroundColor: `var(--cv-hm-${lv})` }}
                />
              ))}
              <span>多</span>
            </span>
          </div>
          <div className="grid grid-cols-[repeat(42,minmax(0,1fr))] gap-[3px]">
            {heatmap.map((d) => {
              const lv = d.count === 0 ? 0 : d.count === 1 ? 1 : d.count <= 3 ? 2 : 3;
              const selected = filters.day === d.date;
              return (
                <button
                  key={d.date}
                  type="button"
                  title={`${d.date}：${d.count} 条收藏`}
                  aria-label={`${d.date} ${d.count} 条`}
                  onClick={() => onUpdateFilters({ day: selected ? '' : d.date })}
                  className={cn(
                    'h-[11px] w-full rounded-[3px] transition-transform duration-150 hover:scale-125 cursor-pointer',
                    selected && 'ring-2 ring-[var(--cv-ink)] ring-offset-1 ring-offset-[var(--cv-surface)]'
                  )}
                  style={{ backgroundColor: `var(--cv-hm-${lv})` }}
                />
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
