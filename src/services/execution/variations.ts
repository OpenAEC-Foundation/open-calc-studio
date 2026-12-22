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
 * An order for less work points at the row of the estimate that is dropped, a
 * chapter or a post. That row is contract work. What it is worth is kept with
 * the order the day the client agrees, so it comes off exactly once, whatever
 * happens to the row afterwards: left alone, cut down or deleted. What is left
 * of it after the order (it was partly done, or dropped in part) is billed by
 * the progress of the row, and at once when the row is gone.
 *
 * The contract is laid down (with the first term that is locked)
 * to tell which posts changed since without an order: work added outside an
 * order spreads the contract sum over more work, and a higher price outside an
 * order is not billed more. The sum agreed keeps coming from the contract.
 */
import type { ContractBaseline, ExecutionData, ExecutionLock, OrderValue, VariationOrder } from '@/types/costModel';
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
    // Work is added or dropped, never both.
    else if (typeof e.droppedId === 'string' && e.droppedId) order.droppedId = e.droppedId;
    if (finite(e.amount)) order.amount = e.amount;
    // An amount below zero without extra work behind it takes off, also once that amount is emptied.
    if ((e.less === true || (order.amount ?? 0) < 0) && !order.chapterId) order.less = true;
    if (isIsoDate(e.approvedOn)) order.approvedOn = e.approvedOn;
    if (order.droppedId && order.approvedOn && finite(e.worth)) order.worth = e.worth;
    if (order.droppedId && finite(e.droppedQuantity) && e.droppedQuantity >= 0) {
      order.droppedQuantity = e.droppedQuantity;
      if (order.approvedOn && finite(e.droppedOf) && e.droppedOf > 0) order.droppedOf = e.droppedOf;
    }
    list.push(order);
  }
  return list;
}

const stringList = (raw: unknown): string[] | undefined =>
  (Array.isArray(raw) ? [...new Set(raw.filter((id): id is string => typeof id === 'string' && !!id))] : undefined);

type LockContract = Pick<ExecutionLock, 'factor' | 'variations' | 'excluded' | 'approved' | 'value' | 'orders' | 'orderValues'>;

/** What a lock kept of the contract and the orders, read from a file; nothing when it kept none. */
export function readLockContract(r: Record<string, unknown>): LockContract {
  const kept: LockContract = {};
  const counted = stringList(r.orders);
  if (counted) kept.orders = counted;
  const value = r.value as Record<string, unknown> | null | undefined;
  if (value && typeof value === 'object' && finite(value.toDate) && finite(value.variationWork)) {
    kept.value = { toDate: value.toDate, variationWork: value.variationWork, ...(finite(value.dropped) ? { dropped: value.dropped } : {}) };
  }
  if (Array.isArray(r.orderValues)) {
    kept.orderValues = r.orderValues.flatMap((entry): OrderValue[] => {
      const e = entry as Record<string, unknown> | null;
      if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !finite(e.amount) || !finite(e.toDate)) return [];
      const text = (raw: unknown) => (typeof raw === 'string' ? raw : '');
      return [{ id: e.id, number: text(e.number), description: text(e.description), amount: e.amount, toDate: e.toDate, ...(finite(e.rest) ? { rest: e.rest } : {}), ...(finite(e.keptQuantity) ? { keptQuantity: e.keptQuantity } : {}), ...(text(e.rowId) ? { rowId: text(e.rowId) } : {}) }];
    });
  }
  if (finite(r.factor) && r.factor > 0) kept.factor = r.factor;
  if (finite(r.variations)) kept.variations = r.variations;
  const excluded = stringList(r.excluded);
  if (excluded?.length) kept.excluded = excluded;
  const approved = stringList(r.approved);
  if (approved?.length) kept.approved = approved;
  return kept;
}

interface Sums { budget: number; toDate: number }

/**
 * The sums of some chapters in a statement. A chapter inside another chosen
 * chapter is counted once, with the outer one. Rows come in the order of the
 * estimate, each chapter followed by what is below it (deeper rows).
 */
export function chapterSums(rows: readonly ExecutionRow[], ids: ReadonlySet<string>): Sums {
  const sums: Sums = { budget: 0, toDate: 0 };
  let inside: number | null = null;
  for (const row of rows) {
    if (inside !== null && row.depth > inside) continue;
    inside = null;
    if (row.kind === 'chapter' && ids.has(row.id)) {
      inside = row.depth;
      sums.budget += row.budgetAmount;
      sums.toDate += row.toDateAmount;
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

/** The work of the estimate split over the orders: every post is in one order at most, the innermost one above it. */
interface OrderWork {
  /** The contract work; the rows that orders for less work drop are part of it. */
  contract: Sums;
  /** Per order id the work of its row; an order whose row is not there has none. Of a post also its quantity, and what was done of it. */
  of: Map<string, Sums & { quantity?: number; done?: number }>;
}

function orderWork(rows: readonly ExecutionRow[], orders: readonly VariationOrder[]): OrderWork {
  const byRow = new Map<string, VariationOrder>();
  for (const order of orders) {
    const rowId = order.chapterId ?? order.droppedId;
    if (rowId && !byRow.has(rowId)) byRow.set(rowId, order);
  }
  const work: OrderWork = { contract: { budget: 0, toDate: 0 }, of: new Map() };
  const above: { depth: number; order: VariationOrder | null }[] = [];
  for (const row of rows) {
    while (above.length > 0 && above[above.length - 1].depth >= row.depth) above.pop();
    let order = above[above.length - 1]?.order ?? null;
    const own = byRow.get(row.id);
    // Extra work is a whole chapter; only contract work can be dropped.
    if (own && (own.chapterId ? row.kind === 'chapter' : !order?.chapterId)) {
      order = own;
      work.of.set(own.id, { budget: 0, toDate: 0, ...(row.kind === 'post' ? { quantity: row.budgetQuantity, done: row.toDate } : {}) });
    }
    if (row.kind === 'chapter') { above.push({ depth: row.depth, order }); continue; }
    for (const sums of [order && work.of.get(order.id), order?.chapterId ? null : work.contract]) {
      if (!sums) continue;
      sums.budget += row.budgetAmount;
      sums.toDate += row.toDateAmount;
    }
  }
  return work;
}

/** Whether an order takes work off the contract. */
export function isLessWork(order: VariationOrder): boolean {
  return !!order.less || !!order.droppedId || (!order.chapterId && (order.amount ?? 0) < 0);
}

const chapterIds = (orders: readonly VariationOrder[]) => new Set(orders.map(order => order.chapterId).filter((id): id is string => !!id));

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
  /** Value of the work of agreed orders alone, up to and including the term; an order for less work is its whole amount. */
  variationWork: number;
  /** The part of that from orders that point at dropped work: zero or less. */
  dropped: number;
  /** Chapters of orders not agreed, and of agreed ones. */
  excluded: string[];
  approved: string[];
  /** The orders that count in the term, by id. */
  counted: string[];
  /** Those orders with their amounts, for the lines of a report; dropped work that left the estimate and leaves nothing to bill is not in it. */
  orderValues: OrderValue[];
  /** Rows of agreed orders for less work with nothing left to bill: there is no progress to fill in any more, in no open term. */
  finished: string[];
}

/**
 * How much of a dropped post goes, as a share of the post (0 to 1); undefined
 * when no quantity says so: then it is what was not done yet, or what the
 * amount agreed comes to.
 */
function droppedShare(order: VariationOrder, own: { quantity?: number } | undefined): number | undefined {
  const whole = order.droppedOf ?? own?.quantity;
  if (order.droppedQuantity === undefined || !whole) return undefined;
  return Math.min(1, Math.max(0, order.droppedQuantity / whole));
}

/** An order at contract level: the amount agreed, or else that of its work. Dropped work counts for its quantity, or for what was not done yet. */
function amountOf(order: VariationOrder, work: OrderWork, factor: number): number {
  if (order.amount !== undefined) return order.amount;
  const own = work.of.get(order.id);
  if (!own) return 0;
  if (order.chapterId) return own.budget * factor;
  const worth = order.worth ?? own.budget * factor;
  const share = droppedShare(order, own);
  // More done than there was to do leaves nothing to drop; it is no extra work.
  const value = share !== undefined ? -share * worth : own.toDate * factor - worth;
  return (worth >= 0 ? Math.min(0, value) : Math.max(0, value)) || 0;
}

/** The quantity of a post that is not done yet: what an order drops of it when nothing else is filled in. */
export function openQuantity(row: ExecutionRow | undefined): number | undefined {
  if (row?.kind !== 'post' || row.budgetQuantity <= 0) return undefined;
  // Without the dust of subtracting.
  return Math.max(0, Math.round((row.budgetQuantity - row.toDate) * 1e6) / 1e6);
}

/** The amount of an order (see `amountOf`). `orders` are all of them: work counts in one order. */
export function orderAmount(order: VariationOrder, rows: readonly ExecutionRow[], factor: number, orders: readonly VariationOrder[] = []): number {
  const all = orders.some(other => other.id === order.id) ? orders.map(other => (other.id === order.id ? order : other)) : [order, ...orders];
  return amountOf(order, orderWork(rows, all), factor);
}

const cents = (value: number) => Math.round(value * 100) / 100;

/**
 * The order agreed on a day, or no longer agreed (empty day). An order with
 * work in the estimate gets its amount fixed that day, as the work stands at
 * the factor of the contract, unless it has one already. Without the day it
 * lets go of that amount again, so the work sets it once more; a price typed
 * by hand stays. Work that is no longer in the estimate has no amount to fix:
 * then it has to be typed. Of dropped work the worth is kept as well, and of
 * a dropped post the quantity that goes.
 */
export function agreeOrder(order: VariationOrder, date: string, rows: readonly ExecutionRow[], factor: number, orders: readonly VariationOrder[] = []): VariationOrder {
  const { approvedOn: day, worth, droppedOf, ...rest } = order;
  const rowId = order.chapterId ?? order.droppedId;
  const row = rowId ? rows.find(candidate => candidate.id === rowId) : undefined;
  const present = !!row;
  const left = order.droppedId ? openQuantity(row) : undefined;
  const { amount: _amount, ...open } = rest;
  // Agreed already: the worth of that day stands, also when the row changed since.
  const kept = day ? { ...(worth !== undefined ? { worth } : {}), ...(droppedOf !== undefined ? { droppedOf } : {}) } : {};
  const proposed = present ? cents(orderAmount({ ...open, ...kept }, rows, factor, orders)) : undefined;
  if (!date) {
    const back = present && rest.amount === proposed ? open : rest;
    if (back.droppedQuantity === undefined || back.droppedQuantity !== left) return back;
    // As much as is not done yet: nobody has to have typed that.
    const { droppedQuantity: _quantity, ...follows } = back;
    return follows;
  }
  const agreed: VariationOrder = { ...rest, approvedOn: date, ...kept };
  if (left !== undefined && row?.kind === 'post' && agreed.droppedOf === undefined) {
    // Agreed before without a quantity: then the amount says how much, and that stays.
    if (agreed.droppedQuantity === undefined && !day) agreed.droppedQuantity = left;
    if (agreed.droppedQuantity !== undefined) agreed.droppedOf = row.budgetQuantity;
  }
  if (present && agreed.amount === undefined) agreed.amount = proposed;
  if (present && order.droppedId && agreed.worth === undefined) {
    const own = orderWork(rows, orders.some(other => other.id === order.id) ? orders : [order, ...orders]).of.get(order.id);
    if (own) agreed.worth = own.budget * factor;
  }
  return agreed;
}

/** Whether an order counts in a term: agreed, on or before the last day of its period (a term without one takes every agreed order). */
export function orderCounts(order: VariationOrder, periodEnd: string | undefined): boolean {
  return !!order.approvedOn && (!periodEnd || order.approvedOn <= periodEnd);
}

/**
 * The first term an order counts in, as its place in the list; null when it
 * counts in none of them (not agreed, or agreed after the last one). A locked
 * term counts what it counted that day.
 */
export function countsFrom(data: ExecutionData, order: VariationOrder): number | null {
  if (!order.approvedOn) return null;
  const at = data.terms.findIndex(({ locked, periodEnd }) => {
    if (!locked) return orderCounts(order, periodEnd);
    if (locked.orders || locked.value) return !!locked.orders?.includes(order.id);
    return order.chapterId ? !!locked.approved?.includes(order.chapterId) : orderCounts(order, periodEnd);
  });
  return at < 0 ? null : at;
}

/**
 * How far a variation order without work in the estimate is, up to and
 * including the term at `index` (the latest term when it is not one of the
 * list): the share filled in there, or the latest one before it. Undefined
 * when none was ever filled in: the order is then billed whole.
 */
export function orderShare(data: ExecutionData, index: number, orderId: string): number | undefined {
  for (let at = index < 0 ? data.terms.length - 1 : index; at >= 0; at--) {
    const share = data.terms[at].orderShares?.[orderId];
    if (share !== undefined && Number.isFinite(share)) return share;
  }
  return undefined;
}

/** Whether the progress of an order is filled in on the order itself: extra work with no work in the estimate to measure by. */
export function sharedOnOrder(order: VariationOrder, rows: readonly ExecutionRow[]): boolean {
  if (isLessWork(order)) return false;
  return !order.chapterId || !rows.some(row => row.id === order.chapterId);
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
    const value: NonNullable<ExecutionLock['value']> = lock.value ?? {
      toDate: (totals.toDateAmount - out.toDate) * factor,
      variationWork: chapterSums(rows, new Set(approved)).toDate * factor,
    };
    return {
      contractSum: lock.contractSum, variations, sumAfter: lock.contractSum + variations, factor, ...value, dropped: value.dropped ?? 0, excluded, approved,
      counted: lock.orders ?? [], orderValues: lock.orderValues ?? [], finished: [],
    };
  }
  const orders = data.variations ?? [];
  const periodEnd = data.terms[index]?.periodEnd;
  const work = orderWork(rows, orders);
  // Without an amount an order needs its work in the estimate to be worth something.
  const counting = orders.filter(order => orderCounts(order, periodEnd) && (order.amount !== undefined || work.of.has(order.id)));

  // Agreed dropped work stands apart from the contract work that goes on, at the worth it had that day,
  // so a row that is cut down or deleted does not shift the sum to the other posts.
  const drops = orders.filter(order => order.droppedId && order.approvedOn);
  const worthKept = (order: VariationOrder): number | undefined =>
    order.worth ?? (work.of.has(order.id) || !counting.includes(order) ? undefined : -(order.amount ?? 0));
  let kept = 0, budget = work.contract.budget, done = work.contract.toDate;
  for (const order of drops) {
    const own = work.of.get(order.id);
    done -= own?.toDate ?? 0;
    const worth = worthKept(order);
    if (worth === undefined) continue;
    kept += worth;
    budget -= own?.budget ?? 0;
  }
  // Subtracting leaves floating-point noise when nothing else is left.
  if (Math.abs(budget) < 1e-9 * Math.abs(work.contract.budget)) budget = 0;
  // Without an agreed sum `today` is the estimate total, which holds the chapters of the orders too: the contract is the share without them.
  const contractSum = estimated ? (totals.budgetAmount !== 0 ? today * budget / totals.budgetAmount : today) + kept : today;
  const factor = budget !== 0 ? (contractSum - kept) / budget : work.contract.budget !== 0 ? contractSum / work.contract.budget : 0;

  // The contract work at the factor; the work of an order in step with its amount.
  let toDate = done * factor;
  let variations = 0, variationWork = 0, dropped = 0;
  const orderValues: OrderValue[] = [];
  const finished: string[] = [];
  /** What is left to bill of dropped work once the order is off it. */
  const restOf = (order: VariationOrder, own: Sums | undefined, amount: number) => {
    const rest = (worthKept(order) ?? (own?.budget ?? 0) * factor) + amount;
    // The amount is in whole cents, the worth is not.
    return Math.abs(rest) < 0.006 ? 0 : rest;
  };
  /** Of a post dropped by its quantity: what the part that stays is worth. */
  const staysOf = (order: VariationOrder, own: Sums & { quantity?: number }): number | undefined => {
    const share = droppedShare(order, own);
    const worth = worthKept(order) ?? own.budget * factor;
    if (share === undefined || own.budget === 0 || worth <= 0) return undefined;
    const stays = (1 - share) * worth;
    return Math.abs(stays) < 0.006 ? 0 : stays;
  };
  for (const order of drops) {
    const own = work.of.get(order.id);
    if (own && (staysOf(order, own) ?? restOf(order, own, amountOf(order, work, factor))) <= 0) finished.push(order.droppedId!);
    // Agreed after this term: up to then it is work like any other.
    if (own && !counting.includes(order)) toDate += own.toDate * factor;
  }
  for (const order of counting) {
    const amount = amountOf(order, work, factor);
    variations += amount;
    const own = work.of.get(order.id);
    const value: OrderValue = { id: order.id, number: order.number, description: order.description, amount, toDate: amount };
    if (own) value.rowId = order.chapterId ?? order.droppedId;
    if (order.droppedId) {
      const rest = restOf(order, own, amount);
      value.rest = rest;
      const stays = own && staysOf(order, own);
      if (own && stays !== undefined) {
        // What stays goes by its progress. Dropped for another price than it was worth: that difference is billed at once.
        const extra = rest - stays;
        value.toDate = Math.min(stays, own.toDate * factor) + (Math.abs(extra) < 0.006 ? 0 : extra);
        value.keptQuantity = Math.max(0, Math.round(((order.droppedOf ?? own.quantity!) - order.droppedQuantity!) * 1e6) / 1e6);
      } else value.toDate = own && own.budget !== 0 && rest > 0 ? Math.min(rest, own.toDate * factor) : rest;
      variationWork += amount;
      dropped += amount;
      toDate += value.toDate;
      if (own || rest !== 0) orderValues.push(value);
      continue;
    }
    // Extra work goes by its progress: that of its work in the estimate, or the share filled in on the order itself.
    // Without either it is billed whole, in the term the client agreed in.
    if (own && (own.budget !== 0 || amount === 0)) value.toDate = own.toDate * (own.budget !== 0 ? amount / own.budget : factor);
    else if (amount > 0) value.toDate = amount * (orderShare(data, index, order.id) ?? 1);
    toDate += value.toDate;
    variationWork += value.toDate;
    orderValues.push(value);
  }
  const inChapters = (agreed: boolean) => [...new Set(orders.filter(order => order.chapterId && counting.includes(order) === agreed).map(order => order.chapterId!))];
  return {
    contractSum, variations, sumAfter: contractSum + variations, factor, toDate, variationWork, dropped,
    excluded: inChapters(false), approved: inChapters(true), counted: counting.map(order => order.id), orderValues, finished,
  };
}

/**
 * The statement with the dropped work of the orders that count taken out of
 * what was budgeted, so what is left to do is what there is left to do. A post
 * dropped in part keeps the quantity that stays; a row dropped whole keeps its
 * own figures, to read, and is in none of the sums above it.
 */
export function withoutDropped(statement: ExecutionStatement, level: Pick<ContractLevel, 'orderValues' | 'factor'>): ExecutionStatement {
  const drops = new Map(level.orderValues.filter(order => order.rest !== undefined && order.rowId).map(order => [order.rowId!, order]));
  if (drops.size === 0) return statement;
  const rows = statement.rows.map(row => ({ ...row }));
  const totals = { ...statement.totals };
  const above: { row: ExecutionRow; how: 'gone' | 'done' | null }[] = [];
  for (const row of rows) {
    while (above.length > 0 && above[above.length - 1].row.depth >= row.depth) above.pop();
    let how = above[above.length - 1]?.how ?? null;
    const order = drops.get(row.id);
    let kept: number | undefined;
    if (order && !how) {
      kept = order.keptQuantity;
      if (kept !== undefined ? kept <= 0 : order.rest! < 0.006) how = 'gone';
      // Dropped as far as it was not done: what was done is all there is.
      else if (kept === undefined && order.rest! <= row.toDateAmount * level.factor + 0.006) how = 'done';
    }
    if (how === 'gone') row.gone = true;
    if (row.kind === 'chapter') { above.push({ row, how }); continue; }
    if (!how && kept === undefined) continue;
    const quantity = kept !== undefined && how !== 'gone' ? Math.min(kept, row.budgetQuantity) : row.toDate;
    const less = row.budgetAmount - quantity * row.unitPrice;
    if (how !== 'gone' && quantity !== row.budgetQuantity) {
      row.ofQuantity = row.budgetQuantity;
      row.budgetQuantity = quantity;
      row.budgetAmount -= less;
    }
    for (const chapter of above) if (chapter.how !== 'gone') chapter.row.budgetAmount -= less;
    totals.budgetAmount -= less;
  }
  return { ...statement, rows, totals };
}

/** A row at the level the client pays at. */
export interface ContractRowValue { budget: number; toDate: number }

/**
 * Every row of a statement at contract level (see `contractLevel`), so the
 * rows add up to the sum after changes and the value of the work: contract
 * work at the factor, the work of an order in step with its amount, work of
 * orders that do not count at nothing. `loose` are the orders without a row,
 * each with the amount its line comes to.
 */
export function contractRows(rows: readonly ExecutionRow[], level: ContractLevel): { values: Map<string, ContractRowValue>; loose: OrderValue[] } {
  const values = new Map<string, ContractRowValue>();
  const byRow = new Map(level.orderValues.filter(order => order.rowId).map(order => [order.rowId!, order]));
  const excluded = new Set(level.excluded);
  const approved = new Set(level.approved);
  // The posts of each order first: its amounts are spread over them.
  type OrderOwner = { kind: 'order'; order: OrderValue; amount: number; budget: number; toDate: number; open: number; on: string[] };
  type Owner = { kind: 'contract' } | { kind: 'out' } | OrderOwner;
  const owners: OrderOwner[] = [];
  const contract: Owner = { kind: 'contract' };
  const above: { depth: number; owner: Owner; id: string }[] = [];
  const posts: { row: ExecutionRow; owner: Owner; chapters: string[] }[] = [];
  for (const row of rows) {
    while (above.length > 0 && above[above.length - 1].depth >= row.depth) above.pop();
    let owner = above[above.length - 1]?.owner ?? contract;
    const order = byRow.get(row.id);
    if (order) {
      // Of dropped work the rest is left to bill.
      const own: OrderOwner = { kind: 'order', order, amount: approved.has(row.id) ? order.amount : order.rest ?? order.toDate, budget: 0, toDate: 0, open: 0, on: [...above.map(entry => entry.id), row.id] };
      owners.push(own);
      owner = own;
    } else if (excluded.has(row.id)) owner = { kind: 'out' };
    if (row.kind === 'chapter') {
      values.set(row.id, { budget: 0, toDate: 0 });
      above.push({ depth: row.depth, owner, id: row.id });
      continue;
    }
    if (owner.kind === 'order') { owner.budget += row.budgetAmount; owner.toDate += row.toDateAmount; owner.open += Math.max(0, row.budgetAmount - row.toDateAmount); }
    posts.push({ row, owner, chapters: above.map(entry => entry.id) });
  }
  for (const { row, owner, chapters } of posts) {
    const value: ContractRowValue = { budget: 0, toDate: 0 };
    if (owner.kind === 'contract') {
      value.budget = row.budgetAmount * level.factor;
      value.toDate = row.toDateAmount * level.factor;
    } else if (owner.kind === 'order') {
      const share = owner.budget !== 0 ? row.budgetAmount / owner.budget : 0;
      value.toDate = owner.order.toDate * (owner.toDate !== 0 ? row.toDateAmount / owner.toDate : share);
      // Of dropped work what is left over goes to the posts that are not done: none of them comes to more than it has.
      value.budget = owner.order.rest === undefined ? share * owner.amount
        : value.toDate + (owner.amount - owner.order.toDate) * (owner.open !== 0 ? Math.max(0, row.budgetAmount - row.toDateAmount) / owner.open : share);
    }
    values.set(row.id, value);
    for (const id of chapters) {
      const chapter = values.get(id)!;
      chapter.budget += value.budget;
      chapter.toDate += value.toDate;
    }
  }
  // Work without prices has nothing to spread the order over: it stands on the row itself.
  for (const { order, amount, budget, toDate, on } of owners) {
    if (budget !== 0) continue;
    for (const id of on) {
      const value = values.get(id)!;
      value.budget += amount;
      if (toDate === 0) value.toDate += order.toDate;
    }
  }
  return { values, loose: level.orderValues.filter(order => !order.rowId).map(order => ({ ...order, amount: order.rest ?? order.amount })) };
}

/**
 * The contract as it stands now: the sum agreed, the direct costs of the
 * contract work (chapters of variation orders left out) and every post with
 * its quantity and price. `statement` as for `contractLevel`.
 */
export function makeBaseline(data: ExecutionData, statement: ExecutionStatement, contractSum: number, date: string): ContractBaseline {
  const orders = chapterIds(data.variations ?? []);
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

/**
 * The rows that belong to a variation order already: the row of each order,
 * what stands under it and the chapters above it. Work belongs to one order.
 */
export function rowsOfOrders(rows: readonly ExecutionRow[], orders: readonly VariationOrder[]): Set<string> {
  const own = new Set(orders.map(order => order.chapterId ?? order.droppedId).filter((id): id is string => !!id));
  const found = new Set([...own, ...postsInChapters(rows, own)]);
  const above: ExecutionRow[] = [];
  for (const row of rows) {
    while (above.length > 0 && above[above.length - 1].depth >= row.depth) above.pop();
    if (own.has(row.id)) for (const chapter of above) found.add(chapter.id);
    if (row.kind === 'chapter') above.push(row);
  }
  return found;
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
  /** In the contract, and no longer in the estimate. */
  gone: boolean;
  /** The price is not as in the contract (always so for a new post). */
  priceChanged: boolean;
}

/**
 * Posts that changed since the contract was laid down without belonging to a
 * variation order: new posts, another quantity or price, or no longer there.
 * New work counts in the value of the work, so it may be work nobody agreed to
 * yet; a post that is gone spreads the contract sum over the ones left.
 */
export function contractDeviations(data: ExecutionData, statement: ExecutionStatement): ContractDeviation[] {
  const baseline = data.baseline;
  if (!baseline) return [];
  const orders = data.variations ?? [];
  const rowIds = new Set(orders.map(order => order.chapterId ?? order.droppedId).filter((id): id is string => !!id));
  const inOrders = new Set([...rowIds, ...postsInChapters(statement.rows, rowIds)]);
  const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  const list: ContractDeviation[] = [];
  for (const row of statement.rows) {
    if (row.kind !== 'post' || inOrders.has(row.id)) continue;
    const before = baseline.posts[row.id];
    if (before && same(before.quantity, row.budgetQuantity) && same(before.price, row.unitPrice)) continue;
    list.push({
      id: row.id, code: row.code, description: row.description, unit: row.unit,
      before: before ? before.quantity : null, after: row.budgetQuantity, gone: false, priceChanged: !before || !same(before.price, row.unitPrice),
    });
  }
  // Posts that are gone: their name is in a term that was locked with them.
  const present = new Set(statement.rows.map(row => row.id));
  const known = new Map(data.terms.flatMap(term => term.locked?.rows ?? []).map(row => [row.id, row]));
  for (const [id, before] of Object.entries(baseline.posts)) {
    if (present.has(id) || same(before.quantity * before.price, 0)) continue;
    const seen = new Set<string>();
    let above: string | undefined = id;
    while (above && !seen.has(above) && !rowIds.has(above)) { seen.add(above); above = known.get(above)?.under; }
    if (above && rowIds.has(above)) continue;
    const row = known.get(id);
    list.push({ id, code: row?.code ?? '', description: row?.description ?? '', unit: row?.unit ?? '', before: before.quantity, after: 0, gone: true, priceChanged: false });
  }
  return list;
}
