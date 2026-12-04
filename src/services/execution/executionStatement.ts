/**
 * Execution statement (issue #46, step 2): the work carried out per term, per
 * post, next to the estimate.
 *
 * The quantities live in `schedule.execution`, apart from the items, so the
 * estimate itself never changes. This file reads that data tolerantly, changes
 * it (always a new object) and builds the statement the screen shows.
 */
import type { CostItem, ExecutionData, ExecutionTerm } from '@/types/costModel';
import { localIsoDate, parseLocalIsoDate } from '@/utils/localDate';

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
  return term;
}

/** The stored terms; missing or broken data reads as "no terms". */
export function readExecution(raw: unknown): ExecutionData {
  const terms = (raw as { terms?: unknown } | null | undefined)?.terms;
  if (!Array.isArray(terms)) return NONE;
  const seen = new Set<string>();
  return { terms: terms.map(term => readTerm(term, seen)).filter((term): term is ExecutionTerm => term !== null) };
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

/** Adds a term at the end, with the next number and the period it covers when given. */
export function addTerm(data: ExecutionData, id: string, period: { periodStart?: string; periodEnd?: string } = {}): ExecutionData {
  const term: ExecutionTerm = { id, number: (termNumbers(data).pop() ?? 0) + 1, description: '', quantities: {} };
  if (isIsoDate(period.periodStart)) term.periodStart = period.periodStart;
  if (isIsoDate(period.periodEnd)) term.periodEnd = period.periodEnd;
  return { terms: [...data.terms, term] };
}

/** Changes the description or the period of a term; an empty date clears it. */
export function updateTerm(data: ExecutionData, termId: string, patch: { description?: string; periodStart?: string; periodEnd?: string }): ExecutionData {
  return {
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

/** Removes a term with its quantities; the other terms keep their number. */
export function removeTerm(data: ExecutionData, termId: string): ExecutionData {
  if (!data.terms.some(term => term.id === termId)) return data;
  const numbers = termNumbers(data);
  return { terms: data.terms.map((term, index) => ({ ...term, number: numbers[index] })).filter(term => term.id !== termId) };
}

/** Sets what posts got executed in one term, by item id; zero removes an entry. */
export function setTermQuantities(data: ExecutionData, termId: string, entries: Record<string, number>): ExecutionData {
  return {
    terms: data.terms.map(term => {
      if (term.id !== termId) return term;
      const quantities = { ...term.quantities };
      for (const [itemId, quantity] of Object.entries(entries)) {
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
  id: string;
  depth: number;
  code: string;
  description: string;
}

export interface ExecutionPostRow extends ExecutionAmounts {
  kind: 'post';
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
 */
export function buildExecutionStatement(items: readonly CostItem[], data: ExecutionData, termId: string | null): ExecutionStatement {
  const termIndex = data.terms.findIndex(term => term.id === termId);
  const earlier = termIndex < 0 ? data.terms : data.terms.slice(0, termIndex);
  const current = termIndex < 0 ? null : data.terms[termIndex];

  const byId = new Map(items.map(item => [item.id, item]));
  const totals: ExecutionAmounts = { budgetAmount: 0, previousAmount: 0, termAmount: 0, toDateAmount: 0 };
  const chapterRows = new Map<string, ExecutionChapterRow>();
  /** Chapters with something to measure under them. */
  const used = new Set<string>();
  const rows: ExecutionRow[] = [];
  const add = (target: ExecutionAmounts, source: ExecutionAmounts) => {
    target.budgetAmount += source.budgetAmount;
    target.previousAmount += source.previousAmount;
    target.termAmount += source.termAmount;
    target.toDateAmount += source.toDateAmount;
  };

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

    const total = item.total ?? 0;
    // A post with a total but no quantity is a lump sum: one of it.
    const budgetQuantity = item.quantity || (total !== 0 ? 1 : 0);
    // Without a budget at all there is nothing to take a share of; then the price per unit counts.
    const unitPrice = budgetQuantity !== 0 ? total / budgetQuantity : (item.unitPrice ?? 0);
    const previous = earlier.reduce((sum, term) => sum + (term.quantities[item.id] ?? 0), 0);
    const term = current?.quantities[item.id] ?? 0;
    const toDate = previous + term;
    const row: ExecutionPostRow = {
      kind: 'post', id: item.id, depth: item.depth, code: item.code ?? '', description: item.description ?? '', unit: item.unit ?? '',
      budgetQuantity, unitPrice, previous, term, toDate,
      budgetAmount: total, previousAmount: previous * unitPrice, termAmount: term * unitPrice, toDateAmount: toDate * unitPrice,
    };
    rows.push(row);
    add(totals, row);
    for (const chapter of chapters) { add(chapter, row); used.add(chapter.id); }
  }

  const shown = new Set(rows.map(row => row.id));
  const booked = new Map<string, number>();
  for (const term of current ? [...earlier, current] : earlier) {
    for (const [itemId, quantity] of Object.entries(term.quantities)) {
      if (!shown.has(itemId) || chapterRows.has(itemId)) booked.set(itemId, (booked.get(itemId) ?? 0) + quantity);
    }
  }
  const missing = [...booked.values()].filter(quantity => Math.abs(quantity) > 1e-9).length;

  // A chapter with nothing to measure under it (only text, or empty) adds nothing here.
  return { rows: rows.filter(row => row.kind === 'post' || used.has(row.id)), totals, missing };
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

export interface TermsOverview {
  /** The rows as they stand after the latest term. */
  rows: ExecutionRow[];
  totals: ExecutionAmounts;
  /** Per row id the amount of each term, in the order of the terms. */
  termAmounts: Map<string, number[]>;
  /** The amount of each term over all posts. */
  termTotals: number[];
}

/** Every term next to the others: what each one added per row. */
export function buildTermsOverview(items: readonly CostItem[], data: ExecutionData): TermsOverview {
  const statements = data.terms.map(term => buildExecutionStatement(items, data, term.id));
  const latest = statements[statements.length - 1] ?? buildExecutionStatement(items, data, null);
  const termAmounts = new Map<string, number[]>(latest.rows.map(row => [row.id, []]));
  for (const statement of statements) for (const row of statement.rows) termAmounts.get(row.id)?.push(row.termAmount);
  return { rows: latest.rows, totals: latest.totals, termAmounts, termTotals: statements.map(statement => statement.totals.termAmount) };
}
