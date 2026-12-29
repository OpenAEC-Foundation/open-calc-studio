/**
 * Table rows of the report "Stand van het werk" (issue #142) for the HTML
 * print in the browser: chapters with their sums, the posts below them and the
 * totals. The figures come ready from `buildProgressReport`.
 */
import type { ReportContext } from '@/i18n/reportI18n';
import type { ProgressReport, ProgressReportAmounts, ProgressReportLine, ProgressReportRow } from '@/services/execution/progressReport';

/** Columns of the report, in order. */
export const PROGRESS_REPORT_COLUMNS = [
  { key: 'code', labelKey: 'columns.code', cssClass: 'code' },
  { key: 'description', labelKey: 'columns.description', cssClass: 'desc' },
  { key: 'budgetAmount', labelKey: 'progress.budgeted', cssClass: 'number' },
  { key: 'quantity', labelKey: 'progress.quantityDone', cssClass: 'number' },
  { key: 'unit', labelKey: 'columns.unitShort', cssClass: 'unit' },
  { key: 'previousAmount', labelKey: 'progress.previous', cssClass: 'number' },
  { key: 'termAmount', labelKey: 'progress.thisTerm', cssClass: 'number' },
  { key: 'toDateAmount', labelKey: 'progress.toDate', cssClass: 'number' },
  { key: 'share', labelKey: 'progress.share', cssClass: 'number' },
] as const;

const COLS = PROGRESS_REPORT_COLUMNS.length;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Amounts with two decimals, a share as a percentage with at most one. */
export function progressFormatters(intlLocale: string) {
  const amount = new Intl.NumberFormat(intlLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(intlLocale, { minimumFractionDigits: 0, maximumFractionDigits: 1 });
  // Half a cent of rounding is nothing, and "-0,00" on paper reads as a mistake.
  const tidy = (value: number) => (Math.abs(value) < 0.005 ? 0 : value);
  return {
    amount: (value: number) => amount.format(tidy(value)),
    share: (value: number | null) => (value === null ? '' : `${percent.format(tidy(value * 100))}%`),
  };
}

/**
 * Quantities: at least two decimals and at most the ones of the project
 * ("65,00", "15,125"); factors of a line as typed ("1 × 5 × 3,2").
 */
export function quantityFormatters(intlLocale: string, decimals: number) {
  const quantity = new Intl.NumberFormat(intlLocale, { minimumFractionDigits: Math.min(2, decimals), maximumFractionDigits: decimals });
  const factor = new Intl.NumberFormat(intlLocale, { minimumFractionDigits: 0, maximumFractionDigits: decimals });
  return {
    quantity: (value: number) => quantity.format(Math.abs(value) < 0.5 * 10 ** -decimals ? 0 : value),
    /** "As 1–4 · 1 × 5 × 3": the name of the line and its factors. */
    line: (line: ProgressReportLine) => {
      const factors = [line.count, line.length, line.width, line.height].filter((value): value is number => value !== null).map(value => factor.format(value)).join(' × ');
      return [line.description.trim(), factors].filter(Boolean).join(' · ');
    },
  };
}

/** A date of the period in the notation of the report language. */
function dateText(iso: string, intlLocale: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(intlLocale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(year, month - 1, day));
}

/** "Termijn 3 · 1 oktober 2026 – 31 oktober 2026 · ruwbouw gereed": which term the report is about. */
export function progressTermLine(report: Pick<ProgressReport, 'termNumber' | 'termName' | 'periodStart' | 'periodEnd'>, ctx: ReportContext): string {
  const { t } = ctx;
  const from = report.periodStart ? dateText(report.periodStart, ctx.intlLocale) : '';
  const to = report.periodEnd ? dateText(report.periodEnd, ctx.intlLocale) : '';
  const period = from && to ? `${from} – ${to}` : to ? t('progress.upTo', { date: to }) : from ? t('progress.from', { date: from }) : '';
  return [t('progress.term', { number: report.termNumber }), period, report.termName.trim()].filter(Boolean).join(' · ');
}

/** What a row is called: with behind it that it is extra work, less work, or dropped. */
export function progressRowName(row: Pick<ProgressReportRow, 'description' | 'change' | 'omitted'>, t: ReportContext['t']): string {
  return [row.description, row.change && t(row.change === 'less' ? 'certificate.omittedWork' : 'certificate.extraWork'), row.omitted && t('progress.omitted')].filter(Boolean).join(' · ');
}

export function progressReportRowsHtml(report: ProgressReport | null, ctx: ReportContext): string {
  const { t } = ctx;
  if (!report) return `<tr><td colspan="${COLS}" class="desc progress-empty">${escapeHtml(t('progress.none'))}</td></tr>`;
  const fmt = progressFormatters(ctx.intlLocale);
  const qty = quantityFormatters(ctx.intlLocale, report.decimals);
  const amounts = (row: ProgressReportAmounts & Partial<Pick<ProgressReportRow, 'quantity' | 'unit'>>) =>
    `<td class="number">${fmt.amount(row.budgetAmount)}</td>`
    + `<td class="number">${row.quantity !== undefined ? qty.quantity(row.quantity) : ''}</td><td class="unit">${escapeHtml(row.unit ?? '')}</td>`
    + `<td class="number">${fmt.amount(row.previousAmount)}</td>`
    + `<td class="number">${fmt.amount(row.termAmount)}</td><td class="number">${fmt.amount(row.toDateAmount)}</td>`
    + `<td class="number">${fmt.share(row.share)}</td>`;

  let html = `<tr class="progress-term"><td colspan="${COLS}" class="desc">${escapeHtml(progressTermLine(report, ctx))}</td></tr>`;
  if (report.rows.length === 0) html += `<tr><td colspan="${COLS}" class="desc progress-empty">${escapeHtml(t('progress.noPosts'))}</td></tr>`;
  for (const row of report.rows) {
    const indent = row.depth > 0 ? ` style="padding-left:${row.depth * 16}px"` : '';
    html += `<tr class="${row.kind === 'chapter' ? `chapter-row depth-${row.depth}` : 'progress-post'}">`
      + `<td class="code">${escapeHtml(row.code)}</td><td class="desc"${indent}>${escapeHtml(progressRowName(row, t))}</td>${amounts(row)}</tr>`;
    // The measurement lines of this term, small under their post: where its quantity of the term comes from.
    for (const line of row.lines ?? []) {
      html += `<tr class="progress-line"><td></td><td class="desc" style="padding-left:${(row.depth + 1) * 16}px">${escapeHtml(qty.line(line))}</td><td></td>`
        + `<td class="number">${qty.quantity(line.value)}</td><td class="unit">${escapeHtml(row.unit ?? '')}</td><td colspan="4"></td></tr>`;
    }
  }
  const contractLabel = t(report.variations ? 'certificate.contractSumAfter' : 'totals.contractSumExclVat');
  const totalLabel = report.level === 'contract' ? contractLabel : t('progress.totalDirect');
  html += `<tr class="progress-total"><td></td><td class="desc">${escapeHtml(totalLabel)}</td>${amounts(report.totals)}</tr>`;
  // Extra work stands apart from the work of the contract, at the amounts that were agreed.
  if (report.orders.length > 0) html += `<tr class="progress-total progress-total--contract"><td></td><td colspan="${COLS - 1}" class="desc">${escapeHtml(t('certificate.variations'))}</td></tr>`;
  for (const row of report.orders) html += `<tr class="progress-post"><td class="code">${escapeHtml(row.code)}</td><td class="desc">${escapeHtml(progressRowName(row, t))}</td>${amounts(row)}</tr>`;
  if (report.contractTotals) {
    html += `<tr class="progress-total progress-total--contract"><td></td><td class="desc">${escapeHtml(contractLabel)}</td>${amounts(report.contractTotals)}</tr>`;
  }
  html += `<tr class="progress-note"><td></td><td colspan="${COLS - 1}" class="desc">${escapeHtml(t(report.level === 'contract' ? 'progress.basisContract' : 'progress.basisDirect'))}</td></tr>`;
  if (report.missing > 0) {
    html += `<tr class="progress-note"><td></td><td colspan="${COLS - 1}" class="desc">${escapeHtml(t('progress.missing', { number: report.missing }))}</td></tr>`;
  }
  return html;
}

/** Extra styling for the report in the HTML print. */
export const PROGRESS_REPORT_CSS = `
.progress-term td { font-weight: 700; border-bottom: 1.4px solid #1a1a1a; }
.progress-total td { font-weight: 700; border-top: 1.4px solid #1a1a1a; border-bottom: none; }
.progress-total--contract td { border-top: none; }
.progress-note td { font-style: italic; color: #52525B; border-bottom: none; }
.progress-empty { color: #A1A1AA; font-style: italic; }
.progress-line td { color: #52525B; font-size: 0.92em; border-bottom: none; }
`;
