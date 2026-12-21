import * as React from 'react';
import {
  Calendar,
  CheckSquare,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { VaultStats, VideoItem } from '@/lib/api';
import { cn, CONTENT_TYPES } from '@/lib/utils';
import type { ViewingFocusPersistMode, ViewingFocusState } from '@/lib/curationPrefs';
import { resetAllFocus, restoreAllSnoozed } from '@/lib/curationPrefs';
import { SegmentedControl } from './ui/segmented-control';
import { Button } from './ui/button';
import { ViewingFocusPopover } from './ViewingFocusPopover';

export interface VaultFilterBarProps {
  filters: {
    q: string;
    source_list: string;
    date_range: string;
    date_field: 'collected_at' | 'published_at';
    day: string;
    penetration_level: string;
    min_rating: string;
    hide_ads: boolean;
    sort: string;
    content_type: string;
  };
  stats: VaultStats | null;
  view: 'grid' | 'table' | 'timeline';
  onViewChange: (v: 'grid' | 'table' | 'timeline') => void;
  selectionMode: boolean;
  bulkSelectedCount: number;
  onToggleSelectionMode: () => void;
  focusPopoverOpen: boolean;
  onSetFocusPopoverOpen: React.Dispatch<React.SetStateAction<boolean>>;
  viewingFocus: ViewingFocusState;
  updateViewingFocus: (updater: (prev: ViewingFocusState) => ViewingFocusState) => void;
  snoozedRulesCount: number;
  pinnedRulesCount: number;
  hiddenCountInView: number;
  hiddenByPinFocus: number;
  visibleCount: number;
  itemsCount: number;
  globalMatchCount: number;
  activeChips: Array<{ label: string; clear: () => void }>;
  onUpdateFilters: (patch: Record<string, unknown>) => void;
  onResetAllFilters: () => void;
  onSwitchGlobalSearch: () => void;
  onToggleSnoozeCategory: (cat: string) => void;
  onToggleSnoozeAuthor: (author: string) => void;
  onTogglePinCategory: (cat: string) => void;
  onTogglePinAuthor: (author: string) => void;
}

export function VaultFilterBar({
  filters,
  stats,
  view,
  onViewChange,
  selectionMode,
  bulkSelectedCount,
  onToggleSelectionMode,
  focusPopoverOpen,
  onSetFocusPopoverOpen,
  viewingFocus,
  updateViewingFocus,
  snoozedRulesCount,
  pinnedRulesCount,
  hiddenCountInView,
  hiddenByPinFocus,
  visibleCount,
  itemsCount,
  globalMatchCount,
  activeChips,
  onUpdateFilters,
  onResetAllFilters,
  onSwitchGlobalSearch,
  onToggleSnoozeCategory,
  onToggleSnoozeAuthor,
  onTogglePinCategory,
  onTogglePinAuthor,
}: VaultFilterBarProps) {
  return (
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
            onChange={(v) => onUpdateFilters({ source_list: v })}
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
            onChange={(v) => onUpdateFilters({ date_range: v, day: '' })}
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
            onChange={(e) => onUpdateFilters({ date_field: e.target.value as 'collected_at' | 'published_at' })}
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
            onClick={onToggleSelectionMode}
            className="h-8 px-2.5 text-[12px] gap-1"
            title="勾选多张卡片批量释放视频空间、改分类或归档"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>{selectionMode ? `退出多选(${bulkSelectedCount})` : '多选管理'}</span>
          </Button>

          <select
            value={filters.penetration_level}
            onChange={(e) => onUpdateFilters({ penetration_level: e.target.value })}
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
            onChange={(e) => onUpdateFilters({ min_rating: e.target.value })}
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
              onChange={(e) => onUpdateFilters({ hide_ads: e.target.checked })}
              className="w-3.5 h-3.5 cursor-pointer"
            />
            <span>去推广</span>
          </label>

          <select
            value={filters.sort}
            onChange={(e) => onUpdateFilters({ sort: e.target.value })}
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
                onClick={() => onUpdateFilters({ content_type: t })}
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
              onClick={() => onSetFocusPopoverOpen((o) => !o)}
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
              onClose={() => onSetFocusPopoverOpen(false)}
              state={viewingFocus}
              stats={stats}
              hiddenCountInView={hiddenCountInView}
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
              onToggleSnoozeCategory={onToggleSnoozeCategory}
              onToggleSnoozeAuthor={onToggleSnoozeAuthor}
              onTogglePinCategory={onTogglePinCategory}
              onTogglePinAuthor={onTogglePinAuthor}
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
            共 {visibleCount} 条
          </span>
          <SegmentedControl
            id="view-mode"
            ariaLabel="视图模式"
            value={view}
            onChange={onViewChange}
            options={[
              { value: 'grid', label: '卡片', icon: <LayoutGrid className="w-3.5 h-3.5" /> },
              { value: 'table', label: '表格', icon: <List className="w-3.5 h-3.5" /> },
              { value: 'timeline', label: '时间线', icon: <Calendar className="w-3.5 h-3.5" /> },
            ]}
          />
        </div>
      </div>

      {/* Subtle Snooze / Focus Recovery Strip */}
      {(hiddenCountInView > 0 || (viewingFocus.focusPinnedOnly && hiddenByPinFocus > 0)) && (
        <div className="pt-2 border-t border-dashed border-[var(--cv-border)] flex items-center justify-between gap-2 flex-wrap text-[11.5px] text-[var(--cv-ink-2)]">
          <span className="inline-flex items-center gap-1.5">
            <EyeOff className="w-3.5 h-3.5 text-[var(--cv-ink-muted)]" />
            <span>
              {hiddenCountInView > 0 && `当前画面已先收起 ${hiddenCountInView} 条`}
              {hiddenCountInView > 0 && viewingFocus.focusPinnedOnly && hiddenByPinFocus > 0 && ' · '}
              {viewingFocus.focusPinnedOnly && hiddenByPinFocus > 0 && `仅看置顶偏爱（其余 ${hiddenByPinFocus} 条已折叠）`}
              <span className="text-[var(--cv-ink-muted)] ml-1.5">
                · {viewingFocus.persistMode === 'session' ? '重启后自动回归原样' : '已设为持久记住'}
              </span>
            </span>
          </span>
          <span className="inline-flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onSetFocusPopoverOpen(true)}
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
            onClick={onResetAllFilters}
            className="text-[12px] font-semibold text-[var(--cv-accent)] hover:underline px-1.5 cursor-pointer"
          >
            重置全部
          </button>
        </div>
      )}

      {/* Smart Global Search Hint */}
      {filters.q.trim() && globalMatchCount > itemsCount && (
        <div className="pt-2 border-t border-dashed border-[var(--cv-border)] flex items-center justify-between gap-3 flex-wrap text-[12px]">
          <span className="text-[var(--cv-ink-2)]">
            当前筛选范围内找到 <strong className="tabular-nums text-[var(--cv-ink)]">{itemsCount}</strong> 条，全库共有{' '}
            <strong className="tabular-nums text-[var(--cv-accent)]">{globalMatchCount}</strong> 条包含「{filters.q.trim()}」
          </span>
          <button
            type="button"
            onClick={onSwitchGlobalSearch}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] text-[11.5px] font-semibold cursor-pointer hover:opacity-92 shadow-xs"
          >
            <Search className="w-3 h-3" />
            <span>切换全库查看全部 {globalMatchCount} 条</span>
          </button>
        </div>
      )}
    </section>
  );
}

export type { VideoItem };
