/**
 * Meer- en minderwerk (issue #46): the contract as agreed, and the variation
 * orders on top of it.
 *
 * The contract sum is spread over the contract work: everything in the
 * estimate outside the chapters of variation orders. A variation order either
 * holds a chapter of the estimate (the work is priced and booked there like
 * any other work, at the same factor) or is a bare amount (e.g. work that is
 * dropped). Only orders the client agreed count: an agreed order adds to the
 * sum after changes, and the work of a chapter whose order is not agreed yet
 * stays out of the value of the work.
 *
 * The contract is laid down (by hand, or with the first term that is locked)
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
    else if (finite(e.amount)) order.amount = e.amount;
    if (isIsoDate(e.approvedOn)) order.approvedOn = e.approvedOn;
    list.push(order);
  }
  return list;
}

const stringList = (raw: unknown): string[] | undefined =>
  (Array.isArray(raw) ? [...new Set(raw.filter((id): id is string => typeof id === 'string' && !!id))] : undefined);

/** What a lock kept of the contract and the orders, read from a file; nothing when it kept none. */
export function readLockContract(r: Record<string, unknown>): Pick<ExecutionLock, 'factor' | 'variations' | 'excluded' | 'approved'> {
  const kept: Pick<ExecutionLock, 'factor' | 'variations' | 'excluded' | 'approved'> = {};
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
}

/** An order at contract level: its chapter in direct costs times the factor, or its bare amount. */
export function orderAmount(order: VariationOrder, rows: readonly ExecutionRow[], factor: number): number {
  if (!order.chapterId) return order.amount ?? 0;
  return chapterSums(rows, new Set([order.chapterId])).budget * factor;
}

/**
 * The term at contract level. `statement` is the one of the term (see
 * `buildExecutionStatement`), `today` the contract sum an open term counts
 * with (see `paymentTermsOf`).
 */
export function contractLevel(data: ExecutionData, termId: string | null, statement: ExecutionStatement, today: number): ContractLevel {
  const lock = data.terms.find(term => term.id === termId)?.locked;
  const { rows, totals } = statement;
  let contractSum: number, factor: number, variations: number, excluded: string[], approved: string[];
  if (lock) {
    contractSum = lock.contractSum;
    excluded = lock.excluded ?? [];
    approved = lock.approved ?? [];
    const base = totals.budgetAmount - chapterSums(rows, new Set([...excluded, ...approved])).budget;
    factor = lock.factor ?? (base !== 0 ? contractSum / base : 0);
    variations = lock.variations ?? 0;
  } else {
    const orders = data.variations ?? [];
    excluded = [...chapterIds(orders, false)];
    approved = [...chapterIds(orders, true)];
    contractSum = today;
    const base = totals.budgetAmount - chapterSums(rows, chapterIds(orders, null)).budget;
    factor = base !== 0 ? contractSum / base : 0;
    variations = orders.filter(order => order.approvedOn).reduce((sum, order) => sum + orderAmount(order, rows, factor), 0);
  }
  const out = chapterSums(rows, new Set(excluded));
  return {
    contractSum, variations, sumAfter: contractSum + variations, factor,
    toDate: (totals.toDateAmount - out.toDate) * factor,
    term: (totals.termAmount - out.term) * factor,
    variationWork: chapterSums(rows, new Set(approved)).toDate * factor,
    excluded, approved,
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
    list.push({ id: row.id, code: row.code, description: row.description, unit: row.unit, before: before ? before.quantity : null, after: row.budgetQuantity });
  }
  return list;
}
