/**
 * Execution statement (issue #46, step 2): the work carried out per term, per
 * post, next to the estimate.
 *
 * The quantities live in `schedule.execution`, apart from the items, so the
 * estimate itself never changes. This file reads that data tolerantly, changes
 * it (always a new object) and builds the statement the screen shows.
 *
 * A locked term (issue #142) carries the estimate as it stood when it was
 * locked; its statement is drawn from that copy, and it refuses changes.
 */
import type { ContractBaseline, CostItem, ExecutionData, ExecutionLock, ExecutionLockRow, ExecutionTerm, MeasurementLine, PaymentMilestone, PaymentTerms, VariationOrder } from '@/types/costModel';
import { measurementSum } from '@/services/measurement/measurementLines';
import { localIsoDate, parseLocalIsoDate } from '@/utils/localDate';
import { canRelayBaseline, contractChapters, contractLevel, contractPost, countsFrom, layBaseline, makeBaseline, postsInChapters, readBaseline, readLockContract, readVariations, withoutDropped, withoutExtra, type ContractLevel } from './variations';

const NONE: ExecutionData = { terms: [] };

/** A real calendar day written as YYYY-MM-DD ("2026-02-30" is not one). */
const isIsoDate = (value: unknown): value is string => typeof value === 'string' && parseLocalIsoDate(value) !== null;

/** The day after an ISO date. */
export function dayAfter(date: string): string {
  const next = parseLocalIsoDate(date);
  if (!next) return date;
  next.setDate(next.getDate() + 1);
  return localIsoDate(next);
}

/** A period that starts after it ends; an open side is never wrong. */
export function periodReversed(term: Pick<ExecutionTerm, 'periodStart' | 'periodEnd'>): boolean {
  return !!term.periodStart && !!term.periodEnd && term.periodStart > term.periodEnd;
}

/**
 * A term whose period begins on or before the day an earlier term ended: the
 * same days would be settled twice. Terms without dates are left alone.
 */
export function periodOverlapsEarlier(data: ExecutionData, termId: string): boolean {
  const index = data.terms.findIndex(term => term.id === termId);
  const start = index < 0 ? undefined : data.terms[index].periodStart ?? data.terms[index].periodEnd;
  if (!start) return false;
  return data.terms.slice(0, index).some(earlier => { const end = earlier.periodEnd ?? earlier.periodStart; return !!end && end >= start; });
}

/**
 * The period a new term starts with: from the day after the latest term ended
 * up to today. Without an earlier end date the start stays open; when that
 * start lies after today (two terms on one day) the end stays open.
 */
export function nextPeriod(data: ExecutionData, today: string): { periodStart?: string; periodEnd?: string } {
  const lastEnd = [...data.terms].reverse().find(term => term.periodEnd)?.periodEnd;
  const periodStart = lastEnd ? dayAfter(lastEnd) : undefined;
  return periodStart && periodStart > today ? { periodStart } : { periodStart, periodEnd: today };
}

/** The copy of the estimate a locked term carries; anything unreadable reads as "not locked". */
/** Stored measurement lines of a term: a description and the four cells, nothing else. */
function readLines(raw: unknown): MeasurementLine[] {
  if (!Array.isArray(raw)) return [];
  const cell = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
  const seen = new Set<string>();
  const lines: MeasurementLine[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.id !== 'string' || !e.id || seen.has(e.id)) continue;
    seen.add(e.id);
    lines.push({ id: e.id, description: typeof e.description === 'string' ? e.description : '', count: cell(e.count), length: cell(e.length), width: cell(e.width), height: cell(e.height) });
  }
  return lines;
}

/** A stored milestone schedule; entries without an id, or with one seen before, are left out. */
export function readMilestones(raw: unknown): PaymentMilestone[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const list: PaymentMilestone[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.id !== 'string' || !e.id || seen.has(e.id)) continue;
    seen.add(e.id);
    const percent = typeof e.percent === 'number' && Number.isFinite(e.percent) ? Math.min(100, Math.max(0, e.percent)) : 0;
    list.push({ id: e.id, description: typeof e.description === 'string' ? e.description : '', percent });
  }
  return list;
}

/** The share of the contract sum the milestones cover together, in percent: 100 when the schedule is complete. */
export function milestonesTotal(milestones: readonly PaymentMilestone[] | undefined): number {
  // The sum must not show floating-point dust.
  return Math.round((milestones ?? []).reduce((sum, milestone) => sum + milestone.percent, 0) * 1e6) / 1e6;
}

function readLock(raw: unknown): ExecutionLock | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!isIsoDate(r.date) || !Array.isArray(r.rows)) return undefined;
  const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  const string = (value: unknown) => (typeof value === 'string' ? value : '');
  /** A depth or a count: whole and not below zero, whatever the file holds. */
  const count = (value: unknown) => Math.max(0, Math.trunc(number(value)));
  const rows: ExecutionLockRow[] = [];
  const seen = new Set<string>();
  for (const entry of r.rows) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.id !== 'string' || !e.id || seen.has(e.id) || (e.kind !== 'chapter' && e.kind !== 'post')) continue;
    seen.add(e.id);
    const row: ExecutionLockRow = { kind: e.kind, id: e.id, depth: count(e.depth), code: string(e.code), description: string(e.description) };
    if (typeof e.under === 'string' && e.under) row.under = e.under;
    if (e.kind === 'post') Object.assign(row, { unit: string(e.unit), quantity: number(e.quantity), price: number(e.price), amount: number(e.amount), ...(typeof e.inContract === 'boolean' ? { inContract: e.inContract } : {}) });
    rows.push(row);
  }
  const lock: ExecutionLock = {
    date: r.date, contractSum: number(r.contractSum), retentionPercent: Math.min(100, Math.max(0, number(r.retentionPercent))),
    advancePayment: Math.max(0, number(r.advancePayment)), vatShare: Math.max(0, number(r.vatShare)), rows, missing: count(r.missing),
  };
  if (typeof r.vatPercent === 'number' && Number.isFinite(r.vatPercent) && r.vatPercent > 0) lock.vatPercent = r.vatPercent;
  const milestones = readMilestones(r.milestones);
  if (milestones.length > 0) lock.milestones = milestones;
  Object.assign(lock, readLockContract(r));
  return lock;
}

function readTerm(raw: unknown, seen: Set<string>): ExecutionTerm | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) return null;
  seen.add(r.id);
  const quantities: Record<string, number> = {};
  if (r.quantities && typeof r.quantities === 'object') {
    for (const [itemId, value] of Object.entries(r.quantities as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value) && value !== 0) quantities[itemId] = value;
    }
  }
  const term: ExecutionTerm = { id: r.id, description: typeof r.description === 'string' ? r.description : '', quantities };
  if (typeof r.number === 'number' && Number.isInteger(r.number) && r.number > 0) term.number = r.number;
  if (isIsoDate(r.periodStart)) term.periodStart = r.periodStart;
  if (isIsoDate(r.periodEnd)) term.periodEnd = r.periodEnd;
  if (r.lines && typeof r.lines === 'object' && !Array.isArray(r.lines)) {
    const lines: Record<string, MeasurementLine[]> = {};
    for (const [itemId, value] of Object.entries(r.lines as Record<string, unknown>)) {
      const read = readLines(value);
      if (read.length > 0) lines[itemId] = read;
    }
    if (Object.keys(lines).length > 0) term.lines = lines;
  }
  if (Array.isArray(r.milestones)) {
    const ids = [...new Set(r.milestones.filter((id): id is string => typeof id === 'string' && !!id))];
    if (ids.length > 0) term.milestones = ids;
  }
  if (r.orderShares && typeof r.orderShares === 'object' && !Array.isArray(r.orderShares)) {
    const shares: Record<string, number> = {};
    for (const [orderId, value] of Object.entries(r.orderShares as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) shares[orderId] = value;
    }
    if (Object.keys(shares).length > 0) term.orderShares = shares;
  }
  const locked = readLock(r.locked);
  if (locked) term.locked = locked;
  return term;
}

/** The stored terms; missing or broken data reads as "no terms". */
export function readExecution(raw: unknown): ExecutionData {
  const stored = raw as { terms?: unknown; milestones?: unknown; settleBy?: unknown; baseline?: unknown; variations?: unknown } | null | undefined;
  const milestones = readMilestones(stored?.milestones);
  const terms = Array.isArray(stored?.terms) ? stored.terms : null;
  const baseline = readBaseline(stored?.baseline);
  const variations = readVariations(stored?.variations);
  if (!terms && milestones.length === 0 && !baseline && variations.length === 0) return NONE;
  const seen = new Set<string>();
  return {
    terms: (terms ?? []).map(term => readTerm(term, seen)).filter((term): term is ExecutionTerm => term !== null),
    ...(milestones.length > 0 ? { milestones } : {}),
    ...(milestones.length > 0 && stored?.settleBy === 'milestones' ? { settleBy: 'milestones' as const } : {}),
    ...(baseline ? { baseline } : {}),
    ...(variations.length > 0 ? { variations } : {}),
  };
}

/**
 * The number each term goes by, in the order of the list. A stored number
 * counts when it is higher than the one before it; otherwise the term gets the
 * next number. So the numbers always go up, also in a file without them.
 */
export function termNumbers(data: ExecutionData): number[] {
  let last = 0;
  return data.terms.map(term => (last = term.number !== undefined && term.number > last ? term.number : last + 1));
}

/** The number of the term an agreed order counts from; agreed after the last one, that is the term still to come. */
export function orderTermNumber(data: ExecutionData, order: VariationOrder): number {
  const from = countsFrom(data, order);
  const numbers = termNumbers(data);
  return from === null ? (numbers[numbers.length - 1] ?? 0) + 1 : numbers[from];
}

/** Adds a term at the end, with the next number and the period it covers when given. */
export function addTerm(data: ExecutionData, id: string, period: { periodStart?: string; periodEnd?: string } = {}): ExecutionData {
  const term: ExecutionTerm = { id, number: (termNumbers(data).pop() ?? 0) + 1, description: '', quantities: {} };
  if (isIsoDate(period.periodStart)) term.periodStart = period.periodStart;
  if (isIsoDate(period.periodEnd)) term.periodEnd = period.periodEnd;
  return { ...data, terms: [...data.terms, term] };
}

/** Changes the description or the period of a term; an empty date clears it. A locked term stays as it is. */
export function updateTerm(data: ExecutionData, termId: string, patch: { description?: string; periodStart?: string; periodEnd?: string }): ExecutionData {
  if (isFrozen(data, termId)) return data;
  return {
    ...data,
    terms: data.terms.map(term => {
      if (term.id !== termId) return term;
      const next: ExecutionTerm = { ...term };
      if (patch.description !== undefined) next.description = patch.description;
      for (const key of ['periodStart', 'periodEnd'] as const) {
        const value = patch[key];
        if (value === undefined) continue;
        if (isIsoDate(value)) next[key] = value;
        else delete next[key];
      }
      return next;
    }),
  };
}

/** Removes a term with its quantities; the other terms keep their number. A locked term stays. The contract laid down with the first term goes with the last one, unless an order hangs on it. */
export function removeTerm(data: ExecutionData, termId: string): ExecutionData {
  if (!data.terms.some(term => term.id === termId) || isFrozen(data, termId)) return data;
  const numbers = termNumbers(data);
  const terms = data.terms.map((term, index) => ({ ...term, number: numbers[index] })).filter(term => term.id !== termId);
  const { baseline, ...rest } = data;
  return { ...rest, ...(baseline && (terms.length > 0 || data.variations?.length) ? { baseline } : {}), terms };
}

/** How far the extra work of an order is up to and including a term (see `ExecutionTerm.orderShares`); null takes the entry away. A locked term stays as it is. */
export function setOrderShare(data: ExecutionData, termId: string, orderId: string, share: number | null): ExecutionData {
  if (isFrozen(data, termId)) return data;
  return {
    ...data,
    terms: data.terms.map(term => {
      if (term.id !== termId) return term;
      const { orderShares: before, ...rest } = term;
      const shares = { ...before };
      if (share !== null && Number.isFinite(share) && share >= 0) shares[orderId] = share;
      else delete shares[orderId];
      return Object.keys(shares).length > 0 ? { ...rest, orderShares: shares } : rest;
    }),
  };
}

/** Sets what posts got executed in one term, by item id; zero removes an entry. A locked term stays as it is. */
export function setTermQuantities(data: ExecutionData, termId: string, entries: Record<string, number>): ExecutionData {
  if (isFrozen(data, termId)) return data;
  return {
    ...data,
    terms: data.terms.map(term => {
      if (term.id !== termId) return term;
      const quantities = { ...term.quantities };
      for (const [itemId, quantity] of Object.entries(entries)) {
        if (term.lines?.[itemId]) continue;
        if (Number.isFinite(quantity) && quantity !== 0) quantities[itemId] = quantity;
        else delete quantities[itemId];
      }
      return { ...term, quantities };
    }),
  };
}

/** Sets what one post got executed in one term; zero removes the entry. */
export function setTermQuantity(data: ExecutionData, termId: string, itemId: string, quantity: number): ExecutionData {
  return setTermQuantities(data, termId, { [itemId]: quantity });
}

/** Amounts are direct costs, as in the estimate rows (markups come on top). */
export interface ExecutionAmounts {
  budgetAmount: number;
  /** Executed in the terms before the chosen one. */
  previousAmount: number;
  /** Executed in the chosen term. */
  termAmount: number;
  /** Executed up to and including the chosen term. */
  toDateAmount: number;
}

export interface ExecutionChapterRow extends ExecutionAmounts {
  kind: 'chapter';
  /** An agreed order dropped the whole row: nothing is left to do (see `withoutDropped`). */
  gone?: true;
  id: string;
  depth: number;
  code: string;
  description: string;
}

export interface ExecutionPostRow extends ExecutionAmounts {
  kind: 'post';
  /** An agreed order dropped the whole post: nothing is left to do (see `withoutDropped`). */
  gone?: true;
  /** With the contract laid down: whether the post is in it. A post that is counts with the quantity and price of the contract; one that is not counts for nothing until an order holds it. */
  inContract?: boolean;
  /** What the estimate of today says where it differs from the contract. */
  estimateQuantity?: number;
  estimatePrice?: number;
  /** In the contract, and no longer in the estimate. */
  removed?: true;
  /** Dropped in part: the quantity in the estimate, of which `budgetQuantity` is what stays. */
  ofQuantity?: number;
  id: string;
  depth: number;
  code: string;
  description: string;
  unit: string;
  budgetQuantity: number;
  /** Direct costs per unit of the post. */
  unitPrice: number;
  previous: number;
  term: number;
  toDate: number;
}

export type ExecutionRow = ExecutionChapterRow | ExecutionPostRow;

export interface ExecutionStatement {
  rows: ExecutionRow[];
  totals: ExecutionAmounts;
  /**
   * Posts with a quantity booked up to this term that are no row here any
   * more (deleted, moved under another post, or not in this variant). Their
   * price is gone with them, so they are in none of the amounts.
   */
  missing: number;
}

const isPost = (item: CostItem) => item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost';

function add(target: ExecutionAmounts, source: ExecutionAmounts) {
  target.budgetAmount += source.budgetAmount;
  target.previousAmount += source.previousAmount;
  target.termAmount += source.termAmount;
  target.toDateAmount += source.toDateAmount;
}

const booked = (terms: readonly ExecutionTerm[], itemId: string) => terms.reduce((sum, term) => sum + (term.quantities[itemId] ?? 0), 0);

/** The statement of a locked term: the rows and prices of its copy, with the quantities booked in the terms. */
function lockedStatement(lock: ExecutionLock, earlier: readonly ExecutionTerm[], current: ExecutionTerm): ExecutionStatement {
  const totals: ExecutionAmounts = { budgetAmount: 0, previousAmount: 0, termAmount: 0, toDateAmount: 0 };
  const chapters = new Map<string, ExecutionChapterRow>();
  const above = new Map(lock.rows.map(row => [row.id, row.under]));
  const rows: ExecutionRow[] = [];
  for (const stored of lock.rows) {
    const { id, depth, code, description } = stored;
    if (stored.kind === 'chapter') {
      const chapter: ExecutionChapterRow = { kind: 'chapter', id, depth, code, description, budgetAmount: 0, previousAmount: 0, termAmount: 0, toDateAmount: 0 };
      chapters.set(id, chapter);
      rows.push(chapter);
      continue;
    }
    const unitPrice = stored.price ?? 0;
    const previous = booked(earlier, id);
    const term = current.quantities[id] ?? 0;
    const row: ExecutionPostRow = {
      kind: 'post', id, depth, code, description, unit: stored.unit ?? '', budgetQuantity: stored.quantity ?? 0, unitPrice,
      previous, term, toDate: previous + term,
      budgetAmount: stored.amount ?? 0, previousAmount: previous * unitPrice, termAmount: term * unitPrice, toDateAmount: (previous + term) * unitPrice,
      ...(stored.inContract !== undefined ? { inContract: stored.inContract } : {}),
    };
    rows.push(row);
    add(totals, row);
    const seen = new Set<string>();
    for (let chapterId = stored.under; chapterId && !seen.has(chapterId); chapterId = above.get(chapterId)) {
      seen.add(chapterId);
      const chapter = chapters.get(chapterId);
      if (chapter) add(chapter, row);
    }
  }
  return { rows, totals, missing: lock.missing };
}

const sameNumber = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** The rows of the estimate, with the posts of the contract that are no longer among them back at the end of their chapter; a chapter that is gone too comes back with them. */
function withContractPosts(items: readonly CostItem[], baseline: ContractBaseline): { items: readonly CostItem[]; removed: Set<string> } {
  const { posts, chapters = {} } = baseline;
  const byId = new Map(items.map(item => [item.id, item]));
  // A post that was moved under another post is part of that one's price now: for the contract it is no longer there either.
  const nested = new Set(items.filter(item => {
    if (!posts[item.id]) return false;
    const seen = new Set<string>();
    for (let above = item.parentId; above && !seen.has(above); above = byId.get(above)?.parentId ?? null) {
      seen.add(above);
      const parent = byId.get(above);
      if (parent && isPost(parent)) return true;
    }
    return false;
  }).map(item => item.id));
  const gone = Object.entries(posts).filter(([id, post]) => (!byId.has(id) || nested.has(id)) && post.quantity * post.price !== 0);
  if (gone.length === 0) return { items, removed: new Set() };
  const all = items.filter(item => !nested.has(item.id));
  /** At the end of its chapter, or of the estimate. */
  const place = (chapter: CostItem | undefined, own: Partial<CostItem>) => {
    const item = { ...own, parentId: chapter?.id ?? null, depth: chapter ? chapter.depth + 1 : 0 } as CostItem;
    let at = chapter ? all.indexOf(chapter) + 1 : all.length;
    while (chapter && at < all.length && all[at].depth > chapter.depth) at++;
    all.splice(at, 0, item);
    return item;
  };
  const chapterOf = (id: string | undefined, seen = new Set<string>()): CostItem | undefined => {
    if (!id || seen.has(id)) return undefined;
    const present = byId.get(id);
    if (present) return present.rowType === 'chapter' ? present : undefined;
    const kept = chapters[id];
    if (!kept) return undefined;
    const chapter = place(chapterOf(kept.under, seen.add(id)), { id, rowType: 'chapter', code: kept.code ?? '', description: kept.description ?? '', unit: '' as CostItem['unit'], quantity: null, unitPrice: 0, total: 0 });
    byId.set(id, chapter);
    return chapter;
  };
  for (const [id, post] of gone) {
    place(chapterOf(post.under), {
      id, rowType: 'begrotingspost', code: post.code ?? '', description: post.description ?? '', unit: (post.unit ?? '') as CostItem['unit'],
      quantity: post.quantity, unitPrice: post.price, total: post.quantity * post.price,
    });
  }
  return { items: all, removed: new Set(gone.map(([id]) => id)) };
}

/**
 * The statement for one term. `items` are the rows of the chosen variant in
 * document order, with their totals (see `variantCalculatedItems`).
 *
 * A row to measure is the top-most post: a post under another post is part of
 * that post's price. A loose resource line directly under a chapter counts as
 * a row too. Chapters above them carry the sums; a chapter without such rows
 * is left out. So is a row whose parent is not among `items` (it belongs to
 * another variant, or the file is damaged): the estimate total leaves it out too.
 *
 * With an unknown `termId` nothing is executed in "this term" and every term
 * counts as previous.
 *
 * With the contract laid down its posts count with the quantity and price of
 * the contract, whatever the estimate says today: a post that is gone is still
 * there, and one that came after it says so (`inContract`).
 *
 * A locked term does not look at `items`: its statement is the one of the day
 * it was locked. A term after it follows the estimate of today, also in what
 * it shows for the earlier terms.
 */
export function buildExecutionStatement(estimate: readonly CostItem[], data: ExecutionData, termId: string | null): ExecutionStatement {
  const termIndex = data.terms.findIndex(term => term.id === termId);
  const earlier = termIndex < 0 ? data.terms : data.terms.slice(0, termIndex);
  const current = termIndex < 0 ? null : data.terms[termIndex];
  if (current?.locked) return lockedStatement(current.locked, earlier, current);

  const contract = data.baseline?.posts;
  const { items, removed } = contract ? withContractPosts(estimate, data.baseline!) : { items: estimate, removed: new Set<string>() };
  const byId = new Map(items.map(item => [item.id, item]));
  const totals: ExecutionAmounts = { budgetAmount: 0, previousAmount: 0, termAmount: 0, toDateAmount: 0 };
  const chapterRows = new Map<string, ExecutionChapterRow>();
  /** Chapters with something to measure under them. */
  const used = new Set<string>();
  const rows: ExecutionRow[] = [];

  for (const item of items) {
    if (item.rowType === 'chapter') {
      const row: ExecutionChapterRow = {
        kind: 'chapter', id: item.id, depth: item.depth, code: item.code ?? '', description: item.description ?? '',
        budgetAmount: 0, previousAmount: 0, termAmount: 0, toDateAmount: 0,
      };
      chapterRows.set(item.id, row);
      rows.push(row);
      continue;
    }
    if (!isPost(item) && item.rowType !== 'regel') continue;

    // Chapters above the row; a post above it means the row is part of that post.
    const chapters: ExecutionChapterRow[] = [];
    let skip = false;
    const seen = new Set<string>();
    for (let parentId = item.parentId; parentId && !seen.has(parentId);) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent || isPost(parent)) { skip = true; break; }
      const chapter = chapterRows.get(parent.id);
      if (chapter) chapters.push(chapter);
      parentId = parent.parentId;
    }
    if (skip) continue;

    const agreed = contract?.[item.id];
    const today = item.total ?? 0;
    // A post with a total but no quantity is a lump sum: one of it.
    const quantityToday = item.quantity || (today !== 0 ? 1 : 0);
    // Without a budget at all there is nothing to take a share of; then the price per unit counts.
    const priceToday = quantityToday !== 0 ? today / quantityToday : (item.unitPrice ?? 0);
    const budgetQuantity = agreed ? agreed.quantity : quantityToday;
    const unitPrice = agreed ? agreed.price : priceToday;
    const total = agreed ? agreed.quantity * agreed.price : today;
    const previous = booked(earlier, item.id);
    const term = current?.quantities[item.id] ?? 0;
    const toDate = previous + term;
    const row: ExecutionPostRow = {
      kind: 'post', id: item.id, depth: item.depth, code: item.code ?? '', description: item.description ?? '', unit: item.unit ?? '',
      budgetQuantity, unitPrice, previous, term, toDate,
      budgetAmount: total, previousAmount: previous * unitPrice, termAmount: term * unitPrice, toDateAmount: toDate * unitPrice,
    };
    if (contract) row.inContract = !!agreed;
    if (removed.has(item.id)) row.removed = true;
    else if (agreed) {
      if (!sameNumber(quantityToday, agreed.quantity)) row.estimateQuantity = quantityToday;
      if (!sameNumber(priceToday, agreed.price)) row.estimatePrice = priceToday;
    }
    rows.push(row);
    add(totals, row);
    for (const chapter of chapters) { add(chapter, row); used.add(chapter.id); }
  }

  const shown = new Set(rows.map(row => row.id));
  const adrift = new Map<string, number>();
  for (const term of current ? [...earlier, current] : earlier) {
    for (const [itemId, quantity] of Object.entries(term.quantities)) {
      if (!shown.has(itemId) || chapterRows.has(itemId)) adrift.set(itemId, (adrift.get(itemId) ?? 0) + quantity);
    }
  }
  const missing = [...adrift.values()].filter(quantity => Math.abs(quantity) > 1e-9).length;

  // A chapter with nothing to measure under it (only text, or empty) adds nothing here.
  return { rows: rows.filter(row => row.kind === 'post' || used.has(row.id)), totals, missing };
}

/**
 * Locks a term: it gets a copy of the rows, budgeted quantities and prices of
 * the estimate of this moment, and of what a payment certificate counts with
 * (contract sum, retention, advance, VAT). Earlier terms that are still open
 * are locked with it, each with its own statement, so nothing before a locked
 * term can shift. `items` as for `buildExecutionStatement`.
 */
export function lockTerm(data: ExecutionData, termId: string, items: readonly CostItem[], terms: PaymentTerms, date: string): ExecutionData {
  const index = data.terms.findIndex(term => term.id === termId);
  if (index < 0 || !isIsoDate(date)) return data;
  // The first lock lays the contract down as it stands, if that was not done with the first term.
  const laid = (): ExecutionData => {
    const statement = buildExecutionStatement(items, data, termId);
    // Nothing with a price in the estimate yet: then there is no contract to lay down.
    if (statement.totals.budgetAmount === 0) return data;
    return { ...data, baseline: makeBaseline(data, statement, contractLevel(data, termId, statement, terms.contractSum, terms.estimated).contractSum, date) };
  };
  const withContract: ExecutionData = data.baseline ? data : laid();
  const byId = new Map((withContract.baseline ? withContractPosts(items, withContract.baseline).items : items).map(item => [item.id, item]));
  const copy = (before: ExecutionData, term: ExecutionTerm): ExecutionLock => {
    const statement = buildExecutionStatement(items, before, term.id);
    const level = contractLevel(before, term.id, statement, terms.contractSum, terms.estimated);
    const chapters = new Set(statement.rows.filter(row => row.kind === 'chapter').map(row => row.id));
    const under = (id: string): string | undefined => {
      const seen = new Set<string>();
      for (let parentId = byId.get(id)?.parentId; parentId && !seen.has(parentId); parentId = byId.get(parentId)?.parentId) {
        if (chapters.has(parentId)) return parentId;
        seen.add(parentId);
      }
      return undefined;
    };
    const rows = statement.rows.map((row): ExecutionLockRow => {
      const stored: ExecutionLockRow = { kind: row.kind, id: row.id, depth: row.depth, code: row.code, description: row.description };
      const chapterId = under(row.id);
      if (chapterId) stored.under = chapterId;
      if (row.kind === 'post') Object.assign(stored, { unit: row.unit, quantity: row.budgetQuantity, price: row.unitPrice, amount: row.budgetAmount, ...(row.inContract !== undefined ? { inContract: row.inContract } : {}) });
      return stored;
    });
    const lock: ExecutionLock = {
      date, contractSum: level.contractSum, retentionPercent: terms.retentionPercent, advancePayment: terms.advancePayment, vatShare: terms.vatShare,
      rows, missing: statement.missing, factor: level.factor, variations: level.variations,
      value: { toDate: level.toDate, variationWork: level.variationWork, ...(level.dropped !== 0 ? { dropped: level.dropped } : {}) },
    };
    if (level.orderValues.length > 0) lock.orderValues = level.orderValues;
    if (level.counted.length > 0) lock.orders = level.counted;
    if (level.excluded.length > 0) lock.excluded = level.excluded;
    if (level.approved.length > 0) lock.approved = level.approved;
    if (terms.vatPercent !== undefined) lock.vatPercent = terms.vatPercent;
    if (data.settleBy === 'milestones' && data.milestones?.length) lock.milestones = data.milestones.map(milestone => ({ ...milestone }));
    return lock;
  };
  // One after the other, as if each was locked by itself: what a term settled holds for the ones after it.
  return withContract.terms.slice(0, index + 1).reduce((before, term) => (term.locked ? before
    : { ...before, terms: before.terms.map(other => (other.id === term.id ? { ...other, locked: copy(before, term) } : other)) }), withContract);
}

/**
 * Lays the contract down as the estimate stands now, or does so again: from
 * then on work that changes in the estimate is extra or dropped work.
 * `contractSum` and `estimated` as for `contractLevel`. Refused once a term
 * is locked: that one counts with it.
 */
export function layContract(data: ExecutionData, items: readonly CostItem[], contractSum: number, estimated: boolean, date: string): ExecutionData {
  const { baseline: before, ...open } = data;
  // An order for more of a post of the contract stays extra work: the contract keeps what it had of that post, at the price it had.
  const more = new Set((data.variations ?? []).map(order => order.chapterId).filter((id): id is string => !!id && !!before?.posts[id]));
  const total = buildExecutionStatement(items, open, null).totals.budgetAmount;
  const contract = more.size === 0 ? items : items.map(item => {
    const post = more.has(item.id) ? before!.posts[item.id] : undefined;
    return post ? { ...item, quantity: post.quantity, unitPrice: post.price, total: post.quantity * post.price } : item;
  });
  const work = more.size === 0 ? open : { ...open, variations: open.variations!.filter(order => !order.chapterId || !more.has(order.chapterId)) };
  const statement = buildExecutionStatement(contract, work, null);
  const sum = estimated && total !== 0 ? contractSum * statement.totals.budgetAmount / total : contractSum;
  // Nothing with a price in the estimate yet: then there is no contract to lay down.
  if (statement.totals.budgetAmount === 0) return data;
  const laid = layBaseline(work, statement, contractLevel(work, null, statement, sum, estimated).contractSum, date);
  return laid.baseline ? { ...open, baseline: laid.baseline } : data;
}

/** The contract with work that came after it taken in, a post or a whole chapter: for the same contract sum. Not once a term is locked, for that one was billed by the contract as it was. */
export function intoContract(data: ExecutionData, items: readonly CostItem[], itemId: string): ExecutionData {
  if (!data.baseline || !canRelayBaseline(data)) return data;
  const { rows } = buildExecutionStatement(items, data, null);
  const inside = postsInChapters(rows, new Set([itemId]));
  const posts = { ...data.baseline.posts };
  const chapters = { ...data.baseline.chapters };
  let { directTotal } = data.baseline;
  const above: ExecutionRow[] = [];
  for (const row of rows) {
    while (above.length > 0 && above[above.length - 1].depth >= row.depth) above.pop();
    if (row.kind === 'chapter') { above.push(row); continue; }
    if (row.inContract !== false || !(row.id === itemId || inside.has(row.id))) continue;
    posts[row.id] = contractPost(row, above[above.length - 1]?.id);
    Object.assign(chapters, contractChapters(above));
    directTotal += row.budgetAmount;
  }
  return { ...data, baseline: { ...data.baseline, posts, directTotal, ...(Object.keys(chapters).length > 0 ? { chapters } : {}) } };
}

/** Terms before this one that are still open: locking this term locks them too. */
export function openBefore(data: ExecutionData, termId: string): number {
  const index = data.terms.findIndex(term => term.id === termId);
  return data.terms.slice(0, Math.max(index, 0)).filter(term => !term.locked).length;
}

/**
 * Whether a term can no longer change: it is locked, or a later term is. That
 * later one was drawn up on top of it, so it holds also when the term's own
 * lock is gone (a file that got damaged).
 */
export function isFrozen(data: ExecutionData, termId: string | null): boolean {
  const index = data.terms.findIndex(term => term.id === termId);
  return index >= 0 && data.terms.slice(index).some(term => term.locked);
}

/** A locked term can be opened again when no later term is locked: that one was drawn up on top of it. */
export function canUnlock(data: ExecutionData, termId: string): boolean {
  const index = data.terms.findIndex(term => term.id === termId);
  return index >= 0 && !!data.terms[index].locked && !data.terms.slice(index + 1).some(term => term.locked);
}

/** Opens a locked term again: its copy of the estimate goes, so it follows the estimate of today. */
export function unlockTerm(data: ExecutionData, termId: string): ExecutionData {
  if (!canUnlock(data, termId)) return data;
  return { ...data, terms: data.terms.map(term => { if (term.id !== termId) return term; const { locked: _locked, ...open } = term; return open; }) };
}

/** The contract sum a term counts with: the one of the day it was locked, or today's. */
export function termContractSum(data: ExecutionData, termId: string | null, today: number): number {
  return data.terms.find(term => term.id === termId)?.locked?.contractSum ?? today;
}

/**
 * The milestone schedule a term is settled by: the one it kept when it was
 * locked, or today's when the certificate is set to count milestones; null when
 * it follows the measured work.
 */
export function termMilestones(data: ExecutionData, termId: string | null): PaymentMilestone[] | null {
  const term = data.terms.find(candidate => candidate.id === termId);
  const list = term?.locked ? term.locked.milestones : data.settleBy === 'milestones' ? data.milestones : undefined;
  return list && list.length > 0 ? list : null;
}

/** The schedule with the certificate of the open terms counting milestones, or the measured work. */
export function setSettleBy(data: ExecutionData, by: 'work' | 'milestones'): ExecutionData {
  const { settleBy: _before, ...rest } = data;
  return by === 'milestones' && data.milestones?.length ? { ...rest, settleBy: 'milestones' } : rest;
}

/** The schedule with another list of milestones; a milestone that goes is taken off the open terms. */
export function setMilestones(data: ExecutionData, milestones: readonly PaymentMilestone[]): ExecutionData {
  const list = readMilestones(milestones);
  const ids = new Set(list.map(milestone => milestone.id));
  // Without milestones there is nothing to settle by but the work.
  const { milestones: _before, settleBy, ...rest } = data;
  return {
    ...rest,
    ...(settleBy && list.length > 0 ? { settleBy } : {}),
    terms: data.terms.map(term => {
      if (!term.milestones || term.milestones.every(id => ids.has(id)) || isFrozen(data, term.id)) return term;
      const { milestones: _reached, ...open } = term;
      const kept = term.milestones.filter(id => ids.has(id));
      return kept.length > 0 ? { ...open, milestones: kept } : open;
    }),
    ...(list.length > 0 ? { milestones: list } : {}),
  };
}

/** What the payment certificate of a term counts with: as on the day it was locked, or as today. */
export function termPaymentTerms(data: ExecutionData, termId: string | null, today: PaymentTerms): PaymentTerms {
  const lock = data.terms.find(term => term.id === termId)?.locked;
  if (!lock) return today;
  const { contractSum, retentionPercent, advancePayment, vatShare, vatPercent, milestones } = lock;
  return { contractSum, retentionPercent, advancePayment, vatShare, ...(vatPercent !== undefined ? { vatPercent } : {}), ...(milestones ? { milestones } : {}) };
}

/** The measurement lines of a post in a term; none when the post is booked as a quantity. */
export function termLines(data: ExecutionData, termId: string | null, itemId: string): MeasurementLine[] {
  return data.terms.find(term => term.id === termId)?.lines?.[itemId] ?? [];
}

/**
 * Sets the measurement lines of a post in a term. Their sum becomes what the
 * term books on the post, rounded as the measurement lines of the estimate
 * are (`decimals`, see `measurementDecimalsOf`). Without lines the post is
 * booked as a quantity again, starting from nothing. A term that can no
 * longer change stays as it is.
 */
export function setTermLines(data: ExecutionData, termId: string, itemId: string, lines: readonly MeasurementLine[], decimals: number): ExecutionData {
  if (isFrozen(data, termId) || !data.terms.some(term => term.id === termId)) return data;
  const kept = readLines(lines);
  return {
    ...data,
    terms: data.terms.map(term => {
      if (term.id !== termId) return term;
      const { lines: _before, ...rest } = term;
      const all = { ...(term.lines ?? {}) };
      const quantities = { ...term.quantities };
      if (kept.length > 0) all[itemId] = kept; else delete all[itemId];
      const sum = measurementSum(kept, decimals);
      if (sum !== 0) quantities[itemId] = sum; else delete quantities[itemId];
      return { ...rest, quantities, ...(Object.keys(all).length > 0 ? { lines: all } : {}) };
    }),
  };
}

/** The term a milestone was reached in; null while it is still to come. */
export function milestoneTerm(data: ExecutionData, milestoneId: string): string | null {
  return data.terms.find(term => term.milestones?.includes(milestoneId))?.id ?? null;
}

/**
 * Books a milestone as reached in a term, or as still to come (null). A
 * milestone is in one term at most. A term that can no longer change keeps
 * what it has, so a milestone settled on a locked term stays there.
 */
export function reachMilestone(data: ExecutionData, milestoneId: string, termId: string | null): ExecutionData {
  const from = milestoneTerm(data, milestoneId);
  if (from === termId || !milestoneId) return data;
  if (from && isFrozen(data, from)) return data;
  if (termId && (!data.terms.some(term => term.id === termId) || isFrozen(data, termId))) return data;
  return {
    ...data,
    terms: data.terms.map(term => {
      if (term.id !== from && term.id !== termId) return term;
      const ids = (term.milestones ?? []).filter(id => id !== milestoneId);
      if (term.id === termId) ids.push(milestoneId);
      const { milestones: _before, ...rest } = term;
      return ids.length > 0 ? { ...rest, milestones: ids } : rest;
    }),
  };
}

/** The milestones reached in one term, in the order of the schedule. */
export function milestonesOfTerm(milestones: readonly PaymentMilestone[], data: ExecutionData, termId: string | null): PaymentMilestone[] {
  const ids = new Set(data.terms.find(term => term.id === termId)?.milestones ?? []);
  return milestones.filter(milestone => ids.has(milestone.id));
}

/** Share of the contract sum that fell due up to and including a term: the milestones reached by then, 1 = all of it. */
export function milestoneShare(milestones: readonly PaymentMilestone[], data: ExecutionData, termId: string | null): number {
  const index = data.terms.findIndex(term => term.id === termId);
  if (index < 0) return 0;
  const reached = new Set(data.terms.slice(0, index + 1).flatMap(term => term.milestones ?? []));
  // Without the dust of adding: 10 + 20 + 30 is 60 and not 60.00000000000001. Fine enough for a share that comes from an amount.
  return Math.round(milestones.reduce((sum, milestone) => sum + (reached.has(milestone.id) ? milestone.percent : 0), 0) * 1e10) / 1e12;
}

/** The posts below a chapter row, at any depth, in the order of the statement. */
export function postsUnder(rows: readonly ExecutionRow[], chapterId: string): ExecutionPostRow[] {
  const start = rows.findIndex(row => row.kind === 'chapter' && row.id === chapterId);
  if (start < 0) return [];
  const below: ExecutionPostRow[] = [];
  for (const row of rows.slice(start + 1)) {
    if (row.depth <= rows[start].depth) break;
    if (row.kind === 'post') below.push(row);
  }
  return below;
}

/**
 * What one percentage on a chapter books in this term for the posts below it:
 * each post goes to that share of its budgeted quantity. A post that was
 * already further in the earlier terms stays where it was (nothing in this
 * term) instead of being booked back. Posts without a budgeted quantity are
 * left alone. Only entries that differ from `current` come back.
 */
export function shareEntries(posts: readonly ExecutionPostRow[], share: number, current: Record<string, number>, round: (value: number) => number = value => value): Record<string, number> {
  const entries: Record<string, number> = {};
  for (const post of posts) {
    if (post.budgetQuantity === 0) continue;
    const wanted = round(post.budgetQuantity * share - post.previous);
    const next = wanted * Math.sign(post.budgetQuantity) < 0 ? 0 : wanted;
    if (next !== (current[post.id] ?? 0)) entries[post.id] = next;
  }
  return entries;
}

export type PostStatus = 'notStarted' | 'busy' | 'done' | 'over';

/** Where a post stands up to this term. More than budgeted is "over", also on a post without a budget. */
export function postStatus(row: ExecutionPostRow): PostStatus {
  if (row.gone) return 'done';
  if (Math.abs(row.toDate) < 1e-9) return 'notStarted';
  if (row.budgetQuantity === 0) return 'over';
  const share = row.toDate / row.budgetQuantity;
  if (share > 1 + 1e-9) return 'over';
  return share > 1 - 1e-9 ? 'done' : 'busy';
}

export type PostFilter = 'all' | PostStatus | 'thisTerm';

export const matchesFilter = (row: ExecutionPostRow, filter: PostFilter) =>
  filter === 'all' || (filter === 'thisTerm' ? Math.abs(row.term) > 1e-9 : postStatus(row) === filter);

/**
 * The rows to draw: posts that pass the filter (or are in `keep`, so a post
 * does not vanish while you fill it in), the chapters above them, and nothing
 * below a collapsed chapter. Chapter sums stay those of all their posts.
 */
export function visibleRows(rows: readonly ExecutionRow[], filter: PostFilter, collapsed: ReadonlySet<string>, keep: ReadonlySet<string> = new Set()): ExecutionRow[] {
  // Chapters with a post to show somewhere below them.
  const wanted = new Set<string>();
  const above: ExecutionRow[] = [];
  for (const row of rows) {
    while (above.length > 0 && above[above.length - 1].depth >= row.depth) above.pop();
    if (row.kind === 'chapter') above.push(row);
    else if (matchesFilter(row, filter) || keep.has(row.id)) for (const chapter of above) wanted.add(chapter.id);
  }
  const out: ExecutionRow[] = [];
  let hiddenBelow: number | null = null;
  for (const row of rows) {
    if (hiddenBelow !== null && row.depth > hiddenBelow) continue;
    hiddenBelow = null;
    if (row.kind === 'chapter') {
      if (!wanted.has(row.id)) continue;
      if (collapsed.has(row.id)) hiddenBelow = row.depth;
      out.push(row);
    } else if (matchesFilter(row, filter) || keep.has(row.id)) out.push(row);
  }
  return out;
}

/** How many posts each choice of the filter shows. */
export function filterCounts(rows: readonly ExecutionRow[]): Record<PostFilter, number> {
  const counts: Record<PostFilter, number> = { all: 0, notStarted: 0, busy: 0, done: 0, over: 0, thisTerm: 0 };
  for (const row of rows) {
    if (row.kind !== 'post') continue;
    counts.all++;
    counts[postStatus(row)]++;
    if (Math.abs(row.term) > 1e-9) counts.thisTerm++;
  }
  return counts;
}

/** Share executed in the terms before this one; null when nothing is budgeted. */
export function previousShareOf(row: ExecutionRow | ExecutionAmounts): number | null {
  if ('kind' in row && row.kind === 'post' && row.budgetQuantity !== 0) return row.previous / row.budgetQuantity;
  return row.budgetAmount !== 0 ? row.previousAmount / row.budgetAmount : null;
}

/** Share executed up to this term, 1 = complete; null when nothing is budgeted. */
export function progressOf(row: ExecutionRow | ExecutionAmounts): number | null {
  if ('kind' in row && row.kind === 'post' && row.budgetQuantity !== 0) return row.toDate / row.budgetQuantity;
  return row.budgetAmount !== 0 ? row.toDateAmount / row.budgetAmount : null;
}

/**
 * Value of the work carried out, at contract level: the share executed of the
 * direct costs, taken of the contract sum (which holds the markups).
 */
export function valueOfWork(totals: ExecutionAmounts, contractSum: number): number {
  return totals.budgetAmount !== 0 ? contractSum * totals.toDateAmount / totals.budgetAmount : 0;
}

/** What the chosen term adds to the value of the work, at contract level. */
export function valueOfTerm(totals: ExecutionAmounts, contractSum: number): number {
  return totals.budgetAmount !== 0 ? contractSum * totals.termAmount / totals.budgetAmount : 0;
}

/**
 * By what to multiply an amount of the statement (direct costs) to get it at
 * contract level: the contract sum holds the markups, spread evenly over the posts.
 */
export function contractFactor(totals: ExecutionAmounts, contractSum: number): number {
  return totals.budgetAmount !== 0 ? contractSum / totals.budgetAmount : 0;
}

/** A typed percentage ("40", "40%", "12,5 %") as a number of percents; null when unreadable. */
export function parsePercent(text: string, parseNumber: (text: string) => number | null): number | null {
  return parseNumber(text.trim().replace(/\s*%$/, ''));
}

/**
 * The value of the work up to the term before this one, at contract level: 0
 * for the first term. What a term adds is its own value less this, as on the
 * payment certificate, also when an order or the contract sum changed since.
 */
export function valueBefore(items: readonly CostItem[], data: ExecutionData, termId: string | null, today: number, estimated = false): number {
  const index = data.terms.findIndex(term => term.id === termId);
  if (index < 1) return 0;
  const previous = data.terms[index - 1].id;
  return contractLevel(data, previous, buildExecutionStatement(items, data, previous), today, estimated).toDate;
}

export interface TermsOverview {
  /** The rows as they stand after the latest term. */
  rows: ExecutionRow[];
  totals: ExecutionAmounts;
  /** Per row id the amount of each term, in the order of the terms. */
  termAmounts: Map<string, number[]>;
  /** The amount of each term over all posts of the contract. */
  termTotals: number[];
  /**
   * What each term added at contract level, as on its payment certificate:
   * the value of the work up to the term, less that up to the term before.
   * Each with the contract sum it counts with, so the terms add up to the
   * value of the work today.
   */
  termValues: number[];
  /** The latest term at contract level: the sum after changes and the value of the work today. */
  level: ContractLevel;
  /** What it was made from: the statement and the level of each term. */
  statements: ExecutionStatement[];
  levels: ContractLevel[];
}

/**
 * Every term next to the others: what each one added per row. The rows are
 * those of the latest term; a locked term may have had other rows, so a row
 * it did not have stays at zero there. `contractSum` is the sum of today,
 * which the open terms count with, and `estimated` as for `contractLevel`.
 */
export function buildTermsOverview(items: readonly CostItem[], data: ExecutionData, contractSum = 0, estimated = false): TermsOverview {
  const statements = data.terms.map(term => buildExecutionStatement(items, data, term.id));
  const latest = statements[statements.length - 1] ?? buildExecutionStatement(items, data, null);
  const levels = statements.map((statement, index) => contractLevel(data, data.terms[index].id, statement, contractSum, estimated));
  const values = levels.map(level => level.toDate);
  const level = levels[levels.length - 1] ?? contractLevel(data, null, latest, contractSum, estimated);
  // The contract work; the orders are rows of their own.
  const contract = statements.map((statement, index) => withoutExtra(statement, levels[index]));
  const left = withoutExtra(withoutDropped(latest, level), level);
  const termAmounts = new Map<string, number[]>(left.rows.map(row => [row.id, contract.map(() => 0)]));
  contract.forEach(({ rows }, index) => {
    for (const row of rows) {
      const amounts = termAmounts.get(row.id);
      if (amounts) amounts[index] = row.termAmount;
    }
  });
  return {
    rows: left.rows, totals: left.totals, termAmounts, level, statements, levels,
    termTotals: contract.map(({ totals }) => totals.termAmount),
    termValues: values.map((value, index) => value - (index > 0 ? values[index - 1] : 0)),
  };
}
