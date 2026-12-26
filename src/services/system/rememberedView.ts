import { columnWidthKey, getColumnsForView, isColumnHideable } from '@/components/grid/gridConstants';
import { isProjectDocumentView, type ProjectDocumentView } from '@/services/report/projectDocumentViews';
import { useAppStore, type AppStore } from '@/state/appStore';
import { restorableContentTab, type GridView, type ReportView } from '@/state/slices/uiSlice';
import { isEmbedded } from '@/lib/hostRoot';
import { storeGet, storeSet } from '@/utils/store';

/**
 * How the person left the estimate table and the reports (#279): kept with the
 * settings of this computer, never in the estimate. Every field has a key of
 * its own, so two windows that change different things do not undo each other;
 * of the same thing the last choice counts, at the next start.
 */
const FIELDS = ['gridView', 'hiddenColumns', 'columnWidths', 'showHoeveelheid', 'showSoort', 'gridZoom', 'reportView'] as const;
export type RememberedView = Pick<AppStore, typeof FIELDS[number]>;
const keyOf = (field: keyof RememberedView) => `view.${field}`;

/** The table views the Home ribbon offers. */
const GRID_VIEWS: readonly GridView[] = ['st', 'wpcalc', 'simple'];
/** The reports the Reports ribbon offers; the quotation has no button there. */
const REPORTS = {
  werkbeschrijving: true, hoofdaanneming: true, onderaanneming: true, inschrijfstaat: true, nacalculatie: true,
  bouw1: true, ibis: true, directie: true, afmetingenstaat: true, standvanhetwerk: true, termijnstaat: true,
} satisfies Record<Exclude<ReportView, ProjectDocumentView | 'offerte'>, true>;

/** Columns that no longer exist, or may not be hidden, drop out. */
function knownColumns(input: object): Record<string, boolean> {
  const known = new Set(GRID_VIEWS.flatMap((view) => getColumnsForView(view, true)
    .filter((column) => isColumnHideable(column.key)).map((column) => `${view}:${column.key}`)));
  return Object.fromEntries(Object.entries(input).filter(([key, value]) => known.has(key) && typeof value === 'boolean'));
}

/** The same for the widths a person dragged; a column never comes back narrower than it can be dragged. */
function knownWidths(input: object): Record<string, number> {
  const narrowest = new Map(GRID_VIEWS.flatMap((view) => getColumnsForView(view, true).map((column) => [columnWidthKey(view, column.key), column.minWidth] as const)));
  return Object.fromEntries(Object.entries(input).filter(([key, width]) => narrowest.has(key) && Number.isFinite(width) && width >= narrowest.get(key)! && width <= 5000));
}

/** Only what still fits this version of the app; the rest keeps its default. */
export function sanitizeRememberedView(stored: Record<string, unknown>): Partial<RememberedView> {
  const view: Partial<RememberedView> = {};
  const { gridView, hiddenColumns, columnWidths, showHoeveelheid, showSoort, gridZoom, reportView } = stored;
  if (GRID_VIEWS.includes(gridView as GridView)) view.gridView = gridView as GridView;
  if (hiddenColumns && typeof hiddenColumns === 'object' && !Array.isArray(hiddenColumns)) view.hiddenColumns = knownColumns(hiddenColumns);
  if (columnWidths && typeof columnWidths === 'object' && !Array.isArray(columnWidths)) view.columnWidths = knownWidths(columnWidths);
  if (typeof showHoeveelheid === 'boolean') view.showHoeveelheid = showHoeveelheid;
  if (typeof showSoort === 'boolean') view.showSoort = showSoort;
  if (typeof gridZoom === 'number' && gridZoom >= 50 && gridZoom <= 200) view.gridZoom = gridZoom;
  if (typeof reportView === 'string' && (Object.keys(REPORTS).includes(reportView) || isProjectDocumentView(reportView))) view.reportView = reportView as ReportView;
  return view;
}

/** Null for the component embedded in another site: there the host page decides how it starts. */
export async function loadRememberedView(): Promise<Partial<RememberedView> | null> {
  if (isEmbedded()) return null;
  const stored = await Promise.all(FIELDS.map(async (field) => [field, await storeGet<unknown>(keyOf(field)).catch(() => null)] as const));
  return sanitizeRememberedView(Object.fromEntries(stored));
}

/** Keeps the fields that differ from `before`. */
function remember(before: RememberedView, now: RememberedView): void {
  for (const field of FIELDS) {
    // Storage that refuses must not bother the person: the app only forgets it.
    if (now[field] === before[field]) continue;
    if (field === 'columnWidths') rememberWidths(); else storeSet(keyOf(field), now[field]).catch(() => {});
  }
}

let widthsTimer: ReturnType<typeof setTimeout> | undefined;
/** Dragging changes the width with every pixel; only where it ends is kept. */
function rememberWidths(): void {
  clearTimeout(widthsTimer);
  widthsTimer = setTimeout(() => { storeSet(keyOf('columnWidths'), useAppStore.getState().columnWidths).catch(() => {}); }, 200);
}

let stop: (() => void) | undefined;

/**
 * Opens the app the way it was left, and remembers every change from here on.
 * The last chosen workspace comes first (panel widths, its own drawing or
 * model view); what the person changed after choosing it wins.
 */
export function startWithRememberedView(remembered: Partial<RememberedView>, lastWorkspaceLayoutId?: string | null): () => void {
  stop?.();
  const store = useAppStore.getState();
  const before = { ...store, ...remembered };
  if (lastWorkspaceLayoutId) {
    const tab = restorableContentTab();
    try { store.applyWorkspaceLayout(lastWorkspaceLayoutId); } catch { /* Removed or invalid saved layout: keep the default editor. */ }
    if (tab) store.setActiveContentTab(tab);
    if (useAppStore.getState().showPropertiesPanel !== store.showPropertiesPanel) useAppStore.setState({ showPropertiesPanel: store.showPropertiesPanel });
  }
  useAppStore.setState(remembered);
  // A table that came from the workspace is remembered too: it has to stay when another workspace is chosen.
  remember(before, useAppStore.getState());
  stop = useAppStore.subscribe((state, previous) => remember(previous, state));
  return stop;
}
