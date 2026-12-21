import * as React from 'react';
import { ExternalLink, Heart } from 'lucide-react';
import type { VideoItem } from '@/lib/api';
import {
  formatCompactNum,
  getCategorySlot,
  PLATFORM_META,
  safeHttpUrl,
  STATUS_LABELS,
} from '@/lib/utils';
import {
  buildRowOffsets,
  computeGridColumns,
  findVisibleRowRange,
} from '@/lib/virtualGridCore.mjs';

interface VirtualVideoGridProps {
  items: VideoItem[];
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  renderCard: (item: VideoItem, globalIndex: number) => React.ReactNode;
  minCardWidth?: number;
  gap?: number;
  estimatedRowHeight?: number;
  overscanRows?: number;
  virtualizeThreshold?: number;
}

interface VirtualRowProps {
  rowIndex: number;
  cols: number;
  gap: number;
  items: VideoItem[];
  startIndex: number;
  renderCard: (item: VideoItem, globalIndex: number) => React.ReactNode;
  onMeasure: (rowIndex: number, height: number) => void;
}

const VirtualRow = React.memo(function VirtualRow({
  rowIndex,
  cols,
  gap,
  items,
  startIndex,
  renderCard,
  onMeasure,
}: VirtualRowProps) {
  const rowRef = React.useRef<HTMLDivElement | null>(null);

  React.useLayoutEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    const report = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h > 40) onMeasure(rowIndex, h);
    };
    report();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [rowIndex, onMeasure, items.length, cols]);

  return (
    <div
      ref={rowRef}
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        gap: `${gap}px`,
        marginBottom: `${gap}px`,
      }}
    >
      {items.map((it, offset) => renderCard(it, startIndex + offset))}
    </div>
  );
});

export function VirtualVideoGrid({
  items,
  scrollContainerRef,
  renderCard,
  minCardWidth = 336,
  gap = 16,
  estimatedRowHeight = 436,
  overscanRows = 3,
  virtualizeThreshold = 36,
}: VirtualVideoGridProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const rowHeightsRef = React.useRef<Map<number, number>>(new Map());
  const rafRef = React.useRef<number>(0);

  const shouldVirtualize = items.length > virtualizeThreshold;
  const [cols, setCols] = React.useState(3);
  const [measureVersion, setMeasureVersion] = React.useState(0);
  const [range, setRange] = React.useState({
    startRow: 0,
    endRow: Math.min(8, Math.max(0, Math.ceil(items.length / 3) - 1)),
    topSpacer: 0,
    bottomSpacer: 0,
    totalHeight: 0,
  });

  const rowCount = Math.ceil(items.length / Math.max(1, cols));

  // Clear measured row heights whenever column count or item array identity drastically changes
  React.useEffect(() => {
    rowHeightsRef.current.clear();
    setMeasureVersion((v) => v + 1);
  }, [cols, items.length]);

  const layout = React.useMemo(
    () => buildRowOffsets(rowCount, rowHeightsRef.current, estimatedRowHeight, gap),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rowCount, estimatedRowHeight, gap, measureVersion]
  );

  const layoutRef = React.useRef(layout);
  layoutRef.current = layout;

  const recomputeRange = React.useCallback(() => {
    const scrollEl = scrollContainerRef.current;
    const gridEl = containerRef.current;
    if (!scrollEl || !gridEl) return;
    const gridRect = gridEl.getBoundingClientRect();
    const scrollRect = scrollEl.getBoundingClientRect();
    const gridOffsetTop = gridRect.top - scrollRect.top + scrollEl.scrollTop;
    const scrollTopInGrid = Math.max(0, scrollEl.scrollTop - gridOffsetTop);
    const next = findVisibleRowRange({
      offsets: layoutRef.current.offsets,
      rowCount,
      totalHeight: layoutRef.current.totalHeight,
      scrollTop: scrollTopInGrid,
      viewportHeight: scrollEl.clientHeight || 800,
      overscanRows,
      gap,
    });
    setRange((prev) => {
      if (
        prev.startRow === next.startRow &&
        prev.endRow === next.endRow &&
        prev.topSpacer === next.topSpacer &&
        prev.bottomSpacer === next.bottomSpacer &&
        prev.totalHeight === next.totalHeight
      ) {
        return prev;
      }
      return next;
    });
  }, [scrollContainerRef, rowCount, overscanRows, gap]);

  const scheduleRecompute = React.useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      recomputeRange();
    });
  }, [recomputeRange]);

  const handleMeasureRow = React.useCallback(
    (rowIdx: number, height: number) => {
      const prev = rowHeightsRef.current.get(rowIdx);
      if (prev !== undefined && Math.abs(prev - height) < 3) return;
      rowHeightsRef.current.set(rowIdx, height);
      setMeasureVersion((v) => v + 1);
    },
    []
  );

  // Observe container width for dynamic column count (matches repeat(auto-fill, minmax(336px, 1fr)))
  React.useEffect(() => {
    if (!shouldVirtualize) return;
    const el = containerRef.current;
    if (!el) return;
    const updateCols = () => {
      const w = el.getBoundingClientRect().width;
      const nextCols = computeGridColumns(w, minCardWidth, gap);
      setCols((c) => (c === nextCols ? c : nextCols));
    };
    updateCols();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateCols);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shouldVirtualize, minCardWidth, gap]);

  // Listen to scroll container passive scroll & viewport resizes
  React.useEffect(() => {
    if (!shouldVirtualize) return;
    const scrollEl = scrollContainerRef.current;
    if (!scrollEl) return;
    recomputeRange();
    scrollEl.addEventListener('scroll', scheduleRecompute, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleRecompute);
      ro.observe(scrollEl);
    }
    return () => {
      scrollEl.removeEventListener('scroll', scheduleRecompute);
      ro?.disconnect();
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [shouldVirtualize, scrollContainerRef, recomputeRange, scheduleRecompute, layout]);

  if (!shouldVirtualize) {
    return (
      <div
        data-tour="card-grid"
        className="grid grid-cols-[repeat(auto-fill,minmax(336px,1fr))] gap-4"
      >
        {items.map((it, idx) => renderCard(it, idx))}
      </div>
    );
  }

  const safeStart = Math.max(0, Math.min(rowCount - 1, range.startRow));
  const safeEnd = Math.max(safeStart, Math.min(rowCount - 1, range.endRow));
  const visibleRows: number[] = [];
  for (let r = safeStart; r <= safeEnd; r++) visibleRows.push(r);

  return (
    <div ref={containerRef} data-tour="card-grid" data-virtualized="true" className="w-full">
      {range.topSpacer > 0 && <div aria-hidden="true" style={{ height: `${range.topSpacer}px` }} />}
      {visibleRows.map((rowIdx) => {
        const start = rowIdx * cols;
        const slice = items.slice(start, start + cols);
        return (
          <VirtualRow
            key={`vrow-${rowIdx}-c${cols}`}
            rowIndex={rowIdx}
            cols={cols}
            gap={gap}
            items={slice}
            startIndex={start}
            renderCard={renderCard}
            onMeasure={handleMeasureRow}
          />
        );
      })}
      {range.bottomSpacer > 0 && <div aria-hidden="true" style={{ height: `${range.bottomSpacer}px` }} />}
    </div>
  );
}

interface VirtualVideoTableProps {
  items: VideoItem[];
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  onSelect: (item: VideoItem) => void;
  rowHeight?: number;
  overscanRows?: number;
  virtualizeThreshold?: number;
}

export function VirtualVideoTable({
  items,
  scrollContainerRef,
  onSelect,
  rowHeight = 58,
  overscanRows = 8,
  virtualizeThreshold = 80,
}: VirtualVideoTableProps) {
  const tableRef = React.useRef<HTMLDivElement | null>(null);
  const rafRef = React.useRef<number>(0);
  const shouldVirtualize = items.length > virtualizeThreshold;
  const [win, setWin] = React.useState({ start: 0, end: Math.min(items.length - 1, 35) });

  React.useEffect(() => {
    if (!shouldVirtualize) return;
    const scrollEl = scrollContainerRef.current;
    const tableEl = tableRef.current;
    if (!scrollEl || !tableEl) return;

    const update = () => {
      const tRect = tableEl.getBoundingClientRect();
      const sRect = scrollEl.getBoundingClientRect();
      const tableTop = tRect.top - sRect.top + scrollEl.scrollTop + 38;
      const relTop = Math.max(0, scrollEl.scrollTop - tableTop);
      const vpH = scrollEl.clientHeight || 720;
      const first = Math.floor(relTop / rowHeight);
      const last = Math.ceil((relTop + vpH) / rowHeight);
      const start = Math.max(0, first - overscanRows);
      const end = Math.min(items.length - 1, last + overscanRows);
      setWin((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };

    const onScroll = () => {
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        update();
      });
    };

    update();
    scrollEl.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollEl.removeEventListener('scroll', onScroll);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [shouldVirtualize, scrollContainerRef, items.length, rowHeight, overscanRows]);

  const start = shouldVirtualize ? Math.max(0, Math.min(items.length - 1, win.start)) : 0;
  const end = shouldVirtualize ? Math.max(start, Math.min(items.length - 1, win.end)) : items.length - 1;
  const slice = shouldVirtualize ? items.slice(start, end + 1) : items;
  const topPad = shouldVirtualize ? start * rowHeight : 0;
  const bottomPad = shouldVirtualize ? Math.max(0, (items.length - 1 - end) * rowHeight) : 0;

  return (
    <div
      ref={tableRef}
      data-tour="card-grid"
      data-virtualized={shouldVirtualize ? 'true' : 'false'}
      className="cv-card-surface cv-scroller rounded-[16px] overflow-x-auto"
    >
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
          {topPad > 0 && (
            <tr aria-hidden="true">
              <td colSpan={8} style={{ height: `${topPad}px`, padding: 0, border: 0 }} />
            </tr>
          )}
          {slice.map((it) => {
            const url = safeHttpUrl(it.url);
            const likes = formatCompactNum(it.digg_count);
            return (
              <tr
                key={it.id}
                data-cat={it.category}
                data-cat-slot={getCategorySlot(it.category)}
                onClick={() => onSelect(it)}
                className="cat-tone hover:bg-[var(--cv-hover)] transition-colors cursor-pointer"
                style={shouldVirtualize ? { height: `${rowHeight}px` } : undefined}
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
          {bottomPad > 0 && (
            <tr aria-hidden="true">
              <td colSpan={8} style={{ height: `${bottomPad}px`, padding: 0, border: 0 }} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
