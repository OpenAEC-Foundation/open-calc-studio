import { toHostCoords } from '@/lib/hostRoot';

/** Free space between a menu and the edges of the window. */
const MARGIN = 8;

/**
 * Put a right-click menu at the pointer (`x`, `y`, as `toHostCoords` gives them)
 * and keep it inside the window, below the title bar, which sits on top of
 * everything: open downwards; with no room below, open upwards when that fits;
 * otherwise slide it up just enough to end at the bottom edge. Scroll it when
 * the window is lower than the menu itself.
 *
 * Call it from a layout effect, so the menu never paints off-screen first.
 */
export function placeMenu(el: HTMLElement | null, x: number, y: number): void {
  if (!el) return;
  el.style.maxHeight = '';
  el.style.overflowY = '';
  const { width, height } = el.getBoundingClientRect();
  // Embedded, the menu is placed from the corner of the component; the window is what it must fit in.
  const origin = toHostCoords(0, 0);
  const pointerX = x - origin.x;
  const pointerY = y - origin.y;
  const titleBar = document.querySelector('.titlebar')?.getBoundingClientRect();
  const minTop = (titleBar && titleBar.bottom > 0 ? titleBar.bottom : 0) + MARGIN;
  const maxRight = window.innerWidth - MARGIN;
  const maxBottom = window.innerHeight - MARGIN;

  let left = pointerX + width > maxRight ? pointerX - width : pointerX;
  left = Math.max(MARGIN, Math.min(left, maxRight - width));
  let top: number;
  if (height > maxBottom - minTop) {
    top = minTop;
    el.style.maxHeight = `${maxBottom - minTop}px`;
    el.style.overflowY = 'auto';
  } else if (pointerY + height <= maxBottom) {
    top = pointerY;
  } else if (pointerY - height >= minTop) {
    top = pointerY - height;
  } else {
    top = maxBottom - height;
  }
  el.style.left = `${left + origin.x}px`;
  el.style.top = `${top + origin.y}px`;
}
