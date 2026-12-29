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
 * An order for more of a post of the contract names that post and how much more
 * (`extraOf`): the price of the contract sets its amount, and the estimate
 * stays as it is. What is done of the post past the quantity agreed is the
 * progress of the order, until a share is filled in on the order itself.
 *
 * The contract is laid down (with the first term that is locked)
 * to tell which posts changed since without an order: work added outside an
 * order spreads the contract sum over more work, and a higher price outside an
 * order is not billed more. The sum agreed keeps coming from the contract.
 */
import type { ContractBaseline, CostItem, ExecutionData, ExecutionLock, OrderValue, VariationOrder } from '@/types/costModel';
import type { ExecutionPostRow, ExecutionRow, ExecutionStatement } from './executionStatement';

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
      if (post && finite(post.quantity) && finite(post.price)) {
        const kept = value as Record<string, unknown>;
        const texts = (['code', 'description', 'unit', 'under'] as const).filter(key => typeof kept[key] === 'string' && kept[key]).map(key => [key, kept[key]]);
        posts[id] = { quantity: post.quantity, price: post.price, ...Object.fromEntries(texts) };
      }
    }
  }
  const chapters: NonNullable<ContractBaseline['chapters']> = {};
  if (r.chapters && typeof r.chapters === 'object') {
    for (const [id, value] of Object.entries(r.chapters as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const kept = value as Record<string, unknown>;
      chapters[id] = Object.fromEntries((['code', 'description', 'under'] as const).filter(key => typeof kept[key] === 'string' && kept[key]).map(key => [key, kept[key]]));
    }
  }
  return { date: r.date, contractSum: r.contractSum, directTotal: r.directTotal, posts, ...(Object.keys(chapters).length > 0 ? { chapters } : {}) };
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
    if ((order.droppedId ?? order.chapterId) && order.approvedOn && finite(e.worth)) order.worth = e.worth;
    if (order.chapterId && order.approvedOn && e.prices && typeof e.prices === 'object') {
      const prices = Object.fromEntries(Object.entries(e.prices as Record<string, unknown>).filter((entry): entry is [string, number] => finite(entry[1])));
      if (Object.keys(prices).length > 0) order.prices = prices;
    }
    if (order.chapterId && order.worth !== undefined && finite(e.direct)) order.direct = e.direct;
    if (order.droppedId && finite(e.droppedQuantity) && e.droppedQuantity >= 0) {
      order.droppedQuantity = e.droppedQuantity;
      if (order.approvedOn && finite(e.droppedOf) && e.droppedOf > 0) order.droppedOf = e.droppedOf;
    }
    if (typeof e.extraOf === 'string' && e.extraOf && !order.chapterId && !order.droppedId && !order.less) {
      order.extraOf = e.extraOf;
      if (finite(e.extraQuantity) && e.extraQuantity >= 0) order.extraQuantity = e.extraQuantity;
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

/** Whether a term up to this one says how far the work of an order in the estimate is. */
function orderBooked(data: ExecutionData, index: number, order: VariationOrder, rows: readonly ExecutionRow[]): boolean {
  const ids = [order.chapterId!, ...postsOfOrder(order, rows).map(row => row.id)];
  return data.terms.slice(0, index < 0 ? undefined : index + 1).some(term => ids.some(id => term.quantities[id] !== undefined));
}

/** What the last locked term before this one billed of an order, as a share: its work can be gone from the estimate since. */
function billedShare(data: ExecutionData, index: number, orderId: string): number {
  const earlier = data.terms.slice(0, index < 0 ? undefined : index).flatMap(term => term.locked?.orderValues ?? []).filter(value => value.id === orderId).pop();
  return earlier && earlier.amount > 0 ? earlier.toDate / earlier.amount : 0;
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

/**
 * What of a post the contract pays, and what of it can be extra work, in
 * direct costs. Without a contract laid down a post is either, whole. A post of
 * the contract is paid up to the quantity agreed; what the estimate has more of
 * it by now, and a post that came later, is extra work once an order holds it.
 * `agreed` is what the extra work costs per unit when that was agreed on.
 */
export function splitPost(row: ExecutionRow, agreed?: number): { contract: Sums; extra: Sums } {
  const whole: Sums = { budget: row.budgetAmount, toDate: row.toDateAmount };
  const none: Sums = { budget: 0, toDate: 0 };
  if (row.kind !== 'post' || row.inContract === undefined) return { contract: whole, extra: whole };
  if (!row.inContract) return { contract: none, extra: agreed === undefined ? whole : { budget: row.budgetQuantity * agreed, toDate: row.toDate * agreed } };
  const share = row.budgetQuantity !== 0 ? row.toDate / row.budgetQuantity : 0;
  const contract: Sums = { budget: row.budgetAmount, toDate: row.budgetAmount * Math.min(1, share) };
  const more = (row.estimateQuantity ?? row.budgetQuantity) - row.budgetQuantity;
  if (more * (Math.sign(row.budgetQuantity) || 1) <= 0) return { contract, extra: none };
  const price = agreed ?? row.estimatePrice ?? row.unitPrice;
  return { contract, extra: { budget: more * price, toDate: share > 1 || row.budgetQuantity === 0 ? (row.toDate - row.budgetQuantity) * price : 0 } };
}

/** The work of the estimate split over the orders: every post is in one order at most, the innermost one above it. */
interface OrderWork {
  /** The contract work; the rows that orders for less work drop are part of it. */
  contract: Sums;
  /** Per order id the work of its row; an order whose row is not there has none. Of a post also its quantity, and what was done of it. */
  of: Map<string, Sums & { quantity?: number; done?: number }>;
}

/** What a post costs per unit today. */
const priceNow = (row: ExecutionPostRow) => (row.inContract ? row.estimatePrice : undefined) ?? row.unitPrice;

function orderWork(rows: readonly ExecutionRow[], orders: readonly VariationOrder[]): OrderWork {
  const byRow = new Map<string, VariationOrder>();
  for (const order of orders) {
    const rowId = order.chapterId ?? order.droppedId;
    if (rowId && !byRow.has(rowId)) byRow.set(rowId, order);
  }
  const more = new Map<string, VariationOrder[]>();
  for (const order of orders) if (order.extraOf) more.set(order.extraOf, [...(more.get(order.extraOf) ?? []), order]);
  const work: OrderWork = { contract: { budget: 0, toDate: 0 }, of: new Map() };
  const above: { depth: number; order: VariationOrder | null }[] = [];
  for (const row of rows) {
    while (above.length > 0 && above[above.length - 1].depth >= row.depth) above.pop();
    let order = above[above.length - 1]?.order ?? null;
    const own = byRow.get(row.id);
    // Only contract work can be dropped.
    if (own && (own.chapterId || !order?.chapterId)) {
      order = own;
      work.of.set(own.id, { budget: 0, toDate: 0, ...(row.kind === 'post' ? { quantity: row.budgetQuantity, done: row.toDate } : {}) });
    }
    if (row.kind === 'chapter') { above.push({ depth: row.depth, order }); continue; }
    // More of this post, at the price of the contract: what is done past the quantity agreed fills the agreed orders, the first one first.
    let past = Math.max(0, row.toDate - row.budgetQuantity);
    for (const extra of more.get(row.id) ?? []) {
      const quantity = extra.extraQuantity ?? 0;
      const done = extra.approvedOn ? Math.min(past, quantity) : 0;
      past -= done;
      work.of.set(extra.id, { budget: quantity * row.unitPrice, toDate: done * row.unitPrice });
    }
    // Extra work at the price it had the day the client agreed.
    const { contract, extra } = splitPost(row, order?.prices?.[row.id]);
    const count = (sums: Sums | undefined, part: Sums) => { if (sums) { sums.budget += part.budget; sums.toDate += part.toDate; } };
    if (order) count(work.of.get(order.id), order.chapterId ? extra : contract);
    if (!order?.chapterId || row.inContract) count(work.contract, contract);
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
  /** Those orders with their amounts, for the lines of a report. */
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
  if (order.chapterId || order.extraOf) return order.worth ?? own.budget * factor;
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
  const { approvedOn: day, worth, droppedOf, prices, direct, ...rest } = order;
  const rowId = order.chapterId ?? order.droppedId ?? order.extraOf;
  const row = rowId ? rows.find(candidate => candidate.id === rowId) : undefined;
  const present = !!row;
  const left = order.droppedId ? openQuantity(row) : undefined;
  const { amount: _amount, ...open } = rest;
  // Agreed already: the worth of that day stands, also when the row changed since.
  const kept = day ? { ...(worth !== undefined ? { worth } : {}), ...(droppedOf !== undefined ? { droppedOf } : {}), ...(prices ? { prices } : {}), ...(direct !== undefined ? { direct } : {}) } : {};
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
  // Extra work that has no price in the estimate yet has no amount to agree on: it goes on following the estimate.
  if (present && agreed.amount === undefined && (order.droppedId || proposed !== 0)) agreed.amount = proposed;
  // More of a post at the price of the contract: the amount says it all.
  if (present && !order.extraOf && agreed.worth === undefined) {
    const own = orderWork(rows, orders.some(other => other.id === order.id) ? orders : [order, ...orders]).of.get(order.id);
    if (own && (order.droppedId || own.budget !== 0)) agreed.worth = own.budget * factor;
    if (own && order.chapterId && own.budget !== 0) {
      agreed.direct = own.budget;
      const row = rows.find(candidate => candidate.id === order.chapterId);
      const posts = row?.kind === 'post' ? [row] : postsOfOrder(order, rows);
      agreed.prices = Object.fromEntries(posts.filter(post => priceNow(post) !== 0).map(post => [post.id, priceNow(post)]));
    }
  }
  return agreed;
}

/**
 * The order with another quantity of the post it is about: how much of it is
 * dropped, or how much more there is of it. An amount that was calculated goes
 * along; a typed one is the price agreed, and stays. Without a quantity an
 * agreed order drops what is not done yet. Null when the quantity cannot be:
 * below zero, or more than there is to drop.
 */
export function withOrderQuantity(order: VariationOrder, quantity: number | undefined, rows: readonly ExecutionRow[], factor: number, orders: readonly VariationOrder[] = []): VariationOrder | null {
  const row = order.droppedId ? rows.find(candidate => candidate.id === order.droppedId) : undefined;
  const size = quantity ?? (order.droppedId && order.approvedOn ? openQuantity(row) : undefined);
  if (size !== undefined && size < 0) return null;
  if (order.droppedId) {
    if (size === undefined && order.approvedOn) return null;
    if (size !== undefined && size > (order.droppedOf ?? (row?.kind === 'post' ? row.budgetQuantity : 0))) return null;
  }
  const typed = agreeOrder(order, '', rows, factor, orders).amount;
  const { amount: _amount, droppedQuantity: _dropped, extraQuantity: _extra, ...rest } = order;
  const next: VariationOrder = { ...rest, ...(size !== undefined ? { [order.droppedId ? 'droppedQuantity' : 'extraQuantity']: size } : {}), ...(typed !== undefined ? { amount: typed } : {}) };
  return next.approvedOn ? agreeOrder(next, next.approvedOn, rows, factor, orders) : next;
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
 * when none was ever filled in: nothing of it is done yet.
 */
export function orderShare(data: ExecutionData, index: number, orderId: string): number | undefined {
  for (let at = index < 0 ? data.terms.length - 1 : index; at >= 0; at--) {
    const share = data.terms[at].orderShares?.[orderId];
    if (share !== undefined && Number.isFinite(share)) return share;
  }
  return undefined;
}

/** Whether an order is more of a post of the contract. */
const isMore = (order: VariationOrder, rows: readonly ExecutionRow[]): boolean => !!order.chapterId && rows.some(row => row.id === order.chapterId && row.kind === 'post' && !!row.inContract);

/**
 * Whether the progress of an order is filled in on the order itself: extra work with no work in the estimate to
 * measure by, or work without a price. More of a post of the contract follows that post until it is filled in here.
 */
export function sharedOnOrder(order: VariationOrder, rows: readonly ExecutionRow[]): boolean {
  if (isLessWork(order)) return false;
  return !order.chapterId || isMore(order, rows) || !orderWork(rows, [order]).of.get(order.id)?.budget;
}

/** The posts of the estimate that an order for extra work holds; none when it is only more of a post of the contract. */
export function postsOfOrder(order: VariationOrder, rows: readonly ExecutionRow[]): ExecutionPostRow[] {
  if (!order.chapterId) return [];
  const below = postsInChapters(rows, new Set([order.chapterId]));
  return rows.filter((row): row is ExecutionPostRow => row.kind === 'post' && !row.inContract && (row.id === order.chapterId || below.has(row.id)));
}

/** Whether a row can become extra work: `new` came after the contract, `more` is a post of the contract the estimate has more of now. */
export function extraWorkIn(row: ExecutionRow, rows: readonly ExecutionRow[]): 'new' | 'more' | null {
  if (row.kind === 'post') return row.inContract === false ? 'new' : row.inContract && splitPost(row).extra.budget !== 0 ? 'more' : null;
  const below = postsInChapters(rows, new Set([row.id]));
  const posts = rows.filter((candidate): candidate is ExecutionPostRow => candidate.kind === 'post' && below.has(candidate.id));
  return posts.length > 0 && posts.every(post => post.inContract === false) ? 'new' : null;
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
  // What a locked term before this one counted keeps counting, whatever day is typed since.
  const settled = new Set(data.terms.slice(0, index < 0 ? undefined : index).flatMap(term => term.locked?.orders ?? []));
  // Without an amount an order needs its work in the estimate to be worth something.
  const counting = orders.filter(order => (orderCounts(order, periodEnd) || (!!order.approvedOn && settled.has(order.id))) && (order.amount !== undefined || work.of.has(order.id)));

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
  // Once it is laid down, the sum of that day stands.
  const contractSum = estimated ? data.baseline ? data.baseline.contractSum : (totals.budgetAmount !== 0 ? today * budget / totals.budgetAmount : today) + kept : today;
  const factor = budget !== 0 ? (contractSum - kept) / budget : work.contract.budget !== 0 ? contractSum / work.contract.budget : 0;

  // The contract work at the factor; the work of an order in step with its amount.
  let toDate = done * factor;
  let variations = 0, variationWork = 0, dropped = 0;
  const orderValues: OrderValue[] = [];
  const finished: string[] = [];
  const exactRest = (order: VariationOrder, own: Sums | undefined, amount: number) => (worthKept(order) ?? (own?.budget ?? 0) * factor) + amount;
  /** What is left to bill of dropped work once the order is off it. */
  const restOf = (order: VariationOrder, own: Sums | undefined, amount: number) => {
    const rest = exactRest(order, own, amount);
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
    const value: OrderValue = { id: order.id, number: order.number, description: nameOfOrder(order, rows), amount, toDate: amount };
    if (own && !order.extraOf) value.rowId = order.chapterId ?? order.droppedId;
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
      // The amount is in whole cents and the worth is not: that part of a cent is billed too, or a few orders together leave a cent nobody can bill.
      if (rest === 0) value.toDate += exactRest(order, own, amount);
      variationWork += amount;
      dropped += amount;
      toDate += value.toDate;
      orderValues.push(value);
      continue;
    }
    // Extra work goes by its progress: that of its work in the estimate, or the share filled in on the order itself.
    // It starts at nothing, and never comes to more than was agreed. What the work was worth that day measures it,
    // so work that is added to the estimate later does not take back what was billed.
    // Nothing filled in on its posts yet, for they got their price only later: then what was filled in on the order itself stands.
    const filledIn = (!!order.extraOf || isMore(order, rows)) && orderShare(data, index, order.id) !== undefined;
    const whole = order.direct ?? (order.worth && factor !== 0 ? order.worth / factor : own?.budget ?? 0);
    if (own && whole !== 0 && (own.budget !== 0 || own.toDate !== 0) && !filledIn && (own.toDate !== 0 || (!!order.chapterId && orderBooked(data, index, order, rows)))) {
      // More taken back than was done leaves nothing done, not less than that.
      value.toDate = amount * Math.min(1, Math.max(0, own.toDate / whole));
    } else if (order.chapterId || amount > 0) value.toDate = amount * Math.min(1, Math.max(0, orderShare(data, index, order.id) ?? billedShare(data, index, order.id)));
    toDate += value.toDate;
    variationWork += value.toDate;
    orderValues.push(value);
  }
  // More of a post of the contract is no row of its own: the post itself stays contract work.
  const inside = new Set(rows.filter(row => row.kind === 'post' && row.inContract).map(row => row.id));
  const inChapters = (agreed: boolean) => [...new Set(orders.filter(order => order.chapterId && !inside.has(order.chapterId) && counting.includes(order) === agreed).map(order => order.chapterId!))];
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
    // Dropped after more of it was billed than stays: the order gives that back, so it is no overrun of the row.
    const quantity = kept !== undefined && how !== 'gone' ? Math.min(Math.max(kept, Math.min(row.previous, row.toDate)), row.budgetQuantity) : row.toDate;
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

/**
 * The statement with the contract work only: the work of orders for extra work
 * stands with its order, and a post that came after the contract is still a
 * row, but in none of the sums.
 */
export function withoutExtra(statement: ExecutionStatement, level: Pick<ContractLevel, 'approved' | 'excluded'>): ExecutionStatement {
  const ids = new Set([...level.approved, ...level.excluded]);
  const away = new Set([...ids, ...postsInChapters(statement.rows, ids)]);
  if (away.size === 0 && !statement.rows.some(row => row.kind === 'post' && row.inContract === false)) return statement;
  const totals = { ...statement.totals };
  const rows: ExecutionRow[] = [];
  const above: { row: ExecutionRow; posts: number }[] = [];
  const kept = new Set<string>();
  for (const source of statement.rows) {
    while (above.length > 0 && above[above.length - 1].row.depth >= source.depth) above.pop();
    const row = { ...source };
    if (row.kind === 'chapter') { above.push({ row, posts: 0 }); if (!ids.has(row.id)) rows.push(row); continue; }
    // A post of the contract inside extra work stays where it is.
    const moved = away.has(row.id) && !row.inContract;
    if (moved || row.inContract === false) {
      for (const sums of [totals, ...above.map(entry => entry.row)]) {
        sums.budgetAmount -= row.budgetAmount;
        sums.previousAmount -= row.previousAmount;
        sums.termAmount -= row.termAmount;
        sums.toDateAmount -= row.toDateAmount;
      }
    }
    if (moved) continue;
    rows.push(row);
    for (const entry of above) kept.add(entry.row.id);
  }
  return { ...statement, totals, rows: rows.filter(row => row.kind === 'post' || kept.has(row.id)) };
}

/** A row at the level the client pays at. */
export interface ContractRowValue { budget: number; toDate: number }

/**
 * Every row of a statement at contract level (see `contractLevel`), so the
 * rows add up to the sum after changes and the value of the work: contract
 * work at the factor, the work of an order in step with its amount, work of
 * orders that do not count at nothing. `loose` are the orders without a row,
 * each with the amount its line comes to. `orders` are the ones of the project:
 * the prices agreed on say how an amount is spread over its posts.
 */
export function contractRows(rows: readonly ExecutionRow[], level: ContractLevel, orders: readonly VariationOrder[] = []): { values: Map<string, ContractRowValue>; loose: OrderValue[] } {
  const values = new Map<string, ContractRowValue>();
  const byRow = new Map(level.orderValues.filter(order => order.rowId).map(order => [order.rowId!, order]));
  const prices = new Map(orders.map(order => [order.id, order.prices]));
  const excluded = new Set(level.excluded);
  // The posts of each order first: its amounts are spread over them.
  type OrderOwner = { kind: 'order'; order: OrderValue; amount: number; budget: number; toDate: number; open: number; on: string[] };
  type Owner = { kind: 'contract' } | { kind: 'out' } | OrderOwner;
  const owners: OrderOwner[] = [];
  const contract: Owner = { kind: 'contract' };
  const above: { depth: number; owner: Owner; id: string }[] = [];
  const posts: { row: ExecutionRow; owner: Owner; part: Sums; chapters: string[] }[] = [];
  for (const row of rows) {
    while (above.length > 0 && above[above.length - 1].depth >= row.depth) above.pop();
    let owner = above[above.length - 1]?.owner ?? contract;
    const order = byRow.get(row.id);
    if (order) {
      // Of dropped work the rest is left to bill.
      const own: OrderOwner = { kind: 'order', order, amount: order.rest ?? order.amount, budget: 0, toDate: 0, open: 0, on: [...above.map(entry => entry.id), row.id] };
      owners.push(own);
      owner = own;
    } else if (excluded.has(row.id)) owner = { kind: 'out' };
    if (row.kind === 'chapter') {
      values.set(row.id, { budget: 0, toDate: 0 });
      above.push({ depth: row.depth, owner, id: row.id });
      continue;
    }
    const { contract: agreed, extra } = splitPost(row, owner.kind === 'order' ? prices.get(owner.order.id)?.[row.id] : undefined);
    const dropped = owner.kind === 'order' && owner.order.rest !== undefined;
    const part = owner.kind === 'contract' || dropped ? agreed : extra;
    const chapters = above.map(entry => entry.id);
    if (owner.kind === 'order') { owner.budget += part.budget; owner.toDate += part.toDate; owner.open += Math.max(0, part.budget - part.toDate); }
    posts.push({ row, owner, part, chapters });
    // A post of the contract inside extra work: only what it has more of is extra.
    if (row.kind === 'post' && row.inContract && owner.kind !== 'contract' && !dropped) posts.push({ row, owner: contract, part: agreed, chapters });
  }
  for (const { row, owner, part, chapters } of posts) {
    const value: ContractRowValue = { budget: 0, toDate: 0 };
    if (owner.kind === 'contract') {
      value.budget = part.budget * level.factor;
      value.toDate = part.toDate * level.factor;
    } else if (owner.kind === 'order') {
      const share = owner.budget !== 0 ? part.budget / owner.budget : 0;
      value.toDate = owner.order.toDate * (owner.toDate !== 0 ? part.toDate / owner.toDate : share);
      // Of dropped work what is left over goes to the posts that are not done: none of them comes to more than it has.
      value.budget = owner.order.rest === undefined ? share * owner.amount
        : value.toDate + (owner.amount - owner.order.toDate) * (owner.open !== 0 ? Math.max(0, part.budget - part.toDate) / owner.open : share);
    }
    const before = values.get(row.id);
    values.set(row.id, before ? { budget: before.budget + value.budget, toDate: before.toDate + value.toDate } : value);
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
  return { values, loose: level.orderValues.filter(order => !order.rowId && order.rest !== 0).map(order => ({ ...order, amount: order.rest ?? order.amount })) };
}

/** The chapters above a post as the contract holds them, from the outside in. */
export const contractChapters = (above: readonly ExecutionRow[]): NonNullable<ContractBaseline['chapters']> => Object.fromEntries(above.map(({ id, code, description }, depth) =>
  [id, { ...(code ? { code } : {}), ...(description ? { description } : {}), ...(depth > 0 ? { under: above[depth - 1].id } : {}) }]));

/** A post as the contract holds it. */
export const contractPost = (row: ExecutionPostRow, under: string | undefined): ContractBaseline['posts'][string] => ({
  quantity: row.budgetQuantity, price: row.unitPrice,
  ...(row.code ? { code: row.code } : {}), ...(row.description ? { description: row.description } : {}), ...(row.unit ? { unit: row.unit } : {}), ...(under ? { under } : {}),
});

/**
 * The contract as it stands now: the sum agreed, the direct costs of the
 * contract work (that of orders for extra work left out) and every post with
 * its quantity and price. `statement` as for `contractLevel`, of an estimate
 * without a contract laid down (see `layContract`).
 */
export function makeBaseline(data: ExecutionData, statement: ExecutionStatement, contractSum: number, date: string): ContractBaseline {
  const orders = chapterIds(data.variations ?? []);
  const outside = new Set([...orders, ...postsInChapters(statement.rows, orders)]);
  const posts: ContractBaseline['posts'] = {};
  const chapters: NonNullable<ContractBaseline['chapters']> = {};
  let directTotal = 0;
  const above: ExecutionRow[] = [];
  for (const row of statement.rows) {
    while (above.length > 0 && above[above.length - 1].depth >= row.depth) above.pop();
    if (row.kind === 'chapter') { above.push(row); continue; }
    if (outside.has(row.id)) continue;
    const under = above[above.length - 1]?.id;
    posts[row.id] = contractPost(row, under);
    Object.assign(chapters, contractChapters(above));
    directTotal += row.budgetAmount;
  }
  return { date, contractSum, directTotal, posts, ...(Object.keys(chapters).length > 0 ? { chapters } : {}) };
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

/** What extra work is called: as its work in the estimate. More of a post of the contract has a name of its own. */
function nameOfOrder(order: VariationOrder, rows: readonly { id: string; kind: string; description: string; inContract?: boolean }[]): string {
  const row = order.chapterId ? rows.find(candidate => candidate.id === order.chapterId) : undefined;
  return row && !(row.kind === 'post' && row.inContract) && row.description.trim() ? row.description : order.description;
}

/** The schedule with the orders called after their work in the estimate, so a name changed there shows here. */
export function withOrderNames(data: ExecutionData, items: readonly CostItem[]): ExecutionData {
  if (!data.variations?.some(order => order.chapterId)) return data;
  const linked = new Set(data.variations.map(order => order.chapterId));
  const rows = items.filter(item => linked.has(item.id)).map(item => ({ id: item.id, kind: item.rowType === 'chapter' ? 'chapter' : 'post', description: item.description, inContract: !!data.baseline?.posts[item.id] }));
  const variations = data.variations.map(order => { const description = nameOfOrder(order, rows); return description === order.description ? order : { ...order, description }; });
  return variations.every((order, index) => order === data.variations![index]) ? data : { ...data, variations };
}

/**
 * What changes in the estimate with the orders for extra work: their work
 * there carries the number as its code, unless it has a code of its own, and
 * a new name given to the order is the name of the work.
 */
export function orderItemPatches(before: ExecutionData, after: ExecutionData, items: readonly CostItem[]): { id: string; field: string; value: string }[] {
  const patches: { id: string; field: string; value: string }[] = [];
  const ids = new Set([...(before.variations ?? []), ...(after.variations ?? [])].map(order => order.chapterId).filter(id => id && !before.baseline?.posts[id]));
  for (const item of items) {
    if (!ids.has(item.id)) continue;
    const was = before.variations?.find(order => order.chapterId === item.id);
    const now = after.variations?.find(order => order.chapterId === item.id);
    const code = item.code?.trim() ?? '';
    const number = now?.number.trim() ?? '';
    if ((was ? code !== '' && code === was.number.trim() : code === '') && code !== number) patches.push({ id: item.id, field: 'code', value: number });
    if (was && now && now.id === was.id && now.description.trim() && now.description !== was.description && now.description !== item.description) patches.push({ id: item.id, field: 'description', value: now.description });
  }
  return patches;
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

/** How much more of each post the orders name (see `extraOf`). */
export function extraQuantities(orders: readonly VariationOrder[]): Map<string, number> {
  const found = new Map<string, number>();
  for (const order of orders) if (order.extraOf) found.set(order.extraOf, (found.get(order.extraOf) ?? 0) + (order.extraQuantity ?? 0));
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
 * None of them touches the contract: new work counts once it is extra work,
 * and work that is gone stays in the contract until an order drops it.
 */
export function contractDeviations(data: ExecutionData, statement: ExecutionStatement): ContractDeviation[] {
  if (!data.baseline) return [];
  const rowIds = new Set((data.variations ?? []).map(order => order.chapterId ?? order.droppedId).filter((id): id is string => !!id));
  const inOrders = new Set([...rowIds, ...postsInChapters(statement.rows, rowIds)]);
  // More of a post an order names: up to that quantity the estimate may hold it too.
  const more = extraQuantities(data.variations ?? []);
  const list: ContractDeviation[] = [];
  for (const row of statement.rows) {
    if (row.kind !== 'post' || row.inContract === undefined || inOrders.has(row.id)) continue;
    const own = { id: row.id, code: row.code, description: row.description, unit: row.unit };
    if (!row.inContract) list.push({ ...own, before: null, after: row.budgetQuantity, gone: false, priceChanged: true });
    else if (row.removed) list.push({ ...own, before: row.budgetQuantity, after: 0, gone: true, priceChanged: false });
    else if (row.estimateQuantity !== undefined || row.estimatePrice !== undefined) {
      const added = (row.estimateQuantity ?? row.budgetQuantity) - row.budgetQuantity;
      if (row.estimatePrice === undefined && added > 0 && added <= (more.get(row.id) ?? 0) + 1e-6) continue;
      list.push({ ...own, before: row.budgetQuantity, after: row.estimateQuantity ?? row.budgetQuantity, gone: false, priceChanged: row.estimatePrice !== undefined });
    }
  }
  return list;
}
