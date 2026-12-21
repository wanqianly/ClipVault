export function computeGridColumns(containerWidth, minCardWidth = 336, gap = 16) {
  const width = Number(containerWidth) || 0;
  const minW = Math.max(120, Number(minCardWidth) || 336);
  const g = Math.max(0, Number(gap) || 0);
  if (width <= 0) return 1;
  return Math.max(1, Math.floor((width + g) / (minW + g)));
}

export function buildRowOffsets(rowCount, measuredHeights, estimatedHeight = 436, gap = 16) {
  const count = Math.max(0, Math.floor(Number(rowCount) || 0));
  if (count === 0) {
    return { offsets: [], totalHeight: 0 };
  }
  const est = Math.max(64, Number(estimatedHeight) || 436);
  const g = Math.max(0, Number(gap) || 0);
  const offsets = new Array(count);
  let y = 0;
  for (let i = 0; i < count; i++) {
    offsets[i] = y;
    const rawH = measuredHeights instanceof Map ? measuredHeights.get(i) : measuredHeights?.[i];
    const h = Number.isFinite(rawH) && rawH > 0 ? rawH : est;
    y += h + (i < count - 1 ? g : 0);
  }
  return { offsets, totalHeight: y };
}

function lowerBoundRow(offsets, targetY) {
  let lo = 0;
  let hi = offsets.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid] <= targetY) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export function findVisibleRowRange({
  offsets,
  rowCount,
  totalHeight,
  scrollTop,
  viewportHeight,
  overscanRows = 3,
  gap = 16,
}) {
  const count = Math.max(0, Math.floor(Number(rowCount) || 0));
  if (count === 0 || !Array.isArray(offsets) || offsets.length === 0) {
    return { startRow: 0, endRow: -1, topSpacer: 0, bottomSpacer: 0, totalHeight: 0 };
  }
  const safeTotal = Math.max(0, Number(totalHeight) || 0);
  const sTop = Math.max(0, Number(scrollTop) || 0);
  const vpH = Math.max(1, Number(viewportHeight) || 800);
  const overscan = Math.max(0, Math.floor(Number(overscanRows) || 0));
  const g = Math.max(0, Number(gap) || 0);

  const firstVisible = lowerBoundRow(offsets, sTop);
  const lastVisible = lowerBoundRow(offsets, sTop + vpH);

  const startRow = Math.max(0, firstVisible - overscan);
  const endRow = Math.min(count - 1, lastVisible + overscan);

  const topSpacer = startRow > 0 ? Math.max(0, offsets[startRow]) : 0;
  const endBottom =
    endRow < count - 1
      ? Math.max(0, offsets[endRow + 1] - g)
      : safeTotal;
  const bottomSpacer =
    endRow < count - 1 ? Math.max(0, safeTotal - endBottom) : 0;

  return {
    startRow,
    endRow,
    topSpacer,
    bottomSpacer,
    totalHeight: safeTotal,
  };
}
