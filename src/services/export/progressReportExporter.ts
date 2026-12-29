/**
 * The report "Stand van het werk" (issue #142) as an Excel file: the same rows
 * and figures as the PDF, with real numbers so the client can calculate on.
 * The texts are in the report language, like the print.
 */
import { getReportContext, type ReportContext } from '@/i18n/reportI18n';
import type { ProgressReport, ProgressReportAmounts, ProgressReportRow } from '@/services/execution/progressReport';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { PROGRESS_REPORT_COLUMNS, progressRowName, progressTermLine, quantityFormatters } from '@/services/print/progressReportHtml';
import { PROGRESS_REPORT_VIEW, progressReportFor } from '@/services/print/progressReportRequest';
import type { CostItem, CostSchedule } from '@/types/costModel';

type Cell = string | number | null;

export interface ProgressReportSheet {
  rows: Cell[][];
  /** Row index of the column headers; the figures start on the row below it. */
  headerRow: number;
  /** Index of the last row with figures (the last total row). */
  lastFigureRow: number;
}

/** Whole cents, as on paper: no "1234.5600000001" in the formula bar. */
function cents(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function figures(row: ProgressReportAmounts & Partial<Pick<ProgressReportRow, 'quantity' | 'unit'>>): Cell[] {
  return [cents(row.budgetAmount), row.quantity ?? null, row.unit ?? null, cents(row.previousAmount), cents(row.termAmount), cents(row.toDateAmount), row.share];
}

/** The rows of the sheet: heading, column headers, chapters and posts, totals and notes. */
export function progressReportSheet(report: ProgressReport, ctx: ReportContext, projectName: string): ProgressReportSheet {
  const { t } = ctx;
  const rows: Cell[][] = [
    [t('views.standvanhetwerk')],
    [projectName],
    [progressTermLine(report, ctx)],
    [],
  ];
  const headerRow = rows.length;
  const qty = quantityFormatters(ctx.intlLocale, report.decimals);
  rows.push(PROGRESS_REPORT_COLUMNS.map(column => t(column.labelKey)));
  for (const row of report.rows) {
    // Excel has no indent without cell styles; two spaces per level reads the same.
    rows.push([row.code, `${'  '.repeat(row.depth)}${progressRowName(row, t)}`, ...figures(row)]);
    for (const line of row.lines ?? []) rows.push(['', `${'  '.repeat(row.depth + 1)}${qty.line(line)}`, null, line.value, row.unit ?? null, null, null, null, null]);
  }
  const contractLabel = t(report.variations ? 'certificate.contractSumAfter' : 'totals.contractSumExclVat');
  const totalLabel = report.level === 'contract' ? contractLabel : t('progress.totalDirect');
  rows.push(['', totalLabel, ...figures(report.totals)]);
  if (report.orders.length > 0) rows.push(['', t('certificate.variations')]);
  for (const row of report.orders) rows.push([row.code, progressRowName(row, t), ...figures(row)]);
  if (report.contractTotals) rows.push(['', contractLabel, ...figures(report.contractTotals)]);
  const lastFigureRow = rows.length - 1;
  rows.push([]);
  rows.push([t(report.level === 'contract' ? 'progress.basisContract' : 'progress.basisDirect')]);
  if (report.missing > 0) rows.push([t('progress.missing', { number: report.missing })]);
  return { rows, headerRow, lastFigureRow };
}

/** "Woning Dijkstraat - Stand van het werk 3.xlsx", without characters a file name cannot have. */
export function progressReportFileName(report: ProgressReport, ctx: ReportContext, projectName: string): string {
  const name = [projectName.trim(), `${ctx.t('views.standvanhetwerk')} ${report.termNumber}`].filter(Boolean).join(' - ');
  return `${name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()}.xlsx`;
}

/**
 * Saves the report of the term chosen on the report screen as an Excel file.
 * Without a term there is nothing to save: the text to tell the user comes back.
 */
export async function saveProgressReportExcel(schedule: CostSchedule, items: CostItem[]): Promise<{ saved: true } | { saved: false; reason: string }> {
  const ctx = await getReportContext();
  const report = progressReportFor(PROGRESS_REPORT_VIEW, variantCalculatedItems(items, schedule), schedule);
  if (!report) return { saved: false, reason: ctx.t('progress.none') };
  const projectName = schedule.projectName || schedule.name || '';
  const blob = await exportProgressReportXlsx(report, ctx, projectName);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = progressReportFileName(report, ctx, projectName);
  link.click();
  URL.revokeObjectURL(url);
  return { saved: true };
}

/** The workbook as a file to save. */
export async function exportProgressReportXlsx(report: ProgressReport, ctx: ReportContext, projectName: string): Promise<Blob> {
  const bytes = await progressReportWorkbook(report, ctx, projectName);
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/** The bytes of the workbook: one sheet, amounts with two decimals and the share as a percentage. */
export async function progressReportWorkbook(report: ProgressReport, ctx: ReportContext, projectName: string): Promise<ArrayBuffer> {
  const XLSX = await import('xlsx');
  const sheet = progressReportSheet(report, ctx, projectName);
  const ws = XLSX.utils.aoa_to_sheet(sheet.rows);
  ws['!cols'] = [{ wch: 12 }, { wch: 48 }, { wch: 16 }, { wch: 12 }, { wch: 6 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 10 }];
  // Quantities keep their own decimals; amounts get two, the share is a percentage.
  const quantityFormat = `#,##0.${'0'.repeat(Math.min(2, report.decimals))}${'#'.repeat(Math.max(0, report.decimals - 2))}`;
  for (let r = sheet.headerRow + 1; r <= sheet.lastFigureRow; r++) {
    for (let c = 2; c <= 8; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && typeof cell.v === 'number') cell.z = c === 8 ? '0.0%' : c === 3 ? quantityFormat : '#,##0.00';
    }
  }
  const wb = XLSX.utils.book_new();
  // A sheet name holds 31 characters at most and none of \ / ? * [ ] :
  XLSX.utils.book_append_sheet(wb, ws, ctx.t('views.standvanhetwerk').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
}
