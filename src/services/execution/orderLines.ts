/**
 * Extra and omitted work under the row of the estimate it is about (issue
 * #46): a line with a plus under the post there is more of, one with a minus
 * under the post or chapter that is dropped. They are lines to read, not rows
 * of the estimate: the post keeps the quantity of the contract, and no total
 * of the estimate counts them. Extra work with rows of its own in the estimate
 * needs no line.
 */
import { effectiveContractSum, readContractInfo } from '@/services/contract/contractInfo';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { isFooterRow } from '@/services/grid/gridRows';
import type { CostItem, CostSchedule, VariationOrder } from '@/types/costModel';
import { buildExecutionStatement, readExecution } from './executionStatement';
import { contractLevel, openQuantity, orderAmount, withOrderQuantity } from './variations';

type Scope = Pick<CostSchedule, 'execution' | 'contract'>;

export interface OrderLine {
  id: string;
  /** The row of the estimate it stands under. */
  rowId: string;
  number: string;
  description: string;
  less: boolean;
  agreed: boolean;
  /** Billed in a term that is locked: then it changes in the execution only. */
  settled: boolean;
  /** About a post, so there is a quantity to fill in; not about a chapter. */
  ofPost: boolean;
  /** Below zero for omitted work, as the total. */
  quantity: number | undefined;
  unit: string;
  /** In direct costs, as the rows of the estimate. */
  price: number | undefined;
  total: number;
  /** What the client pays for it, or gets back: with the markups in it. */
  amount: number;
}

/** What the amounts of the orders are worked out with: the estimate of now, every order counted. */
function levelOf(items: readonly CostItem[], schedule: Scope) {
  const data = readExecution(schedule.execution);
  const statement = buildExecutionStatement(items, data, null);
  const today = effectiveContractSum(schedule.contract, estimateTotals([...items]).excl);
  return { data, rows: statement.rows, factor: contractLevel(data, null, statement, today, readContractInfo(schedule.contract).contractSum === null).factor };
}

const NONE: readonly OrderLine[] = [];

export function orderLines(items: readonly CostItem[], schedule: Scope): readonly OrderLine[] {
  // Most estimates have none: then there is nothing to work out.
  if (!schedule.execution?.variations?.some(order => order.droppedId ?? order.extraOf)) return NONE;
  const { data, rows, factor } = levelOf(items, schedule);
  const orders = data.variations ?? [];
  const present = new Set(items.map(item => item.id));
  const settled = new Set(data.terms.flatMap(term => term.locked?.orders ?? []));
  return orders.flatMap((order): OrderLine[] => {
    const rowId = order.droppedId ?? order.extraOf;
    if (!rowId || !present.has(rowId)) return [];
    const row = rows.find(candidate => candidate.id === rowId);
    const less = !!order.droppedId;
    const ofPost = row?.kind === 'post';
    const size = !ofPost ? undefined : less ? order.droppedQuantity ?? openQuantity(row) : order.extraQuantity;
    const amount = orderAmount(order, rows, factor, orders);
    const total = factor !== 0 ? amount / factor : 0;
    return [{
      id: order.id, rowId, number: order.number.trim(), description: order.description.trim(), less, ofPost, amount, total,
      agreed: !!order.approvedOn, settled: settled.has(order.id), unit: ofPost ? row.unit : '',
      quantity: size === undefined ? undefined : less ? -size || 0 : size, price: size ? Math.abs(total / size) : undefined,
    }];
  });
}

/** The orders with another quantity of the post one of them is about; null when that quantity cannot be. */
export function withLineQuantity(items: readonly CostItem[], schedule: Scope, orderId: string, quantity: number | undefined): VariationOrder[] | null {
  const { data, rows, factor } = levelOf(items, schedule);
  const orders = data.variations ?? [];
  const order = orders.find(candidate => candidate.id === orderId);
  const next = order && withOrderQuantity(order, quantity, rows, factor, orders);
  return next ? orders.map(other => (other.id === orderId ? next : other)) : null;
}

/**
 * The lines by the row on screen they come after: the last one of the post or
 * chapter they are about, its total included. A row that is folded away takes
 * its lines along.
 */
export function placeOrderLines(rows: readonly CostItem[], lines: readonly OrderLine[]): Map<string, OrderLine[]> {
  const placed = new Map<string, OrderLine[]>();
  if (lines.length === 0) return placed;
  const at = new Map(rows.map((row, index) => [row.id, index]));
  const found = lines.flatMap(line => {
    const start = at.get(line.rowId);
    if (start === undefined) return [];
    const inside = new Set([line.rowId]);
    let end = start;
    for (let index = start + 1; index < rows.length && !!rows[index].parentId && inside.has(rows[index].parentId!); index++) {
      if (!isFooterRow(rows[index].id)) inside.add(rows[index].id);
      end = index;
    }
    return [{ line, start, after: rows[end].id }];
  });
  // After the last post of a chapter those of the post come first, then those of the chapter around it.
  for (const { line, after } of found.sort((a, b) => b.start - a.start)) placed.set(after, [...(placed.get(after) ?? []), line]);
  return placed;
}
