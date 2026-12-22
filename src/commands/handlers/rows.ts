/** Commands for the rows of the estimate (row.*) and the selection in the grid. */
import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import { createDefaultItem, findInsertIndex, patchedItems, withParentBranch } from '@/state/slices/costItemsSlice';
import { effectiveTarieven, recalculateItems } from '@/services/calculation/calculator';
import { hasHourlyRate } from '@/services/calculation/regelParts';
import { indentRows } from '@/services/grid/indentRows';
import { selectedGridItems } from '@/services/grid/selectedItems';
import { variantCalculatedItems, withVariantTotals } from '@/services/grid/variantTotals';
import { MEASUREMENT_FIELDS, canHaveMeasurementLines, hasMeasurementLines, isSurchargeLine, measurementDecimalsOf, newMeasurementLine } from '@/services/measurement/measurementLines';
import { capturePriceOrigin } from '@/services/pricing/priceUpdates';
import { isStagartRowType, type CostItem, type MeasurementField, type MeasurementLine } from '@/types/costModel';
import { parseNumericInput } from '@/utils/numericInput';
import { ROW_KIND, measurementsOutput, rowNote, rowOutput, rowPatches, stored, type NewRowKind, type RowValues } from '../rowFields';
import { fail, filled, matches, pageOf, store, type Handlers } from './common';

interface NewRow { kind: NewRowKind; values?: RowValues; children?: NewRow[] }
interface AddedRow { id: string; total?: number; children?: AddedRow[] }
interface GivenLine { id?: string; description?: string; count?: number | string | null; length?: number | string | null; width?: number | string | null; height?: number | string | null }

const kindOf = (item: CostItem) => ROW_KIND[item.rowType] as NewRowKind;

/** The rows themselves, in order; the markups, VAT and rounding are for markup.*. */
const rows = () => store().items.filter(item => !isStagartRowType(item.rowType));

const find = (id: string) => checked(id, store().items.find(entry => entry.id === id));

/** As `find`, for a command with many rows: it goes through the estimate once. */
function finder(): (id: string) => CostItem {
  const byId = new Map(store().items.map(item => [item.id, item]));
  return id => checked(id, byId.get(id));
}

function checked(id: string, found: CostItem | undefined): CostItem {
  const item = found ?? fail(`there is no row ${id}; row.list has the ids.`);
  return isStagartRowType(item.rowType) ? fail(`${id} is a markup, VAT or rounding row; markup.list and the other markup commands are for those.`) : item;
}

/** These rows with the amounts of the variant on the screen, as the grid shows them. */
const counted = (items: CostItem[]) => withVariantTotals(items, store().items, store().schedule);

/** Rows as they are after filling in these fields. */
function changed(given: { id: string; fields: readonly string[] }[]) {
  const there = finder(), items = given.map(({ id }) => there(id)), all = variantCalculatedItems(store().items, store().schedule);
  return counted(items).map((shown, index) => filled({ ...rowOutput(shown), note: rowNote(items[index], all, given[index].fields) }));
}

/** What a kind of row belongs in; null is the top level. */
const GOES_IN: Record<NewRowKind, (NewRowKind | null)[]> = {
  chapter: [null, 'chapter'], item: [null, 'chapter'], controlItem: ['item'], resource: ['item', 'controlItem'],
  text: ['chapter', 'item', 'controlItem'], blankLine: [null, 'chapter', 'item', 'controlItem'],
};
/** On the screen these go right in a chapter too. It counts, so a command allows it, and says that it is unusual. */
const ALSO_IN_CHAPTER: readonly NewRowKind[] = ['controlItem', 'resource'];
/** Refuses a place where a row cannot be; answers with a note when it is an unusual one. */
function checkPlace(kind: NewRowKind, parent: CostItem | null): string | undefined {
  const into = parent && kindOf(parent);
  if (GOES_IN[kind].includes(into)) return undefined;
  if (into === 'chapter' && ALSO_IN_CHAPTER.includes(kind)) return `A row of kind ${kind} is right in a chapter now; usually it goes in an item.`;
  fail(`a row of kind ${kind} goes ${GOES_IN[kind].map(place => place ? `in a row of kind ${place}` : 'at the top level').join(' or ')}, not ${into ? `in one of kind ${into}` : 'at the top level'}.`);
}

/** The rows with these fields filled in. What a command gives wins from what a unit or a kind of resource fills in, hence twice. */
function withValues(items: CostItem[], given: { id: string; values: RowValues }[]): CostItem[] {
  let result = items;
  for (let round = 0; round < 2; round++) {
    const byId = new Map(result.map(item => [item.id, item]));
    const patches = given.flatMap(({ id, values }) => {
      const item = byId.get(id)!;
      // The price of a percentage follows from the rest, which may have changed in the first round.
      return rowPatches(item, round && item.percentageBase ? { ...values, price: undefined } : values);
    });
    if (!patches.length) break;
    // In the short view a norm also makes a row labour. A command gives the same outcome whatever is on the screen.
    result = patchedItems({ ...store(), gridView: 'st', items: result }, patches) ?? result;
  }
  return result;
}

/** Row numbers shift when rows come or go. The selection stays on its own row; a range of numbers would mean other rows. */
function keepSelection() {
  const { activeItemId, activeRow, activeCol, getGridRows, setActiveCell } = store();
  if (!activeItemId) return;
  const shown = getGridRows();
  const index = shown.findIndex(item => item.id === activeItemId);
  if (index < 0) setActiveCell(Math.max(0, Math.min(activeRow, shown.length - 1)), activeCol);
  else useAppStore.setState({ activeRow: index, selectionStart: null, selectionEnd: null, cellSelectionStart: null, cellSelectionEnd: null });
}

/** The description a new row gets on the screen. */
const newDescription: Partial<Record<NewRowKind, () => string>> = {
  chapter: () => i18next.t('newChapter', { defaultValue: 'New chapter' }),
  controlItem: () => i18next.t('newMonitorPost', { defaultValue: 'New monitoring item' }),
  resource: () => i18next.t('newCalculationRule', { defaultValue: 'New calculation line' }),
};

function addRows({ rows: given, parentId, afterId, beforeId }: { rows: NewRow[]; parentId?: string; afterId?: string; beforeId?: string }) {
  const { items, schedule } = store();
  const parent = parentId === undefined ? null : find(parentId);
  if (afterId !== undefined && beforeId !== undefined) fail('give afterId or beforeId, not both.');
  const beside = afterId ?? beforeId;
  if (beside !== undefined && (find(beside).parentId ?? null) !== (parent?.id ?? null)) {
    fail(`row ${beside} is not right below ${parent ? `row ${parent.id}` : 'the top level; give parentId'}.`);
  }
  let note: string | undefined;
  const added: CostItem[] = [];
  const values: { id: string; values: RowValues }[] = [];
  const build = (row: NewRow, into: CostItem | null): AddedRow => {
    note = checkPlace(row.kind, into) ?? note;
    const item = withParentBranch({
      ...createDefaultItem(into?.id ?? null, 0, into ? into.depth + 1 : 0, stored(ROW_KIND, row.kind)),
      description: newDescription[row.kind]?.() ?? '',
    }, into ? [into] : []);
    added.push(item);
    if (row.values) values.push({ id: item.id, values: row.values });
    return { id: item.id, ...(row.children?.length ? { children: row.children.map(child => build(child, item)) } : {}) };
  };
  const result = given.map(row => build(row, parent));

  const at = beforeId !== undefined ? items.findIndex(item => item.id === beforeId) : findInsertIndex(items, parent?.id ?? null, afterId);
  let next = recalculateItems([...items.slice(0, at), ...added, ...items.slice(at)], effectiveTarieven(schedule), schedule.priceRounding, schedule.measurementDecimals);
  next = withValues(next, values);
  const isNew = new Set(added.map(item => item.id));
  // Filling in a new row is no change of it, unless the person wants to see what changed.
  if (!schedule.changeTrackingSince) {
    next = next.map(item => { if (!isNew.has(item.id) || !item.history) return item; const { history: _filledIn, ...rest } = item; return rest; });
  }
  useAppStore.setState({ items: next });
  keepSelection();
  const now = new Map(counted(next.filter(item => isNew.has(item.id))).map(item => [item.id, item]));
  const withTotal = ({ id, children }: AddedRow): AddedRow => ({
    id, ...(['tekstregel', 'witregel'].includes(now.get(id)!.rowType) ? {} : { total: now.get(id)!.total }), ...(children ? { children: children.map(withTotal) } : {}),
  });
  return filled({ rows: result.map(withTotal), note });
}

function setRows(given: { id: string; values: RowValues }[]) {
  const seen = new Set<string>(), there = finder();
  for (const { id } of given) {
    there(id);
    if (seen.has(id)) fail(`row ${id} is there twice.`);
    seen.add(id);
  }
  useAppStore.setState({ items: withValues(store().items, given) });
  return changed(given.map(({ id, values }) => ({ id, fields: Object.keys(values) })));
}

/** What choosing an article in the library does (ResourcePicker), for a resource that is there already. */
function setArticle({ id, articleId }: { id: string; articleId: string }) {
  const item = find(id);
  if (item.rowType !== 'regel') fail(`a row of kind ${kindOf(item)} has no article; a resource does.`);
  if (item.percentageBase) fail(`the price of row ${id} follows from the rows above it.`);
  const [article, another] = store().resourceLibrary.filter(entry => entry.id === articleId);
  if (!article) fail(`there is no article ${articleId} in the libraries of this estimate; library.search has the ids.`);
  if (another) fail(`there are several articles ${articleId} in the libraries of this estimate; choose one of the libraries with library.select.`);
  if (article.unitSupported === false) fail(`article ${articleId} is per ${article.originalUnit ?? 'a unit'}, which a row cannot have. Convert the price, and fill it in with row.set.`);
  const price = article.defaultUnitPrice;
  const priceOrigin = price === null ? undefined : capturePriceOrigin(article, store().schedule.currency);
  // Usage per unit stays; hours per unit do not mean anything for an article.
  const newNorm = item.normQuantity == null || hasHourlyRate(item) || item.resourceType === 'arbeid';
  const patch = (values: Partial<CostItem>) => Object.entries(values).map(([field, value]) => ({ id, field, value: value as string | number | null }));
  store().updateItems([
    ...patch({ code: article.code, description: article.description, normUnitPrice: price, unit: article.unit, resourceType: article.resourceType, resourceLibraryId: articleId }),
    // An article costs exactly its price, so also without what the unit of an hour fills in.
    ...patch({ tariefGroep: null, labourRate: null, laborPrice: null, ...(newNorm ? { normQuantity: 1, normFactor: 1, normDivisor: 1 } : {}) }),
  ]);
  useAppStore.setState(state => ({ items: state.items.map(row => row.id === id ? { ...row, priceOrigin } : row) }));
  return { ...changed([{ id, fields: [] }])[0], ...(price === null ? { note: 'The article has no price; fill it in with row.set.' } : {}) };
}

function moveRows({ ids, targetId, position }: { ids: string[]; targetId: string; position: 'before' | 'after' | 'first' | 'last' }) {
  const moving = new Set(ids);
  const movers = [...moving].map(finder());
  const target = find(targetId);
  const byId = new Map(store().items.map(item => [item.id, item]));
  /** Whether a row above this one moves too. */
  const goesAlong = (item: CostItem) => {
    const seen = new Set<string>();
    for (let id = item.parentId; id && !seen.has(id); id = byId.get(id)?.parentId ?? null) { if (moving.has(id)) return true; seen.add(id); }
    return false;
  };
  /** The variants that a row is in, itself or through a row above it. */
  const variantsOf = (item: CostItem | null) => {
    const variants = new Set<string>(), seen = new Set<string>();
    for (let at = item ?? undefined; at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) { seen.add(at.id); if (at.branchId) variants.add(at.branchId); }
    return variants;
  };
  const { branches = [], branchesEnabled } = store().schedule;
  /** Whether a row is in this variant already, or in one on top of it. Otherwise it would count in fewer variants than now. */
  const staysVisible = (item: CostItem, variantId: string) => {
    const counts = new Set(['main', ...variantsOf(item)]);
    // A set takes in what is added while it is gone through.
    for (const id of counts) { const below = branches.find(branch => branch.id === id)?.parentId; if (below) counts.add(below); }
    return counts.has(variantId);
  };
  if (moving.has(targetId) || goesAlong(target)) fail('the target is one of the rows that move, or below one.');

  const notes = new Set<string>();
  const inside = position === 'first' || position === 'last';
  const parent = inside ? target : target.parentId ? byId.get(target.parentId) ?? null : null;
  for (const item of movers) {
    // A row from an imported file may be in an unusual place; moving it there among its neighbours is fine.
    if (goesAlong(item) || (item.parentId ?? null) === (parent?.id ?? null)) continue;
    const unusual = checkPlace(kindOf(item), parent);
    if (unusual) notes.add(unusual);
    const hiding = branchesEnabled ? [...variantsOf(parent)].find(id => !staysVisible(item, id)) : undefined;
    if (hiding) notes.add(`Row ${item.id} only counts in variant ${hiding} now, as the row it is in.`);
  }
  if (inside && !['chapter', 'item', 'controlItem'].includes(kindOf(target))) fail(`a row of kind ${kindOf(target)} holds no other rows; use before or after.`);

  const there = rows().filter(item => item.parentId === targetId && !moving.has(item.id));
  const last = position === 'last' ? there[there.length - 1] : undefined;
  if (last) store().moveItems(ids, last.id, 'after');
  else store().moveItems(ids, targetId, position === 'before' || position === 'after' ? position : 'inside');
  return filled({ ids, note: [...notes].join(' ') || null });
}

/** Changes the level of rows, and answers with the ones that have another parent now. */
function changeLevel(ids: string[], change: (items: CostItem[]) => void) {
  const items = [...new Set(ids)].map(finder());
  change(items);
  keepSelection();
  const now = finder();
  return { movedIds: items.filter(item => (now(item.id).parentId ?? null) !== (item.parentId ?? null)).map(item => item.id) };
}

function indent(moving: CostItem[]): void {
  const { items, schedule } = store();
  // The price of a percentage follows from the rows above it, and stays when its item has no quantity: then the steps in between count.
  if (items.some(item => item.percentageBase)) { for (const { id } of moving) store().indentItem(id); return; }
  const next = indentRows(items, moving.map(item => item.id), schedule);
  if (next !== items) useAppStore.setState({ items: recalculateItems(next, undefined, schedule.priceRounding, schedule.measurementDecimals) });
}

/** Per parent in one go, in the order they are in: one by one they would end up in the opposite order. What is below a row goes along. */
function outdent(items: CostItem[]): void {
  const moving = new Set(items.filter(item => item.parentId).map(item => item.id));
  const byParent = new Map<string, string[]>();
  for (const { id, parentId } of items) {
    if (parentId && !moving.has(parentId)) byParent.set(parentId, [...(byParent.get(parentId) ?? []), id]);
  }
  for (const [parentId, group] of byParent) store().moveItems(group, parentId, 'after');
}

function paste({ atId }: { atId?: string }) {
  const { items: before, clipboardItems, clipboardMode, activeItemId } = store();
  if (!clipboardItems.length) fail('there is nothing to paste; edit.copy and edit.cut take rows.');
  if (atId !== undefined) useAppStore.setState({ activeItemId: find(atId).id });
  // Cut rows keep their id; copies get a new one.
  const moved = new Set(clipboardMode === 'cut' ? clipboardItems.map(item => item.id) : []), there = new Set(before.map(item => item.id));
  store().pasteItems();
  if (atId !== undefined) useAppStore.setState({ activeItemId });
  if (store().items === before) fail('these rows cannot be there, nor near it.');
  keepSelection();
  return { ids: store().items.filter(item => moved.has(item.id) || !there.has(item.id)).map(item => item.id) };
}

/** A line with a number or a calculation in a cell. */
function withCell(line: MeasurementLine, cell: MeasurementField, value: number | string | null, at: string): MeasurementLine {
  if (line.subtotal || isSurchargeLine(line)) fail(`${at}: line ${line.id} is a ${line.subtotal ? 'subtotal' : 'surcharge'}; its numbers follow from the lines above it.`);
  const text = typeof value === 'string' ? value.trim() : '';
  if (text && (!/^=?[\d\s.+\-*/()]+$/.test(text) || /[\d.]\s+[\d.]/.test(text))) fail(`${at}.${cell}: ${text} is no number or calculation such as "=10*3.5". Use a decimal point and no spaces in a number; a reference to another line or row does not work here.`);
  const number = typeof value === 'string' ? parseNumericInput(text, '.') : value;
  if (text && number === null) fail(`${at}.${cell}: ${text} cannot be calculated.`);
  const { formulas, ...rest } = line;
  const others = Object.fromEntries(Object.entries(formulas ?? {}).filter(([name]) => name !== cell));
  // "2.5" is just a number; a calculation stays visible as it was typed.
  if (text && !/^-?[\d.]+$/.test(text)) others[cell] = text.startsWith('=') ? text : `=${text}`;
  return { ...rest, [cell]: number, ...(Object.keys(others).length ? { formulas: others } : {}) };
}

function setMeasurements({ id, lines }: { id: string; lines: GivenLine[] }) {
  const item = find(id);
  if (!canHaveMeasurementLines(item)) fail(`a row of kind ${kindOf(item)} has no measurement lines; an item or controlItem does.`);
  const seen = new Set<string>();
  const next = lines.map((given, index) => {
    const at = `lines[${index}]`;
    let line = given.id === undefined ? newMeasurementLine()
      : item.measurementLines?.find(entry => entry.id === given.id) ?? fail(`${at}: row ${id} has no measurement line ${given.id}; row.get has the ids. Leave id out for a new line.`);
    if (seen.has(line.id)) fail(`${at}: line ${line.id} is there twice.`);
    seen.add(line.id);
    if (given.description !== undefined) line = { ...line, description: given.description };
    // The number that is there already leaves a formula or a surcharge as it is.
    for (const cell of MEASUREMENT_FIELDS) if (given[cell] !== undefined && given[cell] !== line[cell]) line = withCell(line, cell, given[cell]!, at);
    return line;
  });
  store().setMeasurementLines(id, next.length ? next : null);
  return filled({ ...withMeasurements(find(id)), note: rowNote(find(id), store().items, ['quantity']) });
}

const withMeasurements = (item: CostItem) => ({
  ...rowOutput(counted([item])[0], true),
  ...(hasMeasurementLines(item) ? { measurementLines: measurementsOutput(item, store().items, measurementDecimalsOf(store().schedule)) } : {}),
});

const LEVEL = { chapter: 'hoofdstuk', paragraph: 'paragraaf', item: 'begrotingspost', controlItem: 'bewakingspost', all: 'alles' } as const;

export const rowHandlers: Handlers = {
  'row.list': ({ parentId, kind, search, limit, offset }: { parentId?: string; kind?: NewRowKind; search?: string; limit?: number; offset?: number }) => {
    const parent = parentId === undefined ? undefined : parentId === 'root' ? null : find(parentId).id;
    const found = rows().filter(item => (parent === undefined || (item.parentId ?? null) === parent) && (!kind || kindOf(item) === kind) && matches(search, item.description, item.code));
    const { total, offset: from, entries } = pageOf(found, { limit, offset });
    return { total, offset: from, rows: counted(entries).map(item => rowOutput(item)) };
  },
  'row.get': ({ id }: { id: string }) => withMeasurements(find(id)),
  'row.add': addRows,
  'row.set': ({ id, values }: { id: string; values: RowValues }) => setRows([{ id, values }])[0],
  'row.setMany': ({ rows: given }: { rows: { id: string; values: RowValues }[] }) => ({ rows: setRows(given) }),
  'row.remove': ({ ids }: { ids: string[] }) => {
    ids.forEach(finder());
    const before = store().items;
    store().deleteItems(ids);
    keepSelection();
    const left = new Set(store().items.map(item => item.id));
    return { removedIds: before.filter(item => !left.has(item.id)).map(item => item.id) };
  },
  'row.move': moveRows,
  'row.indent': ({ ids }: { ids: string[] }) => changeLevel(ids, indent),
  'row.outdent': ({ ids }: { ids: string[] }) => changeLevel(ids, outdent),
  'edit.copy': ({ ids }: { ids: string[] }) => { store().copyItems(ids.map(finder())); },
  'edit.cut': ({ ids }: { ids: string[] }) => { store().cutItems(ids.map(finder())); },
  'edit.paste': paste,
  'row.setMeasurementLines': setMeasurements,
  'row.setArticle': setArticle,

  'row.show': ({ id }: { id: string }) => {
    find(id);
    if (!store().revealItem(id)) fail(`row ${id} is not in the grid now; it is in a variant that is not on the screen (variant.activate).`);
    return { id };
  },
  'row.setCollapsed': ({ id, on }: { id: string; on: boolean }) => {
    const item = find(id);
    if (!['chapter', 'item', 'controlItem'].includes(kindOf(item))) fail(`a row of kind ${kindOf(item)} holds no other rows.`);
    if (item.isCollapsed !== on) store().toggleCollapse(id);
  },
  'row.setMeasurementLinesCollapsed': ({ id, on }: { id?: string; on: boolean }) => {
    if (id === undefined) return store().setAllMeasurementLinesCollapsed(on);
    const item = find(id);
    if (!hasMeasurementLines(item)) fail(`row ${id} has no measurement lines.`);
    if (!!item.measurementLinesCollapsed !== on) store().toggleMeasurementLines(id);
  },
  'row.collapseTo': ({ level }: { level: keyof typeof LEVEL }) => store().collapseToLevel(LEVEL[level]),
  'row.getSelection': () => ({ rows: counted(selectedGridItems(store().getGridRows(), store().getSelectedRowIndices())).map(item => rowOutput(item)) }),
};
