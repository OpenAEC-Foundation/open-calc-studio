/**
 * The order list (#347): the material of the estimate per supplier, to ask for
 * a quotation or to order. Only counting, no layout. The supplier is the price
 * list (own library) an article came from, and it is settled before anything
 * adds up: the same article of two suppliers is two orders.
 */
import type { CostItem } from '@/types/costModel';
import { isHourUnit } from '@/services/calculation/labourHours';
import { hasHourlyRate, regelParts } from '@/services/calculation/regelParts';
import { toCents } from './amountInWordsEs';
import { resourceKey, resourceUses } from './costOverviews';

/** Id of the group of articles without a known supplier. */
export const UNKNOWN_SUPPLIER = '';

/** Where the names come from; the estimate itself only holds the id of the article. */
export interface OrderListSources {
  /** Name of the supplier of a price list; null when the list is not a supplier's (a country library, own articles). */
  supplierName: (catalogueId: string) => string | null;
  /** The article in its price list, with the kind of material as the list calls it; null when it cannot be read here. No code when that of the list itself is not known. */
  article: (articleId: string) => { code: string | null; category: string } | null;
}

export interface OrderListOptions {
  sources: OrderListSources;
  /** Only this supplier; null, or one that is not in the estimate, gives all. */
  supplier: string | null;
  prices: boolean;
}

export interface OrderLine {
  code: string;
  description: string;
  unit: string;
  category: string;
  quantity: number;
  /** In cents, as printed; null = still to be asked for. */
  price: number | null;
  /** Not rounded. */
  amount: number;
}

export interface OrderSupplier { id: string; name: string; lines: OrderLine[] }

/** The price list in an article id (`<catalogue>:<article>`); null for an id without one. */
export function catalogueOfArticle(articleId: string | null | undefined): string | null {
  const end = articleId?.indexOf(':') ?? -1;
  if (!articleId || end <= 0) return null;
  try { return decodeURIComponent(articleId.slice(0, end)); } catch { return null; }
}

/** Units of labour by the day, next to the hours. */
const TIME_UNITS: ReadonlySet<string> = new Set(['dgn', 'dag', 'week', 'mnd']);

/**
 * Is this something to order? Material, and a line without a cost type, which
 * counts as material everywhere. An article of a supplier's list always is:
 * its type is often guessed from its name. Hours and subcontracting never are.
 */
function isOrdered(item: CostItem, fromSupplier: boolean): boolean {
  if (item.unit === 'uur' || item.resourceType === 'onderaannemer') return false;
  if (fromSupplier) return item.resourceType !== 'arbeid' || !(isHourUnit(item.unit) || TIME_UNITS.has(item.unit));
  if (item.resourceType !== 'materiaal' && item.resourceType !== null) return false;
  // Without a price: a line with only wage is labour, and an empty line is nothing to order.
  return !!item.normUnitPrice || !!item.resourceLibraryId || !(item.laborPrice || hasHourlyRate(item) || !(item.code || item.description));
}

/**
 * All material to order, per supplier by name, the unknown supplier last.
 * Equal lines of one supplier add up; with `byPrice` only at the same price.
 * An article without a price stays in the list: that is what a quotation is
 * asked for. A price on the item itself and markup lines are no material.
 */
export function orderSuppliers(items: readonly CostItem[], sources: OrderListSources, byPrice: boolean, locale?: string): OrderSupplier[] {
  const suppliers = new Map<string, { name: string; lines: Map<string, OrderLine> }>();
  for (const item of items) {
    if (item.rowType !== 'regel' || item.percentageBase) continue;
    const quantity = (item.quantity ?? 0) * regelParts(item).yieldPerUnit;
    if (!quantity) continue;
    // Another code typed over an article makes it another article: of whom is not known.
    const known = item.resourceLibraryId ? sources.article(item.resourceLibraryId) : null;
    const same = !known || known.code === null || known.code.trim() === item.code.trim();
    const catalogue = same ? catalogueOfArticle(item.resourceLibraryId) : null;
    const name = catalogue === null ? null : sources.supplierName(catalogue);
    if (!isOrdered(item, name !== null)) continue;
    // Only what the goods cost: as labour the wage on the line would be in their price.
    const use = item.normUnitPrice ? resourceUses({ ...item, resourceType: 'materiaal' }).find((u) => !u.labourPart) : undefined;
    const price = use ? toCents(use.price) : null;
    const supplierId = name === null ? UNKNOWN_SUPPLIER : catalogue!;
    const supplier = suppliers.get(supplierId) ?? { name: name ?? '', lines: new Map<string, OrderLine>() };
    suppliers.set(supplierId, supplier);

    const category = same ? known?.category.trim() ?? '' : '';
    const key = [category, resourceKey('material', item, item.unit, byPrice ? price : null)].join('\u0000');
    const line = supplier.lines.get(key)
      ?? { code: item.code, description: item.description, unit: item.unit, category, quantity: 0, price, amount: 0 };
    line.quantity += quantity;
    line.amount += use?.amount ?? 0;
    supplier.lines.set(key, line);
  }
  const compare = (a: string, b: string) => a.localeCompare(b, locale, { numeric: true, sensitivity: 'base' });
  // "Hout" and "hout" are two kinds: each stays together.
  const exact = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...suppliers].map(([id, { name, lines }]) => ({
    id, name,
    lines: [...lines.values()].sort((a, b) => compare(a.category, b.category) || exact(a.category, b.category) || compare(a.code, b.code) || compare(a.description, b.description)),
  })).sort((a, b) => Number(a.id === UNKNOWN_SUPPLIER) - Number(b.id === UNKNOWN_SUPPLIER) || compare(a.name, b.name) || compare(a.id, b.id));
}

/** The chosen supplier, or all of them when it is not in this estimate. */
export function chosenSuppliers(suppliers: OrderSupplier[], chosen: string | null): OrderSupplier[] {
  const one = suppliers.filter(({ id }) => id === chosen);
  return one.length ? one : suppliers;
}
