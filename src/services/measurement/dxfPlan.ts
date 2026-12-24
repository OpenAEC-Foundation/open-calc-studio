/**
 * A DXF drawing as plain geometry for the DXF workspace (#161, idea and first
 * version by Juan). The file is data only: the parser reads group codes into
 * plain objects, nothing in it is executed, and size, entity and vertex limits
 * stop very large or hostile files before they can freeze the app.
 *
 * Only model-space geometry that has a length, area or count is kept: LINE,
 * LWPOLYLINE, POLYLINE, CIRCLE, ARC, POINT and INSERT (a block reference,
 * drawn with the geometry of its block). Other entity types are counted as
 * skipped so the user can see what was left out.
 *
 * This module imports `dxf-parser`; import it with `await import(...)` so the
 * parser stays out of the start-up chunk.
 */
import DxfParser from 'dxf-parser';
import type { PdfPoint } from '@/types/pdfWorkspace';
import { polylineLength } from './dxfGeometry';

export { polygonArea, polylineLength, type DxfMeasureKind } from './dxfGeometry';

/** Limits for one drawing. */
export interface DxfLimits { maxBytes: number; maxEntities: number; maxVertices: number; maxBlockDepth: number; maxVisited: number }

export const DXF_LIMITS: Readonly<DxfLimits> = {
  /** File size in bytes. */
  maxBytes: 20 * 1024 * 1024,
  /** Entities in model space (block contents not included). */
  maxEntities: 50_000,
  /** Points of all drawn paths together, block contents included. */
  maxVertices: 500_000,
  /** Blocks inside blocks. */
  maxBlockDepth: 8,
  /** Entities visited while drawing, block contents counted for every reference. */
  maxVisited: 1_000_000,
};

export type DxfLimitReason = 'size' | 'entities' | 'vertices' | 'coordinates' | 'invalid';

/** A drawing that is too big, broken or not a DXF; `reason` picks the message. */
export class DxfReadError extends Error {
  constructor(readonly reason: DxfLimitReason) {
    super(`DXF ${reason}`);
    this.name = 'DxfReadError';
  }
}

export interface DxfShape {
  id: string;
  layer: string;
  /** DXF entity type, e.g. LINE or INSERT. */
  type: string;
  /** Block name for an INSERT. */
  block?: string;
  /** Points in drawing units, y up as in the DXF. */
  paths: PdfPoint[][];
  /** Length (or perimeter) in drawing units; 0 for a point. */
  length: number;
  /** Area in drawing units² for a closed shape. */
  area?: number;
  /** Insertion or centre point, for counts and snapping. */
  anchor?: PdfPoint;
}

export interface DxfPlan {
  name: string;
  /** Metres per drawing unit from $INSUNITS; null when the file does not say. */
  metersPerUnit: number | null;
  shapes: DxfShape[];
  /** Layers that are off or frozen in the file. */
  hiddenLayers: string[];
  /** Entity types that were left out, with how often. */
  skipped: Record<string, number>;
}

export interface DxfLayerTotals {
  layer: string;
  /** Number of shapes on the layer. */
  shapes: number;
  /** Total length of all shapes, drawing units. */
  length: number;
  /** Total area of the closed shapes, drawing units². */
  area: number;
  /** Closed shapes that make up `area`. */
  closed: number;
  /** Block references per block name. */
  blocks: Record<string, number>;
}

/** Metres per unit for the $INSUNITS codes used in building drawings. */
export const DXF_UNIT_METERS: Record<number, number> = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 10: 0.9144, 14: 0.1 };

const distance = (a: PdfPoint, b: PdfPoint) => Math.hypot(b.x - a.x, b.y - a.y);
const finite = (p: PdfPoint) => Number.isFinite(p.x) && Number.isFinite(p.y);
const xy = (p: { x?: unknown; y?: unknown } | undefined): PdfPoint => ({ x: Number(p?.x), y: Number(p?.y) });

/** Points along an arc, about every 5.6°. */
function arcPoints(center: PdfPoint, radius: number, start: number, sweep: number): PdfPoint[] {
  const steps = Math.max(1, Math.min(256, Math.ceil(Math.abs(sweep) / (Math.PI / 32))));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = start + sweep * i / steps;
    return { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius };
  });
}

/**
 * A (LW)POLYLINE with bulges (arc segments): the points to draw, the exact
 * length and, when closed, the exact area.
 */
export function bulgePolyline(vertices: readonly (PdfPoint & { bulge?: number })[], closed: boolean) {
  const points: PdfPoint[] = vertices.length ? [{ x: vertices[0].x, y: vertices[0].y }] : [];
  let length = 0, twiceArea = 0, arcArea = 0;
  const segments = closed ? vertices.length : vertices.length - 1;
  for (let i = 0; i < segments; i++) {
    const a = vertices[i], b = vertices[(i + 1) % vertices.length];
    twiceArea += a.x * b.y - b.x * a.y;
    const chord = distance(a, b);
    const sweep = 4 * Math.atan(Number(a.bulge) || 0);
    if (chord > 0 && Math.abs(sweep) > 1e-9) {
      const radius = chord / (2 * Math.abs(Math.sin(sweep / 2)));
      const h = chord / (2 * Math.tan(sweep / 2));
      const center = { x: (a.x + b.x) / 2 - h * (b.y - a.y) / chord, y: (a.y + b.y) / 2 + h * (b.x - a.x) / chord };
      const start = Math.atan2(a.y - center.y, a.x - center.x);
      points.push(...arcPoints(center, radius, start, sweep).slice(1, -1));
      length += radius * Math.abs(sweep);
      // Segment area between chord and arc, signed with the sweep.
      arcArea += radius * radius * (sweep - Math.sin(sweep)) / 2;
    } else {
      length += chord;
    }
    points.push({ x: b.x, y: b.y });
  }
  // The arc segments bulge outward or inward depending on the winding; adding
  // them with the winding sign gives the area of the real outline.
  const signed = twiceArea / 2 + arcArea;
  return { points, length, area: closed ? Math.abs(signed) : undefined };
}

/** True when the last point is the first (a polyline drawn closed without the flag). */
function closesOnItself(points: readonly PdfPoint[]): boolean {
  if (points.length < 4) return false;
  const span = points.reduce((max, p) => Math.max(max, distance(points[0], p)), 0);
  return span > 0 && distance(points[0], points[points.length - 1]) <= span * 1e-9;
}

// The parser types are loose; read only the fields we need.
interface RawEntity {
  type?: string; handle?: unknown; layer?: unknown; inPaperSpace?: boolean; visible?: boolean;
  vertices?: { x?: number; y?: number; bulge?: number }[]; shape?: boolean;
  center?: { x?: number; y?: number }; radius?: number; startAngle?: number; endAngle?: number;
  position?: { x?: number; y?: number }; name?: string; xScale?: number; yScale?: number; rotation?: number;
  columnCount?: number; rowCount?: number;
}
interface RawBlock { entities?: RawEntity[]; position?: { x?: number; y?: number }; xrefPath?: string }

/**
 * Entities in the ENTITIES section, read as group code / value line pairs; stops
 * counting at `stop`. Block contents are not counted (they are limited by maxVisited).
 */
export function countModelEntities(text: string, stop: number): number {
  const lines = text.split(/\r\n|\r|\n/);
  let inEntities = false, count = 0;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim(), value = lines[i + 1].trim();
    if (!inEntities) { inEntities = code === '2' && value === 'ENTITIES'; continue; }
    if (code !== '0') continue;
    if (value === 'ENDSEC') break;
    if (++count >= stop) break;
  }
  return count;
}

/** Parse DXF text into a plan. Throws DxfReadError for files that are too large or not a drawing. */
export function parseDxfPlan(text: string, name: string, limits: Readonly<DxfLimits> = DXF_LIMITS): DxfPlan {
  if (text.length > limits.maxBytes) throw new DxfReadError('size');
  // Cheap check first: a DXF has sections and an ENTITIES section.
  if (!/\bSECTION\b/.test(text.slice(0, 65536)) || !/\bENTITIES\b/.test(text)) throw new DxfReadError('invalid');
  // Count the entities before the parser builds them, so a file with too many is refused cheaply.
  if (countModelEntities(text, limits.maxEntities + 1) > limits.maxEntities) throw new DxfReadError('entities');
  let parsed: { entities?: RawEntity[]; blocks?: Record<string, RawBlock>; header?: Record<string, unknown>; tables?: { layer?: { layers?: Record<string, { name?: unknown; visible?: boolean; frozen?: boolean }> } } } | null;
  try {
    parsed = new DxfParser().parseSync(text) as unknown as typeof parsed;
  } catch {
    throw new DxfReadError('invalid');
  }
  if (!parsed || !Array.isArray(parsed.entities)) throw new DxfReadError('invalid');
  const document = parsed;
  if (document.entities!.length > limits.maxEntities) throw new DxfReadError('entities');

  const skipped: Record<string, number> = {};
  const skip = (type: string) => { skipped[type] = (skipped[type] ?? 0) + 1; };
  let vertices = 0;
  const countVertices = (paths: PdfPoint[][]) => {
    for (const path of paths) {
      vertices += path.length;
      if (!path.every(finite)) throw new DxfReadError('coordinates');
    }
    if (vertices > limits.maxVertices) throw new DxfReadError('vertices');
  };
  const blocks = document.blocks ?? {};
  /** Set when a block refers to itself or nests too deep; the whole reference is then left out. */
  let brokenBlock = false;
  /** Entities visited, block contents included: nested blocks must not explode into endless work. */
  let visited = 0;

  /** Paths of one entity, in its own coordinates; null when it has no measurable geometry. */
  function geometry(entity: RawEntity, ancestry: string[]): { paths: PdfPoint[][]; length: number; area?: number; anchor?: PdfPoint } | null {
    const type = String(entity?.type ?? '');
    if (++visited > limits.maxVisited) throw new DxfReadError('entities');
    if (type === 'LINE' || type === 'LWPOLYLINE' || type === 'POLYLINE') {
      const raw = Array.isArray(entity.vertices) ? entity.vertices : [];
      if (raw.length < 2) return null;
      const points = raw.map(v => ({ ...xy(v), bulge: Number(v.bulge) || 0 }));
      // Closed by the flag, or drawn back to the first point without it.
      const flagged = type !== 'LINE' && entity.shape === true;
      const selfClosed = type !== 'LINE' && !flagged && closesOnItself(points);
      const line = flagged ? bulgePolyline(points, true) : selfClosed ? bulgePolyline(points.slice(0, -1), true) : bulgePolyline(points, false);
      return { paths: [line.points], length: line.length, area: line.area };
    }
    if (type === 'CIRCLE' || type === 'ARC') {
      const center = xy(entity.center), radius = Number(entity.radius);
      if (!finite(center) || !(radius > 0)) return null;
      const circle = type === 'CIRCLE';
      const start = circle ? 0 : Number(entity.startAngle) || 0;
      const end = circle ? 2 * Math.PI : Number(entity.endAngle) || 0;
      const sweep = circle ? 2 * Math.PI : ((end - start) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      return { paths: [arcPoints(center, radius, start, sweep)], length: radius * sweep, area: circle ? Math.PI * radius * radius : undefined, anchor: center };
    }
    if (type === 'POINT') {
      const position = xy(entity.position);
      return finite(position) ? { paths: [], length: 0, anchor: position } : null;
    }
    if (type === 'INSERT') {
      const blockName = String(entity.name ?? '');
      const block = Object.prototype.hasOwnProperty.call(blocks, blockName) ? blocks[blockName] : undefined;
      if (ancestry.includes(blockName) || ancestry.length >= limits.maxBlockDepth) { brokenBlock = true; return null; }
      if (!block || !Array.isArray(block.entities) || block.xrefPath
        || (Number(entity.columnCount) || 1) > 1 || (Number(entity.rowCount) || 1) > 1) return null;
      const position = xy(entity.position);
      const base = xy(block.position ?? { x: 0, y: 0 });
      const sx = Number(entity.xScale ?? 1) || 1, sy = Number(entity.yScale ?? 1) || 1;
      const rotation = (Number(entity.rotation) || 0) * Math.PI / 180;
      const c = Math.cos(rotation), s = Math.sin(rotation);
      const place = (p: PdfPoint) => {
        const x = (p.x - (base.x || 0)) * sx, y = (p.y - (base.y || 0)) * sy;
        return { x: position.x + c * x - s * y, y: position.y + s * x + c * y };
      };
      const paths: PdfPoint[][] = [];
      for (const child of block.entities) {
        const inner = geometry(child, [...ancestry, blockName]);
        if (inner) paths.push(...inner.paths.map(path => path.map(place)));
      }
      countVertices(paths);
      return { paths, length: paths.reduce((sum, path) => sum + polylineLength(path), 0), anchor: position };
    }
    return null;
  }

  const shapes: DxfShape[] = [];
  document.entities!.forEach((entity, index) => {
    if (!entity || entity.inPaperSpace || entity.visible === false) return;
    const type = String(entity.type ?? 'UNKNOWN');
    brokenBlock = false;
    const found = geometry(entity, []);
    const shape = brokenBlock ? null : found;
    if (!shape) { skip(type === 'INSERT' ? `INSERT ${String(entity.name ?? '')}`.trim() : type); return; }
    if (type !== 'INSERT') countVertices(shape.paths);
    if (shape.anchor && !finite(shape.anchor)) throw new DxfReadError('coordinates');
    shapes.push({
      id: `${String(entity.handle ?? '')}#${index}`,
      layer: String(entity.layer ?? '').trim() || '0',
      type,
      ...(type === 'INSERT' ? { block: String(entity.name ?? '') } : {}),
      ...shape,
    });
  });

  const layers = document.tables?.layer?.layers ?? {};
  const hiddenLayers = Object.values(layers)
    .filter(layer => layer && (layer.visible === false || layer.frozen === true))
    .map(layer => String(layer.name ?? '').trim());
  const units = Number(document.header?.['$INSUNITS']);
  return { name, metersPerUnit: DXF_UNIT_METERS[units] ?? null, shapes, hiddenLayers, skipped };
}

/** Totals per layer, sorted by layer name. */
export function layerTotals(shapes: readonly DxfShape[]): DxfLayerTotals[] {
  const byLayer = new Map<string, DxfLayerTotals>();
  for (const shape of shapes) {
    let totals = byLayer.get(shape.layer);
    if (!totals) {
      totals = { layer: shape.layer, shapes: 0, length: 0, area: 0, closed: 0, blocks: {} };
      byLayer.set(shape.layer, totals);
    }
    totals.shapes += 1;
    totals.length += shape.length;
    if (shape.area !== undefined) { totals.area += shape.area; totals.closed += 1; }
    if (shape.block !== undefined) totals.blocks[shape.block] = (totals.blocks[shape.block] ?? 0) + 1;
  }
  return [...byLayer.values()].sort((a, b) => a.layer.localeCompare(b.layer, undefined, { numeric: true }));
}
