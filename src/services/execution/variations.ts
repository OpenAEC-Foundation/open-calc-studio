/**
 * Meer- en minderwerk (issue #46): the contract as agreed, and the variation
 * orders on top of it.
 *
 * The contract sum is spread over the contract work: everything in the
 * estimate outside the chapters of variation orders. A variation order either
 * holds a chapter of the estimate (the work is booked there like any other
 * work, and the order amount is billed by its progress) or is a bare amount
 * (e.g. work that is dropped, negative), billed in full at once. Only orders
 * the client agreed count, and only from the term the day falls in: an agreed
 * order adds to the sum after changes, and the work of a chapter whose order
 * does not count yet stays out of the value of the work. The amount of an
 * order with a chapter is fixed the day the client agrees (see `agreeOrder`);
 * until then it is the chapter at the factor of the contract.
 *
 * The contract is laid down (with the first term that is locked)
 * to tell which posts changed since without an order: work added outside an
 * order spreads the contract sum over more work, and a higher price outside an
 * order is not billed more. The sum agreed keeps coming from the contract.
 */
import type { ContractBaseline, ExecutionData, ExecutionLock, VariationOrder } from '@/types/costModel';
import type { ExecutionRow, ExecutionStatement } from './executionStatement';

const isIsoDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The laid-down contract from a file; anything broken reads as "not laid down". */
export function readBaseline(raw: unknown): ContractBaseline | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!isIsoDate(r.date) || !finite(r.contractSum) || !finite(r.directTotal)) return undefined;
  const posts: ContractBaseline['posts'] = {};
  if (r.posts && typeof r.posts === 'object') {
    for (const [id, value] of Object.entries(r.posts as Record<string, unknown>)) {
      const post = value as { quantity?: unknown; price?: unknown } | null;
      if (post && finite(post.quantity) && finite(post.price)) posts[id] = { quantity: post.quantity, price: post.price };
    }
  }
  return { date: r.date, contractSum: r.contractSum, directTotal: r.directTotal, posts };
}

/** The variation orders from a file: each with an id of its own, the rest of it read as text, a number or a date. */
export function readVariations(raw: unknown): VariationOrder[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const list: VariationOrder[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.id !== 'string' || !e.id || seen.has(e.id)) continue;
    seen.add(e.id);
    const order: VariationOrder = {
      id: e.id,
      number: typeof e.number === 'string' ? e.number : '',
      description: typeof e.description === 'string' ? e.description : '',
    };
    if (typeof e.chapterId === 'string' && e.chapterId) order.chapterId = e.chapterId;
    if (finite(e.amount)) order.amount = e.amount;
    if (isIsoDate(e.approvedOn)) order.approvedOn = e.approvedOn;
    list.push(order);
  }
  return list;
}

const stringList = (raw: unknown): string[] | undefined =>
  (Array.isArray(raw) ? [...new Set(raw.filter((id): id is string => typeof id === 'string' && !!id))] : undefined);

/** What a lock kept of the contract and the orders, read from a file; nothing when it kept none. */
export function readLockContract(r: Record<string, unknown>): Pick<ExecutionLock, 'factor' | 'variations' | 'excluded' | 'approved' | 'value' | 'orders'> {
  const kept: Pick<ExecutionLock, 'factor' | 'variations' | 'excluded' | 'approved' | 'value' | 'orders'> = {};
  const counted = stringList(r.orders);
  if (counted) kept.orders = counted;
  const value = r.value as Record<string, unknown> | null | undefined;
  if (value && typeof value === 'object' && finite(value.toDate) && finite(value.term) && finite(value.variationWork)) {
    kept.value = { toDate: value.toDate, term: value.term, variationWork: value.variationWork };
  }
  if (finite(r.factor) && r.factor > 0) kept.factor = r.factor;
  if (finite(r.variations)) kept.variations = r.variations;
  const excluded = stringList(r.excluded);
  if (excluded?.length) kept.excluded = excluded;
  const approved = stringList(r.approved);
  if (approved?.length) kept.approved = approved;
  return kept;
}

interface Sums { budget: number; toDate: number; term: number }

/**
 * The sums of some chapters in a statement. A chapter inside another chosen
 * chapter is counted once, with the outer one. Rows come in the order of the
 * estimate, each chapter followed by what is below it (deeper rows).
 */
export function chapterSums(rows: readonly ExecutionRow[], ids: ReadonlySet<string>): Sums {
  const sums: Sums = { budget: 0, toDate: 0, term: 0 };
  let inside: number | null = null;
  for (const row of rows) {
    if (inside !== null && row.depth > inside) continue;
    inside = null;
    if (row.kind === 'chapter' && ids.has(row.id)) {
      inside = row.depth;
      sums.budget += row.budgetAmount;
      sums.toDate += row.toDateAmount;
      sums.term += row.termAmount;
    }
  }
  return sums;
}

/** The posts below some chapters, at any depth. */
export function postsInChapters(rows: readonly ExecutionRow[], ids: ReadonlySet<string>): Set<string> {
  const posts = new Set<string>();
  let inside: number | null = null;
  for (const row of rows) {
    if (inside !== null && row.depth <= inside) inside = null;
    if (inside === null && row.kind === 'chapter' && ids.has(row.id)) { inside = row.depth; continue; }
    if (inside !== null && row.kind === 'post') posts.add(row.id);
  }
  return posts;
}

/** The chapters below a chapter, at any depth. */
export function chaptersInside(rows: readonly ExecutionRow[], id: string): Set<string> {
  const found = new Set<string>();
  let inside: number | null = null;
  for (const row of rows) {
    if (inside !== null && row.depth <= inside) break;
    if (inside !== null && row.kind === 'chapter') found.add(row.id);
    if (inside === null && row.kind === 'chapter' && row.id === id) inside = row.depth;
  }
  return found;
}

/** The sums of the chapter of an order, without the chapters inside it that are orders of their own: work counts in one order. */
function orderSums(rows: readonly ExecutionRow[], chapterId: string, orders: readonly VariationOrder[]): Sums {
  const sums = chapterSums(rows, new Set([chapterId]));
  const inside = chaptersInside(rows, chapterId);
  const own = new Set(orders.map(order => order.chapterId).filter((id): id is string => !!id && inside.has(id)));
  if (own.size === 0) return sums;
  const off = chapterSums(rows, own);
  return { budget: sums.budget - off.budget, toDate: sums.toDate - off.toDate, term: sums.term - off.term };
}

const chapterIds = (orders: readonly VariationOrder[], agreed: boolean | null) =>
  new Set(orders.filter(order => order.chapterId && (agreed === null || !!order.approvedOn === agreed)).map(order => order.chapterId!));

/** How a term stands at the level the client pays at. */
export interface ContractLevel {
  /** The contract sum agreed: the one a locked term kept, or today's. */
  contractSum: number;
  /** The agreed variation orders together, at contract level. */
  variations: number;
  /** Contract sum plus agreed variations. */
  sumAfter: number;
  /** Turns direct costs into contract level. */
  factor: number;
  /** Value of the work up to and including the term; work of orders not agreed is left out. */
  toDate: number;
  /** What the term adds to it. */
  term: number;
  /** Value of the work of agreed orders alone, up to and including the term. */
  variationWork: number;
  /** Chapters of orders not agreed, and of agreed ones. */
  excluded: string[];
  approved: string[];
  /** The orders that count in the term, by id. */
  counted: string[];
}

/** An order at contract level: the amount agreed, or else its chapter in direct costs times the factor. `orders` are all of them, see `orderSums`. */
export function orderAmount(order: VariationOrder, rows: readonly ExecutionRow[], factor: number, orders: readonly VariationOrder[] = []): number {
  if (order.amount !== undefined || !order.chapterId) return order.amount ?? 0;
  return orderSums(rows, order.chapterId, orders).budget * factor;
}

/**
 * The order agreed on a day, or no longer agreed (empty day). An order with a
 * chapter gets its amount fixed that day, as the chapter stands at the factor
 * of the contract, unless it has one already; without the day it lets go of it
 * again, so the chapter sets it once more.
 */
export function agreeOrder(order: VariationOrder, date: string, rows: readonly ExecutionRow[], factor: number, orders: readonly VariationOrder[] = []): VariationOrder {
  const { approvedOn: _day, ...rest } = order;
  if (!date) {
    if (!order.chapterId) return rest;
    const { amount: _amount, ...open } = rest;
    return open;
  }
  const agreed: VariationOrder = { ...rest, approvedOn: date };
  if (order.chapterId && agreed.amount === undefined) agreed.amount = Math.round(orderAmount(order, rows, factor, orders) * 100) / 100;
  return agreed;
}

/** Whether an order counts in a term: agreed, on or before the last day of its period (a term without one takes every agreed order). */
export function orderCounts(order: VariationOrder, periodEnd: string | undefined): boolean {
  return !!order.approvedOn && (!periodEnd || order.approvedOn <= periodEnd);
}

/**
 * The contract sum an open term counts with. With a sum agreed that is the
 * sum; without one `today` is the estimate total, which holds the chapters of
 * the orders too: then it is the share of it without them.
 */
function openContractSum(today: number, estimated: boolean, rows: readonly ExecutionRow[], budget: number, orders: readonly VariationOrder[]): number {
  if (!estimated || budget === 0) return today;
  return today * (budget - chapterSums(rows, chapterIds(orders, null)).budget) / budget;
}

/**
 * The term at contract level. `statement` is the one of the term (see
 * `buildExecutionStatement`), `today` the contract sum an open term counts
 * with and `estimated` whether that is the estimate total for want of an
 * agreed one (see `paymentTermsOf`).
 */
export function contractLevel(data: ExecutionData, termId: string | null, statement: ExecutionStatement, today: number, estimated = false): ContractLevel {
  const index = data.terms.findIndex(term => term.id === termId);
  const lock = data.terms[index]?.locked;
  const { rows, totals } = statement;
  if (lock) {
    const excluded = lock.excluded ?? [];
    const approved = lock.approved ?? [];
    const base = totals.budgetAmount - chapterSums(rows, new Set([...excluded, ...approved])).budget;
    const factor = lock.factor ?? (base !== 0 ? lock.contractSum / base : 0);
    const variations = lock.variations ?? 0;
    const out = chapterSums(rows, new Set(excluded));
    // A lock from before the value was kept: the chapters of its orders at its factor.
    const value = lock.value ?? {
      toDate: (totals.toDateAmount - out.toDate) * factor,
      term: (totals.termAmount - out.term) * factor,
      variationWork: chapterSums(rows, new Set(approved)).toDate * factor,
    };
    return { contractSum: lock.contractSum, variations, sumAfter: lock.contractSum + variations, factor, ...value, excluded, approved, counted: lock.orders ?? [] };
  }
  const orders = data.variations ?? [];
  const periodEnd = data.terms[index]?.periodEnd;
  const counting = orders.filter(order => orderCounts(order, periodEnd));
  // Whether the term before counted an order already: what it was locked with, or the day of agreement against its period.
  const previous = index > 0 ? data.terms[index - 1] : undefined;
  const countedBefore = (order: VariationOrder): boolean => {
    if (!previous) return false;
    const kept = previous.locked;
    if (!kept) return orderCounts(order, previous.periodEnd);
    if (kept.orders) return kept.orders.includes(order.id);
    return order.chapterId ? (kept.approved ?? []).includes(order.chapterId) : orderCounts(order, previous.periodEnd);
  };
  const present = new Set(rows.filter(row => row.kind === 'chapter').map(row => row.id));
  const contractSum = openContractSum(today, estimated, rows, totals.budgetAmount, orders);
  const all = chapterSums(rows, chapterIds(orders, null));
  const base = totals.budgetAmount - all.budget;
  const factor = base !== 0 ? contractSum / base : 0;
  // The contract work at the factor; the work of an order in step with its amount.
  let toDate = (totals.toDateAmount - all.toDate) * factor;
  let term = (totals.termAmount - all.term) * factor;
  let variations = 0, variationWork = 0;
  for (const order of counting) {
    const amount = orderAmount(order, rows, factor, orders);
    variations += amount;
    // An order that comes in with this term brings all its work so far into it.
    const fresh = index >= 0 && !countedBefore(order);
    let done: number, now: number;
    if (order.chapterId && present.has(order.chapterId)) {
      const chapter = orderSums(rows, order.chapterId, orders);
      const scale = chapter.budget !== 0 ? amount / chapter.budget : factor;
      done = chapter.toDate * scale;
      now = fresh ? done : chapter.term * scale;
    } else {
      // A bare amount (or one whose chapter is gone) is billed whole, in the term the client agreed in.
      done = amount;
      now = fresh ? amount : 0;
    }
    toDate += done;
    term += now;
    variationWork += done;
  }
  const inChapters = (agreed: boolean) => [...new Set(orders.filter(order => order.chapterId && counting.includes(order) === agreed).map(order => order.chapterId!))];
  return {
    contractSum, variations, sumAfter: contractSum + variations, factor, toDate, term, variationWork,
    excluded: inChapters(false), approved: inChapters(true), counted: counting.map(order => order.id),
  };
}

/**
 * The contract as it stands now: the sum agreed, the direct costs of the
 * contract work (chapters of variation orders left out) and every post with
 * its quantity and price. `statement` as for `contractLevel`.
 */
export function makeBaseline(data: ExecutionData, statement: ExecutionStatement, contractSum: number, date: string): ContractBaseline {
  const orders = chapterIds(data.variations ?? [], null);
  const outside = postsInChapters(statement.rows, orders);
  const posts: ContractBaseline['posts'] = {};
  for (const row of statement.rows) {
    if (row.kind === 'post' && !outside.has(row.id)) posts[row.id] = { quantity: row.budgetQuantity, price: row.unitPrice };
  }
  return { date, contractSum, directTotal: statement.totals.budgetAmount - chapterSums(statement.rows, orders).budget, posts };
}

/** The contract can be laid down again only while no term is locked: a locked term counts with it. */
export function canRelayBaseline(data: ExecutionData): boolean {
  return !data.terms.some(term => term.locked);
}

/** The schedule with the contract laid down as it stands now (see `makeBaseline`); refused while a term is locked. */
export function layBaseline(data: ExecutionData, statement: ExecutionStatement, contractSum: number, date: string): ExecutionData {
  if (!canRelayBaseline(data) || !isIsoDate(date)) return data;
  return { ...data, baseline: makeBaseline(data, statement, contractSum, date) };
}

/** The schedule with another list of orders. */
export function setVariations(data: ExecutionData, orders: readonly VariationOrder[]): ExecutionData {
  const list = readVariations(orders);
  const { variations: _before, ...rest } = data;
  return list.length > 0 ? { ...rest, variations: list } : rest;
}

/** The number for a new order: one past the highest number so far, e.g. "MW-03" after "MW-02". */
export function nextVariationNumber(orders: readonly VariationOrder[], prefix: string): string {
  const highest = orders.reduce((max, order) => Math.max(max, Number(/(\d+)\s*$/.exec(order.number)?.[1] ?? 0)), 0);
  return `${prefix}-${String(highest + 1).padStart(2, '0')}`;
}

/** A post that is not as it was in the contract, and in no variation order. */
export interface ContractDeviation {
  id: string;
  code: string;
  description: string;
  unit: string;
  /** Quantity in the contract; null for a post that is new since. */
  before: number | null;
  after: number;
  /** The price is not as in the contract (always so for a new post). */
  priceChanged: boolean;
}

/**
 * Posts that changed since the contract was laid down without belonging to a
 * variation order: new posts, or another quantity or price. Their work counts
 * in the value of the work, so they may be work nobody agreed to yet.
 */
export function contractDeviations(data: ExecutionData, statement: ExecutionStatement): ContractDeviation[] {
  const baseline = data.baseline;
  if (!baseline) return [];
  const inOrders = postsInChapters(statement.rows, chapterIds(data.variations ?? [], null));
  const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  const list: ContractDeviation[] = [];
  for (const row of statement.rows) {
    if (row.kind !== 'post' || inOrders.has(row.id)) continue;
    const before = baseline.posts[row.id];
    if (before && same(before.quantity, row.budgetQuantity) && same(before.price, row.unitPrice)) continue;
    list.push({
      id: row.id, code: row.code, description: row.description, unit: row.unit,
      before: before ? before.quantity : null, after: row.budgetQuantity, priceChanged: !before || !same(before.price, row.unitPrice),
    });
  }
  return list;
}
