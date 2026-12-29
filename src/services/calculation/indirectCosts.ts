// Indirect costs (costes indirectos, CI) for the whole estimate (#161).
//
// In Spain the indirect costs of the site (site office, site manager, stores)
// are part of the price of every item (RGLCAP art. 130): price = direct costs
// × (1 + CI %). Direct costs plus indirect costs make the PEM, and overheads
// and profit are calculated on that. Mexico does the same with its field
// indirect costs.
//
// Calc keeps them where a BC3 import puts them: a percentage line
// "Costes indirectos" at the bottom of each item, on the direct costs above it
// (CostItem.percentageBase 'subtotal'). So the item prices, the price
// documents and the BC3 export carry them without any extra knowledge, and the
// markups take them as part of the direct costs. This module reads and sets
// that line on every item at once.
import type { CostItem } from '@/types/costModel';
import { isStagartRowType } from '@/types/costModel';
import { generateIfcGuid } from '@/services/ifc/ifcHelpers';
import { sameQuantity } from '@/services/measurement/measurementLines';

/** Code of the line that carries the indirect costs in an item, as the BC3 import gives it. */
export const INDIRECT_COSTS_CODE = '%CI';

/** The name stays Spanish in every language, like the Spanish markups: it is the legal term. */
const indirectCostsDescription = (pct: number) => `${pct} % Costes indirectos`;

/**
 * A line that carries the indirect costs: a percentage line with the code
 * `%CI`, or one whose name says it (a BC3 price breakdown can bring its own,
 * such as "COSTE INDIRECTO" under the code `%7`).
 */
export function isIndirectCostLine(item: CostItem): boolean {
  if (item.rowType !== 'regel' || !item.percentageBase) return false;
  return /^%CI\b/i.test(item.code.trim()) || /indirect/i.test(item.description);
}

const isTextRow = (item: CostItem) => item.rowType === 'tekstregel' || item.rowType === 'witregel';

/** Own price of an item without lines. */
const ownPrice = (item: CostItem) => (item.normUnitPrice ?? 0) + (item.materialPrice ?? 0) + (item.laborPrice ?? 0);

interface Partida {
  item: CostItem;
  /** Its rows, in order, without markup rows. */
  children: CostItem[];
  lines: CostItem[];
}

/**
 * The items that carry indirect costs: every budget item that is not part of
 * another item (an item inside an item counts in the line of its parent).
 */
function partidas(items: CostItem[]): Partida[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const childrenOf = new Map<string, CostItem[]>();
  for (const item of items) {
    if (!item.parentId || isStagartRowType(item.rowType)) continue;
    const list = childrenOf.get(item.parentId);
    if (list) list.push(item);
    else childrenOf.set(item.parentId, [item]);
  }
  const underChaptersOnly = (item: CostItem) => {
    const seen = new Set<string>();
    let parentId = item.parentId;
    while (parentId) {
      if (seen.has(parentId)) return false;
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent || parent.rowType !== 'chapter') return false;
      parentId = parent.parentId;
    }
    return true;
  };
  return items
    .filter((i) => i.rowType === 'begrotingspost' && underChaptersOnly(i))
    .map((item) => {
      const children = childrenOf.get(item.id) ?? [];
      return { item, children, lines: children.filter(isIndirectCostLine) };
    });
}

/** Does the item have a cost the indirect costs can be calculated on? */
const hasCosts = (p: Partida) =>
  p.children.some((c) => !isTextRow(c) && !isIndirectCostLine(c))
  || (ownPrice(p.item) !== 0 && (p.item.quantity ?? 0) !== 0);

/** Is the item's indirect cost line its last row with an amount? */
const lastWithAmount = (p: Partida) => {
  const last = [...p.children].reverse().find((c) => !isTextRow(c));
  return !!last && isIndirectCostLine(last);
};

/** Percentage of a line, in % (its yield is the fraction). */
const linePct = (line: CostItem) => Math.round((line.normQuantity ?? 0) * 100 * 1e6) / 1e6;

export interface IndirectCostsInfo {
  /** The percentage most items have; 0 when none has a line. */
  pct: number;
  /** Amount of all indirect cost lines together. */
  amount: number;
  /** Items with costs that have a line. */
  withLine: number;
  /** Items with costs that have no line, one with another percentage than `pct`, or rows below it. */
  differ: number;
}

/** The lines that carry the indirect costs: those `indirectCostsInfo` adds up. */
export function indirectCostLines(items: CostItem[]): CostItem[] {
  return partidas(items).flatMap((p) => p.lines);
}

/** What the estimate's items hold in indirect costs. */
export function indirectCostsInfo(items: CostItem[]): IndirectCostsInfo {
  const counts = new Map<number, number>();
  /** Per item with costs: its percentage (0 = no line) and whether the line is at the bottom. */
  const found: { pct: number; atBottom: boolean }[] = [];
  let amount = 0;
  for (const p of partidas(items)) {
    for (const line of p.lines) amount += line.total;
    if (!hasCosts(p)) continue;
    const pct = p.lines.reduce((s, l) => s + linePct(l), 0);
    // A row with an amount below the line is left out of its base: that item differs too.
    found.push({ pct, atBottom: p.lines.length === 0 || lastWithAmount(p) });
    if (p.lines.length > 0) counts.set(pct, (counts.get(pct) ?? 0) + 1);
  }
  let pct = 0, most = 0;
  for (const [value, n] of counts) if (n > most) { pct = value; most = n; }
  return {
    pct,
    amount,
    withLine: [...counts.values()].reduce((s, n) => s + n, 0),
    differ: pct === 0 ? 0 : found.filter((f) => f.pct !== pct || !f.atBottom).length,
  };
}

/**
 * Gives every item `pct` % indirect costs: one line "Costes indirectos" at
 * the bottom, on the direct costs above it. An item that already has such a
 * line keeps it with the new percentage (moved to the bottom when other rows
 * came below it); a second one goes. 0 removes the lines.
 *
 * An item without lines but with its own price first gets that price as a
 * line (code with `.CD`, as the BC3 import does), so the indirect costs have
 * something to be calculated on. Items without costs are left alone.
 *
 * Returns a new list, not yet recalculated: the store's setItems does that.
 */
export function applyIndirectCosts(items: CostItem[], pct: number): CostItem[] {
  const remove = new Set<string>();
  const patch = new Map<string, CostItem>();
  const append: CostItem[] = [];
  const fraction = pct / 100;

  for (const p of partidas(items)) {
    const { item, children, lines } = p;
    if (pct <= 0 || !hasCosts(p)) {
      if (pct <= 0) lines.forEach((l) => remove.add(l.id));
      continue;
    }
    const [keep, ...extra] = lines;
    extra.forEach((l) => remove.add(l.id));
    const depth = item.depth + 1;
    const qty = item.quantity || 1;

    const priced = children.some((c) => !isTextRow(c) && !isIndirectCostLine(c));
    if (!priced) {
      // The own price becomes a line: same name, unit and quantity, labour kept apart.
      patch.set(item.id, { ...item, normUnitPrice: null, materialPrice: null, laborPrice: null });
      append.push({
        ...item,
        id: crypto.randomUUID(),
        ifcGuid: generateIfcGuid(),
        parentId: item.id,
        depth,
        rowType: 'regel',
        code: item.code ? `${item.code}.CD` : '',
        quantity: item.quantity,
        normQuantity: null,
        normFactor: null,
        normDivisor: null,
        normUnitPrice: (item.normUnitPrice ?? 0) + (item.materialPrice ?? 0),
        materialPrice: null,
        laborPrice: item.laborPrice,
        measurementLines: undefined,
        excelLink: null,
        quantityLink: null,
        quantityOrigin: undefined,
        history: undefined,
        notes: '',
        percentageBase: null,
      });
    }

    const line: CostItem = {
      ...(keep ?? {
        id: crypto.randomUUID(),
        ifcGuid: generateIfcGuid(),
        parentId: item.id,
        sortOrder: children.length,
        depth,
        rowType: 'regel',
        code: INDIRECT_COSTS_CODE,
        quantity: qty,
        materialPrice: null,
        unitPrice: 0,
        total: 0,
        isCollapsed: false,
        notes: '',
        staartPercentage: null,
        nr: '',
        normDivisor: null,
        normUnitPrice: 0,
        resourceType: 'overig',
        resourceLibraryId: null,
        verrekenbaar: null,
        tariefGroep: null,
        ...(item.branchId ? { branchId: item.branchId } : {}),
      }),
      description: indirectCostsDescription(pct),
      unit: '%',
      normQuantity: fraction,
      normFactor: 1,
      laborPrice: null,
      percentageBase: 'subtotal',
    } as CostItem;

    // Already the last row with an amount: it stays where it is.
    const last = keep && priced && !children.slice(children.indexOf(keep) + 1).some((c) => !isTextRow(c) && !remove.has(c.id));
    if (last) {
      patch.set(keep.id, line);
    } else {
      if (keep) remove.add(keep.id);
      append.push(line);
    }
  }

  // Appended rows go to the end of the list: the order is per parent, so they
  // land below the item's other rows (normalizeItemOrder puts them in place).
  return [
    ...items.filter((i) => !remove.has(i.id)).map((i) => patch.get(i.id) ?? i),
    ...append,
  ];
}

/**
 * Is `line` the own price of `item` as applyIndirectCosts turns it into a
 * line? An item without a code gives a line without one; then the name and
 * the unit tell. The `.CD` line of a BC3 import has norm 1 and is not one:
 * an imported estimate keeps the quantities of its lines.
 */
const isOwnPriceLine = (item: CostItem, line: CostItem) =>
  line.rowType === 'regel' && line.normQuantity == null && line.normFactor == null
  && !line.quantityLink && !line.excelLink
  && (line.code.endsWith('.CD') || (!line.code && line.description === item.description && line.unit === item.unit));

/**
 * Lines do not follow the quantity of their item, but an item with its own
 * price did count with it before the indirect costs made lines of that price.
 * So when such an item (`ids`) got another quantity between `before` and
 * `after`, these lines follow, as long as nothing else is in the item and all
 * of them still have its old quantity. Not yet recalculated.
 */
export function followItemQuantity(before: CostItem[], after: CostItem[], ids: ReadonlySet<string>): CostItem[] {
  const oldQuantity = new Map<string, number | null>();
  for (const item of before) if (ids.has(item.id) && item.rowType === 'begrotingspost') oldQuantity.set(item.id, item.quantity);
  const changed = after.filter((i) => oldQuantity.has(i.id) && !sameQuantity(oldQuantity.get(i.id), i.quantity));
  if (changed.length === 0) return after;
  const linesOf = new Map<string, CostItem[]>(changed.map((i) => [i.id, []]));
  for (const item of after) if (item.parentId && !isTextRow(item)) linesOf.get(item.parentId)?.push(item);

  const quantityOf = new Map<string, number | null>();
  for (const item of changed) {
    const lines = linesOf.get(item.id)!;
    const costs = lines.filter((l) => !isIndirectCostLine(l));
    if (costs.length !== 1 || lines.length === 1 || !isOwnPriceLine(item, costs[0])) continue;
    if (!lines.every((l) => sameQuantity(l.quantity, oldQuantity.get(item.id)))) continue;
    for (const line of lines) quantityOf.set(line.id, item.quantity);
  }
  if (quantityOf.size === 0) return after;
  return after.map((i) => (quantityOf.has(i.id) ? { ...i, quantity: quantityOf.get(i.id)! } : i));
}
