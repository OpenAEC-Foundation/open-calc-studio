/**
 * Tabelrijen van de afmetingenstaat (#45) voor de HTML-print in de browser.
 * Dezelfde opbouw als de PDF uit Rust (src-tauri/src/reports/measurements.rs):
 * per post een kopregel, de meetregels en een somregel, onder de hoofdstukken.
 */
import type { ReportContext } from '@/i18n/reportI18n';
import type { MeasurementSheetEntry, MeasurementSheetLine } from '@/services/measurement/measurementSheet';
import { MEASUREMENT_DECIMALS, measurementDisplayDecimals } from '@/services/measurement/measurementLines';

/** Kolommen van de afmetingenstaat, in volgorde (zie ook measurements.rs). */
export const MEASUREMENT_SHEET_COLUMNS = [
  { key: 'code', labelKey: 'columns.code', cssClass: 'code' },
  { key: 'description', labelKey: 'columns.description', cssClass: 'desc' },
  { key: 'count', labelKey: 'measurements.count', cssClass: 'number' },
  { key: 'length', labelKey: 'measurements.length', cssClass: 'number' },
  { key: 'width', labelKey: 'measurements.width', cssClass: 'number' },
  { key: 'height', labelKey: 'measurements.height', cssClass: 'number' },
  { key: 'result', labelKey: 'measurements.result', cssClass: 'number' },
  { key: 'subtotal', labelKey: 'measurements.subtotal', cssClass: 'number' },
  { key: 'unit', labelKey: 'columns.unit', cssClass: 'center' },
] as const;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Getalnotatie zoals in het grid: aantallen 0–3 decimalen, maten en
 * uitkomsten 2–3; met een andere instelling van de afmetingenstaat (#139)
 * schuift dat mee (zie `measurementDisplayDecimals`).
 */
export function measurementFormatters(intlLocale: string, decimals: number = MEASUREMENT_DECIMALS) {
  const { min, max } = measurementDisplayDecimals(decimals);
  const count = new Intl.NumberFormat(intlLocale, { minimumFractionDigits: 0, maximumFractionDigits: max });
  const measure = new Intl.NumberFormat(intlLocale, { minimumFractionDigits: min, maximumFractionDigits: max });
  return {
    count: (v: number | null) => (v == null ? '' : count.format(v)),
    measure: (v: number | null) => (v == null ? '' : measure.format(v)),
  };
}

const COLS = MEASUREMENT_SHEET_COLUMNS.length;

export function measurementSheetRowsHtml(entries: readonly MeasurementSheetEntry[], ctx: ReportContext): string {
  const { t } = ctx;
  // Alle posten van één begroting hebben dezelfde decimalen; de eerste post bepaalt ze.
  const firstPost = entries.find((e) => e.kind === 'post');
  const fmt = measurementFormatters(ctx.intlLocale, firstPost?.kind === 'post' ? firstPost.decimals : MEASUREMENT_DECIMALS);
  if (entries.length === 0) {
    return `<tr><td colspan="${COLS}" class="desc measure-empty">${escapeHtml(t('measurements.none'))}</td></tr>`;
  }

  const lineRow = (line: MeasurementSheetLine, ind: string): string => {
    if (line.subtotal) {
      const label = line.description || t('measurements.subtotal');
      return `<tr class="measure-subtotal"><td></td><td class="desc"${ind}>${escapeHtml(label)}</td>`
        + `<td colspan="5"></td><td class="number">${fmt.measure(line.value)}</td><td></td></tr>`;
    }
    // Een standaardvorm (#132) toont zijn naam, een eigen formule de formule zelf.
    const shapeName = line.shape ? t(`measurements.shapes.${line.shape}`) : '';
    const desc = line.shape
      ? (line.description ? `${escapeHtml(line.description)} <span class="measure-formula">(${escapeHtml(shapeName)})</span>` : escapeHtml(shapeName))
      : escapeHtml(line.description)
        + (line.expression ? ` <span class="measure-formula">[= ${escapeHtml(line.expression)}]</span>` : '');
    // Eigen kolommen (#139) achter de omschrijving: elke post kan andere hebben.
    const extras = (line.extras ?? [])
      .map((e) => ` <span class="measure-extra">· ${escapeHtml(e.name)} × ${fmt.measure(e.value)}</span>`).join('');
    return `<tr class="measure-line${line.value < 0 ? ' measure-negative' : ''}"><td></td>`
      + `<td class="desc"${ind}>${desc}${extras}</td>`
      + `<td class="number">${fmt.count(line.count)}</td>`
      + `<td class="number">${fmt.measure(line.length)}</td>`
      + `<td class="number">${fmt.measure(line.width)}</td>`
      + `<td class="number">${fmt.measure(line.height)}</td>`
      + `<td class="number">${fmt.measure(line.value)}</td><td></td><td></td></tr>`;
  };

  let html = '';
  for (const entry of entries) {
    const indent = entry.depth > 0 ? ` style="padding-left:${entry.depth * 16}px"` : '';
    // Regels, som en melding springen in ten opzichte van hun eigen post.
    const lineIndent = ` style="padding-left:${entry.depth * 16 + 22}px"`;
    if (entry.kind === 'chapter') {
      html += `<tr class="chapter-row depth-${entry.depth}"><td class="code">${escapeHtml(entry.code)}</td>`
        + `<td class="desc"${indent}>${escapeHtml(entry.description)}</td><td colspan="${COLS - 2}"></td></tr>`;
      continue;
    }
    const unit = escapeHtml(ctx.unit(entry.unit));
    html += `<tr class="measure-post"><td class="code">${escapeHtml(entry.code)}</td>`
      + `<td class="desc"${indent}>${escapeHtml(entry.description)}</td><td colspan="6"></td><td class="center">${unit}</td></tr>`;
    html += entry.lines.map((line) => lineRow(line, lineIndent)).join('');
    html += `<tr class="measure-sum"><td></td><td class="desc"${lineIndent}>${escapeHtml(t('measurements.total'))}</td>`
      + `<td colspan="5"></td><td class="number">${fmt.measure(entry.sum)}</td><td class="center">${unit}</td></tr>`;
    if (!entry.quantityMatches) {
      const note = t('measurements.quantityDiffers', { quantity: fmt.measure(entry.quantity ?? 0), unit: ctx.unit(entry.unit) });
      html += `<tr class="measure-note"><td></td><td colspan="${COLS - 1}" class="desc"${lineIndent}>${escapeHtml(note)}</td></tr>`;
    }
    html += `<tr class="spacer-row"><td colspan="${COLS}">&nbsp;</td></tr>`;
  }
  return html;
}

/** Extra opmaak voor de afmetingenstaat in de HTML-print. */
export const MEASUREMENT_SHEET_CSS = `
.measure-post td { font-weight: 700; border-bottom: none; }
.measure-line td, .measure-subtotal td { border-bottom: none; }
.measure-formula { color: #A1A1AA; font-size: 7.5pt; }
.measure-extra { color: #52525B; font-size: 7.5pt; }
.measure-negative td { color: #B91C1C; }
.measure-subtotal td { font-style: italic; }
.measure-sum td { font-weight: 700; border-top: 1.4px solid #1a1a1a; border-bottom: none; }
.measure-note td { font-style: italic; color: #B45309; border-bottom: none; }
.measure-empty { color: #A1A1AA; font-style: italic; }
`;
