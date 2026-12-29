/**
 * Edit the points of a saved length or area measurement on the drawing (#161): drag a point,
 * click "Add point" and then the drawing to put a point on the nearest edge. For a count (#293)
 * the points are its numbered marks, without edges; a new one comes last. Lies over the page
 * inside the turned paper, in PDF units, so it follows zoom and page rotation by itself.
 */
import { Fragment, useRef, useState, type PointerEvent } from 'react';
import { insertVertex, moveVertex, snapToVertex } from '@/services/measurement/polygonGeometry';
import type { PdfPageRotation, PdfPoint } from '@/types/pdfWorkspace';
import { COUNT_MARK_FONT_PIXELS, countMarkRadius, isOnCountMark } from './countMarks';
import { pointFromRotatedPage } from './pdfPageRotation';

/** Screen pixels within which a point snaps to an existing point. */
export const SNAP_PIXELS = 8;

export function PdfPolygonEditor({ points, closed, marks = false, width, height, zoom, rotation, snap, snapVertices, selected, adding, onSelect, onChange }: {
  points: PdfPoint[];
  /** Area (closed outline) or length (open line). */
  closed: boolean;
  /** Count: loose numbered marks instead of a shape. */
  marks?: boolean;
  /** Unrotated page size in PDF units. */
  width: number;
  height: number;
  zoom: number;
  rotation: PdfPageRotation;
  snap: boolean;
  /** Points of the other measurements on this page. */
  snapVertices: readonly PdfPoint[];
  selected: number | null;
  adding: boolean;
  onSelect: (index: number | null) => void;
  onChange: (points: PdfPoint[], selected: number | null) => void;
}) {
  const drag = useRef<{ pointer: number; index: number } | null>(null);
  const [marker, setMarker] = useState<PdfPoint | null>(null);

  function pagePoint(event: PointerEvent<SVGSVGElement>): PdfPoint | null {
    const box = event.currentTarget.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return null;
    const point = pointFromRotatedPage(event.clientX, event.clientY, box, { width, height }, rotation);
    return { x: Math.max(0, Math.min(width, point.x)), y: Math.max(0, Math.min(height, point.y)) };
  }
  /** Snapped to a point of another measurement or another point of this shape (never to itself). */
  function snapped(point: PdfPoint, skip: number | null): PdfPoint {
    if (!snap) { setMarker(null); return point; }
    const target = snapToVertex(point, [...snapVertices, ...points.filter((_, i) => i !== skip)], SNAP_PIXELS / zoom);
    setMarker(target);
    return target ?? point;
  }

  return <svg className={`pdf-ws-polygon-editor${adding ? ' pdf-ws-polygon-editor--adding' : ''}`} viewBox={`0 0 ${width} ${height}`}
    preserveAspectRatio="none" tabIndex={-1}
    onPointerDown={event => {
      if (event.button !== 0 || drag.current) return;
      const point = pagePoint(event);
      if (!point) return;
      const handle = event.target instanceof Element ? event.target.closest('[data-vertex]') : null;
      if (adding) {
        event.preventDefault(); event.stopPropagation();
        if (marks && isOnCountMark(point, points, zoom)) return; // one item, one mark
        const result = marks ? { points: [...points, point], index: points.length } : insertVertex(points, snapped(point, null), closed);
        setMarker(null);
        onChange(result.points, result.index);
        return;
      }
      if (!handle) { onSelect(null); return; }
      event.preventDefault(); event.stopPropagation();
      event.currentTarget.focus({ preventScroll: true });
      const index = Number(handle.getAttribute('data-vertex'));
      drag.current = { pointer: event.pointerId, index };
      event.currentTarget.setPointerCapture?.(event.pointerId);
      onSelect(index);
    }}
    onPointerMove={event => {
      const point = pagePoint(event);
      if (!point) return;
      if (adding) { snapped(point, null); return; }
      const active = drag.current;
      if (!active || active.pointer !== event.pointerId) return;
      onChange(moveVertex(points, active.index, snapped(point, active.index)), active.index);
    }}
    onPointerUp={event => {
      if (drag.current?.pointer === event.pointerId) { drag.current = null; setMarker(null); }
    }}
    onLostPointerCapture={() => { drag.current = null; setMarker(null); }}
    onPointerLeave={() => { if (!drag.current) setMarker(null); }}>
    {marks ? null : closed
      ? <polygon points={points.map(p => `${p.x},${p.y}`).join(' ')} vectorEffect="non-scaling-stroke" />
      : <polyline points={points.map(p => `${p.x},${p.y}`).join(' ')} vectorEffect="non-scaling-stroke" />}
    {points.map((p, index) => <Fragment key={index}>
      <circle data-vertex={index} data-selected={selected === index || undefined} className={marks ? 'pdf-ws-count-mark' : undefined}
        cx={p.x} cy={p.y} r={(marks ? countMarkRadius(index + 1) : 5) / zoom} vectorEffect="non-scaling-stroke" />
      {marks && <text x={p.x} y={p.y} fontSize={COUNT_MARK_FONT_PIXELS / zoom} transform={`rotate(${-rotation} ${p.x} ${p.y})`}>{index + 1}</text>}
    </Fragment>)}
    {marker && <circle className="pdf-ws-snap-marker" cx={marker.x} cy={marker.y} r={8 / zoom} vectorEffect="non-scaling-stroke" />}
  </svg>;
}
