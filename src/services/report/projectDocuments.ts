/**
 * Spaanse projectdocumenten (#161): de stukken die in Spanje en Mexico bij een
 * begroting horen: Mediciones, Presupuesto y mediciones, Presupuesto, Resumen,
 * Cuadro de precios nº 1 (prijs in cijfers en in letters) en nº 2 (prijs
 * uitgesplitst), Justificación de precios en Listado de recursos. Die laatste,
 * de grootste posten en de kosten per hoofdstuk zijn er voor elk land (#291).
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
import { floorAreaOf, largestItems, resourceTotals, resourceUses, shareOf, type ResourceGroup } from './costOverviews';
import { chosenSuppliers, orderSuppliers, type OrderLine, type OrderListOptions } from './orderList';
import { parseLocalIsoDate } from '@/utils/localDate';

import { reportSignaturesOf, type ProjectDocumentView } from './projectDocumentViews';

export { isProjectDocumentView, type ProjectDocumentView } from './projectDocumentViews';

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
  /** Plaats, datum en handtekeningen onder de tabel (alleen het Resumen); anders null. */
  signatures: ProjectDocumentSignatures | null;
}

/** Ondertekening onder een document, al in de rapporttaal. */
export interface ProjectDocumentSignatures {
  /** "En Madrid, a 22 de diciembre de 2026"; leeg = geen regel. */
  placeDate: string;
  /** Handtekeningen naast elkaar: wie tekent (rol) en de naam eronder (mag leeg zijn). */
  signers: { role: string; name: string }[];
}

/** Velden van het project die de ondertekening gebruikt; alle optioneel, zodat oudere aanroepen blijven werken. */
type SignatureFields = Partial<Pick<CostSchedule, 'reportSignatures' | 'reportDate' | 'author' | 'client'>>;

/** Stippellijn voor een plaats die nog niet is ingevuld: op papier in te vullen. */
const BLANK_PLACE = '……………………';

/** Plaats, datum en handtekeningen in de rapporttaal; null als er niets te tekenen is. */
export function buildSignatures(schedule: SignatureFields, ctx: ReportContext): ProjectDocumentSignatures | null {
  const choice = reportSignaturesOf(schedule);
  const { t } = ctx;
  const signers: ProjectDocumentSignatures['signers'] = [];
  if (choice.prepared) signers.push({ role: t('projectDocs.signPrepared'), name: choice.preparedBy.trim() || (schedule.author ?? '').trim() });
  if (choice.approved) signers.push({ role: t('projectDocs.signApproved'), name: choice.approvedBy.trim() });
  if (choice.client) signers.push({ role: t('projectDocs.signClient'), name: (schedule.client ?? '').trim() });
  if (!choice.placeDate && !signers.length) return null;
  // Lange datum ("22 de diciembre de 2026"): de rapportdatum, anders vandaag, net als de kop.
  const date = (parseLocalIsoDate(schedule.reportDate) ?? new Date())
    .toLocaleDateString(ctx.intlLocale, { day: 'numeric', month: 'long', year: 'numeric' });
  const placeDate = choice.placeDate ? t('projectDocs.placeDate', { place: choice.place.trim() || BLANK_PLACE, date }) : '';
  return { placeDate, signers };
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
  schedule: Pick<CostSchedule, 'measurementDecimals' | 'currency' | 'projectProperties'> & SignatureFields,
  ctx: ReportContext,
  /** Only for the order list; without it no supplier has a name and there are no prices. */
  orderList?: OrderListOptions,
): ProjectDocument {
  const decimals = measurementDecimalsOf(schedule);
  const doc: DocContext = {
    view, items, ctx, decimals, schedule,
    fmt: formatters(ctx, decimals),
    tree: outline(items),
    currency: schedule.currency || 'EUR',
    floorArea: floorAreaOf(schedule),
    title: ctx.t(`projectDocs.${view}`),
  };
  switch (view) {
    case 'presupuestoMediciones': return measuredDocument(doc, { lines: true, prices: true });
    case 'mediciones': return measuredDocument(doc, { lines: true, prices: false });
    case 'presupuesto': return measuredDocument(doc, { lines: false, prices: true });
    case 'resumen': return summaryDocument(doc);
    case 'justificacionPrecios': return justificationDocument(doc);
    case 'listadoRecursos': return resourceDocument(doc);
    case 'orderList': return orderListDocument(doc, orderList);
    case 'largestItems': return largestItemsDocument(doc);
    case 'chapterCosts': return chapterCostsDocument(doc);
    case 'cuadroPrecios1':
    case 'cuadroPrecios2': return priceListDocument(doc);
  }
}

interface DocContext {
  view: ProjectDocumentView;
  items: readonly CostItem[];
  ctx: ReportContext;
  decimals: number;
  fmt: Format;
  tree: Node[];
  currency: string;
  floorArea: number | null;
  title: string;
  schedule: SignatureFields;
}

/** Width for a header that never breaks inside a word: "Eenheid" is wider than the "Ud." the column was made for. */
const headerWidthMm = (label: string, minimum: number) =>
  Math.max(minimum, Math.ceil(Math.max(...label.split(/\s+/).map((word) => word.length)) * 1.75 + 2.5));

function baseColumns(ctx: ReportContext) {
  const { t } = ctx;
  return {
    code: { key: 'code', label: t('columns.code'), widthMm: 20, align: 'left' } as ProjectDocumentColumn,
    unit: { key: 'unit', label: t('columns.unit'), widthMm: headerWidthMm(t('columns.unit'), 11), align: 'left' } as ProjectDocumentColumn,
    description: { key: 'description', label: t('columns.description'), widthMm: 0, align: 'left' } as ProjectDocumentColumn,
  };
}

const emptyOr = (doc: DocContext, rows: ProjectDocumentRow[], columns: ProjectDocumentColumn[], hasContent: boolean): ProjectDocument => ({
  view: doc.view, title: doc.title, columns,
  rows: hasContent ? rows : [],
  empty: hasContent ? null : doc.ctx.t('headings.noItems'),
  signatures: null,
});

/**
 * Presupuesto y mediciones, en de twee delen daarvan: Mediciones (meetregels
 * en hoeveelheden, zonder prijzen) en Presupuesto (hoeveelheid, prijs en
 * bedrag, zonder meetregels). Eén opbouw met alle kolommen; daarna blijven
 * alleen de kolommen van het gekozen document over.
 */
function measuredDocument(doc: DocContext, show: { lines: boolean; prices: boolean }): ProjectDocument {
  const { ctx, fmt, decimals, tree } = doc;
  const { t } = ctx;
  const { code, unit, description } = baseColumns(ctx);
  const all: ProjectDocumentColumn[] = [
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
  const keep = all.map((_, index) => index)
    .filter((index) => (show.lines || index < 3 || index > 7) && (show.prices || index < 9));
  const rows: ProjectDocumentRow[] = [];
  const push = (kind: ProjectDocumentRowKind, depth: number, cells: string[]) =>
    rows.push({ kind, depth, cells: keep.map((index) => cells[index]) });
  const blank = () => all.map(() => '');
  // Decimaalteken van de rapporttaal, voor de toeslagregels in de omschrijving.
  const decimalMark = new Intl.NumberFormat(ctx.intlLocale).format(1.5).includes(',') ? ',' : '.';
  let posts = 0;

  const visit = (node: Node, depth: number) => {
    const { item } = node;
    if (item.rowType === 'chapter') {
      const row = blank(); row[0] = item.code; row[2] = item.description;
      push('chapter', depth, row);
      node.children.forEach((child) => visit(child, depth + 1));
      if (show.prices) {
        const total = blank(); total[2] = t('projectDocs.chapterTotal', { name: name(item) }); total[10] = fmt.money(item.total);
        push('chapterTotal', depth, total);
      }
      return;
    }
    posts++;
    // De meetregels zoals de afmetingenstaat ze uitrekent (formules, tussentotalen).
    const lines = show.lines ? measurementSheetLines(item, decimals, decimalMark) : [];
    const head = blank(); head[0] = item.code; head[1] = ctx.unit(item.unit); head[2] = item.description;
    const amounts = (row: string[]) => { row[8] = fmt.measure(item.quantity); row[9] = fmt.money(item.unitPrice); row[10] = fmt.money(item.total); };
    if (!lines.length) amounts(head);
    push('item', depth, head);
    for (const text of paragraphs(item.notes)) {
      const row = blank(); row[2] = text;
      push('text', depth, row);
    }
    for (const line of lines) {
      const row = blank();
      if (line.subtotal) {
        row[2] = line.description || t('measurements.subtotal');
        row[7] = fmt.measure(line.value);
        push('subtotal', depth, row);
        continue;
      }
      const formula = line.shape ? t(`measurements.shapes.${line.shape}`)
        : line.expression ? `[= ${line.expression}]` : '';
      const extras = line.extras.map(({ name, value }) => `${name} × ${fmt.measure(value)}`);
      row[2] = [line.description, formula, ...extras].filter(Boolean).join(' · ');
      row[3] = fmt.count(line.count); row[4] = fmt.measure(line.length); row[5] = fmt.measure(line.width); row[6] = fmt.measure(line.height);
      row[7] = fmt.measure(line.value);
      push('line', depth, row);
    }
    if (lines.length) {
      const total = blank();
      amounts(total);
      if (!quantityMatchesLines(item, decimals)) {
        total[2] = t('measurements.quantityDiffers', { quantity: fmt.measure(item.quantity ?? 0), unit: ctx.unit(item.unit) });
        total[7] = fmt.measure(measurementSum(item.measurementLines ?? [], decimals));
      }
      push('itemTotal', depth, total);
    }
    if (show.lines) push('spacer', depth, blank());
  };
  tree.forEach((node) => visit(node, 0));
  if (posts && show.prices) {
    const total = blank(); total[2] = t('projectDocs.total');
    total[10] = fmt.money(tree.reduce((sum, node) => sum + node.item.total, 0));
    push('grandTotal', 0, total);
  }
  return emptyOr(doc, rows, keep.map((index) => all[index]), posts > 0);
}

/** Cuadro de precios nº 1 (prijs in cijfers en letters) en nº 2 (prijs uitgesplitst). */
function priceListDocument(doc: DocContext): ProjectDocument {
  const { ctx, fmt, tree, items, currency, view } = doc;
  const { t } = ctx;
  const { code, unit, description } = baseColumns(ctx);
  const price = { key: 'price', label: t('columns.price'), widthMm: 24, align: 'right' } as const;
  const columns: ProjectDocumentColumn[] = [code, unit, description, price];
  const rows: ProjectDocumentRow[] = [];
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
  return emptyOr(doc, rows, columns, posts > 0);
}

/**
 * Resumen de presupuesto: de hoofdstukken met hun bedrag en aandeel, het
 * totaal van de directe kosten (PEM), de opslagen en de belasting zoals ze
 * onder de begroting staan, en het eindbedrag ook in letters. De regels
 * tellen op papier precies op tot het eindbedrag.
 */
function summaryDocument(doc: DocContext): ProjectDocument {
  const { ctx, fmt, tree, items, currency } = doc;
  const { t } = ctx;
  const { code, description } = baseColumns(ctx);
  const columns: ProjectDocumentColumn[] = [
    code, description,
    { key: 'amount', label: t('columns.amount'), widthMm: 26, align: 'right' },
    { key: 'percent', label: '%', widthMm: 16, align: 'right' },
  ];
  const percent = new Intl.NumberFormat(ctx.intlLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rows: ProjectDocumentRow[] = [];
  // Op papier telt alles op zoals het er staat: elk bedrag op centen, de totalen uit die bedragen.
  const directCosts = toCents(tree.reduce((sum, node) => sum + toCents(node.item.total), 0));
  const share = (amount: number) => (directCosts ? percent.format(amount / directCosts * 100) : '');

  for (const node of tree) {
    rows.push({ kind: 'item', depth: 0, cells: [node.item.code, node.item.description, fmt.money(node.item.total), share(node.item.total)] });
    // Eén niveau dieper: de subhoofdstukken, zoals in een Spaans resumen.
    for (const child of node.children) {
      if (child.item.rowType !== 'chapter') continue;
      rows.push({ kind: 'line', depth: 1, cells: [child.item.code, child.item.description, fmt.money(child.item.total), share(child.item.total)] });
    }
  }
  if (!tree.length) return emptyOr(doc, rows, columns, false);

  const tail = items.filter((item) => item.parentId === null && isStagartRowType(item.rowType) && item.total !== 0);
  const isTax = (item: CostItem) => item.rowType === 'staart_btw' || item.rowType === 'staart_btw_laag';
  const markups = tail.filter((item) => !isTax(item));
  const taxes = tail.filter(isTax);
  const rate = (item: CostItem) => (item.rowType === 'staart_afronding' || item.staartPercentage == null ? '' : percent.format(item.staartPercentage));
  const tailRow = (item: CostItem): ProjectDocumentRow =>
    ({ kind: 'line', depth: 0, cells: ['', item.description, fmt.money(toCents(item.total)), rate(item)] });

  const exclTax = toCents(directCosts + markups.reduce((sum, item) => sum + toCents(item.total), 0));
  const total = toCents(exclTax + taxes.reduce((sum, item) => sum + toCents(item.total), 0));
  const pemKind: ProjectDocumentRowKind = tail.length ? 'chapterTotal' : 'grandTotal';
  rows.push({ kind: pemKind, depth: 0, cells: ['', t('projectDocs.total'), fmt.money(directCosts), ''] });
  rows.push(...markups.map(tailRow));
  if (markups.length && taxes.length) rows.push({ kind: 'chapterTotal', depth: 0, cells: ['', t('totals.contractSumExclVat'), fmt.money(exclTax), ''] });
  rows.push(...taxes.map(tailRow));
  if (tail.length) {
    const label = taxes.length ? t('totals.totalInclVat') : t('totals.contractSumExclVat');
    rows.push({ kind: 'grandTotal', depth: 0, cells: ['', label, fmt.money(total), ''] });
  }
  rows.push({ kind: 'spacer', depth: 0, cells: ['', '', '', ''] });
  rows.push({ kind: 'words', depth: 0, cells: ['', t('projectDocs.amountInWords', { words: amountInWordsEs(toCents(total), currency) }), '', ''] });
  return { ...emptyOr(doc, rows, columns, true), signatures: buildSignatures(doc.schedule, ctx) };
}

/** Directe kinderen van een post die meetellen in zijn prijs (regels en onderdelen). */
function priceComponents(items: readonly CostItem[], post: CostItem): CostItem[] {
  return items.filter((item) => item.parentId === post.id && (item.rowType === 'regel' || isPost(item)));
}

/**
 * Justificación de precios: per partida de regels waaruit de prijs bestaat,
 * per eenheid van de partida (rendimiento × precio = importe). Wat de regels
 * samen niet verklaren (een eigen prijs op de post, afronding) staat apart,
 * zodat de kolom optelt tot de eenheidsprijs.
 */
function justificationDocument(doc: DocContext): ProjectDocument {
  const { ctx, fmt, tree, items } = doc;
  const { t } = ctx;
  const { code, unit, description } = baseColumns(ctx);
  const columns: ProjectDocumentColumn[] = [
    code, unit, description,
    { key: 'quantity', label: t('columns.quantity'), widthMm: 18, align: 'right' },
    { key: 'price', label: t('columns.price'), widthMm: 18, align: 'right' },
    { key: 'amount', label: t('columns.amount'), widthMm: 22, align: 'right' },
  ];
  const yieldFormat = new Intl.NumberFormat(ctx.intlLocale, { minimumFractionDigits: 3, maximumFractionDigits: 4 });
  // Elk middel van een regel apart: materiaal en arbeid, de arbeid in uren als er een norm is.
  const rows: ProjectDocumentRow[] = [];
  let posts = 0;
  const visit = (node: Node, depth: number) => {
    const { item } = node;
    if (item.rowType === 'chapter') {
      rows.push({ kind: 'chapter', depth, cells: [item.code, '', item.description, '', '', ''] });
      node.children.forEach((child) => visit(child, depth + 1));
      return;
    }
    posts++;
    rows.push({ kind: 'item', depth, cells: [item.code, ctx.unit(item.unit), item.description, '', '', ''] });
    const unitPrice = toCents(item.unitPrice);
    const components = item.parentId === null && item.rowType === 'regel' ? [] : priceComponents(items, item);
    const childTotal = components.reduce((sum, row) => sum + row.total, 0);
    // Een bewakingspost telt de bedragen van zijn regels als prijs op: niet delen.
    const perUnit = item.rowType === 'bewakingspost' && childTotal !== 0 ? 1 : item.quantity ?? 0;
    let explained = 0;
    let printed = 0;
    if (perUnit && components.length) {
      for (const component of components) {
        for (const use of resourceUses(component)) {
          const amount = toCents(use.amount / perUnit);
          explained += amount;
          printed++;
          const label = use.labourPart ? `${component.description} · ${t('columns.labour')}` : component.description;
          rows.push({ kind: 'line', depth, cells: [
            component.code, ctx.unit(use.labourPart ? 'uur' : component.unit), label,
            yieldFormat.format(use.quantity / perUnit), fmt.money(use.price), fmt.money(amount),
          ] });
        }
      }
    } else {
      // Geen regels: de prijs van de post zelf, uitgesplitst zoals in nº 2.
      for (const part of priceParts(item, items)) {
        explained += part.amount;
        printed++;
        rows.push({ kind: 'part', depth, cells: ['', '', t(PART_LABELS[part.key]), '', '', fmt.money(part.amount)] });
      }
    }
    const rest = toCents(unitPrice - explained);
    if (rest !== 0 && printed > 0) rows.push({ kind: 'part', depth, cells: ['', '', t('projectDocs.rest'), '', '', fmt.money(rest)] });
    rows.push({ kind: 'itemTotal', depth, cells: ['', '', t('projectDocs.itemTotal'), '', '', fmt.money(unitPrice)] });
    rows.push({ kind: 'spacer', depth, cells: ['', '', '', '', '', ''] });
  };
  tree.forEach((node) => visit(node, 0));
  return emptyOr(doc, rows, columns, posts > 0);
}

const RESOURCE_GROUPS: { key: ResourceGroup; label: string }[] = [
  { key: 'labour', label: 'columns.labour' },
  { key: 'equipment', label: 'columns.equipment' },
  { key: 'material', label: 'columns.material' },
  { key: 'other', label: 'projectDocs.otherResources' },
];

/** Directe kosten: het totaal van de tabel zonder opslagen. */
const directCosts = (tree: Node[]) => tree.reduce((sum, node) => sum + node.item.total, 0);

/**
 * Slot van een overzicht: het totaal van de directe kosten, gelijk aan de
 * tabel. Tellen de afgeronde bedragen erboven niet precies op tot dat totaal,
 * dan staat het verschil op een eigen regel.
 */
function closingRows(doc: DocContext, printed: number[], cells: (label: string, amount: number) => string[]): ProjectDocumentRow[] {
  const { t } = doc.ctx;
  const total = toCents(directCosts(doc.tree));
  const rounding = toCents(total - printed.reduce((sum, amount) => sum + amount, 0));
  const rows: ProjectDocumentRow[] = [{ kind: 'grandTotal', depth: 0, cells: cells(t('projectDocs.total'), total) }];
  if (rounding) rows.unshift({ kind: 'line', depth: 0, cells: cells(t('staart.rounding'), rounding) });
  return rows;
}

/**
 * Middelenlijst (Listado de recursos): alle middelen van de begroting bij
 * elkaar, per soort (arbeid, materieel, materiaal, overig). Wat geen middel is
 * (een prijs op de post zelf, opslagregels) staat in één regel apart, zodat de
 * lijst optelt tot de directe kosten.
 */
function resourceDocument(doc: DocContext): ProjectDocument {
  const { ctx, fmt, items } = doc;
  const { t } = ctx;
  const { code, unit, description } = baseColumns(ctx);
  const columns: ProjectDocumentColumn[] = [
    code, unit, description,
    { key: 'quantity', label: t('columns.quantity'), widthMm: 20, align: 'right' },
    { key: 'price', label: t('columns.price'), widthMm: 18, align: 'right' },
    { key: 'amount', label: t('columns.amount'), widthMm: 22, align: 'right' },
  ];
  const totalCells = (label: string, amount: number) => ['', '', label, '', '', fmt.money(amount)];
  const resources = resourceTotals(items);
  const rows: ProjectDocumentRow[] = [];
  const printed: number[] = [];
  for (const { key, label } of RESOURCE_GROUPS) {
    const entries = resources.filter((entry) => entry.group === key)
      .sort((a, b) => a.code.localeCompare(b.code) || a.description.localeCompare(b.description));
    if (!entries.length) continue;
    const name = t(label);
    rows.push({ kind: 'chapter', depth: 0, cells: ['', '', name, '', '', ''] });
    let sum = 0;
    for (const entry of entries) {
      sum += toCents(entry.amount);
      rows.push({ kind: 'line', depth: 1, cells: [
        entry.code, ctx.unit(entry.unit), entry.description,
        fmt.measure(entry.quantity), fmt.money(entry.price), fmt.money(entry.amount),
      ] });
    }
    printed.push(sum);
    rows.push({ kind: 'chapterTotal', depth: 0, cells: totalCells(t('projectDocs.chapterTotal', { name }), sum) });
  }
  const rest = toCents(directCosts(doc.tree) - resources.reduce((sum, entry) => sum + entry.amount, 0));
  if (rest) {
    if (rows.length) rows.push({ kind: 'chapterTotal', depth: 0, cells: totalCells(t('projectDocs.resourcesTotal'), printed.reduce((a, b) => a + b, 0)) });
    rows.push({ kind: 'line', depth: 0, cells: totalCells(t('projectDocs.withoutResources'), rest) });
    printed.push(rest);
  }
  if (rows.length) rows.push(...closingRows(doc, printed, totalCells));
  return emptyOr(doc, rows, columns, rows.length > 0);
}

/** Percentages met twee decimalen, zoals in het Resumen; leeg als er niets te delen valt. */
function percentFormat(ctx: ReportContext): (value: number | null) => string {
  const format = new Intl.NumberFormat(ctx.intlLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (value) => (value == null ? '' : format.format(value));
}

const NO_SOURCES: OrderListOptions = { sources: { supplierName: (id) => id, article: () => null }, supplier: null, prices: false };

/**
 * Bestellijst (#347): het materiaal per leverancier, daarbinnen per soort. Met
 * prijzen staat bij elke soort het bedrag en het aandeel in het materiaal op
 * de lijst; een artikel zonder prijs blijft staan en telt niet mee.
 */
function orderListDocument(doc: DocContext, { sources, supplier, prices }: OrderListOptions = NO_SOURCES): ProjectDocument {
  const { ctx, fmt, items } = doc;
  const { t } = ctx;
  const { code, unit, description } = baseColumns(ctx);
  const columns: ProjectDocumentColumn[] = [
    { ...code, widthMm: 30 }, description,
    { key: 'quantity', label: t('columns.quantity'), widthMm: 20, align: 'right' },
    unit,
    ...(prices ? [
      { key: 'price', label: t('columns.price'), widthMm: 20, align: 'right' },
      { key: 'amount', label: t('columns.amount'), widthMm: 22, align: 'right' },
      { key: 'percent', label: '%', widthMm: 14, align: 'right' },
    ] satisfies ProjectDocumentColumn[] : []),
  ];
  const inEstimate = orderSuppliers(items, sources, prices, ctx.intlLocale);
  const suppliers = chosenSuppliers(inEstimate, supplier);
  // Nothing comes from a supplier's price list: then it is one list of material, without "Supplier unknown" above it.
  const headings = inEstimate.some((entry) => entry.name);
  // Op papier telt alles op zoals het er staat: elk bedrag op centen, de totalen uit die bedragen.
  const sum = (lines: OrderLine[]) => toCents(lines.reduce((total, line) => total + toCents(line.amount), 0));
  const all = suppliers.flatMap((entry) => entry.lines);
  const total = sum(all);
  const percent = percentFormat(ctx);
  const row = (kind: ProjectDocumentRowKind, depth: number, label: string, amount: number | null = null): ProjectDocumentRow =>
    ({ kind, depth, cells: ['', label, '', '', ...(prices ? ['', fmt.money(amount), amount === null ? '' : percent(shareOf(amount, total))] : [])] });

  const rows: ProjectDocumentRow[] = [];
  for (const { name: known, lines } of suppliers) {
    const name = known || t('projectDocs.supplierUnknown');
    if (headings) rows.push(row('chapter', 0, name));
    let category = '';
    for (const line of lines) {
      if (line.category !== category) {
        category = line.category;
        rows.push(row('item', 1, category, sum(lines.filter((other) => other.category === category))));
      }
      const missing = line.price === null;
      rows.push({ kind: 'line', depth: category ? 2 : 1, cells: [
        line.code, line.description, fmt.measure(line.quantity), ctx.unit(line.unit),
        ...(prices ? [
          missing ? t('projectDocs.priceToRequest') : fmt.money(line.price),
          missing ? '' : fmt.money(line.amount),
          missing ? '' : percent(shareOf(toCents(line.amount), total)),
        ] : []),
      ] });
    }
    if (prices && suppliers.length > 1) rows.push(row('chapterTotal', 0, t('projectDocs.chapterTotal', { name }), sum(lines)));
    else if (!prices) rows.push(row('spacer', 0, ''));
  }
  if (prices && rows.length) {
    rows.push(row('grandTotal', 0, t('projectDocs.chapterTotal', { name: t('columns.material') }), total));
    const unpriced = all.filter((line) => line.price === null).length;
    if (unpriced) rows.push(row('text', 0, t('projectDocs.unpricedCount', { number: unpriced })));
  }
  // No article with a code, as in an estimate without price lists: no empty column.
  if (!all.some((line) => line.code)) {
    columns.shift();
    for (const { cells } of rows) cells.shift();
  }
  return emptyOr(doc, rows, columns, rows.length > 0);
}

/** Grootste posten (#291): alle posten van groot naar klein, met hun aandeel en opgeteld aandeel. */
function largestItemsDocument(doc: DocContext): ProjectDocument {
  const { ctx, fmt, tree } = doc;
  const { t } = ctx;
  const { code, description } = baseColumns(ctx);
  const columns: ProjectDocumentColumn[] = [
    code, description,
    { key: 'amount', label: t('columns.amount'), widthMm: 26, align: 'right' },
    { key: 'percent', label: '%', widthMm: 16, align: 'right' },
    { key: 'cumulative', label: t('projectDocs.cumulative'), widthMm: 26, align: 'right' },
  ];
  const percent = percentFormat(ctx);
  const posts = (nodes: Node[]): CostItem[] => nodes.flatMap((node) => (node.item.rowType === 'chapter' ? posts(node.children) : [node.item]));
  const largest = largestItems(posts(tree));
  const rows: ProjectDocumentRow[] = largest.map(({ item, share, cumulative }) => ({
    kind: 'line', depth: 0, cells: [item.code, item.description, fmt.money(item.total), percent(share), percent(cumulative)],
  }));
  rows.push(...closingRows(doc, largest.map(({ item }) => toCents(item.total)), (label, amount) => ['', label, fmt.money(amount), '', '']));
  return emptyOr(doc, rows, columns, largest.length > 0);
}

/**
 * Kosten per hoofdstuk (#291): bedrag, aandeel en, als het vloeroppervlak bij
 * Projectgegevens is ingevuld, het bedrag per m². De subhoofdstukken staan één
 * niveau diep onder hun hoofdstuk, zoals in het Resumen.
 */
function chapterCostsDocument(doc: DocContext): ProjectDocument {
  const { ctx, fmt, tree, floorArea } = doc;
  const { t } = ctx;
  const { code, description } = baseColumns(ctx);
  const columns: ProjectDocumentColumn[] = [
    code, description,
    { key: 'amount', label: t('columns.amount'), widthMm: 26, align: 'right' },
    { key: 'percent', label: '%', widthMm: 16, align: 'right' },
  ];
  if (floorArea) columns.push({ key: 'perArea', label: t('projectDocs.perArea'), widthMm: 24, align: 'right' });
  const percent = percentFormat(ctx);
  const total = directCosts(tree);
  const cells = (itemCode: string, label: string, amount: number, share: string) =>
    [itemCode, label, fmt.money(amount), share, ...(floorArea ? [fmt.money(amount / floorArea)] : [])];
  const row = (kind: ProjectDocumentRowKind, depth: number, item: Pick<CostItem, 'code' | 'description' | 'total'>): ProjectDocumentRow =>
    ({ kind, depth, cells: cells(item.code, item.description, item.total, percent(shareOf(item.total, total))) });

  const rows: ProjectDocumentRow[] = [];
  const chapters = tree.filter((node) => node.item.rowType === 'chapter');
  const loose = tree.filter((node) => node.item.rowType !== 'chapter');
  for (const chapter of chapters) {
    rows.push(row('item', 0, chapter.item));
    for (const child of chapter.children) if (child.item.rowType === 'chapter') rows.push(row('line', 1, child.item));
  }
  const printed = chapters.map((node) => toCents(node.item.total));
  if (loose.length) {
    const amount = directCosts(loose);
    rows.push(row('item', 0, { code: '', description: t('projectDocs.withoutChapter'), total: amount }));
    printed.push(toCents(amount));
  }
  rows.push(...closingRows(doc, printed, (label, amount) => cells('', label, amount, '')));
  if (floorArea) {
    const text = columns.map(() => '');
    text[1] = t('projectDocs.floorArea', { area: fmt.count(floorArea) });
    rows.push({ kind: 'spacer', depth: 0, cells: columns.map(() => '') }, { kind: 'text', depth: 0, cells: text });
  }
  return emptyOr(doc, rows, columns, tree.length > 0);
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

/** Plaats, datum en handtekeningen onder de tabel in de HTML-print; leeg zonder ondertekening. */
export function projectDocumentSignaturesHtml(doc: ProjectDocument): string {
  const sig = doc.signatures;
  if (!sig) return '';
  const placeDate = sig.placeDate ? `<p class="pd-place-date">${esc(sig.placeDate)}</p>` : '';
  const signers = sig.signers.map((s) =>
    `<div class="pd-sign"><div class="pd-sign-role">${esc(s.role)}</div><div class="pd-sign-name">${esc(s.name)}</div></div>`).join('');
  return `<div class="pd-signatures">${placeDate}${signers ? `<div class="pd-signers">${signers}</div>` : ''}</div>`;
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
tr.pd-words td { font-size: 7.5pt; color: #1C1917; padding-bottom: 5px; }
tr.pd-itemTotal td { font-weight: 600; border-top: 1px solid #E7E5E4; }
tr.pd-chapterTotal td { font-weight: 700; border-top: 1px solid #1C1917; }
tr.pd-grandTotal td { font-weight: 700; font-size: 9.5pt; border-top: 3px double #1C1917; padding-top: 5px; }
tr.pd-spacer td { height: 6px; padding: 0; }
.pd-signatures { margin-top: 10mm; page-break-inside: avoid; break-inside: avoid; font-size: 8.5pt; }
.pd-place-date { margin: 0 0 4mm; }
.pd-signers { display: flex; gap: 10mm; }
.pd-sign { flex: 1; max-width: 70mm; }
.pd-sign-role { color: #57575E; }
.pd-sign-name { margin-top: 20mm; padding-top: 3px; border-top: 1px solid #1C1917; min-height: 1em; }
`;
