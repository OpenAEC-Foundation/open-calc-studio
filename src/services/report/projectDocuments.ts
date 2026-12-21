/**
 * Spaanse projectdocumenten (#161): de stukken die in Spanje en Mexico bij een
 * begroting horen. Eerst drie: Presupuesto y mediciones, Cuadro de precios
 * nº 1 (prijs in cijfers en in letters) en nº 2 (prijs uitgesplitst).
 *
 * Hier wordt de hele inhoud bepaald, tot en met de getalnotatie, en zo naar
 * beide uitvoerwegen gestuurd: de HTML-print in de browser en de PDF in Rust
 * (`ReportRequest.project_document`, zie src-tauri/src/reports/
 * project_document.rs). Rust tekent alleen de tabel; zo rekenen beide precies
 * zoals het grid, net als bij de afmetingenstaat.
 */
import type { CostItem, CostSchedule } from '@/types/costModel';
import { isStagartRowType } from '@/types/costModel';
import type { ReportContext } from '@/i18n/reportI18n';
import { computeKostprijsBreakdown } from '@/services/calculation/calculator';
import { measurementDecimalsOf, measurementDisplayDecimals, measurementSum, quantityMatchesLines } from '@/services/measurement/measurementLines';
import { measurementSheetLines } from '@/services/measurement/measurementSheet';
import { amountInWordsEs, toCents } from './amountInWordsEs';

import type { ProjectDocumentView } from './projectDocumentViews';

export { PROJECT_DOCUMENT_VIEWS, isProjectDocumentView, countryHasProjectDocuments, type ProjectDocumentView } from './projectDocumentViews';

export interface ProjectDocumentColumn {
  key: string;
  label: string;
  /** Breedte in mm; 0 = de rest (de omschrijving). */
  widthMm: number;
  align: 'left' | 'right';
}

/**
 * - chapter: hoofdstuk; item: partida; text: lange omschrijving van de partida;
 * - line / subtotal: meetregel en tussentotaal; part: deel van de prijs (nº 2);
 * - words: de prijs in letters (nº 1); itemTotal: cantidad × precio of totaal partida;
 * - chapterTotal / grandTotal: totalen; spacer: witregel.
 */
export type ProjectDocumentRowKind = 'chapter' | 'item' | 'text' | 'line' | 'subtotal' | 'part' | 'words' | 'itemTotal' | 'chapterTotal' | 'grandTotal' | 'spacer';

export interface ProjectDocumentRow {
  kind: ProjectDocumentRowKind;
  depth: number;
  cells: string[];
}

export interface ProjectDocument {
  view: ProjectDocumentView;
  title: string;
  columns: ProjectDocumentColumn[];
  rows: ProjectDocumentRow[];
  /** Tekst als er niets te tonen is; anders null. */
  empty: string | null;
}

const isPost = (item: CostItem) => item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost';

interface Node { item: CostItem; children: Node[] }

/** Hoofdstukken en partidas in documentvolgorde. Een post in een post is een onderdeel, geen partida. */
function outline(items: readonly CostItem[]): Node[] {
  const children = new Map<string | null, CostItem[]>();
  for (const item of items) {
    if (isStagartRowType(item.rowType)) continue;
    const list = children.get(item.parentId) ?? [];
    list.push(item);
    children.set(item.parentId, list);
  }
  const walk = (parentId: string | null): Node[] => (children.get(parentId) ?? []).flatMap((item): Node[] => {
    if (item.rowType === 'chapter') return [{ item, children: walk(item.id) }];
    if (isPost(item)) return [{ item, children: [] }];
    // Een losse rekenregel heeft in het grid het regelbedrag als unitPrice.
    // Alleen hier, buiten een post, is hij zelf een partida.
    if (item.rowType === 'regel') {
      const unitPrice = item.quantity ? item.total / item.quantity : item.unitPrice;
      return [{ item: { ...item, unitPrice }, children: [] }];
    }
    return [];
  });
  return walk(null);
}

/** Alle onderliggende rijen van een post (regels, onderdelen), voor de prijsopbouw. */
function descendants(items: readonly CostItem[], rootId: string): CostItem[] {
  const children = new Map<string, CostItem[]>();
  for (const item of items) {
    if (!item.parentId) continue;
    const list = children.get(item.parentId) ?? [];
    list.push(item);
    children.set(item.parentId, list);
  }
  const out: CostItem[] = [];
  const stack = [...(children.get(rootId) ?? [])];
  while (stack.length) {
    const item = stack.shift()!;
    out.push(item);
    stack.unshift(...(children.get(item.id) ?? []));
  }
  return out;
}

interface Format {
  money: (value: number | null | undefined) => string;
  measure: (value: number | null | undefined) => string;
  count: (value: number | null | undefined) => string;
}

function formatters(ctx: ReportContext, decimals: number): Format {
  const money = new Intl.NumberFormat(ctx.intlLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const { min, max } = measurementDisplayDecimals(decimals);
  const measure = new Intl.NumberFormat(ctx.intlLocale, { minimumFractionDigits: min, maximumFractionDigits: max });
  const count = new Intl.NumberFormat(ctx.intlLocale, { minimumFractionDigits: 0, maximumFractionDigits: max });
  const or = (nf: Intl.NumberFormat) => (value: number | null | undefined) => (value == null || !Number.isFinite(value) ? '' : nf.format(value));
  return { money: or(money), measure: or(measure), count: or(count) };
}

/** Lange omschrijving (notities, bij BC3 de ~T-tekst) als alinea's: Rust kent geen regeleinden in een cel. */
function paragraphs(text: string | null | undefined): string[] {
  return (text ?? '').split(/\n\s*\n|\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const name = (item: CostItem) => [item.code, item.description].filter(Boolean).join(' ');

/** Rijen en kolommen van één document; `items` zijn al gefilterd op de gekozen variant. */
export function buildProjectDocument(
  view: ProjectDocumentView,
  items: readonly CostItem[],
  schedule: Pick<CostSchedule, 'measurementDecimals' | 'currency'>,
  ctx: ReportContext,
): ProjectDocument {
  const { t } = ctx;
  const decimals = measurementDecimalsOf(schedule);
  const fmt = formatters(ctx, decimals);
  const tree = outline(items);
  const rows: ProjectDocumentRow[] = [];
  const title = t(`projectDocs.${view}`);
  const code = { key: 'code', label: t('columns.code'), widthMm: 20, align: 'left' } as const;
  const unit = { key: 'unit', label: t('columns.unit'), widthMm: 11, align: 'left' } as const;
  const description = { key: 'description', label: t('columns.description'), widthMm: 0, align: 'left' } as const;

  if (view === 'presupuestoMediciones') {
    const columns: ProjectDocumentColumn[] = [
      code, unit, description,
      { key: 'count', label: t('measurements.count'), widthMm: 12, align: 'right' },
      { key: 'length', label: t('measurements.length'), widthMm: 15, align: 'right' },
      { key: 'width', label: t('measurements.width'), widthMm: 15, align: 'right' },
      { key: 'height', label: t('measurements.height'), widthMm: 15, align: 'right' },
      { key: 'partial', label: t('projectDocs.partial'), widthMm: 18, align: 'right' },
      { key: 'quantity', label: t('columns.quantity'), widthMm: 18, align: 'right' },
      { key: 'price', label: t('columns.price'), widthMm: 18, align: 'right' },
      { key: 'amount', label: t('columns.amount'), widthMm: 22, align: 'right' },
    ];
    const blank = () => columns.map(() => '');
    // Decimaalteken van de rapporttaal, voor de toeslagregels in de omschrijving.
    const decimalMark = new Intl.NumberFormat(ctx.intlLocale).format(1.5).includes(',') ? ',' : '.';

    const visit = (node: Node, depth: number) => {
      const { item } = node;
      if (item.rowType === 'chapter') {
        const row = blank(); row[0] = item.code; row[2] = item.description;
        rows.push({ kind: 'chapter', depth, cells: row });
        node.children.forEach((child) => visit(child, depth + 1));
        const total = blank(); total[2] = t('projectDocs.chapterTotal', { name: name(item) }); total[10] = fmt.money(item.total);
        rows.push({ kind: 'chapterTotal', depth, cells: total });
        return;
      }
      // De meetregels zoals de afmetingenstaat ze uitrekent (formules, tussentotalen).
      const lines = measurementSheetLines(item, decimals, decimalMark);
      const head = blank(); head[0] = item.code; head[1] = ctx.unit(item.unit); head[2] = item.description;
      const amounts = (row: string[]) => { row[8] = fmt.measure(item.quantity); row[9] = fmt.money(item.unitPrice); row[10] = fmt.money(item.total); };
      if (!lines.length) amounts(head);
      rows.push({ kind: 'item', depth, cells: head });
      for (const text of paragraphs(item.notes)) {
        const row = blank(); row[2] = text;
        rows.push({ kind: 'text', depth, cells: row });
      }
      for (const line of lines) {
        const row = blank();
        if (line.subtotal) {
          row[2] = line.description || t('measurements.subtotal');
          row[7] = fmt.measure(line.value);
          rows.push({ kind: 'subtotal', depth, cells: row });
          continue;
        }
        const formula = line.shape ? t(`measurements.shapes.${line.shape}`)
          : line.expression ? `[= ${line.expression}]` : '';
        const extras = line.extras.map(({ name, value }) => `${name} × ${fmt.measure(value)}`);
        row[2] = [line.description, formula, ...extras].filter(Boolean).join(' · ');
        row[3] = fmt.count(line.count); row[4] = fmt.measure(line.length); row[5] = fmt.measure(line.width); row[6] = fmt.measure(line.height);
        row[7] = fmt.measure(line.value);
        rows.push({ kind: 'line', depth, cells: row });
      }
      if (lines.length) {
        const total = blank();
        amounts(total);
        if (!quantityMatchesLines(item, decimals)) {
          total[2] = t('measurements.quantityDiffers', { quantity: fmt.measure(item.quantity ?? 0), unit: ctx.unit(item.unit) });
          total[7] = fmt.measure(measurementSum(item.measurementLines ?? [], decimals));
        }
        rows.push({ kind: 'itemTotal', depth, cells: total });
      }
      rows.push({ kind: 'spacer', depth, cells: blank() });
    };
    tree.forEach((node) => visit(node, 0));
    if (rows.length) {
      const total = blank(); total[2] = t('projectDocs.total');
      total[10] = fmt.money(tree.reduce((sum, node) => sum + node.item.total, 0));
      rows.push({ kind: 'grandTotal', depth: 0, cells: total });
    }
    return { view, title, columns, rows, empty: rows.length ? null : t('headings.noItems') };
  }

  const price = { key: 'price', label: t('columns.price'), widthMm: 24, align: 'right' } as const;
  const columns: ProjectDocumentColumn[] = [code, unit, description, price];
  const currency = schedule.currency || 'EUR';
  let posts = 0;
  const visit = (node: Node, depth: number) => {
    const { item } = node;
    if (item.rowType === 'chapter') {
      rows.push({ kind: 'chapter', depth, cells: [item.code, '', item.description, ''] });
      node.children.forEach((child) => visit(child, depth + 1));
      return;
    }
    posts++;
    if (view === 'cuadroPrecios1') {
      // Eén keer op centen afronden: cijfers en letters moeten precies gelijk zijn.
      const price = toCents(item.unitPrice);
      rows.push({ kind: 'item', depth, cells: [item.code, ctx.unit(item.unit), item.description, fmt.money(price)] });
      rows.push({ kind: 'words', depth, cells: ['', '', amountInWordsEs(price, currency), ''] });
      return;
    }
    rows.push({ kind: 'item', depth, cells: [item.code, ctx.unit(item.unit), item.description, ''] });
    for (const part of priceParts(item, items)) {
      rows.push({ kind: 'part', depth, cells: ['', '', t(PART_LABELS[part.key]), fmt.money(part.amount)] });
    }
    rows.push({ kind: 'itemTotal', depth, cells: ['', '', t('projectDocs.itemTotal'), fmt.money(toCents(item.unitPrice))] });
    rows.push({ kind: 'spacer', depth, cells: ['', '', '', ''] });
  };
  tree.forEach((node) => visit(node, 0));
  return { view, title, columns, rows: posts ? rows : [], empty: posts ? null : t('headings.noItems') };
}

export interface PricePart { key: 'labour' | 'equipment' | 'material' | 'rest'; amount: number }

const PART_LABELS: Record<PricePart['key'], string> = {
  labour: 'columns.labour', equipment: 'columns.equipment', material: 'columns.material', rest: 'projectDocs.rest',
};

/**
 * Cuadro de precios nº 2: de eenheidsprijs uitgesplitst in arbeid, materieel,
 * materiaal en de rest. Per eenheid: de kostprijskolommen van de regels onder
 * de post (zoals de kostprijsopbouw) gedeeld door de hoeveelheid. Elk deel op
 * centen afgerond; de rest vult aan tot de prijs, zodat het op papier klopt.
 * Is die rest alleen afronding, dan schuift hij in het grootste deel.
 * Zonder hoeveelheid valt er niets te delen: dan alleen het totaal.
 */
export function priceParts(post: CostItem, items: readonly CostItem[]): PricePart[] {
  // Een bewakingspost telt de bedragen van zijn regels als prijs op: niet delen.
  const rows = descendants(items, post.id);
  const childTotal = rows.reduce((sum, row) =>
    row.parentId === post.id && !isStagartRowType(row.rowType) ? sum + row.total : sum, 0);
  const quantity = post.rowType === 'bewakingspost' && childTotal !== 0 ? 1 : post.quantity ?? 0;
  if (!quantity) return [];
  const breakdown = computeKostprijsBreakdown([post, ...rows]);
  const parts: PricePart[] = [
    { key: 'labour', amount: toCents(breakdown.loon / quantity) },
    { key: 'equipment', amount: toCents(breakdown.materieel / quantity) },
    { key: 'material', amount: toCents(breakdown.materiaal / quantity) },
  ];
  const known = parts.reduce((sum, part) => sum + part.amount, 0);
  const rest = toCents(toCents(post.unitPrice) - known);
  // Hooguit een halve cent per afgerond deel: dat is afronding, geen eigen
  // kostensoort. Die gaat naar het grootste deel in plaats van een regel
  // "Resto de obra -0,01".
  const largest = parts.reduce((a, b) => (Math.abs(b.amount) > Math.abs(a.amount) ? b : a));
  if (rest !== 0 && Math.abs(rest) <= 0.005 * parts.length + 1e-9 && largest.amount !== 0) largest.amount = toCents(largest.amount + rest);
  else if (rest !== 0) parts.push({ key: 'rest', amount: rest });
  return parts.filter((part) => part.amount !== 0);
}

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** De tabelrijen voor de HTML-print; kolommen en kop komen uit printService. */
export function projectDocumentRowsHtml(doc: ProjectDocument): string {
  if (!doc.rows.length) return `<tr><td colspan="${doc.columns.length}">${esc(doc.empty ?? '')}</td></tr>`;
  return doc.rows.map((row) => {
    const cells = row.cells.map((cell, index) => {
      const column = doc.columns[index];
      const cls = column.align === 'right' ? 'number' : column.key === 'description' ? 'desc' : column.key;
      const indent = column.key === 'description' && row.depth ? ` style="padding-left:${6 + row.depth * 10}px"` : '';
      return `<td class="${cls}"${indent}>${esc(cell)}</td>`;
    }).join('');
    return `<tr class="pd-${row.kind}">${cells}</tr>`;
  }).join('\n');
}

export const PROJECT_DOCUMENT_CSS = `
th.number { width: 18mm; }
th.unit, td.unit { width: 11mm; }
tbody td { border-bottom: none; }
tr.even td { background: transparent; }
tr.pd-chapter td { font-weight: 700; border-top: 1px solid #A8A29E; padding-top: 6px; }
tr.pd-item td { font-weight: 600; padding-top: 4px; }
tr.pd-text td, tr.pd-line td { color: #57575E; }
tr.pd-subtotal td { font-style: italic; }
tr.pd-words td { font-size: 7.5pt; color: #36363E; padding-bottom: 5px; }
tr.pd-itemTotal td { font-weight: 600; border-top: 1px solid #E7E5E4; }
tr.pd-chapterTotal td { font-weight: 700; border-top: 1px solid #36363E; }
tr.pd-grandTotal td { font-weight: 700; font-size: 9.5pt; border-top: 3px double #36363E; padding-top: 5px; }
tr.pd-spacer td { height: 6px; padding: 0; }
`;
