/**
 * Offers from subcontractors or suppliers next to the estimate (#161, idea and
 * first version by Juan). An offer is a list of priced lines read from an
 * estimate file (BC3, Excel, CSV ...). Each line is matched to an estimate
 * item by its code; where a code occurs more than once, the chapter path
 * decides. The amount of an offer is its unit price times the quantity of the
 * estimate, so every offer is compared on the same quantities.
 */
import type { CostItem, EstimateOffer, OfferLine } from '@/types/costModel';
import { matchUnit } from '@/services/importers/core';

/** `ok`: priced and matched; `missing`: not in the offer or no price; `unit`: other unit; `ambiguous`: more than one line fits. */
export type OfferCellStatus = 'ok' | 'missing' | 'unit' | 'ambiguous';

export interface OfferCell {
  line?: OfferLine;
  status: OfferCellStatus;
  /** Offer unit price × estimate quantity; only for `ok`. */
  amount: number | null;
}

export interface OfferComparisonRow {
  item: CostItem;
  /** Chapter codes from the top, joined with "/". */
  path: string;
  /** The amount of this item in the estimate. */
  estimate: number;
  cells: OfferCell[];
}

export interface OfferTotal {
  /** Sum of the matched amounts. Incomplete when `exceptions` > 0. */
  amount: number;
  /** Items the offer did not price, or could not be matched. */
  exceptions: number;
}

export interface OfferComparisonResult {
  rows: OfferComparisonRow[];
  estimateTotal: number;
  totals: OfferTotal[];
  /** Index of the complete offer with the lowest total, or -1. */
  lowest: number;
}

const key = (value: string | null | undefined) => (value ?? '').trim().toLocaleLowerCase();
const unitKey = (value: string | null | undefined) => matchUnit(value) ?? key(value).replace(/\.$/, '');

/** Estimate items (with their chapter path) that an offer can price. Items under a non-chapter parent are left out. */
export function offerWorkItems(items: readonly CostItem[]): { item: CostItem; path: string }[] {
  const byId = new Map(items.map(item => [item.id, item]));
  return items.flatMap(item => {
    if (item.rowType !== 'begrotingspost' && item.rowType !== 'bewakingspost') return [];
    const path: string[] = [];
    const seen = new Set([item.id]);
    let id = item.parentId;
    while (id && !seen.has(id)) {
      seen.add(id);
      const parent = byId.get(id);
      if (!parent || parent.rowType !== 'chapter') return [];
      path.unshift(parent.code.trim());
      id = parent.parentId;
    }
    return [{ item, path: path.join('/') }];
  });
}

/** The priced lines of an imported estimate file, ready to keep as an offer. Lines without a code cannot be matched and are skipped. */
export function offerLinesFromItems(items: readonly CostItem[]): OfferLine[] {
  return offerWorkItems(items).flatMap(({ item, path }) => item.code.trim() ? [{
    code: item.code.trim(),
    path,
    unit: item.unit ?? '',
    quantity: item.quantity ?? null,
    price: Number.isFinite(item.unitPrice) ? item.unitPrice : null,
  }] : []);
}

export function compareOffers(items: readonly CostItem[], offers: readonly EstimateOffer[]): OfferComparisonResult {
  const base = offerWorkItems(items);
  const frequency = new Map<string, number>();
  for (const { item } of base) frequency.set(key(item.code), (frequency.get(key(item.code)) ?? 0) + 1);
  const indexes = offers.map(offer => {
    const byCode = new Map<string, OfferLine[]>();
    for (const line of offer.lines) {
      const list = byCode.get(key(line.code));
      if (list) list.push(line); else byCode.set(key(line.code), [line]);
    }
    return byCode;
  });
  const rows = base.map(({ item, path }) => ({
    item, path, estimate: item.total ?? 0,
    cells: indexes.map((index): OfferCell => {
      const candidates = key(item.code) ? index.get(key(item.code)) ?? [] : [];
      const samePath = candidates.filter(line => key(line.path) === key(path));
      // The code alone is enough when the estimate has it only once.
      const matches = samePath.length ? samePath : frequency.get(key(item.code)) === 1 ? candidates : [];
      const line = matches.length === 1 ? matches[0] : undefined;
      if (!line) return { status: matches.length > 1 || candidates.length ? 'ambiguous' : 'missing', amount: null };
      if (line.unit && item.unit && unitKey(line.unit) !== unitKey(item.unit)) return { line, status: 'unit', amount: null };
      if (line.price === null || !Number.isFinite(line.price)) return { line, status: 'missing', amount: null };
      return { line, status: 'ok', amount: (item.quantity ?? 0) * line.price };
    }),
  }));
  const totals = offers.map((_, index) => ({
    amount: rows.reduce((sum, row) => sum + (row.cells[index].amount ?? 0), 0),
    exceptions: rows.filter(row => row.cells[index].status !== 'ok').length,
  }));
  let lowest = -1;
  totals.forEach((total, index) => {
    if (total.exceptions === 0 && rows.length > 0 && (lowest < 0 || total.amount < totals[lowest].amount)) lowest = index;
  });
  return { rows, estimateTotal: rows.reduce((sum, row) => sum + row.estimate, 0), totals, lowest };
}

export interface OfferTableLabels {
  path: string; code: string; description: string; unit: string; quantity: string; estimate: string;
  offeredQuantity: string; price: string; amount: string; total: string;
  status: (status: Exclude<OfferCellStatus, 'ok'>) => string;
}

/** The comparison as plain rows (header first) for a spreadsheet download. */
export function offerComparisonTable(result: OfferComparisonResult, offers: readonly EstimateOffer[], labels: OfferTableLabels): (string | number | null)[][] {
  const header = [labels.path, labels.code, labels.description, labels.unit, labels.quantity, labels.estimate,
    ...offers.flatMap(offer => [`${offer.name} · ${labels.offeredQuantity}`, `${offer.name} · ${labels.price}`, `${offer.name} · ${labels.amount}`])];
  const body = result.rows.map(row => [row.path, row.item.code, row.item.description, row.item.unit, row.item.quantity, row.estimate,
    ...row.cells.flatMap(cell => [cell.line?.quantity ?? null, cell.line?.price ?? null, cell.status === 'ok' ? cell.amount : labels.status(cell.status)])]);
  const footer = [labels.total, '', '', '', null, result.estimateTotal, ...result.totals.flatMap(total => [null, null, total.amount])];
  return [header, ...body, footer];
}
