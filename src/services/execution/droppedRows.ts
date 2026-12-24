import type { CostItem, VariationOrder } from '@/types/costModel';

const NONE: ReadonlySet<string> = new Set();
const cache = new WeakMap<readonly CostItem[], { orders: readonly VariationOrder[]; rows: ReadonlySet<string> }>();

/** Whether all of the work an order points at is dropped, and the client agreed to that. */
function dropsAll(order: VariationOrder): boolean {
  if (!order.droppedId || !order.approvedOn) return false;
  if (order.droppedQuantity !== undefined) return order.droppedOf === undefined || order.droppedQuantity >= order.droppedOf;
  return order.worth === undefined || order.amount === undefined || order.worth + order.amount < 0.01;
}

/** The rows of the estimate that are dropped whole, with everything under them. Each cell asks, so it is worked out once per version of the estimate. */
export function droppedRows(orders: readonly VariationOrder[] | undefined, items: readonly CostItem[]): ReadonlySet<string> {
  if (!orders?.some(dropsAll)) return NONE;
  const hit = cache.get(items);
  if (hit?.orders === orders) return hit.rows;
  const rows = new Set(orders.filter(dropsAll).map(order => order.droppedId!));
  for (const item of items) if (item.parentId && rows.has(item.parentId)) rows.add(item.id);
  cache.set(items, { orders, rows });
  return rows;
}
