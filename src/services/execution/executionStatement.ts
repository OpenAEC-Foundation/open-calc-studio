/**
 * Execution statement (issue #46, step 2): the work carried out per term, per
 * post, next to the estimate.
 *
 * The quantities live in `schedule.execution`, apart from the items, so the
 * estimate itself never changes. This file reads that data tolerantly, changes
 * it (always a new object) and builds the statement the screen shows.
 */
import type { CostItem, ExecutionData, ExecutionTerm } from '@/types/costModel';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const NONE: ExecutionData = { terms: [] };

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
  if (typeof r.date === 'string' && ISO_DATE.test(r.date)) term.date = r.date;
  return term;
}

/** The stored terms; missing or broken data reads as "no terms". */
export function readExecution(raw: unknown): ExecutionData {
  const terms = (raw as { terms?: unknown } | null | undefined)?.terms;
  if (!Array.isArray(terms)) return NONE;
  const seen = new Set<string>();
  return { terms: terms.map(term => readTerm(term, seen)).filter((term): term is ExecutionTerm => term !== null) };
}

/** Adds a term at the end. */
export function addTerm(data: ExecutionData, id: string, date?: string): ExecutionData {
  const term: ExecutionTerm = { id, description: '', quantities: {} };
  if (date && ISO_DATE.test(date)) term.date = date;
  return { terms: [...data.terms, term] };
}

/** Changes the description or date of a term; an empty date clears it. */
export function updateTerm(data: ExecutionData, termId: string, patch: { description?: string; date?: string }): ExecutionData {
  return {
    terms: data.terms.map(term => {
      if (term.id !== termId) return term;
      const next: ExecutionTerm = { ...term };
      if (patch.description !== undefined) next.description = patch.description;
      if (patch.date !== undefined) {
        if (ISO_DATE.test(patch.date)) next.date = patch.date;
        else delete next.date;
      }
      return next;
    }),
  };
}

/** Removes a term with its quantities; later terms move up one number. */
export function removeTerm(data: ExecutionData, termId: string): ExecutionData {
  return { terms: data.terms.filter(term => term.id !== termId) };
}

/** Sets what one post got executed in one term; zero removes the entry. */
export function setTermQuantity(data: ExecutionData, termId: string, itemId: string, quantity: number): ExecutionData {
  return {
    terms: data.terms.map(term => {
      if (term.id !== termId) return term;
      const quantities = { ...term.quantities };
      if (Number.isFinite(quantity) && quantity !== 0) quantities[itemId] = quantity;
      else delete quantities[itemId];
      return { ...term, quantities };
    }),
  };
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
}

const isPost = (item: CostItem) => item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost';

/**
 * The statement for one term. `items` are the rows of the chosen variant in
 * document order, with their totals (see `variantCalculatedItems`).
 *
 * A row to measure is the top-most post: a post under another post is part of
 * that post's price. A loose resource line directly under a chapter counts as
 * a row too. Chapters above them carry the sums; a chapter without such rows
 * is left out.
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
    let underPost = false;
    const seen = new Set<string>();
    for (let parentId = item.parentId; parentId && !seen.has(parentId);) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      if (isPost(parent)) { underPost = true; break; }
      const chapter = chapterRows.get(parent.id);
      if (chapter) chapters.push(chapter);
      parentId = parent.parentId;
    }
    if (underPost) continue;

    const budgetQuantity = item.quantity ?? 0;
    const total = item.total ?? 0;
    // Without a budgeted quantity there is nothing to take a share of; then the price per unit counts.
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

  // A chapter with nothing to measure under it (only text, or empty) adds nothing here.
  return { rows: rows.filter(row => row.kind === 'post' || used.has(row.id)), totals };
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

/**
 * What the user typed in a quantity field: a number, or a percentage of the
 * budgeted quantity ("50%"). Null when unreadable, or a percentage without a
 * budgeted quantity to take it of.
 */
export function parseExecutedInput(text: string, budgetQuantity: number, parseNumber: (text: string) => number | null): number | null {
  const trimmed = text.trim();
  if (!trimmed.endsWith('%')) return parseNumber(trimmed);
  const percent = parseNumber(trimmed.slice(0, -1));
  if (percent === null || budgetQuantity === 0) return null;
  return budgetQuantity * percent / 100;
}
