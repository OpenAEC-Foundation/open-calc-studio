import * as XLSX from 'xlsx';
import { checkWorkbookBytes, WORKBOOK_LIMITS } from './workbookLimits';

export function readWorkbook(data: Uint8Array | ArrayBuffer | string, options: XLSX.ParsingOptions = {}): XLSX.WorkBook {
  if (typeof data === 'string') { if (data.length * 2 > WORKBOOK_LIMITS.bytes) throw Error('Spreadsheet text exceeds the supported limit.'); }
  else checkWorkbookBytes(data instanceof Uint8Array ? data : new Uint8Array(data));
  const workbook = XLSX.read(data, { ...options, sheetRows: WORKBOOK_LIMITS.rows + 1 });
  let cells = 0, rangeCells = 0;
  for (const sheet of Object.values(workbook.Sheets)) {
    const range = XLSX.utils.decode_range(sheet['!fullref'] ?? sheet['!ref'] ?? 'A1');
    if (range.e.r >= WORKBOOK_LIMITS.rows || range.e.c >= WORKBOOK_LIMITS.columns) throw Error('Spreadsheet exceeds 100,000 rows or 1,024 columns. No data was imported.');
    rangeCells += (range.e.r - range.s.r + 1) * (range.e.c - range.s.c + 1);
    if (rangeCells > WORKBOOK_LIMITS.cells) throw Error('Spreadsheet ranges exceed two million cells.');
    for (const key in sheet) if (!key.startsWith('!') && ++cells > WORKBOOK_LIMITS.cells) throw Error('Spreadsheet exceeds two million cells.');
  }
  return workbook;
}

/**
 * True when the workbook asks Excel to recalculate everything on open
 * (`fullCalcOnLoad`). Tools such as openpyxl, XlsxWriter and pandas set it,
 * and Excel removes it when it saves. Formula results in such a file were
 * never calculated: they are missing or a placeholder 0 (#88).
 */
export function isUncalculatedWorkbook(workbook: XLSX.WorkBook): boolean {
  const calc = (workbook.Workbook as { CalcPr?: { fullCalcOnLoad?: unknown } } | undefined)?.CalcPr;
  const flag = String(calc?.fullCalcOnLoad ?? '').toLowerCase();
  return flag === '1' || flag === 'true';
}

/**
 * Read a workbook for its cell values and say whether its formula results
 * can be trusted. Only for an uncalculated workbook is it read again with
 * `sheetStubs`: without it SheetJS drops a formula cell that has no stored
 * result (<f>…</f><v/>), so it could not be reported. Excel-saved files keep
 * the normal, cheaper read. When the stub read is refused (stubs can widen a
 * sheet without a <dimension>), the normal read is used.
 */
export function readWorkbookForValues(data: Uint8Array | ArrayBuffer, options: XLSX.ParsingOptions = {}): { workbook: XLSX.WorkBook; uncalculated: boolean } {
  const workbook = readWorkbook(data, options);
  if (!isUncalculatedWorkbook(workbook)) return { workbook, uncalculated: false };
  try {
    return { workbook: readWorkbook(data, { ...options, sheetStubs: true }), uncalculated: true };
  } catch {
    return { workbook, uncalculated: true };
  }
}
