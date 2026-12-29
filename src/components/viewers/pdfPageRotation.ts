/**
 * Turning a drawing page on screen (#161). The page is drawn unrotated and turned with a CSS
 * transform; measurement points stay in the unrotated page (PDF.js viewport at scale 1), so a
 * turned page never changes a stored measurement.
 */
import type { PdfPageRotation, PdfPoint } from '@/types/pdfWorkspace';

type PageSize = { width: number; height: number };
type Box = { left: number; top: number; width: number; height: number };

/** The next quarter turn clockwise. */
export function nextRotation(rotation: PdfPageRotation): PdfPageRotation {
  return ((rotation + 90) % 360) as PdfPageRotation;
}

/** Size of the page as it shows on screen: width and height swap on a quarter turn. */
export function rotatedPageSize(size: PageSize, rotation: PdfPageRotation): PageSize {
  return rotation === 90 || rotation === 270 ? { width: size.height, height: size.width } : size;
}

/** Where a page point shows on the turned page (same units, origin top left). */
export function pointOnRotatedPage(point: PdfPoint, size: PageSize, rotation: PdfPageRotation): PdfPoint {
  switch (rotation) {
    case 90: return { x: size.height - point.y, y: point.x };
    case 180: return { x: size.width - point.x, y: size.height - point.y };
    case 270: return { x: point.y, y: size.width - point.x };
    default: return point;
  }
}

/**
 * The page point under a screen position. `box` is the on-screen box of the turned page
 * (getBoundingClientRect of the rotated element), `size` the unrotated page in PDF units.
 */
export function pointFromRotatedPage(clientX: number, clientY: number, box: Box, size: PageSize, rotation: PdfPageRotation): PdfPoint {
  const shown = rotatedPageSize(size, rotation);
  const x = (clientX - box.left) * shown.width / box.width;
  const y = (clientY - box.top) * shown.height / box.height;
  switch (rotation) {
    case 90: return { x: y, y: size.height - x };
    case 180: return { x: size.width - x, y: size.height - y };
    case 270: return { x: size.width - y, y: x };
    default: return { x, y };
  }
}
