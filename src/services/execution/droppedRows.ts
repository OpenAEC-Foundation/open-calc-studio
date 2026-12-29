import type { CostItem, VariationOrder } from '@/types/costModel';

/** Whether all of the work an order points at is dropped, and the client agreed to that. */
function dropsAll(order: VariationOrder): boolean {
  if (!order.droppedId || !order.approvedOn) return false;
  if (order.droppedQuantity !== undefined) return order.droppedOf === undefined || order.droppedQuantity >= order.droppedOf;
  return order.worth === undefined || order.amount === undefined || order.worth + order.amount < 0.01;
}

/** The rows of the estimate that are dropped whole, with everything under them: nothing is ordered for them any more (#347). */
export function droppedRows(orders: readonly VariationOrder[], items: readonly CostItem[]): ReadonlySet<string> {
  const rows = new Set(orders.filter(dropsAll).map(order => order.droppedId!));
  if (rows.size > 0) for (const item of items) if (item.parentId && rows.has(item.parentId)) rows.add(item.id);
  return rows;
}
