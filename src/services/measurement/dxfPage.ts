/**
 * A DXF drawing as a page (#161), so the drawing viewer measures it like a page of a PDF: origin
 * top left, y down, the longest side always the same length. Measurement points are stored on
 * that page. No parser here, so the viewer can load this up front.
 */
import type { DxfFrame, PdfMeasurementType, PdfPoint } from '@/types/pdfWorkspace';
import type { DxfPlan, DxfShape } from './dxfPlan';

/** Longest side of the page: that of an A2 sheet in PDF points. Stored measurements depend on it, so it never changes. */
export const DXF_PAGE_SIZE = 1684;
/** From this many on, a count keeps the shapes themselves instead of a numbered mark on each. */
export const MAX_SELECTION_MARKS = 500;

/** The part of the drawing the page shows: everything in it, with a small margin. Stored with the drawing. */
export function dxfFrame(shapes: readonly DxfShape[]): DxfFrame {
  const extent = dxfExtent(shapes);
  if (!extent) return { left: 0, top: 100, width: 100, height: 100 };
  const { left, top, width, height } = extent, longest = Math.max(width, height) || 1;
  // A single line still gets a page with some height.
  const padX = Math.max(longest * 0.04, (longest * 0.1 - width) / 2), padY = Math.max(longest * 0.04, (longest * 0.1 - height) / 2);
  return { left: left - padX, top: top + padY, width: width + 2 * padX, height: height + 2 * padY };
}
/** The exact size of what is drawn, or null when nothing is. */
export function dxfExtent(shapes: readonly DxfShape[]): DxfFrame | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (p: PdfPoint) => { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); };
  for (const shape of shapes) {
    for (const path of shape.paths) for (const p of path) add(p);
    if (shape.anchor) add(shape.anchor);
  }
  return Number.isFinite(minX) ? { left: minX, top: maxY, width: maxX - minX, height: maxY - minY } : null;
}

/** Page points per drawing unit. */
export const pointsPerUnit = (frame: DxfFrame) => DXF_PAGE_SIZE / Math.max(frame.width, frame.height);
export function dxfPageSize(frame: DxfFrame): { width: number; height: number } {
  return { width: frame.width * pointsPerUnit(frame), height: frame.height * pointsPerUnit(frame) };
}
/** The scale of the page for a drawing in units of `meters`, and back. */
export const mmPerPointFor = (frame: DxfFrame, meters: number) => meters * 1000 / pointsPerUnit(frame);
export const metersPerUnitFor = (frame: DxfFrame, mmPerPoint: number) => mmPerPoint * pointsPerUnit(frame) / 1000;

/** The shapes with their points on the page; length and area stay in drawing units. */
export function shapesOnPage(plan: DxfPlan, frame: DxfFrame): DxfShape[] {
  const k = pointsPerUnit(frame);
  const place = (p: PdfPoint) => ({ x: (p.x - frame.left) * k, y: (frame.top - p.y) * k });
  return plan.shapes.map(shape => ({ ...shape, paths: shape.paths.map(path => path.map(place)), ...(shape.anchor ? { anchor: place(shape.anchor) } : {}) }));
}

/** The middle of what is drawn: where a counted shape gets its mark. */
export function shapeCentre(shape: DxfShape): PdfPoint {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const path of shape.paths) for (const p of path) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  return Number.isFinite(minX) ? { x: (minX + maxX) / 2, y: (minY + maxY) / 2 } : shape.anchor ?? { x: 0, y: 0 };
}

/** The shapes that count for a kind of measurement: with a length, closed for an area, all for a count. */
export function measurableShapes(shapes: readonly DxfShape[], type: PdfMeasurementType): DxfShape[] {
  return shapes.filter(shape => type === 'count' || (type === 'area' ? shape.area !== undefined : shape.length > 0));
}
/** Their total in m, m² or pieces. Arcs are exact, not measured along the drawn corners. */
export function shapesValue(shapes: readonly DxfShape[], type: PdfMeasurementType, metersPerUnit: number): number {
  if (type === 'count') return shapes.length;
  return measurableShapes(shapes, type).reduce((sum, shape) => sum + (type === 'area' ? shape.area ?? 0 : shape.length), 0) * metersPerUnit ** (type === 'area' ? 2 : 1);
}

/** Distance from p to the segment a–b. */
function segmentDistance(p: PdfPoint, a: PdfPoint, b: PdfPoint): number {
  const dx = b.x - a.x, dy = b.y - a.y, length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
/** The shape closest to p within reach, or undefined. */
export function nearestShape(shapes: readonly DxfShape[], p: PdfPoint, reach: number): DxfShape | undefined {
  let best: DxfShape | undefined, bestDistance = reach;
  for (const shape of shapes) {
    let d = shape.anchor && !shape.paths.length ? Math.hypot(p.x - shape.anchor.x, p.y - shape.anchor.y) : Infinity;
    for (const path of shape.paths) for (let i = 1; i < path.length; i++) d = Math.min(d, segmentDistance(p, path[i - 1], path[i]));
    if (d <= bestDistance) { best = shape; bestDistance = d; }
  }
  return best;
}
