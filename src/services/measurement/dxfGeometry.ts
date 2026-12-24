/** Plain geometry for DXF measurements (#161); no parser, so the viewer can load it up front. */
import type { PdfPoint } from '@/types/pdfWorkspace';

export type DxfMeasureKind = 'length' | 'area' | 'count';

/** Length of an open polyline. */
export function polylineLength(points: readonly PdfPoint[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return length;
}

/** Area of a polygon (shoelace), always positive. */
export function polygonArea(points: readonly PdfPoint[]): number {
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
}

/** A hand-drawn measurement in drawing units: length, area (3+ points) or count of points. */
export function pointsAmount(points: readonly PdfPoint[], kind: DxfMeasureKind): number {
  if (kind === 'count') return points.length;
  if (kind === 'length') return polylineLength(points);
  return points.length < 3 ? 0 : polygonArea(points);
}

/** A drawing-unit amount in metres (m or m²) when the unit is known; counts stay as they are. */
export function toMeters(value: number, kind: DxfMeasureKind, metersPerUnit: number | null): number {
  if (kind === 'count' || metersPerUnit === null) return value;
  return value * metersPerUnit ** (kind === 'area' ? 2 : 1);
}
