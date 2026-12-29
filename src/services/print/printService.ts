import { contractDocument } from '@/services/execution/contractChanges';
import { contractChangeLines, projectDocumentWithChanges } from './contractChangeLines';
import { printFontCss, printHtmlInPage } from './browserPrint';
import type { CostItem, CostSchedule, CompanyInfo } from '@/types/costModel';
import type { ReportView, PageOrientation, PageSize } from '@/state/slices/uiSlice';
import { getStaartBreakdown } from '@/services/calculation/calculator';
import { markupBlocks } from '@/services/calculation/markupBlocks';
import { buildBouw1Html, showsReportRow } from './bouw1PrintService';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { getReportContext, makeReportContext, type ReportContext } from '@/i18n/reportI18n';
import { cssPageSize, paperMm } from './paperSizes';
import { formatReportDate } from '@/utils/localDate';
import { buildMeasurementSheet } from '@/services/measurement/measurementSheet';
import { measurementDecimalsOf } from '@/services/measurement/measurementLines';
import { MEASUREMENT_SHEET_COLUMNS, MEASUREMENT_SHEET_CSS, measurementSheetRowsHtml } from './measurementSheetHtml';
import { PROGRESS_REPORT_COLUMNS, PROGRESS_REPORT_CSS, progressReportRowsHtml } from './progressReportHtml';
import { progressReportFor } from './progressReportRequest';
import { PAYMENT_CERTIFICATE_COLUMNS, PAYMENT_CERTIFICATE_CSS, paymentCertificateRowsHtml, paymentCertificateSigningHtml } from './paymentCertificateHtml';
import { paymentCertificateFor } from './paymentCertificateRequest';
import { reportShowsSettlementMarks } from '@/services/project/settlementMarks';
import { buildProjectDocument, isProjectDocumentView, PROJECT_DOCUMENT_CSS, projectDocumentRowsHtml, projectDocumentSignaturesHtml } from '@/services/report/projectDocuments';

function escapeHtml(text: string): string {
  // A value from an opened file can be a number
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Getalnotatie in de rapporttaal (twee decimalen). */
interface ReportFormatters {
  currency: (value: number) => string;
  number: (value: number | null) => string;
  percentage: (value: number) => string;
}

function makeFormatters(ctx: ReportContext): ReportFormatters {
  const nf = new Intl.NumberFormat(ctx.intlLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return {
    currency: (value) => nf.format(value),
    number: (value) => (value === null || value === 0 ? '' : nf.format(value)),
    percentage: (value) => nf.format(value) + '%',
  };
}

/** Tekst als CSS-string ("…"), voor `content:` in de stylesheet. */
function cssString(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ')}"`;
}

/**
 * Paginanummer-sjabloon ("Pagina {{page}} / {{total}}") als CSS-content:
 * `"Pagina " counter(page) " / " counter(pages)`.
 */
export function cssPageCounter(template: string): string {
  return template
    .split(/(\{\{page\}\}|\{\{total\}\})/)
    .filter((part) => part !== '')
    .map((part) => (part === '{{page}}' ? 'counter(page)' : part === '{{total}}' ? 'counter(pages)' : cssString(part)))
    .join(' ');
}

/** Column definition for report views */
interface ReportCol {
  key: string;
  label: string;
  cssClass: string;
}

function getColumnsForView(view: ReportView, t: ReportContext['t'], showHoeveelheid = true): ReportCol[] {
  const filterQty = (cols: ReportCol[]) =>
    showHoeveelheid ? cols : cols.filter(c => c.key !== 'quantity' && c.key !== 'unit' && c.key !== 'unitPrice' && c.key !== 'normUnitPrice');
  switch (view) {
    case 'werkbeschrijving':
      return filterQty([
        { key: 'code', label: t('columns.code'), cssClass: 'code' },
        { key: 'description', label: t('columns.description'), cssClass: 'desc' },
        { key: 'quantity', label: t('columns.quantity'), cssClass: 'number' },
        { key: 'unit', label: t('columns.unit'), cssClass: 'center' },
        { key: 'verrekenbaar', label: t('columns.verrekenbaarShort'), cssClass: 'center' },
      ]);
    case 'hoofdaanneming':
      return filterQty([
        { key: 'code', label: t('columns.code'), cssClass: 'code' },
        { key: 'description', label: t('columns.description'), cssClass: 'desc' },
        { key: 'quantity', label: t('columns.quantity'), cssClass: 'number' },
        { key: 'unit', label: t('columns.unitShort'), cssClass: 'center' },
        { key: 'verrekenbaar', label: t('columns.verrekenbaarS'), cssClass: 'center' },
        { key: 'unitPrice', label: t('columns.unitPriceShort'), cssClass: 'number' },
        { key: 'total', label: t('columns.amount'), cssClass: 'number' },
      ]);
    case 'onderaanneming':
      return filterQty([
        { key: 'nr', label: t('columns.nr'), cssClass: 'nr' },
        { key: 'code', label: t('columns.code'), cssClass: 'code' },
        { key: 'description', label: t('columns.description'), cssClass: 'desc' },
        { key: 'total', label: t('columns.amount'), cssClass: 'number' },
      ]);
    case 'inschrijfstaat':
      return filterQty([
        { key: 'nr', label: t('columns.nr'), cssClass: 'nr' },
        { key: 'code', label: t('columns.code'), cssClass: 'code' },
        { key: 'description', label: t('columns.description'), cssClass: 'desc' },
        { key: 'quantity', label: t('columns.quantity'), cssClass: 'number' },
        { key: 'unit', label: t('columns.unit'), cssClass: 'center' },
        { key: 'verrekenbaar', label: t('columns.verrekenbaarShort'), cssClass: 'center' },
        { key: 'unitPrice', label: t('columns.unitPrice'), cssClass: 'number' },
        { key: 'total', label: t('columns.amount'), cssClass: 'number' },
      ]);
    case 'nacalculatie':
      return filterQty([
        { key: 'nr', label: t('columns.nr'), cssClass: 'nr' },
        { key: 'code', label: t('columns.code'), cssClass: 'code' },
        { key: 'description', label: t('columns.description'), cssClass: 'desc' },
        { key: 'quantity', label: t('columns.quantity'), cssClass: 'number' },
        { key: 'unit', label: t('columns.unit'), cssClass: 'center' },
        { key: 'normUnitPrice', label: t('columns.pricePerResource'), cssClass: 'number' },
        { key: 'unitPrice', label: t('columns.unitPrice'), cssClass: 'number' },
        { key: 'total', label: t('columns.amount'), cssClass: 'number' },
      ]);
    case 'mediciones':
    case 'presupuestoMediciones':
    case 'presupuesto':
    case 'resumen':
    case 'cuadroPrecios1':
    case 'cuadroPrecios2':
    case 'justificacionPrecios':
    case 'listadoRecursos':
    case 'largestItems':
    case 'chapterCosts':
      // Eigen kolommen per document (buildProjectDocument).
      return [];
    case 'afmetingenstaat':
      return MEASUREMENT_SHEET_COLUMNS.map(c => ({ key: c.key, label: t(c.labelKey), cssClass: c.cssClass }));
    case 'standvanhetwerk':
      return PROGRESS_REPORT_COLUMNS.map(c => ({ key: c.key, label: t(c.labelKey), cssClass: c.cssClass }));
    case 'termijnstaat':
      return PAYMENT_CERTIFICATE_COLUMNS.map(c => ({ key: c.key, label: t(c.labelKey), cssClass: c.cssClass }));
    case 'bouw1':
    case 'ibis':
    case 'directie':
    case 'offerte':
      // These use their own builders; return minimal cols for type safety
      return [
        { key: 'description', label: t('columns.description'), cssClass: 'desc' },
        { key: 'total', label: t('columns.total'), cssClass: 'number' },
      ];
  }
}

function getViewTitle(view: ReportView, t: ReportContext['t']): string {
  switch (view) {
    case 'werkbeschrijving': return t('views.werkbeschrijving');
    case 'hoofdaanneming': return t('views.hoofdaanneming');
    case 'onderaanneming': return t('views.onderaanneming');
    case 'inschrijfstaat': return t('views.inschrijfstaat');
    case 'nacalculatie': return t('views.nacalculatie');
    case 'bouw1': return t('views.bouw1');
    case 'ibis': return t('views.bouw2');
    case 'directie': return t('views.directie');
    case 'offerte': return t('views.offerte');
    case 'afmetingenstaat': return t('views.afmetingenstaat');
    case 'standvanhetwerk': return t('views.standvanhetwerk');
    case 'termijnstaat': return t('views.termijnstaat');
    case 'mediciones':
    case 'presupuestoMediciones':
    case 'presupuesto':
    case 'resumen':
    case 'cuadroPrecios1':
    case 'cuadroPrecios2':
    case 'justificacionPrecios':
    case 'listadoRecursos':
    case 'largestItems':
    case 'chapterCosts':
      return t(`projectDocs.${view}`);
  }
}

/** Determine which items are visible for a given view */
function filterItems(items: CostItem[], view: ReportView): CostItem[] {
  // De afmetingenstaat heeft eigen rijen (measurementSheetRowsHtml).
  if (view === 'afmetingenstaat' || isProjectDocumentView(view)) return [];
  // So does the state of the work (progressReportRowsHtml).
  if (view === 'standvanhetwerk') return [];
  // And the payment certificate (paymentCertificateRowsHtml).
  if (view === 'termijnstaat') return [];
  let filtered = items.filter(item => !item.rowType.startsWith('staart_') && item.rowType !== 'witregel');

  if (view === 'werkbeschrijving') {
    // Hoofdstukken, posten én tekstregels (opmerkingen bij de posten)
    filtered = filtered.filter(item =>
      item.rowType === 'chapter' || item.rowType === 'begrotingspost' || item.rowType === 'tekstregel'
    );
  } else if (view === 'hoofdaanneming' || view === 'inschrijfstaat') {
    // Chapters, begrotingsposten en tekstregel (geen bewakingsposten/regels).
    // De inschrijfstaat gaat naar de opdrachtgever: ook daar geen rekenregels
    // met de opbouw van de kostprijs (zoals filter_items in Rust).
    filtered = filtered.filter(item =>
      item.rowType === 'chapter' || item.rowType === 'begrotingspost' || item.rowType === 'tekstregel'
    );
  } else if (view === 'onderaanneming') {
    // Only chapters and begrotingsposten (subtotals only)
    filtered = filtered.filter(item =>
      item.rowType === 'chapter' || item.rowType === 'begrotingspost'
    );
  }

  return filtered;
}

function getCellValue(item: CostItem, key: string, ctx: ReportContext, fmt: ReportFormatters): string {
  const fmtCurrency = fmt.currency;
  switch (key) {
    case 'nr': return escapeHtml(item.nr ?? '');
    case 'code': return escapeHtml(item.code);
    case 'description': return escapeHtml(item.description);
    case 'quantity': return fmt.number(item.quantity);
    case 'unit': return escapeHtml(ctx.unit(item.unit));
    // V/N/… per regel — ook op posten (S-kolom in de besteksopmaak)
    case 'verrekenbaar': return escapeHtml(item.verrekenbaar ?? '');
    case 'normUnitPrice': return item.normUnitPrice != null ? fmtCurrency(item.normUnitPrice) : '';
    case 'unitPrice': return item.unitPrice ? fmtCurrency(item.unitPrice) : '';
    case 'total': return item.total === 0 ? '' : fmtCurrency(item.total);
    default: return '';
  }
}

/**
 * Rapport-items volgens de rapportinstellingen: met "alleen subtotaal per
 * hoofdstuk" blijven enkel hoofdstukregels en de staart over, plus losse
 * regels zonder hoofdstuk (die tellen in het totaal en blijven dus zichtbaar). Alleen voor de
 * HTML-print; de PDF-request (Rust) krijgt alle regels en filtert zelf de
 * getoonde rijen, zodat de staart over dezelfde grondslagen rekent als de app.
 */
export function itemsForReport(schedule: CostSchedule, items: CostItem[]): CostItem[] {
  if (!schedule.reportChapterTotalsOnly) return items;
  return items.filter(i => i.rowType.startsWith('staart_') || showsReportRow(schedule, i));
}

function buildHtml(
  ctx: ReportContext,
  schedule: CostSchedule,
  itemsIn: CostItem[],
  view: ReportView,
  includeActions: boolean,
  showHoeveelheid = true,
  companyInfo?: CompanyInfo,
  logoDataUrl?: string,
  orientation: PageOrientation = 'landscape',
  paperSize: PageSize = 'A4',
): string {
  const { t } = ctx;
  const fmt = makeFormatters(ctx);
  const fmtCurrency = fmt.currency;
  const fmtPercentage = fmt.percentage;
  // Alleen de gekozen variant, met totalen over die variant (zoals grid en
  // statusbalk); zonder gekozen variant blijven de regels ongewijzigd.
  const contractDoc = contractDocument(view, variantCalculatedItems(itemsIn, schedule), schedule);
  const variantItems = contractDoc.items;
  // Bouw 1 view uses its own dedicated builder (always landscape).
  // IBIS-stijl en directiebegroting renderen als PDF via de Rust/Typst-
  // template; de browser-print (zonder Tauri) valt terug op de Bouw 1
  // HTML-builder als vangnet. Die krijgt alle regels en laat bij "alleen
  // hoofdstuktotalen" zelf rijen weg, zodat de bedragen per kolom kloppen.
  if (view === 'bouw1' || view === 'ibis' || view === 'directie') {
    return buildBouw1Html(schedule, variantItems, includeActions, companyInfo, logoDataUrl, ctx, paperSize, contractDoc.changes);
  }
  // De afmetingenstaat negeert "alleen hoofdstuktotalen": hij gaat over de posten.
  // Net zo de Spaanse projectdocumenten (#161): die tonen altijd de partidas.
  const items = view === 'afmetingenstaat' || view === 'standvanhetwerk' || view === 'termijnstaat' || isProjectDocumentView(view) ? variantItems : itemsForReport(schedule, variantItems);
  const pageSizeCss = cssPageSize(paperSize, orientation);
  const title = getViewTitle(view, t);
  // Calculate content height per page for page-break visualization
  const pageHeightMm = paperMm(paperSize, orientation).height;
  const pageContentHeightMm = pageHeightMm - 35; // 15mm top + 20mm bottom margin
  const projectDocument = isProjectDocumentView(view) ? projectDocumentWithChanges(buildProjectDocument(view, items, schedule, ctx), contractDoc.changes, ctx) : null;
  let columns = projectDocument
    ? projectDocument.columns.map(c => ({ key: c.key, label: c.label, cssClass: c.align === 'right' ? 'number' : c.key === 'description' ? 'desc' : c.key }))
    : getColumnsForView(view, t, showHoeveelheid);
  // Verrekenbaar-kolom is optioneel (rapport-eigenschap); default aan, behalve in Spanje en Mexico (#161).
  if (!reportShowsSettlementMarks(schedule)) {
    columns = columns.filter(c => c.key !== 'verrekenbaar');
  }
  const colCount = columns.length;
  const hasTotalCol = columns.some(c => c.key === 'total');
  const today = formatReportDate(schedule.reportDate, ctx.intlLocale);

  const hasStaart = items.some(item => item.rowType.startsWith('staart_'));
  const breakdown = hasStaart ? getStaartBreakdown(items) : null;
  const grandTotal = breakdown ? breakdown.aanneemsomAfgerond : items
    .filter(item => item.parentId === null)
    .reduce((sum, item) => sum + item.total, 0);

  const normalItems = filterItems(items, view);

  const headers = columns.map(c => `<th class="${c.cssClass}">${escapeHtml(c.label)}</th>`).join('');

  let tableRows = '';
  let rowNum = 0;

  // Werkbeschrijving en hoofdaanneming renderen "clean" (besteksopmaak):
  // geen cellijnen/zebra, inspringende paragrafen, en bij hoofdaanneming een
  // subtotaal per paragraaf (het hoofdstuk dat de posten direct bevat).
  const cleanView = view === 'werkbeschrijving' || view === 'hoofdaanneming';
  const useSubtotalRows = view === 'hoofdaanneming' && hasTotalCol;
  // Rapportoptie: alleen subtotaal-bedragen (hoeveelheden blijven zichtbaar)
  const hideLineAmounts = useSubtotalRows && !!schedule.reportAmountsSubtotalsOnly;
  const chapterTotalsOnly = !!schedule.reportChapterTotalsOnly;

  // Koptekst-instellingen (rapporteigenschappen): lijnkleur en hoogte;
  // het logo schaalt mee met de koptekst-hoogte.
  const headerLineColor = /^#[0-9a-fA-F]{6}$/.test(schedule.reportHeaderLineColor ?? '')
    ? schedule.reportHeaderLineColor!
    : '#D97706';
  const headerHeightMm = Math.min(30, Math.max(6, schedule.reportHeaderHeightMm ?? 10));
  const logoHeightMm = Math.max(6, headerHeightMm - 2);

  // Verrekenbaar erft van het dichtstbijzijnde hoofdstuk erboven: de 'V'
  // staat meestal op hoofdstukniveau, het rapport toont hem per postregel.
  const byId = new Map(items.map(i => [i.id, i]));
  const verrOf = (item: CostItem): string => {
    let v = item.verrekenbaar ?? '';
    let cur = item.parentId;
    const seen = new Set<string>(); // kring in het bestand: niet blijven lopen
    while (!v && cur && !seen.has(cur)) {
      seen.add(cur);
      const p = byId.get(cur);
      if (!p) break;
      v = p.verrekenbaar ?? '';
      cur = p.parentId;
    }
    return v;
  };

  // Het dichtstbijzijnde hoofdstuk erboven; een post in een post hoort bij het
  // hoofdstuk van de buitenste post.
  const chapterIdOf = (item: CostItem): string | null => {
    let cur = item.parentId;
    while (cur) {
      const p = byId.get(cur);
      if (!p) break;
      if (p.rowType === 'chapter') return p.id;
      cur = p.parentId;
    }
    return null;
  };

  // Paragraaf waarvan nog een subtotaal openstaat, met de som van de posten
  // die er sinds het vorige subtotaal direct onder zijn afgedrukt.
  let openChapterId: string | null = null;
  let openSum = 0;
  const flushSubtotal = (): string => {
    const sum = openSum;
    openSum = 0;
    if (!useSubtotalRows || sum === 0) return '';
    return `<tr class="subtotal-row">
      <td colspan="${colCount - 1}" class="total-label">${escapeHtml(t('totals.subtotal'))}</td>
      <td class="amount">${fmtCurrency(sum)}</td>
    </tr><tr class="spacer-row"><td colspan="${colCount}">&nbsp;</td></tr>`;
  };

  for (let idx = 0; idx < normalItems.length; idx++) {
    const item = normalItems[idx];

    // Ander hoofdstuk (of geen): eerst het subtotaal van het vorige.
    const chapterId = item.rowType === 'chapter' ? null : chapterIdOf(item);
    const flushed = chapterId !== openChapterId ? flushSubtotal() : '';
    openChapterId = chapterId;
    tableRows += flushed;

    if (item.rowType === 'chapter') {
      // Witregel tussen groepen (als het subtotaal er niet al één gaf)
      if (!flushed && cleanView && idx > 0 && normalItems[idx - 1].rowType !== 'chapter') {
        tableRows += `<tr class="spacer-row"><td colspan="${colCount}">&nbsp;</td></tr>`;
      }
    } else if (item.rowType === 'begrotingspost' && chapterId && item.parentId === chapterId) {
      openSum += item.total;
    }

    rowNum++;
    const indentPx = item.depth * 16;
    const indentStyle = indentPx > 0 ? ` style="padding-left:${indentPx}px"` : '';
    const zebraClass = rowNum % 2 === 0 ? 'even' : '';

    if (item.rowType === 'chapter') {
      const cells = columns.map(c => {
        if (c.key === 'description') return `<td class="desc"${indentStyle}>${escapeHtml(item.description)}</td>`;
        // Bij hoofdaanneming: geen totaal naast hoofdstuknaam (dat staat in
        // het subtotaal), behalve bij alleen hoofdstuktotalen: dan zijn er
        // geen posten en dus geen subtotalen (knownbug 122).
        if (c.key === 'total') return `<td class="amount">${useSubtotalRows && !chapterTotalsOnly ? '' : (item.total === 0 ? '' : fmtCurrency(item.total))}</td>`;
        if (c.key === 'code') return `<td class="code">${escapeHtml(item.code)}</td>`;
        // Clean views: S/V leeg op hoofdstukregels (de posten dragen de V)
        if (c.key === 'verrekenbaar') return `<td class="center">${cleanView ? '' : escapeHtml(item.verrekenbaar ?? '')}</td>`;
        if (c.key === 'nr') return `<td class="nr">${escapeHtml(item.nr ?? '')}</td>`;
        return '<td></td>';
      }).join('');
      tableRows += `<tr class="chapter-row depth-${item.depth}">${cells}</tr>`;
    } else if (item.rowType === 'tekstregel') {
      const cells = columns.map(c => {
        if (c.key === 'description') return `<td class="desc tekst-desc"${indentStyle}>${escapeHtml(item.description)}</td>`;
        return `<td class="${c.cssClass}">${getCellValue(item, c.key, ctx, fmt)}</td>`;
      }).join('');
      tableRows += `<tr class="tekstregel-row${zebraClass ? ' even' : ''}">${cells}</tr>`;
    } else {
      const cells = columns.map(c => {
        if (c.key === 'description') return `<td class="desc"${indentStyle}>${escapeHtml(item.description)}</td>`;
        if (c.key === 'verrekenbaar') return `<td class="${c.cssClass}">${item.rowType === 'witregel' ? '' : escapeHtml(verrOf(item))}</td>`;
        if ((c.key === 'total' || c.key === 'unitPrice') && hideLineAmounts) return `<td class="${c.cssClass}"></td>`;
        return `<td class="${c.cssClass}">${getCellValue(item, c.key, ctx, fmt)}</td>`;
      }).join('');
      tableRows += `<tr${zebraClass ? ' class="even"' : ''}>${cells}</tr>`;
    }
  }

  // Subtotaal van de laatste paragraaf
  tableRows += flushSubtotal();

  if (projectDocument) tableRows = projectDocumentRowsHtml(projectDocument);
  if (view === 'afmetingenstaat') tableRows = measurementSheetRowsHtml(buildMeasurementSheet(items, measurementDecimalsOf(schedule)), ctx);
  if (view === 'standvanhetwerk') tableRows = progressReportRowsHtml(progressReportFor(view, items, schedule), ctx);
  const certificate = paymentCertificateFor(view, items, schedule);
  if (view === 'termijnstaat') tableRows = paymentCertificateRowsHtml(certificate, ctx);

  // Staartkosten section (only for views with total column)
  if (hasTotalCol && hasStaart && breakdown) {
    const totalLabelColspan = colCount - 1;

    tableRows += `<tr class="subtotal-row">
      <td colspan="${totalLabelColspan}" class="total-label">${escapeHtml(t('totals.directCosts'))}</td>
      <td class="amount">${fmtCurrency(breakdown.kostprijs)}</td>
    </tr>`;

    if (view === 'nacalculatie') {
      const staartItems = items.filter(item => item.rowType.startsWith('staart_'));
      // "Subtotal 1" and "Subtotal 2" are the steps of the old three-step tail (BasCalc:
      // UKK, AK, W&R, in that order). With other markups, or another order (#189), those
      // sums are not the running total at that row, so they are left out.
      const markupTypes: string[] = markupBlocks(staartItems).markups.map(item => item.rowType);
      const classicTail = ['staart_ukk', 'staart_ak', 'staart_wr'].filter(type => markupTypes.includes(type)).join() === markupTypes.join();
      for (const item of staartItems) {
        if (item.rowType === 'staart_afronding') {
          tableRows += `<tr class="staart-row">
            <td colspan="${colCount - 1}" class="desc">${escapeHtml(item.description)}</td>
            <td class="amount">${fmtCurrency(item.total)}</td>
          </tr>`;
        } else {
          const pctStr = fmtPercentage(item.staartPercentage ?? 0);
          tableRows += `<tr class="staart-row">
            <td colspan="${colCount - 1}" class="desc">${escapeHtml(item.description)} (${pctStr})</td>
            <td class="amount">${fmtCurrency(item.total)}</td>
          </tr>`;
        }

        if (!classicTail) continue;
        if (item.rowType === 'staart_ukk') {
          tableRows += `<tr class="subtotal-row">
            <td colspan="${totalLabelColspan}" class="total-label">${escapeHtml(t('totals.subtotal1'))}</td>
            <td class="amount">${fmtCurrency(breakdown.subtotaal1)}</td>
          </tr>`;
        } else if (item.rowType === 'staart_ak') {
          tableRows += `<tr class="subtotal-row">
            <td colspan="${totalLabelColspan}" class="total-label">${escapeHtml(t('totals.subtotal2'))}</td>
            <td class="amount">${fmtCurrency(breakdown.subtotaal2)}</td>
          </tr>`;
        }
      }
    }

    // Excl-eindbedrag = aanneemsom + afronding (zonder btw — die zit wél in
    // aanneemsomAfgerond en hoort niet onder dit label).
    const finalTotal = breakdown.aanneemsom + breakdown.afronding;
    tableRows += `<tr class="total-row">
      <td colspan="${totalLabelColspan}" class="total-label">${escapeHtml(t('totals.contractSumExclVat'))}</td>
      <td class="amount">${fmtCurrency(finalTotal)}</td>
    </tr>`;
  } else if (hasTotalCol) {
    const totalLabelColspan = colCount - 1;
    tableRows += `<tr class="total-row">
      <td colspan="${totalLabelColspan}" class="total-label">${escapeHtml(t('totals.totalExclVat'))}</td>
      <td class="amount">${fmtCurrency(grandTotal)}</td>
    </tr>`;
  }

  // What was agreed since the contract, order by order, and what the sum is after it.
  if (hasTotalCol) {
    for (const line of contractChangeLines(contractDoc.changes, t)) {
      tableRows += `<tr class="${line.strong ? 'total-row' : 'staart-row'}"><td colspan="${colCount - 1}" class="${line.strong ? 'total-label' : 'desc'}">${escapeHtml(line.label)}</td><td class="amount">${fmtCurrency(line.amount)}</td></tr>`;
    }
  }

  const actionsHtml = includeActions
    ? `<div class="print-actions">
  <button class="print-btn" onclick="window.print()">${escapeHtml(t('actions.print'))}</button>
  <button class="close-btn" onclick="window.close()">${escapeHtml(t('actions.close'))}</button>
</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="${ctx.lang}">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(title)} - ${escapeHtml(schedule.projectName || schedule.name)}</title>
<style>
/* OpenAEC Style Book */
${printFontCss()}
@page {
  size: ${pageSizeCss};
  margin: 15mm 12mm 20mm 12mm;
  @bottom-right { content: ${cssPageCounter(t('footer.page'))}; font-family: 'Inter', sans-serif; font-size: 8pt; color: #A1A1AA; }
}
* { margin: 0; padding: 0; box-sizing: border-box; }
body { font-family: 'Inter', 'Segoe UI', sans-serif; font-size: 9pt; color: #1C1917; line-height: 1.4; padding: 10mm; background: white; }
.header { display: flex; justify-content: space-between; margin-bottom: 14px; padding-bottom: 8px; border-bottom: 2px solid ${headerLineColor}; }
.header-left h1 { font-family: 'Space Grotesk', sans-serif; font-size: 16pt; font-weight: 700; margin-bottom: 2px; color: #1C1917; }
.header-left .subtitle { font-size: 10pt; color: #A1A1AA; font-weight: 500; }
.header-right { text-align: right; font-size: 9pt; }
.header-right .label { color: #A1A1AA; font-weight: 500; text-transform: uppercase; font-size: 7.5pt; letter-spacing: 0.3px; }
.meta { display: grid; grid-template-columns: auto 1fr auto 1fr; gap: 2px 16px; margin-bottom: 12px; font-size: 9pt; }
.meta .label { color: #A1A1AA; font-weight: 500; text-transform: uppercase; font-size: 7.5pt; letter-spacing: 0.3px; }
table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
thead th { background: linear-gradient(180deg, #FEF3C7 0%, #FDE68A 100%); border-top: 2px solid #D97706; border-bottom: 1px solid #D97706; border-left: none; border-right: none; padding: 5px 6px; text-align: left; vertical-align: bottom; font-weight: 600; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.2px; color: #1C1917; }
/* Koppen mogen omslaan, zodat smalle getalkolommen niet door een lange kop
   breder worden dan nodig (#161). */
th.number, td.number, td.amount { text-align: right; font-variant-numeric: tabular-nums; }
th.nr, td.nr { text-align: left; width: 35px; color: #A1A1AA; }
th.code { width: 70px; }
td.code { font-family: 'JetBrains Mono', 'Consolas', monospace; font-size: 8pt; color: #A1A1AA; }
th.center, td.center { text-align: center; }
tbody td { border-top: none; border-bottom: 1px solid #E7E5E4; border-left: none; border-right: none; padding: 3px 6px; }
tr.even td { background: #FAF4EA; }
.chapter-row td { font-family: 'Space Grotesk', sans-serif; font-weight: 700; background: #F5F5F4; border-bottom: 1px solid #D97706; }
.chapter-row.depth-0 td { font-size: 9.5pt; background: #FEF3C7; border-top: 2px solid #D97706; color: #1C1917; }
.chapter-row.depth-1 td { background: #FFFBEB; font-size: 9pt; }
.chapter-row.depth-2 td { background: #F5F5F4; font-size: 8.5pt; font-weight: 600; }
.tekstregel-row td { font-weight: 700; font-style: italic; }
.subtotal-row td { font-weight: 600; font-size: 9pt; border-top: 1.5px solid #D97706; background: #FEF3C7; padding: 5px 6px; }
.spacer-row td { border: none; background: white; height: 10px; padding: 0; }
.subtotal-row .total-label { text-align: right; padding-right: 12px; }
.staart-row td { background: #FFFBEB; border-bottom: 1px solid #E7E5E4; border-top: none; border-left: none; border-right: none; font-style: italic; }
.total-row td { font-family: 'Space Grotesk', sans-serif; font-weight: 700; font-size: 10pt; border-top: 3px double #D97706; background: #FEF3C7; padding: 6px; color: #1C1917; }
.total-row .total-label { text-align: right; padding-right: 12px; }
.footer { margin-top: 20px; padding-top: 6px; border-top: 1px solid #E7E5E4; font-size: 8pt; color: #A1A1AA; display: flex; justify-content: space-between; }
.print-actions { position: fixed; top: 12px; right: 12px; display: flex; gap: 8px; z-index: 1000; }
.print-btn { padding: 8px 24px; background: #F08C0A; color: #1C1917; border: none; border-radius: 8px; cursor: pointer; font-family: 'Inter', sans-serif; font-size: 10pt; font-weight: 600; transition: background 0.15s ease; box-shadow: 0 1px 2px rgba(0,0,0,0.05); }
.print-btn:hover { background: #FF9F1C; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); }
.close-btn { padding: 8px 24px; background: transparent; color: #1C1917; border: 1.5px solid #A8A29E; border-radius: 8px; cursor: pointer; font-family: 'Inter', sans-serif; font-size: 10pt; font-weight: 500; transition: all 0.15s ease; }
.close-btn:hover { background: #F5F5F4; border-color: #1C1917; }
${cleanView ? `
/* Clean besteksopmaak (werkbeschrijving/hoofdaanneming): geen cellijnen of
   vullingen; hiërarchie via typografie en inspringing, zoals een klassiek
   bestek. Dunne lijn onder de koprij en lijnen om hoofdstukregels. */
thead th { background: none; border-top: none; border-bottom: 1px solid #A8A29E; }
tbody td { border-bottom: none; }
tr.even td { background: transparent; }
.chapter-row td,
.chapter-row.depth-0 td,
.chapter-row.depth-1 td,
.chapter-row.depth-2 td { background: transparent; border-top: none; border-bottom: none; font-size: 8.5pt; }
.chapter-row.depth-0 td,
.chapter-row.depth-1 td { border-top: 1.5px solid #A8A29E; border-bottom: 1.5px solid #A8A29E; }
.chapter-row.depth-2 td, .chapter-row.depth-3 td { font-style: italic; }
.tekstregel-row td { font-weight: 700; font-style: italic; color: #57575E; }
/* Som-lijn boven het subtotaal: zwart, dikker, 5 mm rechts doorgetrokken met '+' */
.subtotal-row td { position: relative; background: transparent; border-top: 1.4px solid #1a1a1a; font-weight: 700; }
.subtotal-row td:last-child::before { content: ''; position: absolute; top: -1.4px; right: -5mm; width: 5mm; border-top: 1.4px solid #1a1a1a; }
.subtotal-row td:last-child::after { content: '+'; position: absolute; top: -13px; right: -5mm; font-size: 10px; font-weight: 700; color: #1a1a1a; }
.subtotal-row .total-label { text-align: left; padding-left: 22px; }
.total-row td { background: transparent; border-top: 1px solid #1C1917; }
` : ''}
${view === 'afmetingenstaat' ? MEASUREMENT_SHEET_CSS : ''}
${view === 'standvanhetwerk' ? PROGRESS_REPORT_CSS : ''}
${view === 'termijnstaat' ? PROGRESS_REPORT_CSS + PAYMENT_CERTIFICATE_CSS : ''}
${projectDocument ? PROJECT_DOCUMENT_CSS : ''}
/* Page break indicator (preview only) */
.page-break-line { display: none; }
${!includeActions ? `
.page-break-line {
  display: block;
  border: none;
  border-top: 2px dashed #ef4444;
  margin: 4px 0;
  position: relative;
}
.page-break-line::after {
  content: ${cssString(t('footer.pageBreak'))};
  position: absolute;
  right: 0;
  top: -10px;
  font-size: 7pt;
  color: #ef4444;
  font-family: 'Inter', sans-serif;
  background: white;
  padding: 0 4px;
}
` : ''}
.report-logo-right {
  /* Koptekst-logo rechtsboven; position:fixed herhaalt op elke geprinte
     pagina. Schaalt mee met de ingestelde koptekst-hoogte. */
  position: fixed;
  top: 0;
  right: 0;
  height: ${logoHeightMm}mm;
  max-width: 70mm;
  object-fit: contain;
}
@media print {
  .print-actions { display: none; }
  .page-break-line { display: none !important; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  .chapter-row.depth-0 { page-break-before: auto; }
}
</style>
</head>
<body>
${actionsHtml}
${companyInfo?.logoRight ? `<img class="report-logo-right" src="${escapeHtml(companyInfo.logoRight)}" alt="">` : ''}
<div class="header"${companyInfo?.logoRight ? ' style="margin-top:12mm"' : ''}>
  <div class="header-left">
    <h1>${escapeHtml(schedule.projectName || schedule.name || t('views.budget'))}</h1>
    <div class="subtitle">${escapeHtml(title)}</div>
  </div>
  <div class="header-right">
    <div><span class="label">${escapeHtml(t('meta.date'))}: </span>${today}</div>
    ${schedule.status ? `<div><span class="label">${escapeHtml(t('meta.status'))}: </span>${escapeHtml(t(`status.${schedule.status}`, { defaultValue: String(schedule.status) }))}</div>` : ''}
  </div>
</div>
<div class="meta">
  ${schedule.projectNumber ? `<span class="label">${escapeHtml(t('meta.projectNumber'))}:</span><span>${escapeHtml(schedule.projectNumber)}</span>` : ''}
  ${schedule.client ? `<span class="label">${escapeHtml(t('meta.client'))}:</span><span>${escapeHtml(schedule.client)}</span>` : ''}
  ${schedule.author ? `<span class="label">${escapeHtml(t('meta.author'))}:</span><span>${escapeHtml(schedule.author)}</span>` : ''}
  ${schedule.description ? `<span class="label">${escapeHtml(t('meta.description'))}:</span><span>${escapeHtml(schedule.description)}</span>` : ''}
</div>
<table>
  <thead><tr>${headers}</tr></thead>
  <tbody>${tableRows}</tbody>
</table>
${projectDocument ? projectDocumentSignaturesHtml(projectDocument) : ''}
${paymentCertificateSigningHtml(certificate, ctx)}
<div class="footer">
  <span>Open Calc Studio - ${escapeHtml(schedule.name || t('views.budget'))}</span>
  <span>${today}</span>
</div>
${!includeActions ? `<script>
(function() {
  // Insert page-break indicators in preview mode
  var pageH = ${pageContentHeightMm}; // mm
  var mmToPx = 96 / 25.4; // CSS px per mm
  var pageHPx = pageH * mmToPx;
  var body = document.body;
  var totalH = body.scrollHeight;
  var markers = [];
  for (var y = pageHPx; y < totalH; y += pageHPx) {
    // Find the element at this y position and insert a marker before it
    var el = document.elementFromPoint(10, y);
    if (!el || el === body) continue;
    // Walk up to find a direct child of tbody or body
    var tr = el.closest('tr');
    if (tr && !markers.includes(tr)) {
      markers.push(tr);
      var hr = document.createElement('tr');
      hr.innerHTML = '<td colspan="20"><hr class="page-break-line"></td>';
      hr.className = 'page-break-marker';
      tr.parentNode.insertBefore(hr, tr);
    }
  }
})();
</script>` : ''}
</body>
</html>`;
}

/** Print in the current page, including sandboxed host frames with allow-modals. */
export async function printBudget(schedule: CostSchedule, items: CostItem[], view: ReportView, showHoeveelheid = true, companyInfo?: CompanyInfo, logoDataUrl?: string, orientation: PageOrientation = 'landscape', paperSize: PageSize = 'A4'): Promise<void> {
  const ctx = await getReportContext(undefined, schedule.country ?? null);
  await printHtmlInPage(buildHtml(ctx, schedule, items, view, false, showHoeveelheid, companyInfo, logoDataUrl, orientation, paperSize));
}

/**
 * The print HTML at once, in the report language as far as it is loaded. For
 * the browser's own print, which does not wait (#207); everything else uses
 * the versions that fetch the language first.
 */
export function printHtmlNow(schedule: CostSchedule, items: CostItem[], view: ReportView, showHoeveelheid = true, companyInfo?: CompanyInfo, orientation: PageOrientation = 'landscape', paperSize: PageSize = 'A4'): string {
  return buildHtml(makeReportContext(undefined, schedule.country ?? null), schedule, items, view, false, showHoeveelheid, companyInfo, undefined, orientation, paperSize);
}

/**
 * Generate print HTML string without opening a window (for file export /
 * testing), in de rapporttaal. `reportLocale` overschrijft de instelling
 * (bv. "nl" of "en"); weglaten = instelling `reportLocale` / interfacetaal.
 */
export async function generatePrintHtml(schedule: CostSchedule, items: CostItem[], view: ReportView, showHoeveelheid = true, companyInfo?: CompanyInfo, logoDataUrl?: string, orientation: PageOrientation = 'landscape', paperSize: PageSize = 'A4', reportLocale?: string): Promise<string> {
  const ctx = await getReportContext(reportLocale, schedule.country ?? null);
  return buildHtml(ctx, schedule, items, view, false, showHoeveelheid, companyInfo, logoDataUrl, orientation, paperSize);
}
