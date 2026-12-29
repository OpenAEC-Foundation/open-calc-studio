import type { StateCreator } from 'zustand';
import type { Branch, CostItem, ExecutionData } from '@/types/costModel';
import type { PdfMeasurementStep } from '@/types/pdfWorkspace';
import { effectiveTarieven } from '@/services/calculation/calculator';
import type { MarkupMirror } from '@/services/project/countryMarkups';
import { activeLibrariesOf, priceCountryOf } from '@/services/pricing/priceLibraries';
import { swapPdfMeasurement } from '@/services/pdf/pdfWorkspace';

interface HistoryEntry {
  /**
   * De stand zelf, geen kopie: de store vervangt posten en de lijst bij elke
   * bewerking door nieuwe objecten en wijzigt een oude stand nooit ter plekke.
   * Een diepe kopie per stap kostte bij grote begrotingen honderden
   * milliseconden en veel geheugen (knownbug 223). Wie posten wel ter plekke
   * wijzigt (extensies), geeft zelf een kopie mee.
   */
  items: CostItem[];
  description: string;
  /**
   * Uurtarieven op het moment van de stap. Arbeid op een regel met een
   * tariefgroep is norm ÷ capaciteit × tarief; zonder de tarieven zou
   * ongedaan maken oude regels met nieuwe tarieven doorrekenen (knownbugs 8, 10).
   */
  tarieven?: Record<string, number>;
  /** Valuta van de begroting vóór deze stap; alleen gezet als de stap de valuta wijzigt (issue #65). */
  currency?: string;
  /** Land van de prijsbibliotheek vóór deze stap; alleen gezet als de stap het land wijzigt (issue #93). */
  priceCountry?: string;
  /** Actieve prijsbibliotheken vóór deze stap; alleen gezet als de stap ze wijzigt (issue #104). */
  priceLibraries?: string[];
  /** Projectland vóór deze stap ('' = geen land); alleen gezet als de stap het land wijzigt (issue #115). */
  country?: string;
  /** De drie opslagvelden van het schema vóór deze stap; alleen gezet als de stap de opslagen van een ander land zet. */
  markups?: MarkupMirror;
  /**
   * Decimalen van de afmetingenstaat vóór deze stap; alleen gezet als de stap
   * ze wijzigt (#139). `null` = geen instelling (de standaard 3).
   */
  measurementDecimals?: number | null;
  /** Uitvoeringsstaat vóór deze stap (null = nog geen termijnen); alleen gezet als de stap hem wijzigt (issue #46). */
  execution?: ExecutionData | null;
  /**
   * Varianten vóór deze stap; alleen gezet als de stap varianten toevoegt of
   * aanzet (kostenrecept als varianten invoegen). `null` = er waren er geen.
   */
  branches?: Branch[] | null;
  branchesEnabled?: boolean;
  /** Gekozen variant vóór deze stap; alleen gezet als de stap varianten wijzigt (#236). `null` = geen keuze, alles samen. */
  activeBranchId?: string | null;
  /**
   * Eén meting op een PDF-tekening vóór deze stap; alleen gezet als de stap die
   * meting maakt, wijzigt of verwijdert (#293). Alleen die meting, zodat een
   * tekening of meting van later blijft staan.
   * @internal
   */
  pdfMeasurement?: PdfMeasurementStep;
}

type ScheduleExtra = Pick<HistoryEntry, 'currency' | 'priceCountry' | 'priceLibraries' | 'country' | 'markups' | 'measurementDecimals' | 'branches' | 'branchesEnabled' | 'activeBranchId' | 'execution' | 'pdfMeasurement'>;

/**
 * Zet valuta en land van de prijsbibliotheek terug en geeft de huidige terug
 * (voor de tegenovergestelde stack). Alleen de velden die de stap wijzigde.
 */
function swapScheduleExtra(state: any, entry: HistoryEntry): ScheduleExtra {
  const back: ScheduleExtra = {};
  const restore: ScheduleExtra = {};
  const markups = entry.markups ?? {};
  if (entry.markups) {
    const { uitvoeringskosten, algemeneKosten, winstRisico } = state.schedule;
    back.markups = { uitvoeringskosten, algemeneKosten, winstRisico };
  }
  if (entry.currency !== undefined) { back.currency = state.schedule?.currency; restore.currency = entry.currency; }
  if (entry.priceCountry !== undefined) { back.priceCountry = priceCountryOf(state.schedule); restore.priceCountry = entry.priceCountry; }
  if (entry.priceLibraries !== undefined) { back.priceLibraries = activeLibrariesOf(state.schedule); restore.priceLibraries = [...entry.priceLibraries]; }
  // Terug naar "geen instelling" wordt weer undefined, zodat het bestand als vanouds blijft.
  if (entry.measurementDecimals !== undefined) {
    back.measurementDecimals = state.schedule?.measurementDecimals ?? null;
    restore.measurementDecimals = entry.measurementDecimals ?? undefined;
  }
  if (entry.execution !== undefined) { back.execution = state.schedule?.execution ?? null; restore.execution = entry.execution; }
  // In het schema is "geen termijnen" een ontbrekend veld, niet null.
  const execution = 'execution' in restore ? { execution: restore.execution ?? undefined } : {};
  if (entry.branches !== undefined) {
    back.branches = state.schedule?.branches ? [...state.schedule.branches] : null;
    restore.branches = entry.branches ? [...entry.branches] : undefined;
  }
  if (entry.branchesEnabled !== undefined) {
    back.branchesEnabled = state.schedule?.branchesEnabled === true;
    restore.branchesEnabled = entry.branchesEnabled;
  }
  if (entry.branches !== undefined || entry.activeBranchId !== undefined) {
    const current: string | null = state.schedule?.activeBranchId ?? null;
    const wanted = entry.activeBranchId !== undefined ? entry.activeBranchId : current;
    // Een variant die er na deze stap niet meer is, kan niet op het scherm blijven: dan stonden zijn rijen verborgen.
    const list: Branch[] = (entry.branches !== undefined ? entry.branches : state.schedule?.branches) ?? [];
    const next = list.some(branch => branch.id === wanted) ? wanted : null;
    if (next !== current || entry.activeBranchId !== undefined) { back.activeBranchId = current; restore.activeBranchId = next ?? undefined; }
  }
  // '' in de stap = geen land; in het schema staat dan niets.
  const country = entry.country !== undefined ? { country: entry.country || undefined } : {};
  if (entry.country !== undefined) back.country = typeof state.schedule?.country === 'string' ? state.schedule.country : '';
  const drawings = entry.pdfMeasurement ? swapPdfMeasurement(state.schedule?.pdfWorkspace, entry.pdfMeasurement) : null;
  if (entry.pdfMeasurement) back.pdfMeasurement = drawings?.back ?? entry.pdfMeasurement;
  if (Object.keys(restore).length > 0 || entry.country !== undefined || entry.markups || drawings) {
    state.setSchedule?.({ ...restore, ...execution, ...country, ...markups, ...(drawings ? { pdfWorkspace: drawings.workspace } : {}) });
  }
  return back;
}

/** Alleen de gezette velden, zodat een stap zonder valuta- of landwijziging ze ook niet krijgt. */
function definedExtra(extra: ScheduleExtra | undefined): ScheduleExtra {
  const out: ScheduleExtra = {};
  if (extra?.currency !== undefined) out.currency = extra.currency;
  if (extra?.priceCountry !== undefined) out.priceCountry = extra.priceCountry;
  if (extra?.priceLibraries !== undefined) out.priceLibraries = [...extra.priceLibraries];
  if (extra?.country !== undefined) out.country = extra.country;
  if (extra?.markups !== undefined) out.markups = { ...extra.markups };
  if (extra?.measurementDecimals !== undefined) out.measurementDecimals = extra.measurementDecimals;
  if (extra?.execution !== undefined) out.execution = extra.execution;
  if (extra?.branches !== undefined) out.branches = extra.branches ? [...extra.branches] : null;
  if (extra?.branchesEnabled !== undefined) out.branchesEnabled = extra.branchesEnabled;
  if (extra?.activeBranchId !== undefined) out.activeBranchId = extra.activeBranchId;
  if (extra?.pdfMeasurement !== undefined) out.pdfMeasurement = extra.pdfMeasurement;
  return out;
}

export interface HistorySlice {
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  /**
   * `tarieven`: de tarieven die bij `items` horen, als die al gewijzigd zijn (MCP legt de stap pas na de actie vast).
   * `extra.currency`: de valuta vóór deze stap, als de stap de valuta wijzigt.
   * `extra.priceCountry`: het land van de prijsbibliotheek vóór deze stap, als de stap het land wijzigt.
   * `extra.priceLibraries`: de actieve prijsbibliotheken vóór deze stap, als de stap ze wijzigt.
   * `extra.execution`: de uitvoeringsstaat vóór deze stap (null = geen), als de stap hem wijzigt.
   */
  pushHistory: (items: CostItem[], description: string, tarieven?: Record<string, number>, extra?: ScheduleExtra) => void;
  undo: () => CostItem[] | null;
  redo: () => CostItem[] | null;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

const MAX_HISTORY = 50;

// Ook zonder eigen tarieven in het schema: dan rekent alles met de standaard,
// en die hoort dan bij de stap (anders herstelt ongedaan maken niets).
const tarievenOf = (state: any): Record<string, number> | undefined =>
  state.schedule ? effectiveTarieven(state.schedule) : undefined;

/** Zet de tarieven van een stap terug in het schema (zonder herberekening: setItems doet dat). */
function restoreTarieven(set: any, entry: HistoryEntry) {
  if (!entry.tarieven) return;
  set((s: any) => (s.schedule ? { schedule: { ...s.schedule, tarieven: { ...entry.tarieven } } } : {}));
}

/** Undo/redo changes the document content, so a saved document is dirty again. */
function markActiveModified(state: any) {
  if (state.activeDocumentId && state.updateDocument) {
    state.updateDocument(state.activeDocumentId, { isModified: true });
  }
}

export const createHistorySlice: StateCreator<HistorySlice> = (set, get) => ({
  undoStack: [],
  redoStack: [],

  pushHistory: (items, description, tarieven, extra) => {
    set((state) => ({
      undoStack: [...state.undoStack.slice(-MAX_HISTORY + 1), { items, description, tarieven: tarieven ? { ...tarieven } : tarievenOf(state), ...definedExtra(extra) }],
      redoStack: [],
    }));
  },

  undo: () => {
    const state = get() as any;
    if (state.undoStack.length === 0) return null;
    const entry = state.undoStack[state.undoStack.length - 1];
    // Save current items to redo stack so redo restores the correct state
    const currentItems: CostItem[] = state.items;
    const back = swapScheduleExtra(state, entry);
    set((s: any) => ({
      undoStack: s.undoStack.slice(0, -1),
      redoStack: [...s.redoStack, { items: currentItems, description: entry.description, tarieven: tarievenOf(s), ...definedExtra(back) }],
    }));
    restoreTarieven(set, entry);
    markActiveModified(state);
    return entry.items;
  },

  redo: () => {
    const state = get() as any;
    if (state.redoStack.length === 0) return null;
    const entry = state.redoStack[state.redoStack.length - 1];
    // Save current items to undo stack so undo can reverse the redo
    const currentItems: CostItem[] = state.items;
    const back = swapScheduleExtra(state, entry);
    set((s: any) => ({
      redoStack: s.redoStack.slice(0, -1),
      undoStack: [...s.undoStack, { items: currentItems, description: entry.description, tarieven: tarievenOf(s), ...definedExtra(back) }],
    }));
    restoreTarieven(set, entry);
    markActiveModified(state);
    return entry.items;
  },

  canUndo: () => get().undoStack.length > 0,
  canRedo: () => get().redoStack.length > 0,
});
