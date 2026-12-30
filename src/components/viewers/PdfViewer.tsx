import { useTranslation } from 'react-i18next';
import { uiText } from '@/i18n/uiText';
/** Persistent PDF workspace and Open PDF Studio quantity exchange. A DXF drawing (#161) is measured here in the same way: it is one page. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useAppStore } from '@/state/appStore';
import type { PdfDraft, PdfMeasurementType, PdfPageRotation, PdfPoint, PdfSource, PdfWorkspace, SavedPdfMeasurement } from '@/types/pdfWorkspace';
import { calibratePage, createPdfSource, emptiedPdfTotals, emptyPdfWorkspace, importOpenPdfMeasurements, measurePoints, nextMeasurementNumber, replaceOpenPdfMeasurements } from '@/services/pdf/pdfWorkspace';
import { storePdfMeasurement } from '@/services/pdf/storeMeasurement';
import { syncLinkedQuantities } from '@/services/quantity/syncLinkedQuantities';
import { pdfLinkUnit } from '@/services/quantity/quantityOrigin';
import { formatUnit } from '@/i18n/formatUnit';
import { getNumberLocale } from '@/utils/formatting';
import { confirmDialog, confirmThen } from '@/utils/confirmDialog';
import { PdfLinkPicker, PdfMeasurementLinks } from './PdfLinkPicker';
import { DXF_MAX_ZOOM, nextZoomLevel, PDF_MAX_ZOOM } from './pdfZoomLevels';
import { DxfSheet } from './DxfSheet';
import { DxfLayers, dxfLayers } from './DxfLayers';
import { createDxfSource, readDxfSource } from '@/services/pdf/dxfSource';
import { dxfExtent, dxfPageSize, MAX_SELECTION_MARKS, measurableShapes, metersPerUnitFor, mmPerPointFor, nearestShape, shapeCentre, shapesOnPage, shapesValue } from '@/services/measurement/dxfPage';
import type { DxfPlan, DxfShape } from '@/services/measurement/dxfPlan';
import { runCommand } from '@/commands/buttons';
import { AreaToolMenu, type AreaShape } from './AreaToolMenu';
import { PdfPolygonEditor, SNAP_PIXELS } from './PdfPolygonEditor';
import { RemoveDrawingDialog } from './RemoveDrawingDialog';
import { drawCountMarks, isOnCountMark, removeCountMark } from './countMarks';
import { nextRotation, pointFromRotatedPage, rotatedPageSize } from './pdfPageRotation';
import { rectanglePoints, removeVertex, snapToVertex } from '@/services/measurement/polygonGeometry';
import i18next from '@/i18n/config';
import './PdfViewer.css';
import './DxfSheet.css'; // after PdfViewer.css: it changes some of it for a DXF

const EMPTY = emptyPdfWorkspace();
/** The drawing (document + source) and target the viewer last showed. Leaving the PDF tab
 *  unmounts the viewer; coming back to the same drawing keeps the page instead of jumping back
 *  to page 1 or to an old target (knownbug 157). */
let lastShown: { view: string; target: string | null } | null = null;
const MIN_ZOOM = .25; // same as setPdfZoom in the store
const MAX_CANVAS_PIXELS = 2 ** 25; // ~33 MP, the pdf.js default limit per canvas
const MM_PER_PDF_POINT = 25.4 / 72; // a PDF point is 1/72 inch on paper
/** Turned pages (#161), per document, drawing and page. A view setting: kept while the app runs,
 *  not saved in the estimate, and the stored points never change with it. */
const viewRotations = new Map<string, PdfPageRotation>();
/** Layers of a DXF drawing that are switched off, per document and drawing; a view setting too. */
const hiddenLayers = new Map<string, ReadonlySet<string>>();
const DXF_UNITS = [{ meters: .001, unit: 'millimeter' }, { meters: .01, unit: 'centimeter' }, { meters: 1, unit: 'meter' }, { meters: .0254, unit: 'inch' }, { meters: .3048, unit: 'foot' }];
/** "millimeter" in the language of the app, in full: not everybody reads "mm" as a unit. */
function unitName(unit: string) {
  try { return new Intl.NumberFormat(i18next.language, { style: 'unit', unit, unitDisplay: 'long' }).formatToParts(1).filter(part => part.type === 'unit').map(part => part.value).join(' ').trim() || unit; } catch { return unit; }
}
/** A click this close (screen pixels) to a line of a DXF drawing selects it. */
const SELECT_PIXELS = 6;
/** Further than this (screen pixels) a press is a drag. */
const DRAG_PIXELS = 4;
const NO_SHAPES: DxfShape[] = [];

const MIN_POINTS: Record<PdfMeasurementType, number> = { length: 2, area: 3, count: 1 };
/** Own measurement whose points can be edited on the drawing (#161). */
function canEditPoints(m: SavedPdfMeasurement) {
  return m.origin === 'open-calc-studio' && m.points.length >= MIN_POINTS[m.type];
}
/** The points without one of them, or null when too few would be left. */
function withoutPoint(type: PdfMeasurementType, points: PdfPoint[], index: number) {
  return type === 'count' ? removeCountMark(points, index) : removeVertex(points, index, type === 'area');
}
/** Value of edited points, or the reason they are not a valid shape. */
function editedValue(m: SavedPdfMeasurement, points: PdfPoint[], mmPerPoint: number): { value: number } | { error: string } {
  try { return { value: measurePoints(points, m.type, mmPerPoint) }; } catch (e) { return { error: errorText(e) }; }
}

/** Small 16 px line icon; decorative, the button carries the accessible name. */
function Icon({ children, className }: { children: ReactNode; className?: string }) {
  return <svg className={`pdf-ws-icon${className ? ` ${className}` : ''}`} viewBox="0 0 16 16" aria-hidden="true" focusable="false">{children}</svg>;
}
const ICONS = {
  file: <><path d="M4 1.5h5l3 3v10H4z" /><path d="M9 1.5v3h3" /></>,
  /** A floor plan with a door, for DXF drawings. */
  plan: <><path d="M1.5 2.5h13v11h-13z" /><path d="M1.5 8h4M9.5 8h5M9.5 8v5.5" /><path d="M5.5 8V4a4 4 0 0 1 4 4" /></>,
  add: <path d="M8 3v10M3 8h10" />,
  import: <path d="M8 2v8M4.5 6.5 8 10l3.5-3.5M3 13h10" />,
  calibrate: <><path d="M1.5 11 11 1.5l3.5 3.5L5 14.5z" /><path d="M4.5 8l1.5 1.5M7 5.5l1.5 1.5M9.5 3l1.5 1.5" /></>,
  pan: <path d="M5 8V3.5a1 1 0 0 1 2 0V7m0-.5V2.5a1 1 0 0 1 2 0V7m0-1a1 1 0 0 1 2 0v1.5m0-.5a1 1 0 0 1 2 0V10a4.5 4.5 0 0 1-8.3 2.4L3 9.5a1 1 0 0 1 1.7-1L5 9" />,
  length: <path d="M1.5 8h13M4 5.5 1.5 8 4 10.5M12 5.5l2.5 2.5-2.5 2.5" />,
  area: <path d="M3 3h10v10H3z" strokeDasharray="2 1.5" />,
  count: <><circle cx="4" cy="4.5" r="2.5" /><circle cx="12" cy="6" r="2.5" /><circle cx="6.5" cy="12" r="2.5" /></>,
  previous: <path d="M10 3.5 5.5 8l4.5 4.5" />,
  next: <path d="M6 3.5 10.5 8 6 12.5" />,
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  remove: <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9" />,
  link: <><path d="M6.5 9.5l3-3" /><path d="M7.2 4.8l1.3-1.3a2.5 2.5 0 0 1 3.5 3.5l-1.3 1.3" /><path d="M8.8 11.2l-1.3 1.3a2.5 2.5 0 0 1-3.5-3.5l1.3-1.3" /></>,
  fitAll: <path d="M1.5 5V1.5H5M11 1.5h3.5V5M14.5 11v3.5H11M5 14.5H1.5V11M5 5.5h6v5H5z" />,
  fitWidth: <path d="M1.5 3v10M14.5 3v10M4 8h8M6 6 4 8l2 2M10 6l2 2-2 2" />,
  rotate: <><path d="M13 8.5A5 5 0 1 1 11.5 4.5" /><path d="M12 1.5v3.5H8.5" /></>,
  snap: <><circle cx="8" cy="8" r="2.5" /><path d="M8 1.5v3M8 11v3.5M1.5 8h3M11 8h3.5" /></>,
  editPoints: <><path d="M2.5 13.5 4 4l8.5 1.5-1.5 8z" /><path d="M4 4h.01M12.5 5.5h.01M11 13.5h.01M2.5 13.5h.01" strokeWidth="3.4" /></>,
  select: <path d="M3.5 2l9 6-4 .8L6.3 13z" />,
  removeDrawing: <><path d="M4 1.5h5l3 3v10H4z" /><path d="M6 8.5l4 4M10 8.5l-4 4" /></>,
};

/** The message without the English "Error: " prefix that String(error) adds. */
function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** Text fields and selects keep their own Enter/Escape. */
function isTextEntry(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName));
}

/** `format`: only the drawings of that kind; without it all of them (second screen). */
export function PdfViewer({ readOnly = false, format }: { readOnly?: boolean; format?: 'pdf' | 'dxf' }) {
  useTranslation(); // opnieuw tekenen bij een taal- of notatiewissel (#65)
  const documentId = useAppStore(s => s.activeDocumentId);
  const workspace = useAppStore(s => s.schedule.pdfWorkspace) ?? EMPTY;
  const sources = format ? workspace.sources.filter(s => !!s.dxf === (format === 'dxf')) : workspace.sources;
  const active = workspace.sources.find(s => s.id === workspace.activeSourceId);
  // With a drawing of the other kind in use, the first one of this kind shows.
  const source = active && sources.includes(active) ? active : active ? sources[0] : undefined;
  const frame = source?.dxf, isDxf = format === 'dxf' || !!frame;
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [plan, setPlan] = useState<DxfPlan | null>(null);
  const opened = frame ? !!plan : !!pdf;
  const storedPage = useAppStore(s => s.pdfPage), page = frame ? 1 : storedPage;
  const setPage = useAppStore(s => s.setPdfPage);
  const maxZoom = frame ? DXF_MAX_ZOOM : PDF_MAX_ZOOM;
  const storedZoom = useAppStore(s => s.pdfZoom), zoom = Math.min(storedZoom, maxZoom);
  const setZoom = useAppStore(s => s.setPdfZoom);
  const tool = useAppStore(s => s.pdfTool);
  const targetMeasurementId = useAppStore(s => s.pdfTargetMeasurementId);
  const targetPage = useAppStore(s => s.pdfTargetPage);
  const setTool = useAppStore(s => s.setPdfTool);
  const viewKey = `${documentId}:${source?.id ?? ''}`;
  // Points that were placed before you left this tab come back, on the page they belong to (knownbug 157).
  const restored = useRef<{ view: string; draft: PdfDraft } | null | undefined>(undefined);
  if (restored.current === undefined) {
    const draft = readOnly ? undefined : useAppStore.getState().pdfDrafts[viewKey];
    restored.current = draft && draft.page === page ? { view: viewKey, draft } : null;
  }
  const [points, setPoints] = useState<PdfPoint[]>(restored.current?.draft.points ?? []);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [leftOut, setLeftOut] = useState<{ sourceId: string; count: number } | null>(null); // said once, when a DXF is opened
  const [rendered, setRendered] = useState(0);
  const [rendering, setRendering] = useState(false);
  const [fitWidth, setFitWidth] = useState(true); // zoom follows the width of the drawing area
  const [areaShape, setAreaShape] = useState<AreaShape>(restored.current?.draft.rectangle ? 'rectangle' : 'polygon');
  const [snap, setSnap] = useState(true); // snap clicks to the points of existing measurements
  const [cursor, setCursor] = useState<{ point: PdfPoint; snapped: boolean } | null>(null);
  const [editing, setEditing] = useState<{ id: string; points: PdfPoint[]; selected: number | null; adding: boolean } | null>(null);
  const [removing, setRemoving] = useState<{ sourceId: string; linkedRows: number; totalRows: number } | null>(null);
  const [, setRotationVersion] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set()); // shapes of a DXF drawing
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set()); // layers of a DXF drawing
  const pageSize = useRef<{ width: number; height: number } | null>(null); // rendered page in PDF units
  const pixelRatio = useRef(1); // canvas pixels per CSS pixel of the rendered page
  const rootRef = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const sheet = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const wheelAt = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null); // what stays under the pointer while zooming
  const pdfInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const scale = source?.pageScales[String(page)];
  const rotationKey = `${documentId}:${source?.id ?? ''}:${page}`;
  const rotation = viewRotations.get(rotationKey) ?? 0;
  const rectangle = tool === 'area' && areaShape === 'rectangle';
  const counting = tool === 'count'; // needs no scale, and never snaps: two items close together stay two (#293)

  // A DXF drawing: its shapes on the page, without the layers that are off, and the points a click snaps to.
  const sheetSize = useMemo(() => frame ? dxfPageSize(frame) : null, [frame]);
  const shapes = useMemo(() => plan && frame ? shapesOnPage(plan, frame) : NO_SHAPES, [plan, frame]);
  const visible = useMemo(() => hidden.size ? shapes.filter(shape => !hidden.has(shape.layer)) : shapes, [shapes, hidden]);
  const drawingPoints = useMemo(() => visible.flatMap(shape => shape.anchor ? [...shape.paths.flat(), shape.anchor] : shape.paths.flat()), [visible]);
  const layers = useMemo(() => dxfLayers(shapes), [shapes]);
  const chosen = useMemo(() => selected.size ? shapes.filter(shape => selected.has(shape.id)) : NO_SHAPES, [shapes, selected]);
  const extent = useMemo(() => plan && dxfExtent(plan.shapes), [plan]);
  const metersPerUnit = frame && scale ? metersPerUnitFor(frame, scale) : null;

  function changeWorkspace(change: (w: PdfWorkspace) => PdfWorkspace) {
    const state = useAppStore.getState();
    if (readOnly || state.activeDocumentId !== documentId) return;
    const before = state.schedule.pdfWorkspace, after = change(before ?? emptyPdfWorkspace());
    state.setSchedule({ pdfWorkspace: after });
    // Importing measurements replaces the earlier ones, so a total can lose its last one.
    const emptied = emptiedPdfTotals(before, after);
    if (emptied.size) syncLinkedQuantities(emptied);
    state.updateDocument(documentId, { isModified: true });
  }
  function changeSource(change: (s: PdfSource) => PdfSource) {
    if (!source) return;
    changeWorkspace(w => ({ ...w, sources: w.sources.map(s => s.id === source.id ? change(s) : s) }));
  }
  function putMeasurement(id: string, measurement: SavedPdfMeasurement | null, undoLabel: string) {
    if (readOnly || !source || useAppStore.getState().activeDocumentId !== documentId) return;
    storePdfMeasurement(source.id, id, measurement, undoLabel);
  }

  useEffect(() => {
    if (restored.current?.view !== viewKey) restored.current = null;
    const draft = restored.current?.draft;
    const target = source?.measurements.find(measurement => measurement.id === useAppStore.getState().pdfTargetMeasurementId);
    setPdf(null); setPlan(null); setSelected(new Set()); setPoints(draft?.points ?? []); setError(''); setTool(draft?.tool ?? 'pan'); setFitWidth(true); setEditing(null); setCursor(null);
    if (!frame && lastShown?.view !== viewKey) {
      const asked = useAppStore.getState().pdfTargetPage;
      setPage(target?.page ?? (asked && asked.sourceId === source?.id ? asked.page : 1));
    }
    if (!source) return;
    let cancelled = false;
    let task: ReturnType<typeof import('pdfjs-dist').getDocument> | undefined;
    (async () => {
      if (frame) {
        const read = await readDxfSource(source);
        if (cancelled) return;
        setHidden(hiddenLayers.get(viewKey) ?? new Set(read.hiddenLayers)); setPlan(read);
        return;
      }
      const pdfjs = await import('pdfjs-dist');
      if (cancelled) return;
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      const data = Uint8Array.from(atob(source.dataBase64), c => c.charCodeAt(0));
      task = pdfjs.getDocument({ data });
      const loaded = await task.promise;
      if (!cancelled) setPdf(loaded);
    })().catch(e => { if (!cancelled) setError(errorText(e)); });
    return () => { cancelled = true; void task?.destroy(); };
  }, [source?.id, source?.dataBase64, documentId]);

  useEffect(() => {
    if (frame) return; // one page; the page of the PDF that was open stays
    const target = source?.measurements.find(measurement => measurement.id === targetMeasurementId);
    const unchanged = lastShown?.view === viewKey && lastShown.target === targetMeasurementId;
    lastShown = { view: viewKey, target: targetMeasurementId };
    if (target && !unchanged) setPage(target.page);
  }, [targetMeasurementId, source?.id, documentId]);

  // The page that was asked for holds once: opening this drawing again later starts at page 1.
  useEffect(() => { if (targetPage && targetPage.sourceId === source?.id) useAppStore.setState({ pdfTargetPage: null }); }, [targetPage, source?.id]);

  // Another page (also via "Open source", which sets the page in the store): points placed on the
  // previous page must not end up as a measurement on this page with this page's scale (knownbug 158).
  useEffect(() => {
    if (restored.current?.draft.page === page) return;
    restored.current = null;
    setPoints([]); setCursor(null);
  }, [page]);
  const draftNow = useRef<{ view: string; draft: PdfDraft | null }>({ view: viewKey, draft: null });
  draftNow.current = { view: viewKey, draft: tool !== 'pan' && points.length ? { page, tool, rectangle, points } : null };
  useEffect(() => () => {
    if (readOnly) return;
    const { view, draft } = draftNow.current, { [view]: _old, ...others } = useAppStore.getState().pdfDrafts;
    useAppStore.setState({ pdfDrafts: draft ? { ...others, [view]: draft } : others });
  }, [readOnly]);
  // Editing points ends when the measuring tool, the page or the measurement goes away.
  const editedMeasurement = editing ? source?.measurements.find(m => m.id === editing.id) : undefined;
  useEffect(() => {
    if (editing && (readOnly || tool !== 'pan' || !editedMeasurement || editedMeasurement.page !== page)) setEditing(null);
  }, [editing, readOnly, tool, editedMeasurement, page]);
  useEffect(() => { setCursor(null); }, [tool, areaShape, snap]);
  useEffect(() => { if (tool !== 'pan') setSelected(new Set()); }, [tool]);

  useEffect(() => {
    if (!pdf || !canvas.current || !overlay.current) return;
    let cancelled = false;
    let task: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
    setRendering(true);
    (async () => {
      const p = await pdf.getPage(page);
      if (cancelled || !canvas.current || !overlay.current) return;
      const viewport = p.getViewport({ scale: zoom });
      // Sharp on high-DPI screens: canvas pixels at the device pixel ratio, CSS size stays the
      // viewport size. The extra density is capped so huge sheets at high zoom stay within canvas
      // limits; it never drops below the old 1:1 rendering.
      const ratio = Math.max(1, Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height))));
      const c = canvas.current;
      for (const el of [c, overlay.current]) {
        el.width = Math.floor(viewport.width * ratio); el.height = Math.floor(viewport.height * ratio);
        el.style.width = `${viewport.width}px`; el.style.height = `${viewport.height}px`;
      }
      const base = p.getViewport({ scale: 1 });
      pageSize.current = { width: base.width, height: base.height };
      pixelRatio.current = ratio;
      task = p.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: ratio === 1 ? viewport : p.getViewport({ scale: zoom * ratio }) });
      await task.promise;
      if (!cancelled) { setRendering(false); setRendered(n => n + 1); }
    })().catch(e => { if (!cancelled) { setError(errorText(e)); setRendering(false); } });
    return () => { cancelled = true; task?.cancel(); };
  }, [pdf, page, zoom]);

  // Fit to width: while on, the zoom follows the width of the drawing area (on load, page change
  // and resize). The scroll area reserves its scrollbar gutter (CSS), so a scrollbar appearing does
  // not change the width and cannot start a fit/scrollbar loop.
  useEffect(() => {
    const el = stage.current;
    if (!fitWidth || !(pdf || (plan && sheetSize)) || !el) return;
    let cancelled = false, baseWidth = 0, baseHeight = 0;
    const fit = () => {
      if (cancelled || !baseWidth) return;
      const style = getComputedStyle(el);
      const available = el.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
      if (available <= 0) return; // hidden or not laid out yet
      // A DXF drawing lies free on its surface: all of it shows, with some room around it.
      const wanted = sheetSize ? Math.min(el.clientWidth / baseWidth, el.clientHeight / baseHeight) * .94 : available / baseWidth;
      const next = Math.max(MIN_ZOOM, Math.min(maxZoom, Math.floor(wanted * 1000) / 1000));
      if (Math.abs(next - useAppStore.getState().pdfZoom) >= .001) setZoom(next); else if (sheetSize) centre();
    };
    const start = (size: { width: number; height: number }) => { ({ width: baseWidth, height: baseHeight } = rotatedPageSize(size, rotation)); fit(); };
    if (sheetSize) start(sheetSize); else pdf?.getPage(page).then(p => start(p.getViewport({ scale: 1 }))).catch(() => {});
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => fit());
    observer?.observe(el);
    return () => { cancelled = true; observer?.disconnect(); };
  }, [pdf, plan, sheetSize, page, fitWidth, rotation]);

  /** Zoom a DXF drawing and keep the point under (x, y) on screen where it is. */
  function zoomAround(x: number, y: number, next: number) {
    const box = sheet.current?.getBoundingClientRect();
    if (box?.width && box.height) wheelAt.current = { x, y, fx: (x - box.left) / box.width, fy: (y - box.top) / box.height };
    setFitWidth(false); setZoom(next);
  }
  function stepZoom(level: number | null) {
    if (level === null) return;
    const box = frame ? stage.current?.getBoundingClientRect() : undefined;
    if (box) zoomAround(box.left + box.width / 2, box.top + box.height / 2, level); else { setFitWidth(false); setZoom(level); }
  }
  /** The middle of a DXF drawing in the middle of the surface. */
  function centre() {
    const el = stage.current;
    if (el) { el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; el.scrollTop = (el.scrollHeight - el.clientHeight) / 2; }
  }

  // A DXF drawing zooms with the wheel, around the pointer, as in a CAD program.
  useEffect(() => {
    const el = stage.current;
    if (!plan || !el) return;
    const onWheel = (event: WheelEvent) => {
      const box = sheet.current?.getBoundingClientRect();
      if (!box?.width || !box.height || !event.deltaY) return;
      event.preventDefault();
      const lines = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
      zoomAround(event.clientX, event.clientY, Math.max(MIN_ZOOM, Math.min(DXF_MAX_ZOOM, useAppStore.getState().pdfZoom * 1.0015 ** -Math.max(-300, Math.min(300, lines)))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [plan]);
  useLayoutEffect(() => {
    const at = wheelAt.current, el = stage.current, box = sheet.current?.getBoundingClientRect();
    wheelAt.current = null;
    if (frame && fitWidth) { centre(); return; }
    if (!at || !el || !box) return;
    el.scrollLeft += box.left + at.fx * box.width - at.x;
    el.scrollTop += box.top + at.fy * box.height - at.y;
  }, [zoom, fitWidth, plan, rotation]);

  useEffect(() => {
    const c = overlay.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    if (!pdf || !rendered) return; // no shapes floating over a page that is not drawn yet
    ctx.setTransform(pixelRatio.current, 0, 0, pixelRatio.current, 0, 0); // draw in CSS pixels
    const draw = (ps: PdfPoint[], area: boolean, color: string) => {
      if (!ps.length) return;
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.beginPath();
      ctx.moveTo(ps[0].x * zoom, ps[0].y * zoom);
      ps.slice(1).forEach(p => ctx.lineTo(p.x * zoom, p.y * zoom));
      if (area) { ctx.closePath(); ctx.fillStyle = '#3498db33'; ctx.fill(); }
      ctx.stroke();
      // Only the first click shows as a dot: there is no line yet.
      if (ps.length === 1) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(ps[0].x * zoom, ps[0].y * zoom, 3, 0, Math.PI * 2); ctx.fill(); }
    };
    // The measurement being edited is drawn by the point editor on top.
    source?.measurements.filter(m => m.page === page && m.id !== editing?.id).forEach(m => m.type === 'count' ? drawCountMarks(ctx, m.points, zoom, rotation, m.id === targetMeasurementId ? '#b45309' : '#1b7f4b') : draw(m.points, m.type === 'area', m.id === targetMeasurementId ? '#d97706' : m.type === 'area' ? '#1680a5' : '#c33'));
    if (counting) drawCountMarks(ctx, points, zoom, rotation, '#b45309');
    else if (rectangle && points.length) {
      const opposite = points[1] ?? cursor?.point;
      draw(opposite ? rectanglePoints(points[0], opposite) : points, !!opposite, '#e90');
    } else draw(points, false, '#e90');
    if (cursor?.snapped) { // ring around the point a click will snap to
      ctx.strokeStyle = '#e90'; ctx.lineWidth = 1.5; ctx.beginPath();
      ctx.arc(cursor.point.x * zoom, cursor.point.y * zoom, SNAP_PIXELS, 0, Math.PI * 2); ctx.stroke();
    }
  }, [source?.measurements, points, page, zoom, rendered, targetMeasurementId, editing?.id, rectangle, counting, rotation, cursor]);

  async function openPdf(file: File) {
    try {
      setError('');
      const added = await createPdfSource(file);
      changeWorkspace(w => ({ ...w, activeSourceId: added.id, sources: w.sources.some(s => s.id === added.id) ? w.sources : [...w.sources, added] }));
    } catch (e) { setError(errorText(e)); }
  }
  async function openDxf(file: File) {
    try {
      setError('');
      const { source: added, plan: read } = await createDxfSource(file), count = Object.values(read.skipped).reduce((sum, found) => sum + found, 0);
      setLeftOut(count ? { sourceId: added.id, count } : null);
      changeWorkspace(w => ({ ...w, activeSourceId: added.id, sources: w.sources.some(s => s.id === added.id) ? w.sources : [...w.sources, added] }));
    } catch (e) { setError(errorText(e)); }
  }
  /** Choose shapes of a DXF drawing; `add` (Ctrl or Shift) adds them, or takes them away when all of them were chosen. */
  function select(found: readonly DxfShape[], add: boolean) {
    setTool('pan'); setPoints([]); setError(''); setEditing(null);
    setSelected(current => {
      if (!add) return new Set(found.map(shape => shape.id));
      const next = new Set(current), off = found.every(shape => next.has(shape.id));
      for (const shape of found) if (off) next.delete(shape.id); else next.add(shape.id);
      return next;
    });
  }
  function toggleLayer(layer: string) {
    const next = new Set(hidden);
    if (!next.delete(layer)) {
      next.add(layer);
      const gone = new Set(shapes.filter(shape => shape.layer === layer).map(shape => shape.id));
      setSelected(current => new Set([...current].filter(id => !gone.has(id))));
    }
    hiddenLayers.set(viewKey, next); setHidden(next);
  }
  const kindName = (type: PdfMeasurementType) => type === 'length' ? uiText("pdf.length", "Length") : type === 'area' ? uiText("pdf.area", "Area") : uiText('pdf.marks.tool', 'Count');
  /** Keep the chosen shapes as a measurement. A count gets a mark on each, like one that was clicked. */
  function saveSelection(type: PdfMeasurementType) {
    if (!source) return;
    const measured = measurableShapes(chosen, type);
    if (!measured.length || (type !== 'count' && !metersPerUnit)) return;
    const same = (of: (shape: DxfShape) => string | undefined) => measured.every(shape => of(shape) === of(measured[0])) ? of(measured[0]) : undefined;
    const from = same(shape => shape.block) || same(shape => shape.layer), marks = type === 'count' && measured.length <= MAX_SELECTION_MARKS;
    const id = `${source.id}:calc:${crypto.randomUUID()}`, label = `${from ? `${from} · ` : ''}${kindName(type)} ${nextMeasurementNumber(source.measurements, type)}`;
    putMeasurement(id, { id, label, type, page, points: marks ? measured.map(shapeCentre) : [], mmPerPoint: type === 'count' ? null : scale!, value: shapesValue(measured, type, metersPerUnit ?? 1),
      origin: 'open-calc-studio', ...(marks ? {} : { shapeIds: measured.map(shape => shape.id) }) }, label);
    setSelected(new Set()); setError('');
    setLinkingId(id); // on to the row it is for; closing that window keeps the measurement
  }
  function complete() {
    if (!source || tool === 'pan') return;
    try {
      if (tool === 'calibrate') {
        if (points.length !== 2) throw new Error(uiText("pdf.twoPoints", "Choose exactly two points at a known distance."));
        const answer = window.prompt(uiText("pdf.distancePrompt", "Actual distance between these points, in metres:"));
        if (answer === null) return;
        const metres = Number(answer.replace(',', '.'));
        const distance = Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
        if (!Number.isFinite(metres) || metres <= 0 || distance <= 0) throw new Error(uiText("pdf.positiveDistance", "Enter a positive distance."));
        const newScale = metres * 1000 / distance;
        changeSource(s => calibratePage(s, page, newScale));
        setTool('pan'); // calibration done: the chip shows the scale and Length/Area become available
      } else {
        if (rectangle && points.length !== 2) throw new Error(uiText('pdf.shape.oppositeCorner', 'Click the opposite corner of the rectangle.'));
        const shape = rectangle ? rectanglePoints(points[0], points[1]) : points;
        const value = measurePoints(shape, tool, scale ?? 0);
        // Numbered per type: Area 1, Area 2, Length 1 (not Area 1, Length 2); after a removal the
        // highest number + 1, so no two measurements share a label (knownbug 156).
        const id = `${source.id}:calc:${crypto.randomUUID()}`, label = `${kindName(tool)} ${nextMeasurementNumber(source.measurements, tool)}`;
        putMeasurement(id, { id, label, type: tool, page, points: shape, mmPerPoint: counting ? null : scale!, value, origin: 'open-calc-studio' }, label);
      }
      setPoints([]); setCursor(null); setError('');
    } catch (e) { setError(errorText(e)); }
  }

  /** Points of the other measurements on this page, and the points placed so far: what a click snaps to. */
  function snapVertices(skipId?: string): PdfPoint[] {
    return (source?.measurements ?? []).filter(m => m.page === page && m.id !== skipId).flatMap(m => m.points);
  }
  /** The page point under the pointer on the (possibly turned) overlay, snapped when snapping is on. */
  function overlayPoint(clientX: number, clientY: number): { point: PdfPoint; snapped: boolean } | null {
    const r = (frame ? sheet.current : overlay.current)?.getBoundingClientRect(), size = sheetSize ?? pageSize.current;
    if (!r || !size || !r.width || !r.height) return null;
    const point = pointFromRotatedPage(clientX, clientY, r, size, rotation);
    const reach = SNAP_PIXELS / zoom;
    const target = snap && !counting ? snapToVertex(point, [...snapVertices(), ...points], reach) ?? snapToVertex(point, drawingPoints, reach) : null;
    return target ? { point: target, snapped: true } : { point, snapped: false };
  }
  function clickPage(e: MouseEvent) {
    if (readOnly || tool === 'pan' || rendering || !opened) return;
    if ((tool === 'calibrate' || rectangle) && points.length >= 2) return;
    if (tool !== 'calibrate' && !counting && !scale) { setError(uiText("pdf.calibratePage", "Calibrate this page first.")); return; }
    stage.current?.focus({ preventScroll: true });
    // Points stay in PDF units of the unrotated page: the on-screen box of the (turned) page covers the whole page, whatever the zoom or pixel ratio.
    const hit = overlayPoint(e.clientX, e.clientY);
    if (!hit || (sheetSize && (hit.point.x < 0 || hit.point.y < 0 || hit.point.x > sheetSize.width || hit.point.y > sheetSize.height))) return; // next to the drawing
    if (counting && isOnCountMark(hit.point, points, zoom)) return;
    if (rectangle && points[0] && (points[0].x === hit.point.x || points[0].y === hit.point.y)) return; // no rectangle without width or height
    setPoints(p => [...p, hit.point]);
  }
  function hoverPage(e: PointerEvent) {
    if (readOnly || tool === 'pan' || counting || !opened || (!snap && !(rectangle && points.length === 1))) return;
    // Only what is drawn: the snap ring, or the rectangle following the pointer. Plain moves change nothing (no redraw).
    const found = overlayPoint(e.clientX, e.clientY);
    const hit = found && (found.snapped || (rectangle && points.length === 1)) ? found : null;
    setCursor(current => current?.snapped === hit?.snapped && current?.point.x === hit?.point.x && current?.point.y === hit?.point.y ? current : hit);
  }
  const finishCount = () => { if (placing && counting) complete(); };
  /** Dragging moves the drawing with every tool; a click places a point, or selects a shape of a DXF. */
  function pressPage(e: PointerEvent) {
    // A finger already scrolls a PDF page by itself.
    drag.current = e.button === 0 && stage.current && (frame || e.pointerType !== 'touch') ? { x: e.clientX, y: e.clientY, left: stage.current.scrollLeft, top: stage.current.scrollTop, moved: false } : null;
  }
  function clickOrSelect(e: MouseEvent) {
    if (drag.current?.moved) { drag.current = null; return; }
    if (tool !== 'pan') { clickPage(e); return; }
    const box = sheet.current?.getBoundingClientRect();
    if (readOnly || editing || !box?.width || !sheetSize) return;
    stage.current?.focus({ preventScroll: true });
    const add = e.ctrlKey || e.metaKey || e.shiftKey;
    const shape = nearestShape(visible, pointFromRotatedPage(e.clientX, e.clientY, box, sheetSize, rotation), SELECT_PIXELS / zoom);
    if (shape || !add) select(shape ? [shape] : [], add);
  }
  function movePage(e: PointerEvent) {
    if (e.target instanceof Element && e.target.closest('.pdf-ws-polygon-editor')) return; // a point is being moved
    const from = drag.current, el = stage.current;
    if (!from || !(e.buttons & 1) || !el) { hoverPage(e); return; }
    if (!from.moved && Math.hypot(e.clientX - from.x, e.clientY - from.y) <= DRAG_PIXELS) return;
    if (!from.moved) { from.moved = true; setCursor(null); if (frame) setFitWidth(false); e.currentTarget.setPointerCapture?.(e.pointerId); }
    el.scrollLeft = from.left - (e.clientX - from.x); el.scrollTop = from.top - (e.clientY - from.y);
  }
  function rotatePage() {
    viewRotations.set(rotationKey, nextRotation(rotation));
    setRotationVersion(n => n + 1); setCursor(null);
  }

  function startEditing(m: SavedPdfMeasurement) {
    if (!canEditPoints(m)) return;
    setTool('pan'); setPoints([]); setSelected(new Set()); setError(''); if (!frame) setPage(m.page);
    setEditing({ id: m.id, points: [...m.points], selected: null, adding: false });
  }
  const editMmPerPoint = editedMeasurement ? editedMeasurement.mmPerPoint ?? source?.pageScales[String(editedMeasurement.page)] ?? 0 : 0;
  const editResult = editing && editedMeasurement ? editedValue(editedMeasurement, editing.points, editMmPerPoint) : null;
  function saveEditing() {
    if (!editing || !editedMeasurement || !editResult || !('value' in editResult)) return;
    putMeasurement(editing.id, { ...editedMeasurement, points: editing.points, value: editResult.value, mmPerPoint: editedMeasurement.type === 'count' ? null : editMmPerPoint },
      `${uiText('pdf.shape.editPoints', 'Edit points')}: ${editedMeasurement.label}`);
    setEditing(null);
  }
  function removeSelectedPoint() {
    if (!editing || editing.selected === null || !editedMeasurement) return;
    const next = withoutPoint(editedMeasurement.type, editing.points, editing.selected);
    if (next) setEditing({ ...editing, points: next, selected: null });
  }
  function askRemoveDrawing() {
    if (!source) return;
    const ids = new Set(source.measurements.map(m => m.id)), kinds = new Set(source.measurements.map(m => `sum-${m.type}`));
    let linkedRows = 0, totalRows = 0;
    for (const item of useAppStore.getState().items) {
      const link = item.quantityLink;
      if (link?.source !== 'pdf') continue;
      if (link.kind.startsWith('sum-')) { if (kinds.has(link.kind)) totalRows++; } else if (ids.has(link.measurementId)) linkedRows++;
    }
    setRemoving({ sourceId: source.id, linkedRows, totalRows });
  }
  /** The same command an assistant uses (#236); it also updates the rows that use a PDF total. */
  async function removeDrawing(sourceId: string) {
    const removed = workspace.sources.find(s => s.id === sourceId);
    setRemoving(null); setEditing(null);
    if (readOnly || !removed) return;
    await runCommand('drawing.remove', { id: sourceId }, uiText('pdf.shape.removeDrawing', 'Remove drawing'));
    const state = useAppStore.getState();
    if (!state.schedule.pdfWorkspace?.sources.some(s => s.id === sourceId) && removed.measurements.some(m => m.id === state.pdfTargetMeasurementId)) useAppStore.setState({ pdfTargetMeasurementId: null });
  }

  async function importMeasurements(file: File) {
    if (!source || !pdf) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw Error('Measurement export exceeds 10 MiB.');
      const exported = JSON.parse(await file.text());
      const unverified = exported.sourceHash == null && exported.pdfSha256 == null;
      if (unverified && !await confirmDialog(uiText('pdf.unverifiedConfirm', 'This export has no PDF hash. Are you certain that the drawing and revision match? Imported measurements will be marked unverified.'))) return;
      const imported = importOpenPdfMeasurements(exported, source, pdf.numPages, { allowUnverifiedSource: unverified });
      if (!await confirmDialog(uiText('pdf.importConfirm', 'Import {{count}} measurements for {{file}}? Check that the drawing and revision match. Previous Open PDF measurements for this source will be replaced; existing measurement IDs stay linked.', { count: imported.length, file: source.fileName }))) return;
      changeSource(s => replaceOpenPdfMeasurements(s, imported));
      setError('');
    } catch (e) { setError(errorText(e)); }
  }

  // Enter finishes, Escape cancels and Ctrl+Z takes the last point back while points are being placed. Only when focus is on the
  // drawing or elsewhere in this workspace (not in a text field, not in a dialog or drawer), and
  // the key is consumed so it does not also close something else.
  const placing = !readOnly && tool !== 'pan' && points.length > 0;
  const completeRef = useRef(complete);
  completeRef.current = complete;
  // The same keys while editing points: Enter saves, Escape cancels, Delete removes the chosen point.
  const editKeysRef = useRef({ save: saveEditing, remove: removeSelectedPoint });
  editKeysRef.current = { save: saveEditing, remove: removeSelectedPoint };
  const editingPoints = !!editing, selecting = !readOnly && tool === 'pan' && selected.size > 0;
  useEffect(() => {
    if (!placing && !editingPoints && !selecting) return;
    const onKey = (event: KeyboardEvent) => {
      const lastPointBack = !editingPoints && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z';
      if (!placing && !editingPoints && event.key !== 'Escape') return; // with only shapes chosen
      if (!lastPointBack && event.key !== 'Enter' && event.key !== 'Escape' && !(editingPoints && (event.key === 'Delete' || event.key === 'Backspace'))) return;
      if (event.defaultPrevented || event.isComposing || (!lastPointBack && (event.ctrlKey || event.metaKey || event.altKey))) return;
      const target = event.target;
      // Only inside this workspace: with focus elsewhere (or lost to <body> after clicking another
      // panel) Enter must not silently save the measurement and Escape must reach menus and drawers.
      const inWorkspace = target instanceof Node && !!rootRef.current?.contains(target);
      if (!inWorkspace || isTextEntry(target)) return;
      if (event.key === 'Enter' && target instanceof HTMLButtonElement) return; // a focused button handles its own Enter
      event.preventDefault(); event.stopPropagation();
      if (lastPointBack) { setPoints(placed => placed.slice(0, -1)); setCursor(null); } else if (editingPoints) {
        if (event.key === 'Enter') editKeysRef.current.save();
        else if (event.key === 'Escape') setEditing(null);
        else editKeysRef.current.remove();
      } else if (event.key === 'Enter') completeRef.current(); else { setPoints([]); setCursor(null); setSelected(new Set()); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [placing, editingPoints, selecting]);

  const formatNumber = (value: number, digits: number) => value.toLocaleString(`${getNumberLocale()}-u-nu-latn`, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  /** "12.345 m²", or "12 pcs" for a count. */
  const valueText = (type: PdfMeasurementType, value: number) => `${formatNumber(value, type === 'count' ? 0 : 3)} ${formatUnit(pdfLinkUnit(type))}`;
  const countHint = points.length
    ? uiText('pdf.marks.counted', 'Counted: {{marks}}. Press Enter or double-click the last item to finish.', { marks: points.length })
    : uiText('pdf.marks.hint', 'Click each item you want to count.');
  useEffect(() => {
    if (!leftOut) return;
    const timer = setTimeout(() => setLeftOut(null), 10_000);
    return () => clearTimeout(timer);
  }, [leftOut]);
  const dxfHint = scale ? '' : uiText('dxf.unitNeeded', 'Choose the unit it was drawn in, usually millimetres. Then you see its size.');
  const stepHint = !source
    ? isDxf ? uiText('dxf.start', 'Open a DXF drawing to measure lengths, areas and counts, or to take totals per layer.') : uiText("pdf.start", "Start by adding a PDF drawing.")
    : !opened
      ? uiText("pdf.opening", "Opening the drawing.")
      : counting ? countHint
      : points.length
        ? uiText('pdf.pointsChosen', 'Selected points: {{count}}. Click “Finish measurement” when the shape is complete.', { count: points.length })
        : frame ? dxfHint : !scale
          ? uiText("pdf.calibrationHint", "First calibrate this page using two points and a known distance. You can also import Open PDF measurements directly.")
          : uiText("pdf.measureHint", "Choose Length, Area or Count and click on the drawing.");
  // The step bar under the drawing guides every step: while the drawing opens, while the page is
  // not calibrated (that is why Length and Area are disabled) and while measuring. It is always
  // there while a PDF is open, so it never covers a point and the drawing never shifts.
  const hintText = !source || readOnly ? ''
    : !opened ? uiText("pdf.opening", "Opening the drawing.")
      : tool === 'pan' ? frame ? dxfHint : (scale ? uiText("pdf.measureHint", "Choose Length, Area or Count and click on the drawing.") : uiText("pdf.calibrationHint", "First calibrate this page using two points and a known distance. You can also import Open PDF measurements directly."))
        : counting ? countHint
        : rectangle && points.length < 2 ? (points.length
          ? uiText('pdf.shape.oppositeCorner', 'Click the opposite corner of the rectangle.')
          : uiText('pdf.shape.firstCorner', 'Click the first corner of the rectangle.'))
        : points.length ? (tool === 'calibrate'
          ? uiText('pdf.calibratePointsChosen', '{{count}} of 2 points chosen. Press Enter and enter the real distance.', { count: points.length })
          : uiText('pdf.pointsChosen', 'Selected points: {{count}}. Click “Finish measurement” when the shape is complete.', { count: points.length }))
          : tool === 'calibrate' ? uiText("pdf.twoPoints", "Choose exactly two points at a known distance.") : uiText("pdf.placePoints", "Click the measurement points on the drawing.");
  const editHint = !editing || !editResult ? ''
    : editing.adding && editedMeasurement!.type === 'count' ? uiText('pdf.marks.addHint', 'Click the drawing where the new mark goes.')
    : editing.adding ? uiText('pdf.shape.addHint', 'Click the drawing where the new point goes. It is put on the nearest edge.')
      : 'value' in editResult ? uiText('pdf.shape.editValue', '{{label}}: {{value}}. Drag a point to move it.', { label: editedMeasurement!.label, value: valueText(editedMeasurement!.type, editResult.value) })
        : editResult.error;
  const startCalibration = () => { setTool('calibrate'); setPoints([]); };
  const zoomOutLevel = nextZoomLevel(zoom, -1, maxZoom), zoomInLevel = nextZoomLevel(zoom, 1, maxZoom); // − / + step through fixed levels
  const iconButton = (label: string, icon: ReactNode, action: () => void, disabled = false, className = '') =>
    <button type="button" className={`oa-icon-button pdf-ws-icon-button ${className}`} aria-label={label} title={label} onClick={action} disabled={disabled}>{icon}</button>;
  const tools = [
    { id: 'pan', label: isDxf ? uiText('dxf.select', 'Select') : uiText("pdf.pan", "Pan"), icon: isDxf ? ICONS.select : ICONS.pan },
    // Area stays last: its menu arrow belongs at the end of the group.
    { id: 'count', label: uiText('pdf.marks.tool', 'Count'), icon: ICONS.count },
    { id: 'length', label: uiText("pdf.length", "Length"), icon: ICONS.length },
    { id: 'area', label: uiText("pdf.area", "Area"), icon: ICONS.area },
  ] as const;
  const measurements = source?.measurements ?? [];
  const paperSize = sheetSize ?? pageSize.current;
  const shown = frame ? !!plan : !!pdf && rendered > 0;
  const shownPage = paperSize && shown ? rotatedPageSize(paperSize, rotation) : null;
  const addLabel = isDxf ? uiText('dxf.add', 'Open DXF') : uiText("pdf.add", "Add PDF");
  const sourceLabel = isDxf ? uiText('dxf.drawing', 'DXF drawing') : uiText("pdf.source", "PDF source");
  const fitLabel = isDxf ? uiText('dxf.fit', 'Show whole drawing') : uiText("pdf.fitWidth", "Fit to width");
  const listTitle = isDxf ? uiText('dxf.title', 'DXF measurements') : uiText("pdf.title", "PDF measurements");
  const knownUnit = DXF_UNITS.find(unit => metersPerUnit && Math.abs(unit.meters / metersPerUnit - 1) < 1e-6);

  return <div ref={rootRef} className={`pdf-ws${readOnly ? ' pdf-ws--readonly' : ''}`}>
    <div className="pdf-ws-sr-only" role="status">{readOnly ? '' : stepHint}</div>
    <div className="pdf-ws-toolbar">
      <span className="pdf-ws-source" title={source?.fileName}>
        <Icon>{isDxf ? ICONS.plan : ICONS.file}</Icon>
        <select aria-label={sourceLabel} value={source?.id ?? ''} onChange={readOnly ? event => {
          const state = useAppStore.getState();
          state.setSchedule({ pdfWorkspace: { ...(state.schedule.pdfWorkspace ?? EMPTY), activeSourceId: event.target.value } });
        } : e => changeWorkspace(w => ({ ...w, activeSourceId: e.target.value }))}>
          <option value="" disabled>{isDxf ? sourceLabel : uiText("pdf.choose", "Choose a PDF")}</option>
          {sources.map(s => <option key={s.id} value={s.id}>{s.fileName}</option>)}
        </select>
      </span>
      {!readOnly && <>
        {iconButton(addLabel, <Icon>{ICONS.add}</Icon>, () => pdfInput.current?.click(), !documentId)}
        <input ref={pdfInput} type="file" accept={isDxf ? '.dxf' : '.pdf'} hidden onChange={e => { const f = e.target.files?.[0]; if (f) void (isDxf ? openDxf(f) : openPdf(f)); e.target.value = ''; }} />
        {source && !frame && iconButton(uiText("pdf.import", "Import Open PDF measurements"), <Icon>{ICONS.import}</Icon>, () => importInput.current?.click(), !pdf)}
        <input ref={importInput} type="file" accept=".json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void importMeasurements(f); e.target.value = ''; }} />
        {source && iconButton(uiText('pdf.shape.removeDrawing', 'Remove drawing'), <Icon>{ICONS.removeDrawing}</Icon>, askRemoveDrawing)}
      </>}
      {/* Scale and tools only once there is a drawing; before that the empty state leads. */}
      {!readOnly && source && <>
        <span className="pdf-ws-separator" aria-hidden="true" />
        {/* Drawing scale as an estimator reads it (1:50); the exact factor stays in the tooltip.
            A PDF point is 1/72 inch on paper, so the ratio holds for a drawing printed at true size. */}
        {frame ? <label className="dxf-unit">
          <span className="pdf-ws-label">{uiText('dxf.unit', 'Drawn in')}</span>
          <select aria-label={uiText('dxf.unit', 'Drawn in')} title={uiText('dxf.unit', 'Drawn in')} disabled={!plan} value={knownUnit?.meters ?? (metersPerUnit ? 'own' : '')}
            className={metersPerUnit ? undefined : 'dxf-unit-missing'}
            onChange={e => { if (e.target.value === 'calibrate') { startCalibration(); return; } const meters = Number(e.target.value); if (meters > 0) { setError(''); changeSource(s => calibratePage(s, 1, mmPerPointFor(frame, meters))); } }}>
            {!metersPerUnit && <option value="">{uiText('dxf.unitUnknown', 'Choose…')}</option>}
            {metersPerUnit && !knownUnit && <option value="own">{`1 = ${formatNumber(metersPerUnit, 5)} m`}</option>}
            {DXF_UNITS.map(unit => <option key={unit.unit} value={unit.meters}>{unitName(unit.unit)}</option>)}
            {/* Rarely needed: a drawing that was not made at its real size. */}
            <option value="calibrate">{`${uiText("pdf.calibrate", "Calibrate")}…`}</option>
          </select>
          {/* How large the drawing is with this unit: the quickest way to see whether it is right. */}
          {metersPerUnit && extent && <span className="dxf-size" dir="ltr">{formatNumber(extent.width * metersPerUnit, 2)} × {formatNumber(extent.height * metersPerUnit, 2)} m</span>}
        </label> : <span className={`pdf-ws-chip ${scale ? 'pdf-ws-chip--ok' : 'pdf-ws-chip--warning'}`} title={scale ? uiText('pdf.scaleValue', '{{value}} mm per PDF point', { value: formatNumber(scale, 4) }) : undefined}>
          <span className="pdf-ws-chip-dot" aria-hidden="true" />
          {scale ? uiText('pdf.scaleRatio', 'Scale ≈ 1:{{ratio}}', { ratio: formatNumber(scale / MM_PER_PDF_POINT, 0) }) : uiText("pdf.uncalibrated", "Not calibrated yet")}
        </span>}
        {/* aria-label + title: below ~1100 px only the icon shows (the label is hidden by CSS). */}
        {!frame && <button type="button" className="oa-button pdf-ws-button" aria-pressed={tool === 'calibrate'} disabled={!opened} onClick={startCalibration} aria-label={uiText("pdf.calibrate", "Calibrate")} title={uiText("pdf.calibrate", "Calibrate")}>
          <Icon>{ICONS.calibrate}</Icon><span className="pdf-ws-label">{uiText("pdf.calibrate", "Calibrate")}</span>
        </button>}
        <span className="pdf-ws-separator" aria-hidden="true" />
        <span className="pdf-ws-segmented">
          {tools.map(v => v.id === 'area'
            ? <AreaToolMenu key={v.id} label={v.label} shape={areaShape} active={tool === 'area'} disabled={!opened || !scale}
              onSelect={shape => { setAreaShape(shape); setTool('area'); setPoints([]); }} />
            : <button key={v.id} type="button" className="pdf-ws-segment" aria-pressed={tool === v.id} disabled={!opened || (v.id === 'length' && !scale)} onClick={() => { setTool(v.id); setPoints([]); }} aria-label={v.label} title={v.label}>
              <Icon>{v.icon}</Icon><span className="pdf-ws-label">{v.label}</span>
            </button>)}
        </span>
        <button type="button" className="oa-icon-button pdf-ws-icon-button" aria-pressed={snap} disabled={!opened} onClick={() => setSnap(on => !on)}
          aria-label={uiText('pdf.shape.snap', 'Snap to existing points')} title={uiText('pdf.shape.snap', 'Snap to existing points')}><Icon>{ICONS.snap}</Icon></button>
      </>}
      <span className="pdf-ws-spacer" />
      {source && <><span className="pdf-ws-group">
        <button type="button" className="oa-icon-button pdf-ws-icon-button" aria-label={uiText("pdf.zoomOut", "Zoom out")} title={uiText("pdf.zoomOut", "Zoom out")} disabled={zoomOutLevel === null} onClick={() => stepZoom(zoomOutLevel)}>−</button>
        <span className="pdf-ws-readout pdf-ws-readout--zoom">{Math.round(zoom * 100)}%</span>
        <button type="button" className="oa-icon-button pdf-ws-icon-button" aria-label={uiText("pdf.zoomIn", "Zoom in")} title={uiText("pdf.zoomIn", "Zoom in")} disabled={zoomInLevel === null} onClick={() => stepZoom(zoomInLevel)}>+</button>
        <button type="button" className="oa-icon-button pdf-ws-icon-button" aria-label={fitLabel} title={fitLabel} aria-pressed={fitWidth} onClick={() => setFitWidth(true)}><Icon>{isDxf ? ICONS.fitAll : ICONS.fitWidth}</Icon></button>
        {iconButton(uiText('pdf.shape.rotate', 'Rotate page 90° clockwise'), <Icon>{ICONS.rotate}</Icon>, rotatePage, !opened)}
      </span>
      {!frame && <>      <span className="pdf-ws-separator" aria-hidden="true" />
      <span className="pdf-ws-group">
        {iconButton(uiText("pdf.previous", "Previous page"), <Icon className="pdf-ws-flip">{ICONS.previous}</Icon>, () => { setPage(page - 1); setPoints([]); }, page <= 1)}
        <span className="pdf-ws-readout" dir="ltr">{pdf ? `${page} / ${pdf.numPages}` : '…'}</span>
        {iconButton(uiText("pdf.next", "Next page"), <Icon className="pdf-ws-flip">{ICONS.next}</Icon>, () => { setPage(page + 1); setPoints([]); }, !pdf || page >= pdf.numPages)}
      </span></>}</>}
    </div>
    <div className="pdf-ws-body">
      <div className="pdf-ws-stage">
        {/* Floats at the bottom of the drawing (above the step bar), so the drawing does not jump down. */}
        {error && <div role="alert" className={`pdf-ws-alert${hintText ? ' pdf-ws-alert--above-bar' : ''}`}>
          <span className="pdf-ws-alert-text">{error}</span>
          {iconButton(uiText("pdf.dismiss", "Dismiss"), <Icon>{ICONS.close}</Icon>, () => setError(''), false, 'oa-icon-button--small')}
        </div>}
        {!error && leftOut && leftOut.sourceId === source?.id && <div role="status" className={`pdf-ws-alert dxf-notice${hintText ? ' pdf-ws-alert--above-bar' : ''}`}>
          <span className="pdf-ws-alert-text">{uiText('dxf.skipped', '{{count}} elements without length or area (such as text and hatches) were left out.', { count: leftOut.count })}</span>
          {iconButton(uiText("pdf.dismiss", "Dismiss"), <Icon>{ICONS.close}</Icon>, () => setLeftOut(null), false, 'oa-icon-button--small')}
        </div>}
        <div ref={stage} className={`pdf-ws-scroll${frame ? ' dxf-surface' : ''}`} tabIndex={-1}>
          {!source && <div className="pdf-ws-empty">
            <Icon className="pdf-ws-empty-icon">{isDxf ? ICONS.plan : ICONS.file}</Icon>
            <p>{isDxf ? uiText('dxf.start', 'Open a DXF drawing to measure lengths, areas and counts, or to take totals per layer.') : uiText("pdf.empty", "Add a PDF to measure or link saved measurements from Open PDF Studio.")}</p>
            {!readOnly && <button type="button" className="oa-button oa-button--primary" onClick={() => pdfInput.current?.click()} disabled={!documentId}>
              <Icon>{ICONS.add}</Icon>{addLabel}
            </button>}
          </div>}
          {/* The frame takes the size of the turned page; the paper inside is drawn unrotated and turned by CSS. */}
          <div className={frame ? `dxf-room${!readOnly && tool !== 'pan' ? ' dxf-room--measuring' : ''}` : undefined}
            {...(frame ? { onClick: clickOrSelect, onDoubleClick: finishCount, onPointerDown: pressPage, onPointerMove: movePage, onPointerLeave: () => setCursor(null) } : {})}>
          <div className="pdf-ws-page-frame" hidden={!source} style={shownPage ? { width: shownPage.width * zoom, height: shownPage.height * zoom } : undefined}>
          <div className={`pdf-ws-paper${shown ? '' : ' pdf-ws-paper--loading'}`} data-rotation={rotation || undefined}>
            {frame ? sheetSize && plan && <DxfSheet ref={sheet} label={source!.fileName} width={sheetSize.width} height={sheetSize.height} zoom={zoom} rotation={rotation}
              shapes={shapes} visible={visible} chosen={chosen}
              measurements={measurements.filter(m => m.id !== editing?.id)} targetId={targetMeasurementId}
              placed={rectangle && points.length === 1 && cursor ? rectanglePoints(points[0], cursor.point) : rectangle && points.length === 2 ? rectanglePoints(points[0], points[1]) : points}
              placedKind={counting ? 'marks' : rectangle && (points.length === 2 || (points.length === 1 && cursor)) ? 'area' : 'line'} snapped={cursor?.snapped ? cursor.point : null} />
            : <>
              <canvas ref={canvas} className="pdf-ws-canvas" />
              <canvas ref={overlay} className={`pdf-ws-overlay${tool === 'pan' || readOnly ? '' : ' pdf-ws-overlay--measuring'}`}
                onClick={clickOrSelect} onDoubleClick={finishCount} onPointerDown={pressPage} onPointerMove={movePage} onPointerLeave={() => setCursor(null)} />
            </>}
            {editing && editedMeasurement && paperSize && !rendering && <PdfPolygonEditor
              points={editing.points} closed={editedMeasurement.type === 'area'} marks={editedMeasurement.type === 'count'} width={paperSize.width} height={paperSize.height}
              zoom={zoom} rotation={rotation} snap={snap && editedMeasurement.type !== 'count'} snapVertices={frame ? [...snapVertices(editing.id), ...drawingPoints] : snapVertices(editing.id)} selected={editing.selected} adding={editing.adding}
              onSelect={selected => setEditing(current => current && { ...current, selected })}
              onChange={(next, selected) => setEditing(current => current && { ...current, points: next, selected })} />}
          </div>
          </div>
          </div>
        </div>
        {editing && editResult ? <div className="pdf-ws-hint">
          <span className="pdf-ws-hint-text" role="status" title={editHint}>{editHint}</span>
          <span className="pdf-ws-hint-actions">
            <span className="pdf-ws-hint-keys" aria-hidden="true">{uiText('pdf.shape.keysHint', 'Enter: save · Del: remove point · Esc: cancel')}</span>
            <button type="button" className="oa-button oa-button--compact" aria-pressed={editing.adding}
              onClick={() => setEditing({ ...editing, adding: !editing.adding, selected: null })}>{uiText('pdf.shape.addPoint', 'Add point')}</button>
            <button type="button" className="oa-button oa-button--compact" disabled={editing.selected === null || !withoutPoint(editedMeasurement!.type, editing.points, editing.selected)}
              onClick={removeSelectedPoint}>{uiText('pdf.shape.removePoint', 'Remove point')}</button>
            <button type="button" className="oa-button oa-button--primary oa-button--compact" disabled={!('value' in editResult)} onClick={saveEditing}>{uiText('pdf.shape.save', 'Save')}</button>
            <button type="button" className="oa-button oa-button--quiet oa-button--compact pdf-ws-hint-cancel" onClick={() => setEditing(null)}>{uiText('cancel', 'Cancel')}</button>
          </span>
        </div> : selecting ? <div className="pdf-ws-hint pdf-ws-hint--selection">
          <span className="pdf-ws-hint-text" role="status">{uiText('dxf.result', 'Selection')}: {valueText('count', chosen.length)}</span>
          <span className="pdf-ws-hint-actions">
            <span>{uiText('dxf.saveAs', 'Save as measurement:')}</span>
            {(['count', 'length', 'area'] as const).map(type => {
              const found = measurableShapes(chosen, type);
              return found.length > 0 && <button key={type} type="button" className="oa-button oa-button--compact" disabled={type !== 'count' && !metersPerUnit} onClick={() => saveSelection(type)}>
                {kindName(type)}{(type === 'count' || metersPerUnit) && <> <span dir="ltr">{valueText(type, shapesValue(found, type, metersPerUnit ?? 1))}</span></>}
              </button>;
            })}
            <button type="button" className="oa-button oa-button--quiet oa-button--compact pdf-ws-hint-cancel" onClick={() => setSelected(new Set())}>{uiText('cancel', 'Cancel')}</button>
          </span>
        </div> : hintText && <div className="pdf-ws-hint" role="status">
          <span className="pdf-ws-hint-text" title={hintText}>{hintText}</span>
          {tool === 'pan' && pdf && !scale && <button type="button" className="oa-button oa-button--primary oa-button--compact" onClick={startCalibration}>
            <Icon>{ICONS.calibrate}</Icon>{uiText("pdf.calibrate", "Calibrate")}
          </button>}
          {tool !== 'pan' && points.length > 0 && <span className="pdf-ws-hint-actions">
            <span className="pdf-ws-hint-keys" aria-hidden="true">{uiText("pdf.keysHint", "Enter: finish · Esc: cancel")}</span>
            <button type="button" className="oa-button oa-button--primary oa-button--compact" disabled={rectangle && points.length !== 2} onClick={complete}>{tool === 'calibrate' ? uiText("pdf.calibrate", "Calibrate") : uiText("pdf.finish", "Finish measurement")}</button>
            <button type="button" className="oa-button oa-button--quiet oa-button--compact pdf-ws-hint-cancel" onClick={() => { setPoints([]); setCursor(null); }}>{uiText("cancel", "Cancel")}</button>
          </span>}
        </div>}
      </div>
      {/* Present as soon as there is a drawing, so the first measurement does not narrow the
          drawing area (fit-to-width would rescale the drawing under the cursor). */}
      {source && <aside className={`pdf-ws-list${frame ? ' pdf-ws-list--layers' : ''}`} aria-label={listTitle}>
        <h2 className="pdf-ws-list-heading">{listTitle}<span className="pdf-ws-count">{measurements.length}</span></h2>
        {!measurements.length && <p className="pdf-ws-list-empty">{uiText("pdf.noMeasurements", "No measurements on this drawing yet.")}</p>}
        <ul className="pdf-ws-rows">
          {measurements.map(m => <li key={m.id} className={`pdf-ws-row${m.id === targetMeasurementId ? ' pdf-ws-row--target' : ''}`}>
            <span className="pdf-ws-row-main">
              <span className="pdf-ws-row-label" title={m.label}>{m.label}</span>
              <span className="pdf-ws-row-meta">{!frame && uiText('pdf.pageShort', 'p. {{page}}', { page: m.page })}{m.origin === 'open-pdf-studio' && ' · Open PDF Studio'}
                {m.origin === 'open-pdf-studio' && !m.sourceVerified && <span className="pdf-ws-row-unverified"> · {uiText('revisions.unverified', 'Review source identity')}</span>}</span>
              <PdfMeasurementLinks measurementId={m.id} />
            </span>
            <strong className="pdf-ws-row-value" dir="ltr">{valueText(m.type, m.value)}</strong>
            {!readOnly && canEditPoints(m) && iconButton(uiText('pdf.shape.editPoints', 'Edit points'), <Icon>{ICONS.editPoints}</Icon>, () => startEditing(m), false, `oa-icon-button--small pdf-ws-row-edit${editing?.id === m.id ? ' pdf-ws-row-edit--active' : ''}`)}
            {!readOnly && iconButton(uiText("pdf.linkToRow", "Link to estimate row…"), <Icon>{ICONS.link}</Icon>, () => setLinkingId(m.id), false, 'oa-icon-button--small pdf-ws-row-link')}
            {!readOnly && iconButton(uiText("remove", "Remove"), <Icon>{ICONS.remove}</Icon>, () => confirmThen(uiText("pdf.removeConfirm", "Remove measurement? A linked individual quantity keeps its last known value; a linked total changes."), () => putMeasurement(m.id, null, `${uiText('remove', 'Remove')}: ${m.label}`)), false, 'oa-icon-button--small pdf-ws-row-remove')}
          </li>)}
        </ul>
        {plan && <DxfLayers layers={layers} hidden={hidden} chosen={selected} metersPerUnit={metersPerUnit} formatNumber={formatNumber}
          onToggle={toggleLayer} onSelect={readOnly ? undefined : select} />}
      </aside>}
      {!readOnly && removing && workspace.sources.some(s => s.id === removing.sourceId) && (() => {
        const target = workspace.sources.find(s => s.id === removing.sourceId)!;
        return <RemoveDrawingDialog name={target.fileName} measurements={target.measurements.length} linkedRows={removing.linkedRows} totalRows={removing.totalRows}
          onClose={() => setRemoving(null)} onRemove={() => void removeDrawing(target.id)} />;
      })()}
      {!readOnly && linkingId && measurements.some(m => m.id === linkingId) && <PdfLinkPicker measurement={measurements.find(m => m.id === linkingId)!} onClose={() => setLinkingId(null)} />}
    </div>
  </div>;
}
