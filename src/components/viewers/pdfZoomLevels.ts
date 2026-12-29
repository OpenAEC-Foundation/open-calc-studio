/** Fixed zoom steps for the PDF workspace − / + buttons (fit-to-width itself stays exact). */
export const PDF_ZOOM_LEVELS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5] as const;
/** Further in for a DXF drawing (#161): one page can hold a whole site. */
const DXF_ZOOM_LEVELS = [...PDF_ZOOM_LEVELS, 6, 8, 10, 15, 20, 30, 40];
export const PDF_MAX_ZOOM = 5, DXF_MAX_ZOOM = 40;

/** A zoom within this distance of a level counts as that level, so 0.999 is "at 100 %", not between 90 and 100. */
const TOLERANCE = 0.005;

/**
 * The next nice zoom level above (direction 1) or below (direction -1) `current`.
 * From an arbitrary zoom such as a fitted 1.16 this is the nearest level in that direction (1.25 / 1.1);
 * from a level it is one step. Returns null when there is no level further in that direction.
 */
export function nextZoomLevel(current: number, direction: 1 | -1, max = PDF_MAX_ZOOM): number | null {
  const levels = DXF_ZOOM_LEVELS.filter(level => level <= max);
  if (direction > 0) return levels.find(level => level > current + TOLERANCE) ?? null;
  for (let i = levels.length - 1; i >= 0; i--) if (levels[i] < current - TOLERANCE) return levels[i];
  return null;
}
