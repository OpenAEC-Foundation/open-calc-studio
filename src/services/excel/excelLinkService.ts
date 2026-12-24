import { loadWorkbookReader } from '@/services/importers/loadWorkbookReader';
import { cellIssueKind, type TabularCellIssue } from '@/services/importers/genericTabularImporter';
import { parseAmount } from '@/services/importers/core';
import type { WorkBook } from 'xlsx';
import type { CostItem } from '../../types/costModel';

/**
 * One sheet for the cell picker. `data[0][0]` is the top-left cell of the used
 * range (`ref`), which is not always A1: a sheet whose data starts at B3 has
 * `origin = { row: 2, col: 1 }`. Add the origin to a data index to get the
 * real Excel address (knownbugs 79).
 */
export interface ExcelPickerSheet {
  data: (string | number | null)[][];
  ref: string;
  /** 0-based sheet row/column of `data[0][0]`. */
  origin: { row: number; col: number };
  /**
   * Cells without a usable value, by address ("B4"): an Excel error or a
   * formula never calculated in Excel (#88). Their value in `data` is not used.
   */
  issues?: Record<string, PickerCellIssue>;
}

export type PickerCellIssue = Pick<TabularCellIssue, 'kind' | 'text'>;

export interface ParsedExcelFile {
  sheetNames: string[];
  sheets: Record<string, ExcelPickerSheet>;
}

/** Parse an Excel file (from File object) and return sheet names + data for the picker */
export async function parseExcelFile(file: File): Promise<ParsedExcelFile> {
  const { readPickerFile } = await loadWorkbookReader();
  return readPickerFile(await file.arrayBuffer());
}

/** Parse an Excel file from path (Tauri FS) */
export async function parseExcelFileFromPath(filePath: string): Promise<ParsedExcelFile | null> {
  const { readPickerFile } = await loadWorkbookReader();
  try {
    const tauriFs = await import('@tauri-apps/plugin-fs');
    return readPickerFile(await tauriFs.readFile(filePath));
  } catch (e) {
    console.error(`[ExcelLink] Failed to parse ${filePath}:`, e);
    return null;
  }
}

/**
 * Een getal dat als tekst in een cel staat, streng gelezen: "6,5" is 6,5 en
 * "1.234,5" is 1234,5; tekst als "12abc" is geen getal (knownbug 83).
 */
function textCellNumber(text: string): number | null {
  const s = text.trim();
  if (!/^[+-]?[\d\s.,]+$/.test(s) || !/\d/.test(s)) return null;
  const parsed = parseAmount(s);
  return parsed.invalid ? null : parsed.value;
}

/** Numeric value of a picker cell value, or null when it is not a number. */
export function toPickerNumber(val: string | number | null | undefined): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (val === null || val === undefined) return null;
  return textCellNumber(String(val));
}

/** Why the cell at an Excel address (e.g. "B4") has no usable value, or null. */
export function pickerCellIssue(sheet: ExcelPickerSheet | undefined, cell: string): PickerCellIssue | null {
  if (!sheet?.issues || !cell) return null;
  return sheet.issues[cell.toUpperCase()] ?? null;
}

/** Numeric value at an Excel address (e.g. "B4") in a picker sheet, or null. */
export function pickerCellValue(sheet: ExcelPickerSheet | undefined, cell: string): number | null {
  if (!sheet || !cell) return null;
  const address = /^([A-Z]+)([1-9][0-9]*)$/.exec(cell.toUpperCase());
  if (!address) return null;
  if (pickerCellIssue(sheet, cell)) return null;
  const column = [...address[1]].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;
  const r = Number(address[2]) - 1 - sheet.origin.row;
  const c = column - sheet.origin.col;
  if (r < 0 || c < 0) return null;
  return toPickerNumber(sheet.data[r]?.[c]);
}

/** Convert column index (0-based) to Excel column letter (A, B, ..., Z, AA, AB, ...) */
export function colIndexToLetter(index: number): string {
  let result = '';
  let n = index;
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

/** Build cell reference from row/col (0-based) */
export function cellRef(row: number, col: number): string {
  return `${colIndexToLetter(col)}${row + 1}`;
}

/** Update all items that have Excel links, returns updated items and count */
export async function updateAllExcelLinks(items: CostItem[]): Promise<{
  updatedItems: CostItem[];
  updateCount: number;
  errors: string[];
}> {
  const errors: string[] = [];
  let updateCount = 0;
  if (!items.some((item) => item.excelLink)) return { updatedItems: items, updateCount, errors };

  let reader: Awaited<ReturnType<typeof loadWorkbookReader>>;
  try {
    reader = await loadWorkbookReader();
  } catch (e) {
    return { updatedItems: items, updateCount, errors: [e instanceof Error ? e.message : String(e)] };
  }

  // One read per file: cache the promise, not the result, so items linked to
  // the same file do not each parse it while the first read is in flight.
  const fileCache = new Map<string, Promise<{ workbook: WorkBook; uncalculated: boolean } | null>>();
  const readLinkedFile = (filePath: string) => {
    let pending = fileCache.get(filePath);
    if (!pending) {
      pending = (async () => {
        try {
          const tauriFs = await import('@tauri-apps/plugin-fs');
          return reader.readWorkbookForValues(await tauriFs.readFile(filePath), { type: 'array' });
        } catch {
          return null;
        }
      })();
      fileCache.set(filePath, pending);
    }
    return pending;
  };

  const updatedItems = await Promise.all(
    items.map(async (item) => {
      if (!item.excelLink) return item;

      const { filePath, sheet, cell } = item.excelLink;

      try {
        const file = await readLinkedFile(filePath);
        if (!file) {
          errors.push(`Kan bestand niet lezen: ${filePath}`);
          return item;
        }
        const wb = file.workbook;

        const ws = wb.Sheets[sheet];
        if (!ws) {
          errors.push(`Sheet "${sheet}" niet gevonden in ${filePath}`);
          return item;
        }

        const cellObj = ws[cell];
        if (!cellObj) {
          errors.push(`Cel ${cell} is leeg in ${sheet} (${filePath})`);
          return item;
        }

        // Een Excel-fout (#REF!, #DIV/0!) heeft een numerieke foutcode als v
        // (23, 7, …): die mag nooit als hoeveelheid binnenkomen. Een formule
        // die nooit in Excel is berekend, heeft geen of een nep-uitkomst (#88).
        const issue = cellIssueKind(cellObj, file.uncalculated);
        if (issue?.kind === 'error') {
          errors.push(`Cel ${cell} bevat een Excel-fout (${issue.text}) in ${sheet} (${filePath})`);
          return item;
        }
        if (issue?.kind === 'noCachedValue') {
          errors.push(`Cel ${cell} heeft een formule die nooit in Excel is berekend in ${sheet} (${filePath}); open en sla het bestand op in Excel`);
          return item;
        }
        if (cellObj.t === 'z') {
          errors.push(`Cel ${cell} is leeg in ${sheet} (${filePath})`);
          return item;
        }

        const newQty = toPickerNumber(typeof cellObj.v === 'number' ? cellObj.v : String(cellObj.v ?? ''));
        if (newQty === null) {
          errors.push(`Cel ${cell} bevat geen getal in ${sheet} (${filePath})`);
          return item;
        }

        if (item.quantity !== newQty) {
          updateCount++;
          return { ...item, quantity: newQty };
        }
        return item;
      } catch (e) {
        errors.push(`Fout bij ${filePath}!${sheet}!${cell}: ${e}`);
        return item;
      }
    }),
  );

  return { updatedItems, updateCount, errors };
}
