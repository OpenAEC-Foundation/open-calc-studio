/**
 * DXF drawings in the measure workspace (#161, idea and first version by Juan).
 * Open a DXF, see per layer the total length, area and block counts, select
 * shapes or measure by hand, and put the amount into an estimate row as a
 * measurement line or as its quantity.
 *
 * The drawing stays open for this session only; what is put into the estimate
 * is saved with the estimate as normal measurement lines.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent as ReactWheelEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { uiText } from '@/i18n/uiText';
import { getNumberLocale } from '@/utils/formatting';
import type { PdfPoint } from '@/types/pdfWorkspace';
import type { DxfLayerTotals, DxfPlan, DxfShape } from '@/services/measurement/dxfPlan';
import { pointsAmount, toMeters, type DxfMeasureKind } from '@/services/measurement/dxfGeometry';
import { DxfTransferDialog, type DxfResult } from './DxfTransferDialog';
import './PdfViewer.css';
import './DxfViewer.css';

/** Same limit as in dxfPlan; checked before the file is read. */
const MAX_BYTES = 20 * 1024 * 1024;
type Tool = 'select' | DxfMeasureKind;
type View = { x: number; y: number; width: number; height: number };
interface OpenPlan { id: string; plan: DxfPlan; totals: DxfLayerTotals[]; metersPerUnit: number | null; hidden: string[] }

/** Open drawings per estimate, kept while the app runs so switching views does not close them. */
const session = new Map<string, { plans: OpenPlan[]; activeId: string | null }>();

/** Drawing units the user can pick when the file does not say. */
const UNIT_CHOICES: { meters: number; label: string }[] = [
  { meters: 0.001, label: 'mm' }, { meters: 0.01, label: 'cm' }, { meters: 1, label: 'm' },
  { meters: 0.0254, label: 'inch' }, { meters: 0.3048, label: 'ft' },
];

function Icon({ children }: { children: ReactNode }) {
  return <svg className="pdf-ws-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">{children}</svg>;
}
const ICONS = {
  add: <path d="M8 3v10M3 8h10" />,
  select: <path d="M3 2l9 5-4 1-1 4z" />,
  length: <path d="M1.5 8h13M4 5.5 1.5 8 4 10.5M12 5.5l2.5 2.5-2.5 2.5" />,
  area: <path d="M3 3h10v10H3z" strokeDasharray="2 1.5" />,
  count: <path d="M4 4l8 8M12 4l-8 8" />,
  fit: <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" />,
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  remove: <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9" />,
};

function bounds(shapes: readonly DxfShape[]): View {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (p: PdfPoint) => { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, -p.y); maxY = Math.max(maxY, -p.y); };
  for (const shape of shapes) {
    for (const path of shape.paths) for (const p of path) add(p);
    if (shape.anchor) add(shape.anchor);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 100, height: 100 };
  const pad = Math.max(maxX - minX, maxY - minY, 1) * 0.04;
  return { x: minX - pad, y: minY - pad, width: maxX - minX + 2 * pad, height: maxY - minY + 2 * pad };
}

/** SVG path data, y flipped (DXF y points up, SVG y down). */
function pathData(shape: DxfShape): string {
  return shape.paths.map(path => path.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${-p.y}`).join('')).join('');
}

function readError(error: unknown): string {
  const reason = (error as { reason?: string } | null)?.reason;
  if (reason === 'size') return uiText('dxf.tooLarge', 'This drawing is larger than 20 MB.');
  if (reason === 'entities' || reason === 'vertices') return uiText('dxf.tooComplex', 'This drawing has too many elements to open here.');
  return uiText('dxf.unreadable', 'This file could not be read as a DXF drawing.');
}

/** Distance from p to the segment a–b. */
function segmentDistance(p: PdfPoint, a: PdfPoint, b: PdfPoint): number {
  const dx = b.x - a.x, dy = b.y - a.y, length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** The shape closest to p within reach (drawing units), or undefined. */
function nearestShape(shapes: readonly DxfShape[], p: PdfPoint, reach: number): DxfShape | undefined {
  let best: DxfShape | undefined, bestDistance = reach;
  for (const shape of shapes) {
    let d = shape.anchor && !shape.paths.length ? Math.hypot(p.x - shape.anchor.x, p.y - shape.anchor.y) : Infinity;
    for (const path of shape.paths) for (let i = 1; i < path.length; i++) d = Math.min(d, segmentDistance(p, path[i - 1], path[i]));
    if (d <= bestDistance) { best = shape; bestDistance = d; }
  }
  return best;
}

export function DxfViewer() {
  const documentId = useAppStore(s => s.activeDocumentId);
  // A fresh workspace per estimate, with that estimate's open drawings.
  return <DxfWorkspace key={documentId ?? ''} documentId={documentId} />;
}

function DxfWorkspace({ documentId }: { documentId: string | null }) {
  useTranslation(); // redraw on a language or number-format change
  const sessionKey = documentId ?? '';
  const [plans, setPlans] = useState<OpenPlan[]>(() => session.get(sessionKey)?.plans ?? []);
  const [activeId, setActiveId] = useState<string | null>(() => session.get(sessionKey)?.activeId ?? null);
  const [tool, setTool] = useState<Tool>('select');
  const [points, setPoints] = useState<PdfPoint[]>([]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [result, setResult] = useState<DxfResult | null>(null);
  const [transferring, setTransferring] = useState<DxfResult | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ pointer: number; x: number; y: number; start: View; moved: boolean } | null>(null);
  /** Drawing units per screen pixel. */
  const unitsPerPixel = () => { const m = svg.current?.getScreenCTM(); return m ? 1 / Math.hypot(m.a, m.b) : 1; };

  useEffect(() => { session.set(sessionKey, { plans, activeId }); }, [sessionKey, plans, activeId]);

  const open = plans.find(p => p.id === activeId) ?? plans[0];
  const visible = useMemo(() => open ? open.plan.shapes.filter(s => !open.hidden.includes(s.layer)) : [], [open]);
  const fullView = useMemo(() => bounds(open?.plan.shapes ?? []), [open]);
  const shown = view ?? fullView;
  const meters = open?.metersPerUnit ?? null;

  function clearWork() { setPoints([]); setSelected(new Set()); setResult(null); }
  useEffect(() => { clearWork(); setView(null); setTool('select'); }, [open?.id]);

  function updateOpen(change: (p: OpenPlan) => OpenPlan) {
    if (!open) return;
    setPlans(list => list.map(p => p.id === open.id ? change(p) : p));
  }

  async function load(file: File) {
    if (loading) return;
    setError(''); setNotice('');
    if (!/\.dxf$/i.test(file.name)) { setError(uiText('dxf.wrongType', 'Choose a DXF file. DWG files must first be saved as DXF in your CAD program.')); return; }
    if (file.size > MAX_BYTES) { setError(uiText('dxf.tooLarge', 'This drawing is larger than 20 MB.')); return; }
    setLoading(true);
    try {
      const [{ parseDxfPlan, layerTotals }, text] = await Promise.all([import('@/services/measurement/dxfPlan'), file.text()]);
      const plan = parseDxfPlan(text, file.name);
      if (!plan.shapes.length) { setError(uiText('dxf.empty', 'No lines, shapes or blocks were found in the model space of this drawing.')); return; }
      const next: OpenPlan = { id: crypto.randomUUID(), plan, totals: layerTotals(plan.shapes), metersPerUnit: plan.metersPerUnit, hidden: [...plan.hiddenLayers] };
      setPlans(list => [...list, next]);
      setActiveId(next.id);
      const skipped = Object.values(plan.skipped).reduce((sum, n) => sum + n, 0);
      if (skipped) setNotice(uiText('dxf.skipped', '{{count}} elements without length or area (such as text and hatches) were left out.', { count: skipped }));
    } catch (cause) {
      setError(readError(cause));
    } finally { setLoading(false); }
  }

  function closePlan() {
    if (!open) return;
    setPlans(list => list.filter(p => p.id !== open.id));
    setActiveId(null);
  }

  // ----- Selection and results -----
  function resultFor(shapes: readonly DxfShape[], label: string, kind?: DxfMeasureKind): DxfResult {
    const length = shapes.reduce((sum, s) => sum + s.length, 0);
    const closed = shapes.filter(s => s.area !== undefined);
    const amounts: DxfResult['amounts'] = { count: shapes.length };
    if (length > 0) amounts.length = length;
    if (closed.length) amounts.area = closed.reduce((sum, s) => sum + (s.area ?? 0), 0);
    return { label, amounts, kind: kind ?? (length > 0 ? 'length' : 'count') };
  }
  function selectShapes(shapes: readonly DxfShape[], label: string, kind?: DxfMeasureKind) {
    setPoints([]);
    setSelected(new Set(shapes.map(s => s.id)));
    setResult(shapes.length ? resultFor(shapes, label, kind) : null);
  }
  function toggleShape(shape: DxfShape, add: boolean) {
    const next = new Set(add ? selected : []);
    if (add && next.has(shape.id)) next.delete(shape.id); else next.add(shape.id);
    const shapes = visible.filter(s => next.has(s.id));
    const layers = [...new Set(shapes.map(s => s.layer))];
    const label = layers.length === 1 ? uiText('dxf.layerLabel', 'layer {{layer}}', { layer: layers[0] }) : uiText('dxf.selectionLabel', 'selection');
    setSelected(next);
    setResult(shapes.length ? resultFor(shapes, label) : null);
  }

  // ----- Pointer: pan, zoom, select, measure -----
  function toDrawing(clientX: number, clientY: number): PdfPoint | null {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: p.x, y: -p.y };
  }
  /** Snap to the nearest shape point within 8 screen pixels. */
  function snap(point: PdfPoint): PdfPoint {
    const reach = 8 * unitsPerPixel();
    let best: PdfPoint | null = null, bestDistance = reach;
    for (const shape of visible) {
      const candidates = shape.anchor ? [shape.anchor, ...shape.paths.flat()] : shape.paths.flat();
      for (const p of candidates) {
        const d = Math.hypot(p.x - point.x, p.y - point.y);
        if (d < bestDistance) { best = p; bestDistance = d; }
      }
    }
    return best ? { x: best.x, y: best.y } : point;
  }
  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.button !== 0 && event.button !== 1) return;
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, start: shown, moved: false };
  }
  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId || !svg.current) return;
    const dx = event.clientX - current.x, dy = event.clientY - current.y;
    if (!current.moved && Math.hypot(dx, dy) < 4) return;
    // Capture only once it is a drag, so a plain click keeps working as a click.
    if (!current.moved) event.currentTarget.setPointerCapture?.(event.pointerId);
    current.moved = true;
    const rect = svg.current.getBoundingClientRect();
    const perPixel = Math.max(current.start.width / rect.width, current.start.height / rect.height);
    setView({ ...current.start, x: current.start.x - dx * perPixel, y: current.start.y - dy * perPixel });
  }
  function onPointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    const current = drag.current;
    drag.current = null;
    if (!current || current.moved || event.button !== 0 || !open) return;
    const point = toDrawing(event.clientX, event.clientY);
    if (!point) return;
    if (tool === 'select') {
      const shape = nearestShape(visible, point, 6 * unitsPerPixel());
      if (shape) toggleShape(shape, event.ctrlKey || event.metaKey || event.shiftKey);
      else if (!event.ctrlKey && !event.metaKey && !event.shiftKey) clearWork();
      return;
    }
    setSelected(new Set()); setResult(null);
    setPoints(list => [...list, snap(point)]);
  }
  function onWheel(event: ReactWheelEvent<SVGSVGElement>) {
    const point = toDrawing(event.clientX, event.clientY);
    if (!point) return;
    const factor = event.deltaY > 0 ? 1.2 : 1 / 1.2;
    const sx = point.x, sy = -point.y;
    const width = Math.min(Math.max(shown.width * factor, fullView.width / 5000), fullView.width * 20);
    const scale = width / shown.width;
    setView({ x: sx - (sx - shown.x) * scale, y: sy - (sy - shown.y) * scale, width, height: shown.height * scale });
  }

  // Wheel zoom must not scroll the page: React's onWheel is passive.
  useEffect(() => {
    const element = svg.current;
    if (!element) return;
    const stop = (event: WheelEvent) => event.preventDefault();
    element.addEventListener('wheel', stop, { passive: false });
    return () => element.removeEventListener('wheel', stop);
  }, [open?.id]);

  const minimum = tool === 'area' ? 3 : tool === 'length' ? 2 : 1;
  function finishMeasurement() {
    if (tool === 'select' || points.length < minimum || !open) return;
    const label = uiText('dxf.measuredLabel', 'measured by hand');
    setResult({ label, amounts: { [tool]: pointsAmount(points, tool) }, points: [...points], kind: tool });
    setPoints([]);
  }
  // Enter finishes, Escape cancels, while measuring.
  const finishRef = useRef(finishMeasurement);
  finishRef.current = finishMeasurement;
  useEffect(() => {
    if (tool === 'select') return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable)) return;
      if (event.key === 'Enter') { event.preventDefault(); finishRef.current(); }
      if (event.key === 'Escape') setPoints([]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool]);

  // ----- Display -----
  const formatNumber = (value: number, digits = 2) => value.toLocaleString(`${getNumberLocale()}-u-nu-latn`, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const unitLabel = (kind: DxfMeasureKind) => kind === 'count' ? uiText('dxf.pieces', 'pcs') : meters ? (kind === 'area' ? 'm²' : 'm') : `${uiText('dxf.units', 'units')}${kind === 'area' ? '²' : ''}`;
  const show = (value: number, kind: DxfMeasureKind) => `${formatNumber(toMeters(value, kind, meters), kind === 'count' ? 0 : 2)} ${unitLabel(kind)}`;
  const markSize = Math.max(shown.width, shown.height) / 120;
  const tools: { id: Tool; label: string; icon: ReactNode }[] = [
    { id: 'select', label: uiText('dxf.select', 'Select'), icon: ICONS.select },
    { id: 'length', label: uiText('pdf.length', 'Length'), icon: ICONS.length },
    { id: 'area', label: uiText('pdf.area', 'Area'), icon: ICONS.area },
    { id: 'count', label: uiText('dxf.count', 'Count'), icon: ICONS.count },
  ];
  const hint = !open ? ''
    : tool === 'select' ? uiText('dxf.selectHint', 'Click a layer or block in the list, or click shapes in the drawing (Ctrl+click adds). Drag to pan, scroll to zoom.')
      : points.length ? uiText('dxf.pointsHint', '{{count}} points. Press Enter or click Finish measurement.', { count: points.length })
        : uiText('dxf.measureHint', 'Click points on the drawing. Points snap to the drawing.');
  const kinds: DxfMeasureKind[] = ['length', 'area', 'count'];

  return <div className="pdf-ws dxf-ws" data-help-topic="pdf">
    <div className="pdf-ws-sr-only" role="status">{hint}</div>
    <div className="pdf-ws-toolbar">
      {plans.length > 0 && <span className="pdf-ws-source" title={open?.plan.name}>
        <select aria-label={uiText('dxf.drawing', 'DXF drawing')} value={open?.id ?? ''} onChange={e => setActiveId(e.target.value)}>
          {plans.map(p => <option key={p.id} value={p.id}>{p.plan.name}</option>)}
        </select>
      </span>}
      <button type="button" className="oa-icon-button pdf-ws-icon-button" aria-label={uiText('dxf.add', 'Open DXF')} title={uiText('dxf.add', 'Open DXF')} disabled={!documentId || loading} onClick={() => fileInput.current?.click()}><Icon>{ICONS.add}</Icon></button>
      <input ref={fileInput} type="file" accept=".dxf" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ''; }} />
      {open && <>
        <button type="button" className="oa-icon-button pdf-ws-icon-button" aria-label={uiText('dxf.close', 'Close drawing')} title={uiText('dxf.close', 'Close drawing')} onClick={closePlan}><Icon>{ICONS.remove}</Icon></button>
        <span className="pdf-ws-separator" aria-hidden="true" />
        <label className="dxf-ws-unit">
          <span>{uiText('dxf.unit', 'Drawing unit')}</span>
          <select value={meters ?? ''} onChange={e => { const value = Number(e.target.value); updateOpen(p => ({ ...p, metersPerUnit: value > 0 ? value : null })); }}>
            <option value="">{uiText('dxf.unitUnknown', 'Choose…')}</option>
            {UNIT_CHOICES.map(u => <option key={u.label} value={u.meters}>{u.label}</option>)}
            {meters !== null && !UNIT_CHOICES.some(u => u.meters === meters) && <option value={meters}>{`${meters} m`}</option>}
          </select>
        </label>
        <span className="pdf-ws-separator" aria-hidden="true" />
        <span className="pdf-ws-segmented">
          {tools.map(v => <button key={v.id} type="button" className="pdf-ws-segment" aria-pressed={tool === v.id} onClick={() => { setTool(v.id); clearWork(); }} aria-label={v.label} title={v.label}>
            <Icon>{v.icon}</Icon><span className="pdf-ws-label">{v.label}</span>
          </button>)}
        </span>
        <span className="pdf-ws-spacer" />
        <button type="button" className="oa-icon-button pdf-ws-icon-button" aria-label={uiText('dxf.fit', 'Show whole drawing')} title={uiText('dxf.fit', 'Show whole drawing')} onClick={() => setView(null)}><Icon>{ICONS.fit}</Icon></button>
      </>}
    </div>
    <div className="pdf-ws-body">
      <div className="pdf-ws-stage">
        {(error || notice) && <div role={error ? 'alert' : 'status'} className={`pdf-ws-alert${hint ? ' pdf-ws-alert--above-bar' : ''}`}>
          <span className="pdf-ws-alert-text">{error || notice}</span>
          <button type="button" className="oa-icon-button pdf-ws-icon-button oa-icon-button--small" aria-label={uiText('pdf.dismiss', 'Dismiss')} title={uiText('pdf.dismiss', 'Dismiss')} onClick={() => { setError(''); setNotice(''); }}><Icon>{ICONS.close}</Icon></button>
        </div>}
        {!open ? <div className="pdf-ws-scroll"><div className="pdf-ws-empty">
          <p>{uiText('dxf.start', 'Open a DXF drawing to measure lengths, areas and counts, or to take totals per layer.')}</p>
          <button type="button" className="oa-button oa-button--primary" disabled={!documentId || loading} onClick={() => fileInput.current?.click()}><Icon>{ICONS.add}</Icon>{loading ? uiText('pdf.opening', 'Opening the drawing.') : uiText('dxf.add', 'Open DXF')}</button>
        </div></div>
          : <svg ref={svg} className={`dxf-ws-canvas${tool === 'select' ? '' : ' dxf-ws-canvas--measuring'}`} viewBox={`${shown.x} ${shown.y} ${shown.width} ${shown.height}`}
            preserveAspectRatio="xMidYMid meet" role="img" aria-label={open.plan.name}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { drag.current = null; }} onWheel={onWheel}>
            {visible.map(shape => shape.paths.length
              ? <path key={shape.id} className={`dxf-ws-shape${selected.has(shape.id) ? ' dxf-ws-shape--selected' : ''}`} d={pathData(shape)} vectorEffect="non-scaling-stroke" />
              : shape.anchor && <circle key={shape.id} className={`dxf-ws-shape${selected.has(shape.id) ? ' dxf-ws-shape--selected' : ''}`} cx={shape.anchor.x} cy={-shape.anchor.y} r={markSize / 2} vectorEffect="non-scaling-stroke" />)}
            {(result?.points ?? points).length > 0 && (result?.kind ?? tool) !== 'count' && <polyline className="dxf-ws-measure"
              points={[...(result?.points ?? points), ...((result?.kind ?? tool) === 'area' && (result?.points ?? points).length > 2 ? [(result?.points ?? points)[0]] : [])].map(p => `${p.x},${-p.y}`).join(' ')} vectorEffect="non-scaling-stroke" />}
            {(result?.points ?? points).map((p, i) => <path key={i} className="dxf-ws-mark" vectorEffect="non-scaling-stroke"
              d={`M${p.x - markSize} ${-p.y - markSize}L${p.x + markSize} ${-p.y + markSize}M${p.x - markSize} ${-p.y + markSize}L${p.x + markSize} ${-p.y - markSize}`} />)}
          </svg>}
        {hint && <div className="pdf-ws-hint" role="status">
          <span className="pdf-ws-hint-text" title={hint}>{hint}</span>
          {tool !== 'select' && points.length > 0 && <span className="pdf-ws-hint-actions">
            <button type="button" className="oa-button oa-button--primary oa-button--compact" disabled={points.length < minimum} onClick={finishMeasurement}>{uiText('pdf.finish', 'Finish measurement')}</button>
            <button type="button" className="oa-button oa-button--quiet oa-button--compact" onClick={() => setPoints([])}>{uiText('cancel', 'Cancel')}</button>
          </span>}
        </div>}
      </div>
      {open && <aside className="pdf-ws-list dxf-ws-list" aria-label={uiText('dxf.layers', 'Layers')}>
        <section className="dxf-ws-result" aria-live="polite">
          <h2 className="pdf-ws-list-heading">{uiText('dxf.result', 'Selection')}{result && <span className="pdf-ws-count">{result.label}</span>}</h2>
          {!result ? <p className="pdf-ws-list-empty">{uiText('dxf.noResult', 'Nothing selected or measured yet.')}</p>
            : <>
              <dl className="dxf-ws-amounts">
                {kinds.map(kind => {
                  const value = result.amounts[kind];
                  return value === undefined ? null : <div key={kind}><dt>{kind === 'length' ? uiText('pdf.length', 'Length') : kind === 'area' ? uiText('pdf.area', 'Area') : uiText('dxf.count', 'Count')}</dt><dd dir="ltr">{show(value, kind)}</dd></div>;
                })}
              </dl>
              {!meters && <p className="dxf-ws-warning">{uiText('dxf.unitNeeded', 'Choose the drawing unit to get metres.')}</p>}
              <button type="button" className="oa-button oa-button--primary oa-button--compact dxf-ws-transfer" onClick={() => setTransferring(result)}>{uiText('dxf.toRow', 'Add to estimate row…')}</button>
            </>}
        </section>
        <h2 className="pdf-ws-list-heading">{uiText('dxf.layers', 'Layers')}<span className="pdf-ws-count">{open.totals.length}</span></h2>
        <ul className="pdf-ws-rows dxf-ws-layers">
          {open.totals.map(layer => {
            const hidden = open.hidden.includes(layer.layer);
            const layerShapes = () => visible.filter(s => s.layer === layer.layer);
            return <li key={layer.layer} className={`dxf-ws-layer${hidden ? ' dxf-ws-layer--hidden' : ''}`}>
              <div className="dxf-ws-layer-head">
                <input type="checkbox" checked={!hidden} aria-label={uiText('dxf.showLayer', 'Show layer {{layer}}', { layer: layer.layer })}
                  onChange={() => { updateOpen(p => ({ ...p, hidden: hidden ? p.hidden.filter(h => h !== layer.layer) : [...p.hidden, layer.layer] })); clearWork(); }} />
                <button type="button" className="dxf-ws-layer-name" disabled={hidden} title={uiText('dxf.selectLayer', 'Select everything on this layer')}
                  onClick={() => selectShapes(layerShapes(), uiText('dxf.layerLabel', 'layer {{layer}}', { layer: layer.layer }))}>{layer.layer}</button>
              </div>
              <div className="dxf-ws-layer-totals" dir="ltr">
                {layer.length > 0 && <span>{show(layer.length, 'length')}</span>}
                {layer.closed > 0 && <span>{show(layer.area, 'area')}</span>}
                <span>{show(layer.shapes, 'count')}</span>
              </div>
              {Object.keys(layer.blocks).length > 0 && <ul className="dxf-ws-blocks">
                {Object.entries(layer.blocks).sort(([a], [b]) => a.localeCompare(b)).map(([block, count]) => <li key={block}>
                  <button type="button" disabled={hidden} title={uiText('dxf.selectBlock', 'Select all {{block}} blocks on this layer', { block })}
                    onClick={() => selectShapes(layerShapes().filter(s => s.block === block), uiText('dxf.blockLabel', 'block {{block}} on layer {{layer}}', { block, layer: layer.layer }), 'count')}>
                    <span className="dxf-ws-block-name">{block}</span><span dir="ltr">{count} {uiText('dxf.pieces', 'pcs')}</span>
                  </button>
                </li>)}
              </ul>}
            </li>;
          })}
        </ul>
      </aside>}
      {transferring && open && <DxfTransferDialog result={transferring} fileName={open.plan.name} metersPerUnit={meters} onClose={() => setTransferring(null)} />}
    </div>
  </div>;
}
