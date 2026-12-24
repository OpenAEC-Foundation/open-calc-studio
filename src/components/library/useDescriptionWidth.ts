import { useRef, useState, type PointerEvent, type RefObject } from 'react';

/** Width the user gave the column, kept while the app runs. */
let lastWidth: number | null = null;
const MIN_WIDTH = 120;
const MAX_WIDTH = 1200;

/**
 * Width of the description column in the library dialog (#339): drag its edge
 * to make it wider, double-click for the longest text, as in the estimate
 * grid. The rows then get wider than the list, which scrolls sideways.
 */
export function useDescriptionWidth(list: RefObject<HTMLElement | null>) {
  const [descriptionWidth, setDescriptionWidth] = useState(lastWidth);
  const drag = useRef<{ x: number; width: number; rtl: boolean } | null>(null);
  const setWidth = (width: number) => {
    lastWidth = Math.round(Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, width)));
    setDescriptionWidth(lastWidth);
  };
  const end = () => { drag.current = null; };
  const resizeHandle = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const column = e.currentTarget.parentElement!;
      drag.current = { x: e.clientX, width: column.offsetWidth, rtl: getComputedStyle(column).direction === 'rtl' };
      e.currentTarget.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (d) setWidth(d.width + (e.clientX - d.x) * (d.rtl ? -1 : 1));
    },
    onPointerUp: end,
    onPointerCancel: end,
    onDoubleClick: () => {
      let widest = 0;
      list.current?.querySelectorAll('.resource-picker-row .rp-col-desc').forEach(cell => {
        // Every part at its full width, plus the gap and borders of the library name.
        widest = Math.max(widest, Array.from(cell.children).reduce((sum, part) => sum + part.scrollWidth + 8, 0));
      });
      if (widest > 0) setWidth(widest);
    },
  };
  return { descriptionWidth, resizeHandle };
}
