/**
 * Editing the points of a PDF measurement after it was drawn (#161): move, add and remove a
 * point, a rectangle from two corners, and snapping to a nearby existing point. All in PDF
 * units (PDF.js viewport at scale 1).
 */
import type { PdfPoint } from '@/types/pdfWorkspace';

/** The four corners of an axis-aligned rectangle, clockwise from the first corner on screen. */
export function rectanglePoints(first: PdfPoint, opposite: PdfPoint): PdfPoint[] {
  return [first, { x: opposite.x, y: first.y }, opposite, { x: first.x, y: opposite.y }];
}

/** A copy with point `index` moved to `point`. */
export function moveVertex(points: readonly PdfPoint[], index: number, point: PdfPoint): PdfPoint[] {
  return points.map((old, i) => i === index ? point : old);
}

/** A copy without point `index`, or null when that would leave too few points for the shape. */
export function removeVertex(points: readonly PdfPoint[], index: number, closed: boolean): PdfPoint[] | null {
  if (index < 0 || index >= points.length || points.length - 1 < (closed ? 3 : 2)) return null;
  return points.filter((_, i) => i !== index);
}

/**
 * Insert `point` on the nearest edge, so the existing points keep their order. A closed shape
 * (area) also has the edge from the last point back to the first. On an open line (length) a
 * point beyond either end extends the line there instead of folding back.
 */
export function insertVertex(points: readonly PdfPoint[], point: PdfPoint, closed: boolean): { points: PdfPoint[]; index: number } {
  let index = points.length, best = Infinity;
  const edges = closed ? points.length : points.length - 1;
  for (let edge = 0; edge < edges; edge++) {
    const a = points[edge], b = points[(edge + 1) % points.length];
    const dx = b.x - a.x, dy = b.y - a.y, lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared ? ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared : 0;
    const f = Math.max(0, Math.min(1, t));
    const distance = Math.hypot(point.x - a.x - f * dx, point.y - a.y - f * dy);
    if (distance >= best) continue;
    best = distance;
    index = !closed && edge === 0 && t < 0 ? 0 : !closed && edge === edges - 1 && t > 1 ? points.length : edge + 1;
  }
  return { points: [...points.slice(0, index), point, ...points.slice(index)], index };
}

/** The nearest of `vertices` closer than `tolerance` to `point`, or null. */
export function snapToVertex(point: PdfPoint, vertices: Iterable<PdfPoint>, tolerance: number): PdfPoint | null {
  if (!(tolerance > 0) || !Number.isFinite(tolerance)) return null;
  let best = tolerance, found: PdfPoint | null = null;
  for (const vertex of vertices) {
    const distance = Math.hypot(point.x - vertex.x, point.y - vertex.y);
    if (distance < best) { best = distance; found = vertex; }
  }
  return found;
}
