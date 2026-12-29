import type { StateCreator } from 'zustand';
import { normalizePageSize } from '@/services/print/paperSizes';
import { hiddenByCountry } from '@/services/project/settlementMarks';
import { applyUiZoom, clampUiZoom, loadUiZoom, nextUiZoom, saveUiZoom } from '@/services/system/uiZoom';
import { localStore } from '@/utils/browserStorage';
import type { ProjectDocumentView } from '@/services/report/projectDocumentViews';

const PROPERTIES_KEY = 'ocs-properties-open';
/** Onder deze breedte (ook na inzoomen) start Eigenschappen dicht, als er nog geen keuze is. */
export const PROPERTIES_AUTO_OPEN_MIN_WIDTH = 1400;

/**
 * Eigenschappen opent zoals de gebruiker het de vorige keer liet. Zonder eerdere
 * keuze is het dicht in een smal venster, zodat de begroting de ruimte krijgt.
 */
export function initialPropertiesPanel(): boolean {
  const saved = localStore.getItem(PROPERTIES_KEY);
  if (saved === '1' || saved === '0') return saved === '1';
  if (typeof window === 'undefined') return true;
  // De desktop-app opent op 1400 breed (tauri.conf.json), ook op een kleiner scherm dat
  // pas daarna wordt passend gemaakt; daarom telt de schermbreedte mee.
  const screenWidth = window.screen?.availWidth || Infinity;
  return Math.min(window.innerWidth, screenWidth) >= PROPERTIES_AUTO_OPEN_MIN_WIDTH;
}

export function savePropertiesPanel(open: boolean): void {
  localStore.setItem(PROPERTIES_KEY, open ? '1' : '0');
}

export type ThemeName = 'default' | 'light' | 'dark' | 'blue' | 'amber-navy' | 'warm-ember' | 'highContrast';
export type DialogType = 'settings' | 'about' | 'company' | 'wizard' | 'costRecipe' | 'priceUpdates' | 'revisions' | 'resourcePrices' | null;
export type ContentTab = 'wizard' | 'grid' | 'review' | 'promptBudget' | 'urenstaart' | 'rapport' | 'uitvoering' | 'ifc' | 'offerte' | 'spreadsheet' | 'viewer3d' | 'pdf' | 'cad';

const LAST_VIEW_KEY = 'ocs-last-view';
/** Views that open fine on their own after a reload; drawings, models and sheets need their file, so those start on the estimate. */
const RESTORABLE_VIEWS: readonly ContentTab[] = ['grid', 'urenstaart', 'rapport', 'review', 'uitvoering', 'wizard', 'promptBudget'];

/** The view the person left the app in, when that one opens on its own. */
export function restorableContentTab(): ContentTab | undefined {
  const saved = localStore.getItem(LAST_VIEW_KEY) as ContentTab | null;
  return saved && RESTORABLE_VIEWS.includes(saved) ? saved : undefined;
}

/** A reload opens again in the view the person left. */
export function initialContentTab(): ContentTab {
  return restorableContentTab() ?? 'grid';
}
export type ReportMode = 'client' | 'internal';
export type ReportView = 'werkbeschrijving' | 'hoofdaanneming' | 'onderaanneming' | 'inschrijfstaat' | 'nacalculatie' | 'bouw1' | 'ibis' | 'directie' | 'offerte' | 'afmetingenstaat' | 'standvanhetwerk' | 'termijnstaat'
  // Spaanse projectdocumenten (#161), alleen in het lint bij Spanje en Mexico.
  | ProjectDocumentView;
export type PageOrientation = 'portrait' | 'landscape';
/** Papierformaat van de rapporten; maten in services/print/paperSizes.ts. */
export type PageSize = 'A4' | 'A3' | 'Letter' | 'Tabloid';
export type GridView = 'st' | 'wpcalc' | 'inschrijfstaat' | 'simple';

export interface UiSlice {
  pdfPage: number;
  pdfZoom: number;
  pdfTool: 'pan' | 'length' | 'area' | 'count' | 'calibrate';
  ifcSplitPercent: number;
  setPdfPage: (page: number) => void;
  setPdfZoom: (zoom: number) => void;
  setPdfTool: (tool: 'pan' | 'length' | 'area' | 'count' | 'calibrate') => void;
  setIfcSplitPercent: (percent: number) => void;
  theme: ThemeName;
  activeDialog: DialogType;
  activeContentTab: ContentTab;
  reportMode: ReportMode;
  reportView: ReportView;
  /** Term of the report "Stand van het werk"; null follows the latest term. */
  reportTermId: string | null;
  /** Amounts of that report at the level of the contract sum instead of in direct costs. */
  reportProgressAtContract: boolean;
  /** Supplier (price list) of the order list (#347); null shows all of them. */
  reportOrderSupplier: string | null;
  /** The order list with prices, amounts and shares. Off: it goes to suppliers. */
  reportOrderPrices: boolean;
  showSchedulePanel: boolean;
  showPropertiesPanel: boolean;
  showChatPanel: boolean;
  showHoeveelheid: boolean;
  /** Kolom Soort (arbeid, materiaal, ...) in UI-1 en UI-2; aan/uit met de lintknop. */
  showSoort: boolean;
  /** Hoeveelheden, eenheden en prijzen in rapporten; los van de kolom Hoeveelheid in de tabel. */
  reportShowQuantities: boolean;
  // Hidden grid columns, keyed by "<gridView>:<colKey>" so each view has its own set
  hiddenColumns: Record<string, boolean>;
  pageOrientation: PageOrientation;
  pageSize: PageSize;
  gridView: GridView;
  contextMenuPos: { x: number; y: number } | null;
  gridZoom: number;
  /** App-brede interface-zoom in procenten (schaalt ook alle tekst). */
  uiZoom: number;
  splitView: boolean;
  splitDocumentId: string | null;
  setTheme: (theme: ThemeName) => void;
  openDialog: (dialog: DialogType) => void;
  closeDialog: () => void;
  setActiveContentTab: (tab: ContentTab) => void;
  setReportMode: (mode: ReportMode) => void;
  setReportView: (view: ReportView) => void;
  setReportTermId: (termId: string | null) => void;
  setReportProgressAtContract: (atContract: boolean) => void;
  setReportOrderSupplier: (id: string | null) => void;
  setReportOrderPrices: (on: boolean) => void;
  toggleSchedulePanel: () => void;
  togglePropertiesPanel: () => void;
  toggleChatPanel: () => void;
  toggleHoeveelheid: () => void;
  toggleSoort: () => void;
  toggleReportShowQuantities: () => void;
  toggleColumnHidden: (gridView: string, colKey: string) => void;
  setColumnHidden: (gridView: string, colKey: string, hidden: boolean) => void;
  showAllColumns: (gridView: string) => void;
  setPageOrientation: (orientation: PageOrientation) => void;
  setPageSize: (size: PageSize) => void;
  setGridView: (view: GridView) => void;
  setContextMenuPos: (pos: { x: number; y: number } | null) => void;
  setGridZoom: (zoom: number) => void;
  /** Zet de app-brede interface-zoom (blijft bewaard tussen sessies). */
  setUiZoom: (zoom: number) => void;
  /** Eén stap in- (1) of uitzoomen (-1). */
  stepUiZoom: (richting: 1 | -1) => void;
  toggleSplitView: () => void;
  setSplitDocumentId: (id: string | null) => void;
}

/** Country of the open estimate (the schedule lives in another slice of the same store). */
const countryOf = (get: () => unknown) => (get() as { schedule?: { country?: string } }).schedule?.country;

/**
 * hiddenColumns with the user's choice for one column. "Shown" is only stored
 * (as `false`) when the estimate's country hides the column by default (#161);
 * otherwise the key goes, so the choice does not follow into other estimates.
 */
function withColumnChoice(hiddenColumns: Record<string, boolean>, key: string, hidden: boolean, hiddenByCountry: boolean): Record<string, boolean> {
  const next = { ...hiddenColumns };
  if (hidden) next[key] = true;
  else if (hiddenByCountry) next[key] = false;
  else delete next[key];
  return next;
}

export const createUiSlice: StateCreator<UiSlice> = (set, get) => ({
  pdfPage: 1, pdfZoom: 1.5, pdfTool: 'pan', ifcSplitPercent: 50,
  setPdfPage: (page) => set({pdfPage: Math.max(1, Math.floor(page))}),
  // A PDF page stops at 5; a DXF drawing goes further (pdfZoomLevels).
  setPdfZoom: (zoom) => set({pdfZoom: Math.max(0.25, Math.min(40,zoom))}),
  setPdfTool: (tool) => set({pdfTool: tool}),
  setIfcSplitPercent: (percent) => set({ifcSplitPercent: Math.max(30,Math.min(70,percent))}),
  theme: 'light',
  activeDialog: null,
  activeContentTab: initialContentTab(),
  reportMode: 'client',
  reportView: 'bouw1',
  reportTermId: null,
  reportProgressAtContract: false,
  reportOrderSupplier: null,
  reportOrderPrices: false,
  setReportMode: (reportMode) => set({ reportMode }),
  setReportView: (reportView) => set({ reportView }),
  setReportTermId: (reportTermId) => set({ reportTermId }),
  setReportProgressAtContract: (reportProgressAtContract) => set({ reportProgressAtContract }),
  setReportOrderSupplier: (reportOrderSupplier) => set({ reportOrderSupplier }),
  setReportOrderPrices: (reportOrderPrices) => set({ reportOrderPrices }),
  // Structuurpaneel standaard dicht — zelden nodig; aan te zetten via Panelen
  showSchedulePanel: false,
  showPropertiesPanel: initialPropertiesPanel(),
  showChatPanel: false,
  showHoeveelheid: true,
  showSoort: true,
  reportShowQuantities: true,
  hiddenColumns: {},
  pageOrientation: 'landscape',
  pageSize: 'A4',
  gridView: 'wpcalc',
  toggleHoeveelheid: () => set((s) => ({ showHoeveelheid: !s.showHoeveelheid })),
  toggleSoort: () => set((s) => ({ showSoort: !s.showSoort })),
  toggleReportShowQuantities: () => set((s) => ({ reportShowQuantities: !s.reportShowQuantities })),
  toggleColumnHidden: (gridView, colKey) =>
    set((s) => {
      const key = `${gridView}:${colKey}`;
      const byCountry = hiddenByCountry(colKey, countryOf(get));
      const hidden = s.hiddenColumns[key] ?? byCountry;
      return { hiddenColumns: withColumnChoice(s.hiddenColumns, key, !hidden, byCountry) };
    }),
  setColumnHidden: (gridView, colKey, hidden) =>
    set((s) => ({
      hiddenColumns: withColumnChoice(s.hiddenColumns, `${gridView}:${colKey}`, hidden, hiddenByCountry(colKey, countryOf(get))),
    })),
  showAllColumns: (gridView) =>
    set((s) => {
      const prefix = `${gridView}:`;
      const next: Record<string, boolean> = {};
      for (const k of Object.keys(s.hiddenColumns)) {
        if (!k.startsWith(prefix)) next[k] = s.hiddenColumns[k];
      }
      // A column the estimate's country hides by default (#161) needs an explicit "shown".
      if (hiddenByCountry('verrekenbaar', countryOf(get))) next[`${prefix}verrekenbaar`] = false;
      return { hiddenColumns: next };
    }),
  setPageOrientation: (pageOrientation) => set({ pageOrientation }),
  setPageSize: (pageSize) => {
    const normalized = normalizePageSize(pageSize);
    if (!normalized) throw new Error('Unsupported report paper size.');
    set({ pageSize: normalized });
    (get() as unknown as { updateSettings?: (settings: { reportPageSize: PageSize }) => void }).updateSettings?.({ reportPageSize: normalized });
  },
  setGridView: (gridView) => set({ gridView }),
  contextMenuPos: null,
  gridZoom: 100,
  uiZoom: loadUiZoom(),
  splitView: false,
  splitDocumentId: null,
  toggleSplitView: () => set((s) => ({ splitView: !s.splitView, splitDocumentId: s.splitView ? null : s.splitDocumentId })),
  setSplitDocumentId: (id) => set({ splitDocumentId: id, splitView: id !== null }),
  setGridZoom: (zoom) => set({ gridZoom: Math.max(50, Math.min(200, zoom)) }),
  setUiZoom: (zoom) => {
    const z = clampUiZoom(zoom);
    saveUiZoom(z);
    void applyUiZoom(z);
    set({ uiZoom: z });
  },
  stepUiZoom: (richting) => {
    const z = nextUiZoom(get().uiZoom, richting);
    saveUiZoom(z);
    void applyUiZoom(z);
    set({ uiZoom: z });
  },
  setActiveContentTab: (activeContentTab) => {
    const HIDE_EXP = import.meta.env.VITE_HIDE_EXPERIMENTAL === 'true';
    if (HIDE_EXP && (['offerte'] as ContentTab[]).includes(activeContentTab)) {
      set({ activeContentTab: 'grid' });
      return;
    }
    set({ activeContentTab });
    localStore.setItem(LAST_VIEW_KEY, activeContentTab);
  },
  setTheme: (theme) => {
    document.documentElement.setAttribute('data-theme', theme);
    set({ theme });
  },
  openDialog: (activeDialog) => set({ activeDialog }),
  closeDialog: () => set({ activeDialog: null }),
  toggleSchedulePanel: () => set((s) => ({ showSchedulePanel: !s.showSchedulePanel })),
  togglePropertiesPanel: () => set((s) => ({ showPropertiesPanel: !s.showPropertiesPanel })),
  toggleChatPanel: () => set((s) => ({ showChatPanel: !s.showChatPanel })),
  setContextMenuPos: (contextMenuPos) => set({ contextMenuPos }),
});
