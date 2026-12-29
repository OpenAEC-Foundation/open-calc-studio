/**
 * What was agreed next to what is estimated (issue #46). The estimate holds
 * the work of the contract and the extra work in one list, but no total adds
 * them up: the contract sum stands as it was laid down, the orders the client
 * agreed come after it by name, and then the sum after changes. Extra work
 * nobody agreed to yet is in none of these.
 */
import { recalculateItems } from '@/services/calculation/calculator';
import { effectiveContractSum, readContractInfo } from '@/services/contract/contractInfo';
import { estimateTotals } from '@/services/grid/estimateTotals';
import type { CostItem, CostSchedule, ExecutionData } from '@/types/costModel';
import { buildExecutionStatement, readExecution } from './executionStatement';
import { droppedRows } from './droppedRows';
import { contractLevel, isLessWork, orderAmount, type ContractLevel, extraQuantities } from './variations';

type Scope = Pick<CostSchedule, 'execution' | 'contract' | 'priceRounding' | 'measurementDecimals'>;

/** Every agreed order counted, on the estimate of now; null while there is no contract laid down, or no order. */
function agreedLevel(items: readonly CostItem[], schedule: Scope): { data: ExecutionData; level: ContractLevel; statement: ReturnType<typeof buildExecutionStatement> } | null {
  const data = readExecution(schedule.execution);
  if (!data.baseline || !data.variations?.length) return null;
  const statement = buildExecutionStatement(items, data, null);
  const today = effectiveContractSum(schedule.contract, estimateTotals([...items]).excl);
  return { data, statement, level: contractLevel(data, null, statement, today, readContractInfo(schedule.contract).contractSum === null) };
}

export interface ContractSummary {
  contract: number;
  /** The agreed orders that add, and those that take off (zero or less). */
  extra: number;
  omitted: number;
  after: number;
  /** Extra work the client did not agree to yet; not in any of the others. */
  pending: number;
}

/** The sums for under the estimate; null when there is nothing to tell apart. */
export function contractSummary(items: readonly CostItem[], schedule: Scope): ContractSummary | null {
  const found = agreedLevel(items, schedule);
  if (!found) return null;
  const { data, level, statement } = found;
  const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + amount, 0);
  const amounts = level.orderValues.map(order => order.amount);
  return {
    contract: level.contractSum, after: level.sumAfter, extra: sum(amounts.filter(amount => amount > 0)), omitted: sum(amounts.filter(amount => amount < 0)),
    pending: sum(data.variations!.filter(order => !order.approvedOn && !isLessWork(order)).map(order => orderAmount(order, statement.rows, level.factor, data.variations))),
  };
}

/** The lines a report prints under its total. */
export interface ContractChanges {
  /** The contract sum, when the total above the lines is another amount: the sum was agreed apart, or the estimate changed since. */
  contractSum: number | null;
  contractNumber: string;
  /** The agreed orders by number and name, with their amounts. */
  orders: { label: string; amount: number }[];
  after: number;
}

/** Reports that go by the term: they get every row there is. */
const BY_TERM = new Set(['standvanhetwerk', 'termijnstaat']);
/** Reports that say what is to be done, without a sum under it: agreed extra work belongs in them, other extra work does not. */
const WORK_LISTS = new Set(['afmetingenstaat', 'mediciones', 'werkbeschrijving', 'orderList']);
/** Of those the ones that show what was measured: cut down to the quantity agreed, a post would lose its lines. */
const MEASURED = new Set(['afmetingenstaat', 'mediciones']);

/**
 * A post of the contract with the quantity agreed, where an order for extra
 * work holds what the estimate has more of it by now. The lines of its price
 * are quantities for the whole post, so they go along in proportion.
 */
function withContractQuantity(items: readonly CostItem[], quantities: ReadonlyMap<string, number>): CostItem[] {
  const shares = new Map<string, number>();
  return items.map(item => {
    const agreed = quantities.get(item.id);
    const share = agreed !== undefined ? (item.quantity ? agreed / item.quantity : 1) : item.parentId ? shares.get(item.parentId) : undefined;
    if (share === undefined) return item;
    shares.set(item.id, share);
    // What was measured is the quantity of now.
    const { measurementLines: _lines, ...rest } = item;
    return { ...rest, quantity: agreed ?? (item.quantity === null ? null : item.quantity * share) };
  });
}

/**
 * What is still to be ordered (#347): agreed orders for more or less of a post
 * of the contract leave the estimate as it is, so their quantities come in
 * here. An estimate that was already changed by hand is not changed twice.
 */
function withAgreedQuantities(items: CostItem[], data: ExecutionData, schedule: Scope): CostItem[] {
  const agreed = data.variations!.filter(order => order.approvedOn);
  const gone = droppedRows(agreed, items);
  const more = extraQuantities(agreed);
  const less = new Map<string, number>();
  for (const { droppedId, droppedQuantity } of agreed) if (droppedId && droppedQuantity) less.set(droppedId, (less.get(droppedId) ?? 0) + droppedQuantity);
  const left = gone.size > 0 ? items.filter(item => !gone.has(item.id)) : items;
  const quantities = new Map<string, number>();
  for (const { id, quantity } of left) {
    const extra = more.get(id) ?? 0, dropped = less.get(id) ?? 0, post = data.baseline!.posts[id];
    if (!post || !quantity || (!extra && !dropped)) continue;
    const target = Math.max(0, post.quantity + extra - dropped);
    const next = !dropped ? Math.max(quantity, target) : !extra ? Math.min(quantity, target) : target;
    if (next !== quantity) quantities.set(id, next);
  }
  return quantities.size > 0 ? recalculateItems(withContractQuantity(left, quantities), undefined, schedule.priceRounding, schedule.measurementDecimals) : left;
}

/**
 * The rows a report about the estimate prints, and what comes after its total.
 * The work of orders for extra work is taken out, with the markups over what
 * is left. `items` are the rows of the chosen variant with their totals.
 */
export function contractDocument(reportView: string, items: CostItem[], schedule: Scope): { items: CostItem[]; changes: ContractChanges | null } {
  const found = BY_TERM.has(reportView) ? null : agreedLevel(items, schedule);
  if (!found) return { items, changes: null };
  const { data, level } = found;
  const posts = data.baseline!.posts;
  const parents = new Map(items.map(item => [item.id, item.parentId]));
  const listsWork = WORK_LISTS.has(reportView);
  const out = data.variations!.filter(order => !listsWork || !order.approvedOn).map(order => order.chapterId).filter((id): id is string => !!id);
  const extra = new Set(out.filter(id => !posts[id]));
  const more = new Map(out.filter(id => posts[id] && !MEASURED.has(reportView)).map(id => [id, posts[id].quantity]));
  // Work of the contract that stands in a chapter of extra work keeps that chapter, and itself.
  const kept = new Set<string>();
  for (const item of items) {
    if (!posts[item.id]) continue;
    for (let id: string | null | undefined = item.id; id && !kept.has(id); id = parents.get(id)) kept.add(id);
  }
  // Rows come after what they stand under; what is below work of the contract belongs to that work.
  const inExtra = new Set<string>();
  for (const item of items) if (!posts[item.id] && (extra.has(item.id) || (!!item.parentId && inExtra.has(item.parentId)))) inExtra.add(item.id);
  const left = inExtra.size > 0 ? items.filter(item => !inExtra.has(item.id) || kept.has(item.id)) : items;
  const rows = inExtra.size === 0 && more.size === 0 ? items
    : recalculateItems(more.size > 0 ? withContractQuantity(left, more) : left, undefined, schedule.priceRounding, schedule.measurementDecimals);
  if (reportView === 'orderList') return { items: withAgreedQuantities(rows, data, schedule), changes: null };
  if (listsWork) return { items: rows, changes: null };
  const orders = level.orderValues.filter(order => Math.abs(order.amount) >= 0.005)
    .map(order => ({ label: [order.number.trim(), order.description.trim()].filter(Boolean).join(' '), amount: order.amount }));
  if (orders.length === 0) return { items: rows, changes: null };
  const total = estimateTotals(rows).excl;
  return { items: rows, changes: { contractSum: Math.abs(total - level.contractSum) >= 0.01 ? level.contractSum : null, contractNumber: readContractInfo(schedule.contract).contractNumber.trim(), orders, after: level.sumAfter } };
}
