export function computeGridColumns(containerWidth: number, minCardWidth?: number, gap?: number): number;

export function buildRowOffsets(
  rowCount: number,
  measuredHeights?: Map<number, number> | number[],
  estimatedHeight?: number,
  gap?: number
): { offsets: number[]; totalHeight: number };

export function findVisibleRowRange(params: {
  offsets: number[];
  rowCount: number;
  totalHeight: number;
  scrollTop: number;
  viewportHeight: number;
  overscanRows?: number;
  gap?: number;
}): {
  startRow: number;
  endRow: number;
  topSpacer: number;
  bottomSpacer: number;
  totalHeight: number;
};
