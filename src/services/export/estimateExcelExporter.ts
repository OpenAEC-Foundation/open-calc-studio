/**
 * The estimate as a general Excel file (#354): chapters, items, subtotals,
 * markups and tax, in the report language and with working formulas. The
 * Dutch tender schedule (inschrijfstaatExporter) keeps its own fixed layout,
 * because WpCalc and BasCalc read it.
 */
import { getReportContext, type ReportContext } from '@/i18n/reportI18n';
import { contractDocument } from '@/services/execution/contractChanges';
import { looseLinesAsItems } from '@/services/exporters/looseLines';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { markupCaption } from '@/services/print/markupCaption';
import { isAutomaticTaxCaption } from '@/services/project/taxCaption';
import type { CostItem, CostSchedule } from '@/types/costModel';

/** An amount with the formula that gives it; without a formula the amount itself is in the cell. */
export interface AmountCell { value: number; formula?: string }
export type EstimateCell = string | number | AmountCell | null;

export interface EstimateSheet {
  rows: EstimateCell[][];
  /** Index of the row with the column headings. */
  headerRow: number;
}

const QUANTITY = 'C', PRICE = 'E', AMOUNT = 'F';
const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** The first formula that gives exactly the amount of the estimate. The amounts on paper lead: none of them right, then no formula. */
function amount(value: number, candidates: { formula: string; value: number }[]): AmountCell {
  for (const { formula, value: result } of candidates) {
    if (same(result, value)) return { value, formula };
    if (same(cents(result), value)) return { value, formula: `ROUND(${formula},2)` };
  }
  return { value };
}

/** "SUM(F5:F9,F12)" for these rows; Excel takes 255 arguments at most, so many loose rows go in groups. */
function sumOf(rowNumbers: number[]): string {
  const ranges: string[] = [];
  for (let i = 0; i < rowNumbers.length; i++) {
    const start = rowNumbers[i];
    while (rowNumbers[i + 1] === rowNumbers[i] + 1) i++;
    ranges.push(start === rowNumbers[i] ? `${AMOUNT}${start}` : `${AMOUNT}${start}:${AMOUNT}${rowNumbers[i]}`);
  }
  if (ranges.length <= 200) return `SUM(${ranges.join(',')})`;
  const groups: string[] = [];
  for (let i = 0; i < ranges.length; i += 200) groups.push(`SUM(${ranges.slice(i, i + 200).join(',')})`);
  return groups.join('+');
}

const isTail = (item: CostItem) => item.rowType.startsWith('staart_');
const isTax = (item: CostItem) => item.rowType === 'staart_btw' || item.rowType === 'staart_btw_laag';

/** The rows of the sheet. `items` are the calculated rows of the variant that is exported. */
export function estimateSheet(schedule: CostSchedule, items: CostItem[], ctx: ReportContext): EstimateSheet {
  const { t, unit } = ctx;
  const rows: EstimateCell[][] = [
    [t('views.budget')],
    [t('meta.project'), schedule.projectName || schedule.name || ''],
    ...(schedule.projectNumber ? [[t('meta.projectNumber'), schedule.projectNumber]] : []),
    ...(schedule.client ? [[t('meta.client'), schedule.client]] : []),
    [],
  ];
  const headerRow = rows.length;
  const currency = /^[A-Z]{3}$/.test(schedule.currency ?? '') ? schedule.currency : 'EUR';
  rows.push([t('columns.code'), t('columns.description'), t('columns.quantity'), t('columns.unit'),
    `${t('columns.unitPrice')} (${currency})`, `${t('columns.amount')} (${currency})`]);

  const children = new Map<string | null, CostItem[]>();
  for (const item of looseLinesAsItems(items)) children.set(item.parentId, [...(children.get(item.parentId) ?? []), item]);
  for (const list of children.values()) list.sort((a, b) => a.sortOrder - b.sortOrder);
  // The lines of an item are how its price came about; they are not for the reader of this file.
  const below = (id: string | null) => (children.get(id) ?? []).filter((it) => !isTail(it) && it.rowType !== 'regel' && it.rowType !== 'bewakingspost' && it.rowType !== 'witregel');

  /** Items at the low tax rate, which an item takes from what it is in. */
  const low: { row: number; value: number }[] = [];
  /** Writes a row with everything below it; gives the row number and value of its amount. */
  const write = (item: CostItem, above: CostItem['btwTarief'] = 'hoog'): { row: number; value: number } | null => {
    const rate = item.btwTarief ?? above;
    if (item.rowType === 'tekstregel') { rows.push(['', item.description]); return null; }
    const under = below(item.id);
    if (item.rowType !== 'chapter' && !under.some((it) => it.rowType !== 'tekstregel')) {
      const row = rows.length + 1;
      const { quantity, unitPrice, total } = item;
      rows.push([item.code, item.description, quantity, unit(item.unit), unitPrice,
        amount(total, quantity === null ? [] : [{ formula: `${QUANTITY}${row}*${PRICE}${row}`, value: quantity * unitPrice }])]);
      for (const text of under) write(text);
      if (rate === 'laag') low.push({ row, value: total });
      return { row, value: total };
    }
    rows.push([item.code, item.description]);
    const parts = under.map((it) => write(it, rate)).filter((part) => part !== null);
    // An empty chapter has a heading and nothing to add up.
    if (parts.length === 0 && Math.abs(item.total) < 0.005) return null;
    rows.push(['', [t('columns.subtotal'), item.code, item.description].filter(Boolean).join(' '), null, null, null,
      amount(item.total, parts.length ? [{ formula: sumOf(parts.map((part) => part.row)), value: parts.reduce((sum, part) => sum + part.value, 0) }] : [])]);
    return { row: rows.length, value: item.total };
  };
  const tops = below(null).map((item) => write(item)).filter((part) => part !== null);

  const totals = estimateTotals(items);
  const line = (label: string, cell: AmountCell) => { rows.push(['', label, null, null, null, cell]); return rows.length; };
  const at = (row: number) => `${AMOUNT}${row}`;
  rows.push([]);
  const tail = items.filter((item) => isTail(item) && item.parentId === null && Math.abs(item.total) >= 0.005).sort((a, b) => a.sortOrder - b.sortOrder);
  const markups = tail.filter((item) => !isTax(item));
  const direct = amount(totals.direct, tops.length ? [{ formula: sumOf(tops.map((part) => part.row)), value: tops.reduce((sum, part) => sum + part.value, 0) }] : []);
  let exclRow: number, directRow: number;
  if (markups.length === 0) {
    exclRow = directRow = line(t('totals.totalExclVat'), direct);
  } else {
    const first = directRow = line(t('totals.directCosts'), direct);
    let running = totals.direct;
    for (const item of markups) {
      const part = (item.staartPercentage ?? 0) / 100;
      const flat = { formula: `${at(first)}*${part}`, value: totals.direct * part };
      const row = rows.length + 1;
      const cascade = { formula: `SUM(${at(first)}:${at(row - 1)})*${part}`, value: running * part };
      line(markupCaption(item, t, markups), amount(item.total, part === 0 ? [] : item.staartBasis === 'kostprijs' ? [flat, cascade] : [cascade, flat]));
      running += item.total;
    }
    exclRow = line(t('totals.totalExclVat'), amount(totals.excl, [{ formula: `SUM(${at(first)}:${at(rows.length)})`, value: running }]));
  }
  if (totals.hasVat) {
    let running = totals.excl;
    for (const item of tail.filter(isTax)) {
      const part = (item.staartPercentage ?? 0) / 100;
      // With two rates each counts over its own items, with their share of the markups.
      const lowSum = low.reduce((sum, entry) => sum + entry.value, 0), share = totals.direct ? totals.excl / totals.direct : 1;
      const lowBase = low.length ? sumOf(low.map((entry) => entry.row)) + (directRow === exclRow ? '' : `*${at(exclRow)}/${at(directRow)}`) : '0';
      const split = item.rowType === 'staart_btw_laag' ? { formula: `${lowBase}*${part}`, value: lowSum * share * part }
        : { formula: `(${at(exclRow)}-${lowBase})*${part}`, value: (totals.excl - lowSum * share) * part };
      const percentage = new Intl.NumberFormat(ctx.intlLocale, { maximumFractionDigits: 3 }).format(item.staartPercentage ?? 0);
      line(isAutomaticTaxCaption(item.description) ? t('totals.vatPct', { pct: percentage }) : item.description,
        amount(item.total, low.length ? [split] : [{ formula: `${at(exclRow)}*${part}`, value: totals.excl * part }]));
      running += item.total;
    }
    line(t('totals.totalInclVat'), amount(totals.incl, [{ formula: `SUM(${at(exclRow)}:${at(rows.length)})`, value: running }]));
  }
  return { rows, headerRow };
}

/** The bytes of the workbook. */
export async function estimateWorkbook(schedule: CostSchedule, items: CostItem[], ctx: ReportContext): Promise<ArrayBuffer> {
  const XLSX = await import('xlsx');
  const { rows, headerRow } = estimateSheet(schedule, items, ctx);
  const ws = XLSX.utils.aoa_to_sheet(rows.map((row) => row.map((cell) => typeof cell === 'object' && cell ? cell.value : cell)));
  const decimals = Math.max(2, Math.min(6, schedule.measurementDecimals ?? 2));
  rows.forEach((row, r) => row.forEach((cell, c) => {
    const target = ws[XLSX.utils.encode_cell({ r, c })] as import('xlsx').CellObject | undefined;
    if (!target || r <= headerRow) return;
    if (typeof cell === 'object' && cell?.formula) target.f = cell.formula;
    if (target.t === 'n') target.z = c === 2 ? `#,##0.00${'#'.repeat(decimals - 2)}` : '#,##0.00';
  }));
  ws['!cols'] = [{ wch: 14 }, { wch: 56 }, { wch: 12 }, { wch: 8 }, { wch: 18 }, { wch: 18 }];
  const wb = XLSX.utils.book_new();
  // A sheet name holds 31 characters at most and none of \ / ? * [ ] :
  XLSX.utils.book_append_sheet(wb, ws, ctx.t('views.budget').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
}

/** The estimate as an Excel file in the report language, with the name to save it under. */
export async function exportEstimateExcel(schedule: CostSchedule, items: CostItem[]): Promise<{ bytes: ArrayBuffer; fileName: string }> {
  const ctx = await getReportContext();
  // As in the tender schedule: the work of the contract only, of the chosen variant (#46).
  const contract = contractDocument('inschrijfstaat', variantCalculatedItems(items, schedule), schedule).items;
  const name = [schedule.name.trim(), ctx.t('views.budget')].filter(Boolean).join(' - ');
  return { bytes: await estimateWorkbook(schedule, contract, ctx), fileName: `${name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()}.xlsx` };
}

/** Saves that file as a download. */
export async function saveEstimateExcel(schedule: CostSchedule, items: CostItem[]): Promise<void> {
  const { bytes, fileName } = await exportEstimateExcel(schedule, items);
  downloadWorkbook(new Uint8Array(bytes), fileName);
}

/** Gives the person the bytes of an .xlsx file as a download. */
export function downloadWorkbook(bytes: Uint8Array, fileName: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
