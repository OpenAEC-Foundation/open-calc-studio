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
import { contractLevel, isLessWork, orderAmount, type ContractLevel } from './variations';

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
  /** The agreed orders by number and name, with their amounts. */
  orders: { label: string; amount: number }[];
  after: number;
}

/** Reports that go by the term, or list work without a total under it: they get every row there is. */
const ALL_ROWS = new Set(['standvanhetwerk', 'termijnstaat', 'afmetingenstaat', 'werkbeschrijving']);

/**
 * The rows a report about the estimate prints, and what comes after its total.
 * The work of orders for extra work is taken out, with the markups over what
 * is left. `items` are the rows of the chosen variant with their totals.
 */
export function contractDocument(reportView: string, items: CostItem[], schedule: Scope): { items: CostItem[]; changes: ContractChanges | null } {
  const found = ALL_ROWS.has(reportView) ? null : agreedLevel(items, schedule);
  if (!found) return { items, changes: null };
  const { data, level } = found;
  const posts = data.baseline!.posts;
  const parents = new Map(items.map(item => [item.id, item.parentId]));
  const extra = new Set(data.variations!.map(order => order.chapterId).filter((id): id is string => !!id && !posts[id]));
  // Work of the contract that stands in a chapter of extra work keeps that chapter, and itself.
  const kept = new Set<string>();
  for (const item of items) {
    if (!posts[item.id]) continue;
    for (let id: string | null | undefined = item.id; id && !kept.has(id); id = parents.get(id)) kept.add(id);
  }
  const away = new Set<string>();
  for (const item of items) {
    // Rows come after what they stand under; what is below work of the contract belongs to that work.
    if (!kept.has(item.id) && (extra.has(item.id) || (!!item.parentId && (away.has(item.parentId) || (extra.has(item.parentId) && !posts[item.parentId]))))) away.add(item.id);
  }
  const rows = away.size > 0 ? recalculateItems(items.filter(item => !away.has(item.id)), undefined, schedule.priceRounding, schedule.measurementDecimals) : items;
  const orders = level.orderValues.filter(order => Math.abs(order.amount) >= 0.005)
    .map(order => ({ label: [order.number.trim(), order.description.trim()].filter(Boolean).join(' '), amount: order.amount }));
  if (orders.length === 0) return { items: rows, changes: null };
  const total = estimateTotals(rows).excl;
  return { items: rows, changes: { contractSum: Math.abs(total - level.contractSum) >= 0.01 ? level.contractSum : null, orders, after: level.sumAfter } };
}
