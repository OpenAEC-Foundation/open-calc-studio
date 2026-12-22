import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/state/appStore';
import { ROW_HEIGHT, OVERSCAN } from './gridConstants';

interface VirtualizerResult {
  startIndex: number;
  endIndex: number;
  totalHeight: number;
  offsetY: number;
  /** Cumulative Y offsets per row index (for variable heights) */
  rowOffsets: number[];
}

/** The rows to render for a scroll position, including the overscan. */
export function visibleRowRange(rowOffsets: number[], scrollTop: number, viewportHeight: number): { startIndex: number; endIndex: number } {
  const totalRows = rowOffsets.length - 1;
  // Binary search for first visible row
  let lo = 0, hi = totalRows - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rowOffsets[mid + 1] <= scrollTop) lo = mid + 1;
    else hi = mid;
  }
  const firstVisible = lo;

  // Find last visible
  let lastVisible = firstVisible;
  while (lastVisible < totalRows - 1 && rowOffsets[lastVisible + 1] < scrollTop + viewportHeight) {
    lastVisible++;
  }
  return { startIndex: Math.max(0, firstVisible - OVERSCAN), endIndex: Math.min(totalRows - 1, lastVisible + OVERSCAN) };
}

/**
 * Follows the scroll position itself, so the grid only renders again when
 * another row comes into view and not for every pixel that is scrolled.
 */
export function useGridVirtualizer(
  totalRows: number,
  /** Optional per-row height function. Returns ROW_HEIGHT by default. */
  getRowHeight?: (index: number) => number,
): VirtualizerResult {
  const rowOffsets = useMemo(() => {
    const offsets = new Array<number>(totalRows + 1);
    offsets[0] = 0;
    for (let i = 0; i < totalRows; i++) {
      offsets[i + 1] = offsets[i] + (getRowHeight ? getRowHeight(i) : ROW_HEIGHT);
    }
    return offsets;
  }, [totalRows, getRowHeight]);
  const { startIndex, endIndex } = useAppStore(useShallow((s) => visibleRowRange(rowOffsets, s.scrollTop, s.viewportHeight)));
  return { startIndex, endIndex, totalHeight: rowOffsets[totalRows] ?? 0, offsetY: rowOffsets[startIndex] ?? 0, rowOffsets };
}
