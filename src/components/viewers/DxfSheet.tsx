/**
 * The page of a DXF drawing (#161): what the two canvases are for a PDF page. Vectors, so it stays
 * sharp when zoomed in far. Measurements look the same as on a PDF.
 */
import { memo, type MouseEventHandler, type PointerEventHandler, type Ref } from 'react';
import type { DxfShape } from '@/services/measurement/dxfPlan';
import type { PdfPageRotation, PdfPoint, SavedPdfMeasurement } from '@/types/pdfWorkspace';
import { COUNT_MARK_FONT_PIXELS, countMarkRadius } from './countMarks';
import './DxfSheet.css';

const n = (value: number) => Math.round(value * 1000) / 1000;
/** A loose point becomes a line without length: with a round cap that is a dot. */
const outline = (shape: DxfShape) => shape.paths.length
  ? shape.paths.map(path => path.map((p, i) => `${i ? 'L' : 'M'}${n(p.x)} ${n(p.y)}`).join('')).join('')
  : shape.anchor ? `M${n(shape.anchor.x)} ${n(shape.anchor.y)}h0` : '';

/** One path per layer: thousands of loose elements would make the browser slow. */
const Drawing = memo(function Drawing({ shapes }: { shapes: readonly DxfShape[] }) {
  const lines = new Map<string, string[]>(), dots: string[] = [];
  for (const shape of shapes) {
    if (!shape.paths.length) { dots.push(outline(shape)); continue; }
    const layer = lines.get(shape.layer) ?? []; layer.push(outline(shape)); lines.set(shape.layer, layer);
  }
  return <>
    {[...lines].map(([layer, paths]) => <path key={layer} className="dxf-sheet-line" d={paths.join('')} vectorEffect="non-scaling-stroke" />)}
    {dots.length > 0 && <path className="dxf-sheet-dot" d={dots.join('')} vectorEffect="non-scaling-stroke" />}
  </>;
});

/** A selection, or a measurement of whole shapes. */
const Chosen = memo(function Chosen({ shapes, ids, className, color }: { shapes: readonly DxfShape[]; ids?: readonly string[]; className: string; color?: string }) {
  const wanted = ids && new Set(ids);
  return <path className={className} color={color} d={(wanted ? shapes.filter(shape => wanted.has(shape.id)) : shapes).map(outline).join('')} vectorEffect="non-scaling-stroke" />;
});

function Marks({ points, zoom, rotation, color }: { points: readonly PdfPoint[]; zoom: number; rotation: PdfPageRotation; color: string }) {
  return <>{points.map((p, i) => <g key={i} className="dxf-sheet-mark" color={color}>
    <circle cx={p.x} cy={p.y} r={countMarkRadius(i + 1) / zoom} vectorEffect="non-scaling-stroke" />
    <text x={p.x} y={p.y} fontSize={COUNT_MARK_FONT_PIXELS / zoom} transform={`rotate(${-rotation} ${p.x} ${p.y})`}>{i + 1}</text>
  </g>)}</>;
}
function Shape({ points, closed, zoom, color }: { points: readonly PdfPoint[]; closed: boolean; zoom: number; color: string }) {
  const at = points.map(p => `${p.x},${p.y}`).join(' ');
  return <g className="dxf-sheet-measured" color={color}>
    {closed ? <polygon points={at} vectorEffect="non-scaling-stroke" /> : <polyline points={at} vectorEffect="non-scaling-stroke" />}
    {points.length === 1 && <circle cx={points[0].x} cy={points[0].y} r={3 / zoom} />}
  </g>;
}

export function DxfSheet({ ref, label, width, height, zoom, rotation, measuring, shapes, visible, chosen, measurements, targetId, placed, placedKind, snapped, ...events }: {
  ref: Ref<SVGSVGElement>;
  label: string;
  width: number;
  height: number;
  zoom: number;
  rotation: PdfPageRotation;
  measuring: boolean;
  /** Everything in the drawing, for measurements made of whole shapes. */
  shapes: readonly DxfShape[];
  /** Without the layers that are switched off. */
  visible: readonly DxfShape[];
  chosen: readonly DxfShape[];
  measurements: readonly SavedPdfMeasurement[];
  targetId: string | null;
  /** The points clicked so far. */
  placed: readonly PdfPoint[];
  placedKind: 'marks' | 'line' | 'area';
  /** The point a click will snap to. */
  snapped: PdfPoint | null;
  onClick: MouseEventHandler; onDoubleClick: MouseEventHandler;
  onPointerDown: PointerEventHandler; onPointerMove: PointerEventHandler; onPointerLeave: PointerEventHandler;
}) {
  return <svg ref={ref} role="img" aria-label={label} className={`dxf-sheet${measuring ? ' dxf-sheet--measuring' : ''}`} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"
    style={{ width: width * zoom, height: height * zoom }} {...events}>
    <Drawing shapes={visible} />
    {chosen.length > 0 && <Chosen shapes={chosen} className="dxf-sheet-selected" />}
    {measurements.map(m => {
      const target = m.id === targetId;
      const color = m.type === 'count' ? (target ? '#b45309' : '#1b7f4b') : target ? '#d97706' : m.type === 'area' ? '#1680a5' : '#c33';
      if (m.shapeIds) return <Chosen key={m.id} shapes={shapes} ids={m.shapeIds} color={color} className={`dxf-sheet-whole${m.type === 'area' ? ' dxf-sheet-whole--area' : ''}`} />;
      return m.type === 'count' ? <Marks key={m.id} points={m.points} zoom={zoom} rotation={rotation} color={color} />
        : <Shape key={m.id} points={m.points} closed={m.type === 'area'} zoom={zoom} color={color} />;
    })}
    {placed.length > 0 && (placedKind === 'marks' ? <Marks points={placed} zoom={zoom} rotation={rotation} color="#b45309" />
      : <Shape points={placed} closed={placedKind === 'area'} zoom={zoom} color="#e90" />)}
    {snapped && <circle className="pdf-ws-snap-marker" cx={snapped.x} cy={snapped.y} r={8 / zoom} vectorEffect="non-scaling-stroke" />}
  </svg>;
}
