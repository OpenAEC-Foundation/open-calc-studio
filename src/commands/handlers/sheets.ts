/** Spreadsheets. They have their own undo steps (sheet.undo), which the actions of the store keep. */
import { useAppStore } from '@/state/appStore';
import type { BorderPreset } from '@/state/slices/subSheetSlice';
import type { CellAlign, CellFormat, SubSheet, SubSheetCell } from '@/types/costModel';
import { colIndexFromLabel, colLabelFromIndex } from '@/services/spreadsheet/formulaRefs';
import { decimalSeparator, parseLocaleNumber } from '@/utils/formatting';
import { sameValue } from '../sameValue';
import { byId, fail, store, type Handlers } from './common';
import { takeOver } from './sources';

const outline = ({ id, name, columns, rows }: SubSheet) => ({ id, name, columns, rows });
const sheet = (id: string): SubSheet => byId(store().subSheets, id, 'spreadsheet', 'sheet.list');

/** Do something with a spreadsheet. When it stays as it was there is no undo step either. */
function change(id: string, edit: (current: SubSheet) => void): void {
  const { spreadsheetUndo, spreadsheetRedo } = store();
  const before = sheet(id);
  edit(before);
  if (sameValue(before, sheet(id))) useAppStore.setState({ spreadsheetUndo, spreadsheetRedo });
}

function columnOf({ columns }: SubSheet, name: string): string {
  const column = name.trim().toUpperCase();
  if (!/^[A-Z]+$/.test(column) || colIndexFromLabel(column) >= columns) fail(`there is no column ${name}; this spreadsheet has A to ${colLabelFromIndex(columns - 1)}.`);
  return column;
}

/** `b2` is B2, and a cell outside the spreadsheet is an error: it would be kept but never shown. */
function cellOf(current: SubSheet, name: string): string {
  const [, column, row] = /^([A-Z]+)([1-9]\d*)$/.exec(name.trim().toUpperCase()) ?? [];
  if (!column || colIndexFromLabel(column) >= current.columns || Number(row) > current.rows) {
    fail(`there is no cell ${name}; this spreadsheet goes from A1 to ${colLabelFromIndex(current.columns - 1)}${current.rows}.`);
  }
  return column + row;
}

const cellsOf = (current: SubSheet, names: string[]): string[] => [...new Set(names.map(name => cellOf(current, name)))];

/**
 * What was typed, with the looks the cell had. A number comes in with a decimal point and is kept as a person would type
 * it in this app, so that opening the cell on the screen does not change it. Any other text stays text. A number that is
 * the same as sheet.get gives stays as the person typed it.
 */
function typed(cell: SubSheetCell | undefined, input: string | number): SubSheetCell {
  const { computed, ...looks } = cell ?? { value: '' };
  const value = String(input);
  if (cell && computed !== undefined && shown(cell).value === value) return cell;
  if (value.startsWith('=')) return { ...looks, value };
  const outcome = parseLocaleNumber(value, '.');
  if (outcome === null) return { ...looks, value };
  return { ...looks, value: decimalSeparator() === '.' || !/[.,]/.test(value) ? value : String(outcome).replace('.', ','), computed: outcome };
}

/** A number has a decimal point, whatever the app writes. The result is only there for a number or a formula; null is a formula that cannot be calculated. */
function shown({ value, computed }: SubSheetCell): { value: string; result?: number | null } {
  if (value.startsWith('=')) return { value, result: computed ?? null };
  return computed === undefined ? { value } : { value: String(computed), result: computed };
}

interface Looks { bold?: boolean; italic?: boolean; align?: CellAlign; numberFormat?: Exclude<CellFormat, 'text'>; decimals?: number; fontSize?: number }

export const sheetHandlers: Handlers = {
  'sheet.list': () => ({ sheets: store().subSheets.map(outline) }),

  'sheet.get': ({ id }: { id: string }) => {
    const current = sheet(id);
    return { ...outline(current), cells: Object.fromEntries(Object.entries(current.cells).filter(([, cell]) => cell.value !== '').map(([ref, cell]) => [ref, shown(cell)])) };
  },

  'sheet.add': ({ name }: { name?: string }) => {
    const { activeSubSheetId, activeContentTab } = store();
    const id = store().addSubSheet(name?.trim());
    // The store also opens it, and here sheet.show does that. An empty spreadsheet screen does get its first one.
    if (activeSubSheetId || activeContentTab !== 'spreadsheet') store().setActiveSubSheet(activeSubSheetId);
    return { id };
  },

  'sheet.rename': ({ id, name }: { id: string; name: string }) => {
    change(id, () => store().renameSubSheet(id, name.trim()));
    return outline(sheet(id));
  },

  'sheet.remove': ({ id }: { id: string }) => {
    sheet(id);
    store().removeSubSheet(id);
    return { removedIds: [id] };
  },

  'sheet.show': ({ id }: { id: string }) => {
    sheet(id);
    store().setActiveSubSheet(id);
    store().setActiveContentTab('spreadsheet');
  },

  'sheet.setCells': ({ id, cells }: { id: string; cells: Record<string, string | number> }) => {
    const refs = new Set<string>();
    change(id, current => {
      const next = { ...current.cells };
      for (const [name, input] of Object.entries(cells)) {
        const ref = cellOf(current, name);
        if (refs.has(ref)) fail(`${ref} is given twice.`);
        refs.add(ref);
        if (input !== '' || current.cells[ref]) next[ref] = typed(current.cells[ref], input);
      }
      store().setSubSheetCells(id, next);
    });
    const after = sheet(id).cells;
    return { cells: Object.fromEntries([...refs].map(ref => [ref, shown(after[ref] ?? { value: '' })])) };
  },

  'sheet.format': ({ id, cells, values: { numberFormat, ...rest } }: { id: string; cells: string[]; values: Looks }) => change(id, current => {
    const looks: Partial<SubSheetCell> = { ...rest, ...(numberFormat ? { format: numberFormat } : {}) };
    const next = { ...current.cells };
    for (const ref of cellsOf(current, cells)) {
      // Not bold and never bold are the same.
      const other = Object.entries(looks).filter(([key, value]) => (next[ref]?.[key as keyof SubSheetCell] ?? false) !== value);
      if (other.length) next[ref] = { ...(next[ref] ?? { value: '' }), ...Object.fromEntries(other) };
    }
    store().setSubSheetCells(id, next);
  }),

  'sheet.setBorders': ({ id, cells, borders }: { id: string; cells: string[]; borders: Exclude<BorderPreset, 'thick-outer'> | 'thickOuter' }) =>
    change(id, current => {
      const refs = cellsOf(current, cells);
      // Taking borders away would put empty cells in the file.
      store().setSubSheetSelectionBorders(id, borders === 'none' ? refs.filter(ref => current.cells[ref]?.borders) : refs, borders === 'thickOuter' ? 'thick-outer' : borders);
    }),

  'sheet.setRowColor': ({ id, row, color }: { id: string; row: number; color?: string }) => change(id, current => {
    if (row > current.rows) fail(`there is no row ${row}; this spreadsheet has ${current.rows}.`);
    // The store counts rows from 0.
    if (color || current.rowColors?.[row - 1]) store().setSubSheetRowColor(id, row - 1, color ?? null);
  }),

  'sheet.setColumnWidth': ({ id, column, width }: { id: string; column: string; width: number }) =>
    change(id, current => store().setSubSheetColumnWidth(id, columnOf(current, column), width)),

  'sheet.setZoom': ({ id, zoom }: { id: string; zoom: number }) => {
    sheet(id);
    store().setSubSheetZoomLevel(id, zoom / 100);
  },

  'sheet.undo': ({ id }: { id: string }) => {
    // A spreadsheet that was removed is not there, but its removal can be taken back.
    if (!store().spreadsheetUndo.some(step => step.sheetId === id)) {
      sheet(id);
      fail('there is nothing to take back in this spreadsheet.');
    }
    store().undoSpreadsheet(id);
  },

  'sheet.redo': ({ id }: { id: string }) => {
    if (!store().spreadsheetRedo.some(step => step.sheetId === sheet(id).id)) fail('there is nothing to do again in this spreadsheet.');
    store().redoSpreadsheet(id);
  },

  'quantity.linkCell': ({ rowId, sheetId, cell }: { rowId: string; sheetId: string; cell: string }) => {
    const current = sheet(sheetId);
    const cellRef = cellOf(current, cell);
    const { value, computed } = current.cells[cellRef] ?? { value: '' };
    const quantity = computed ?? (value.trim() ? Number(value) : NaN);
    if (!Number.isFinite(quantity)) fail(`cell ${cellRef} holds no number.`);
    return takeOver(rowId, { source: 'spreadsheet', sheetId, cellRef }, quantity);
  },
};
