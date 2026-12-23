import type { StateCreator } from 'zustand';
import type { SpreadsheetStep, SubSheet } from '@/types/costModel';

const MAX_HISTORY = 50;

export interface SpreadsheetHistorySlice {
  spreadsheetUndo: SpreadsheetStep[];
  spreadsheetRedo: SpreadsheetStep[];
  pushSpreadsheetSnapshot: (sheet: SubSheet) => void;
  /** Met een blad-id alleen de stappen van dat blad (knownbug 55); zonder de laatste stap van alle bladen. */
  undoSpreadsheet: (sheetId?: string) => void;
  redoSpreadsheet: (sheetId?: string) => void;
  clearSpreadsheetHistory: () => void;
}

type Deps = {
  subSheets: SubSheet[];
  activeSubSheetId: string | null;
};

type StackKey = 'spreadsheetUndo' | 'spreadsheetRedo';

/** Undo/redo changes the sheet content, so a saved document is dirty again (knownbugs 121). */
function markActiveModified(state: unknown) {
  const s = state as { activeDocumentId?: string; updateDocument?: (id: string, patch: { isModified: boolean }) => void };
  if (s.activeDocumentId) s.updateDocument?.(s.activeDocumentId, { isModified: true });
}

/** De laatste stap van de begroting zelf; de slices komen pas in appStore.ts bij elkaar. */
function lastEstimateStep(state: unknown): unknown {
  const stack = (state as { undoStack?: unknown[] }).undoStack ?? [];
  return stack[stack.length - 1];
}

/**
 * Het blad waarvan het verwijderen de laatste stap is: ongedaan maken zet het terug, opnieuw verwijdert het weer
 * (knownbug 56). Null als de laatste stap iets anders is. In de begroting telt het alleen zolang daar sindsdien niets
 * veranderde: anders gaat Ctrl+Z over die latere wijziging. Opnieuw verwijderen doet dat overal, want dat neemt een
 * blad weg.
 */
export function sheetRemovalStep(
  state: Deps & Pick<SpreadsheetHistorySlice, StackKey> & { activeContentTab: string },
  key: StackKey,
): string | null {
  const step = state[key][state[key].length - 1];
  if (!step) return null;
  const isRemoval = step.snapshot === null || !state.subSheets.some((ss) => ss.id === step.sheetId);
  if (!isRemoval) return null;
  const inSheets = key === 'spreadsheetUndo' && state.activeContentTab === 'spreadsheet';
  return inSheets || step.estimateStep === lastEstimateStep(state) ? step.sheetId : null;
}

/** Index van de laatste stap van dit blad, of zonder blad-id de laatste stap overall; -1 als er geen is. */
function lastStepOf(stack: SpreadsheetStep[], sheetId?: string): number {
  if (sheetId === undefined) return stack.length - 1;
  for (let i = stack.length - 1; i >= 0; i--) if (stack[i].sheetId === sheetId) return i;
  return -1;
}

/** De stapel zonder de oudste stap van dit blad als dat blad al MAX_HISTORY stappen heeft. */
function dropOldestOf(stack: SpreadsheetStep[], sheetId: string): SpreadsheetStep[] {
  let count = 0;
  let oldest = -1;
  for (let i = 0; i < stack.length; i++) {
    if (stack[i].sheetId !== sheetId) continue;
    if (oldest < 0) oldest = i;
    count++;
  }
  return count >= MAX_HISTORY ? stack.filter((_, i) => i !== oldest) : stack;
}

export const createSpreadsheetHistorySlice: StateCreator<
  SpreadsheetHistorySlice & Deps,
  [],
  [],
  SpreadsheetHistorySlice
> = (set, get) => {
  // Haal de laatste stap (van dit blad) van de ene stapel, zet de huidige
  // stand van dat blad op de andere stapel en herstel het blad. Is het blad
  // verwijderd, dan komt het op zijn oude plek terug (knownbug 56).
  const step = (from: StackKey, to: StackKey, sheetId?: string) => {
    const state = get();
    const fromStack = state[from];
    const at = lastStepOf(fromStack, sheetId);
    if (at < 0) return;
    const entry = fromStack[at];
    const index = state.subSheets.findIndex((ss) => ss.id === entry.sheetId);
    const current = state.subSheets[index];
    const subSheets = state.subSheets.filter((ss) => ss.id !== entry.sheetId);
    if (entry.snapshot) subSheets.splice(current ? index : entry.index, 0, entry.snapshot);
    set({
      [from]: fromStack.filter((_, i) => i !== at),
      [to]: [...state[to], {
        sheetId: entry.sheetId,
        snapshot: current ? JSON.parse(JSON.stringify(current)) : null,
        index: current ? index : entry.index,
        estimateStep: entry.estimateStep,
      }],
      subSheets,
      ...(!entry.snapshot && state.activeSubSheetId === entry.sheetId ? { activeSubSheetId: null } : {}),
    } as Partial<SpreadsheetHistorySlice & Deps>);
    markActiveModified(get());
  };

  return {
    spreadsheetUndo: [],
    spreadsheetRedo: [],

    pushSpreadsheetSnapshot: (sheet) =>
      set((s) => ({
        // Maximum per blad: veel bewerkingen in blad B duwen de stappen van
        // blad A niet weg (knownbug 55).
        spreadsheetUndo: [
          ...dropOldestOf(s.spreadsheetUndo, sheet.id),
          {
            sheetId: sheet.id,
            snapshot: JSON.parse(JSON.stringify(sheet)),
            index: Math.max(0, s.subSheets.findIndex((ss) => ss.id === sheet.id)),
            estimateStep: lastEstimateStep(s),
          },
        ],
        // Alleen de redo van dit blad vervalt; die van andere bladen blijft (knownbug 55).
        // Een blad opnieuw verwijderen kan alleen meteen na het terugzetten.
        spreadsheetRedo: s.spreadsheetRedo.filter((e) => e.sheetId !== sheet.id && e.snapshot !== null),
      })),

    undoSpreadsheet: (sheetId) => step('spreadsheetUndo', 'spreadsheetRedo', sheetId),

    redoSpreadsheet: (sheetId) => step('spreadsheetRedo', 'spreadsheetUndo', sheetId),

    clearSpreadsheetHistory: () =>
      set({ spreadsheetUndo: [], spreadsheetRedo: [] }),
  };
};
