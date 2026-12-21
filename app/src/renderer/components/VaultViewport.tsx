import * as React from 'react';
import { LayoutGroup, motion } from 'motion/react';
import { Eye, Radio, Sparkles } from 'lucide-react';
import type { VideoItem } from '@/lib/api';
import { Button } from './ui/button';
import { VirtualVideoGrid, VirtualVideoTable } from './VirtualVideoGrid';

interface VaultViewportProps {
  view: 'grid' | 'table' | 'timeline';
  visibleItems: VideoItem[];
  timelineGroups: Array<[string, VideoItem[]]>;
  totalInDb: number;
  hiddenCountInView: number;
  focusPinnedOnly: boolean;
  hiddenByPinFocus: number;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  renderCard: (item: VideoItem, globalIndex: number) => React.ReactNode;
  onSelectItem: (item: VideoItem) => void;
  onOpenHub: () => void;
  onLoadDemo: () => void;
  onRestoreFocus: () => void;
  onResetFilters: () => void;
}

const TIMELINE_BATCH = 60;

export function VaultViewport({
  view,
  visibleItems,
  timelineGroups,
  totalInDb,
  hiddenCountInView,
  focusPinnedOnly,
  hiddenByPinFocus,
  scrollContainerRef,
  renderCard,
  onSelectItem,
  onOpenHub,
  onLoadDemo,
  onRestoreFocus,
  onResetFilters,
}: VaultViewportProps) {
  const [timelineLimit, setTimelineLimit] = React.useState(TIMELINE_BATCH);
  const sentinelRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (view !== 'timeline') return;
    setTimelineLimit(TIMELINE_BATCH);
  }, [view, visibleItems.length]);

  React.useEffect(() => {
    if (view !== 'timeline' || timelineLimit >= visibleItems.length) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setTimelineLimit((prev) => Math.min(visibleItems.length, prev + TIMELINE_BATCH));
        }
      },
      { root: scrollContainerRef.current, rootMargin: '260px' }
    );
    io.observe(node);
    return () => io.disconnect();
  }, [view, timelineLimit, visibleItems.length, scrollContainerRef]);

  if (visibleItems.length === 0) {
    return (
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
              <Button variant="primary" onClick={onOpenHub}>
                查看 Agent 自动直连配置
              </Button>
              <Button variant="subtle" onClick={onLoadDemo}>
                <Sparkles className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                <span>点开内置 3.2 实机演示视频体验放映室</span>
              </Button>
            </div>
          </>
        ) : hiddenCountInView > 0 || (focusPinnedOnly && hiddenByPinFocus > 0) ? (
          <div className="space-y-3">
            <h2 className="font-editorial text-[19px] font-bold m-0">当前筛选下的视频都被你「先收起」啦</h2>
            <p className="text-[13px] text-[var(--cv-ink-2)] m-0">
              视频都完好保存在库里，不会影响后台继续收录。
            </p>
            <Button variant="primary" onClick={onRestoreFocus}>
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
            <Button variant="subtle" onClick={onResetFilters}>
              重置全部筛选
            </Button>
          </div>
        )}
      </motion.section>
    );
  }

  if (view === 'table') {
    return (
      <VirtualVideoTable
        items={visibleItems}
        scrollContainerRef={scrollContainerRef}
        onSelect={onSelectItem}
      />
    );
  }

  if (view === 'timeline') {
    let remaining = timelineLimit;
    const visibleGroups: Array<[string, VideoItem[]]> = [];
    for (const [day, group] of timelineGroups) {
      if (remaining <= 0) break;
      if (group.length <= remaining) {
        visibleGroups.push([day, group]);
        remaining -= group.length;
      } else {
        visibleGroups.push([day, group.slice(0, remaining)]);
        remaining = 0;
      }
    }
    const renderedCount = Math.min(visibleItems.length, timelineLimit);

    return (
      <LayoutGroup>
        <div data-tour="card-grid" className="space-y-6">
          {visibleGroups.map(([day, group]) => (
            <section key={day} className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="font-editorial text-[15.5px] font-bold tabular-nums text-[var(--cv-ink)]">
                  {day}
                </span>
                <span className="text-[11.5px] text-[var(--cv-ink-muted)]">{group.length} 条</span>
                <div className="flex-1 h-px bg-[var(--cv-border)]" />
              </div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(336px,1fr))] gap-4">
                {group.map((it, idx) => renderCard(it, idx))}
              </div>
            </section>
          ))}
          {renderedCount < visibleItems.length && (
            <div ref={sentinelRef} className="py-4 text-center">
              <Button
                variant="subtle"
                size="sm"
                onClick={() => setTimelineLimit((prev) => Math.min(visibleItems.length, prev + TIMELINE_BATCH))}
              >
                继续加载更多（已显示 {renderedCount} / {visibleItems.length} 条）
              </Button>
            </div>
          )}
        </div>
      </LayoutGroup>
    );
  }

  return (
    <VirtualVideoGrid
      items={visibleItems}
      scrollContainerRef={scrollContainerRef}
      renderCard={renderCard}
    />
  );
}
