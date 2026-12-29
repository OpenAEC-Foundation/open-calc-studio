// Alles wat Excel-bestanden leest met de xlsx-bibliotheek. Die is groot en bij het
// opstarten niet nodig: importeer dit bestand in de app nooit direct, maar haal
// het op met loadWorkbookReader(). Alleen de import-worker neemt het vast mee.
import * as XLSX from 'xlsx';
import type { ExcelPickerSheet, ParsedExcelFile, PickerCellIssue } from '@/services/excel/excelLinkService';
import { autoDetectMapping, cellIssueKind, type TabularCellIssue, type TabularData } from './genericTabularImporter';
import { readWorkbookForValues } from './safeWorkbook';

export { readWorkbookForValues };

/** Max. aantal bewaarde probleemcellen per kolom (#88); de rest telt mee in `cellIssuesOverflow`. */
const MAX_CELL_ISSUES_PER_COLUMN = 200;

export function parseXlsxTabular(buf: ArrayBuffer | Uint8Array, sourceName = 'Excel-import'): TabularData {
  // Een bestand dat nooit in Excel is berekend (openpyxl, XlsxWriter, pandas)
  // wordt met sheetStubs gelezen, zodat ook formulecellen zonder opgeslagen
  // uitkomst zichtbaar zijn (#88). sheet_to_json slaat stubs over, dus `rows`
  // blijft gelijk. Gewone Excel-bestanden houden de snelle leesmethode.
  const { workbook: wb, uncalculated } = readWorkbookForValues(buf instanceof Uint8Array ? buf : new Uint8Array(buf), { type: 'array' });
  // Kies het tabblad met de meeste rijen — dat is doorgaans de databladzijde.
  // Lege rijen vallen weg, maar we onthouden het echte rijnummer van elke rij
  // zodat een cel zonder bruikbare waarde met zijn adres gemeld kan worden (#88).
  // Een verborgen blad (een lijst met keuzes) telt alleen als er niets anders is.
  const sheets: { name: string; rows: unknown[][]; sheetRows: number[]; hidden: boolean }[] = [];
  for (const [index, name] of wb.SheetNames.entries()) {
    const ws = wb.Sheets[name];
    const start = XLSX.utils.decode_range(ws['!ref'] || 'A1').s;
    // defval: een lege cel wordt '' in plaats van een gat in de array, zodat
    // ook een kolom met een lege kopcel te koppelen is (knownbug 81).
    const all = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true, defval: '' });
    const rows: unknown[][] = [];
    const sheetRows: number[] = [];
    all.forEach((r, i) => {
      if (!(r as unknown[]).some((v) => v != null && v !== '')) return;
      rows.push(r as unknown[]);
      sheetRows.push(start.r + i);
    });
    if (rows.length > 0) sheets.push({ name, rows, sheetRows, hidden: !!wb.Workbook?.Sheets?.[index]?.Hidden });
  }
  if (sheets.length === 0) return { headers: [], rows: [], sourceName };
  const best = sheets.reduce((a, b) => (a.hidden !== b.hidden ? (a.hidden ? b : a) : b.rows.length > a.rows.length ? b : a));
  const others = sheets.filter((sheet) => sheet !== best && !sheet.hidden).map((sheet) => tableOf(wb.Sheets[sheet.name], sheet, sourceName, uncalculated))
    .filter((table) => table.rows.length > 0 && table.headers.filter(Boolean).length >= 2);
  return { ...tableOf(wb.Sheets[best.name], best, sourceName, uncalculated), ...(others.length ? { otherSheets: others } : {}) };
}

/** De tabel op één tabblad: kop, rijen en de cellen zonder bruikbare waarde. */
function tableOf(ws: XLSX.WorkSheet, best: { name: string; rows: unknown[][]; sheetRows: number[] }, sourceName: string, uncalculated: boolean): TabularData {
  const toStr = (v: unknown) => (v == null ? '' : String(v).trim());
  // Een titelregel ("Begroting nieuwbouw") boven de kop is geen kopregel: de
  // kop is de eerste rij met minstens twee gevulde cellen (knownbug 81). Een
  // rij erboven met één bekende kolomnaam ("Omschrijving") is wél de kop: dan
  // heeft alleen die kolom een naam en is de volgende rij al gegevens.
  const filled = (r: unknown[]) => r.filter((v) => v != null && v !== '');
  const firstWide = best.rows.findIndex((r) => filled(r).length >= 2);
  const knownLabel = best.rows.slice(0, Math.max(0, firstWide))
    .findIndex((r) => filled(r).some((v) => autoDetectMapping([toStr(v)])[0] !== 'ignore'));
  const headerIndex = knownLabel >= 0 ? knownLabel : Math.max(0, firstWide);
  const headers = best.rows[headerIndex].map(toStr);
  const rows = best.rows.slice(headerIndex + 1).map((r) => r.map(toStr));

  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  const cellIssues: TabularCellIssue[] = [];
  // Per kolom bewaren we een beperkt aantal cellen; de rest tellen we alleen,
  // zodat een blad vol #REF! de import niet opblaast.
  const perColumn = new Map<number, number>();
  const cellIssuesOverflow: Record<number, number[]> = {};
  const formulaCells: Record<number, number[]> = {};
  const add = (issue: TabularCellIssue) => {
    const seen = perColumn.get(issue.col) ?? 0;
    perColumn.set(issue.col, seen + 1);
    if (seen < MAX_CELL_ISSUES_PER_COLUMN) cellIssues.push(issue);
    else (cellIssuesOverflow[issue.col] ??= []).push(issue.row);
  };
  // Excel schrijft een bladnaam met spaties of leestekens tussen quotes.
  const sheetRef = /^[A-Za-z_][A-Za-z0-9_.]*$/.test(best.name) ? best.name : `'${best.name.replace(/'/g, "''")}'`;
  best.sheetRows.slice(headerIndex + 1).forEach((r, row) => {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const ref = XLSX.utils.encode_cell({ r, c });
      const cell = ws[ref] as XLSX.CellObject | undefined;
      if (!cell) continue;
      const address = `${sheetRef}!${ref}`;
      const col = c - range.s.c;
      const issue = cellIssueKind(cell, uncalculated);
      if (issue) add({ row, col, address, ...issue });
      else if (cell.f || cell.F) (formulaCells[col] ??= []).push(row);
    }
  });
  return {
    headers, rows, sourceName,
    source: { sheet: best.name, column: range.s.c, rows: best.sheetRows.slice(headerIndex + 1) },
    ...(cellIssues.length ? { cellIssues } : {}),
    ...(Object.keys(cellIssuesOverflow).length ? { cellIssuesOverflow } : {}),
    ...(Object.keys(formulaCells).length ? { formulaCells } : {}),
  };
}

function workbookToPickerSheets(wb: XLSX.WorkBook, uncalculated: boolean): ParsedExcelFile {
  const sheets: Record<string, ExcelPickerSheet> = {};
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const ref = ws['!ref'] || 'A1';
    const start = XLSX.utils.decode_range(ref).s;
    const data = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, {
      header: 1,
      defval: null,
      // Keep empty rows so data[i] stays sheet row origin.row + i.
      blankrows: true,
    });
    // Same judgement as "Update Excel links", so the picker never offers a
    // value that the refresh would refuse (#REF! as 23, a placeholder 0).
    const issues: Record<string, PickerCellIssue> = {};
    for (const address of Object.keys(ws)) {
      if (address.startsWith('!')) continue;
      const issue = cellIssueKind(ws[address] as XLSX.CellObject, uncalculated);
      if (issue) issues[address] = issue;
    }
    sheets[name] = { data, ref, origin: { row: start.r, col: start.c }, ...(Object.keys(issues).length ? { issues } : {}) };
  }
  return { sheetNames: wb.SheetNames, sheets };
}

/** Every sheet of an Excel file, for the cell picker. */
export function readPickerFile(data: Uint8Array | ArrayBuffer): ParsedExcelFile {
  const { workbook, uncalculated } = readWorkbookForValues(data, { type: 'array' });
  return workbookToPickerSheets(workbook, uncalculated);
}
