/**
 * The report "Stand van het werk" (issue #142): the execution statement of one
 * term as a document for the client. Everything is worked out here, so the
 * HTML print and the PDF only have to lay the figures out.
 */
import type { CostItem, ExecutionData } from '@/types/costModel';
import { lineValue, MEASUREMENT_DECIMALS } from '@/services/measurement/measurementLines';
import { buildExecutionStatement, progressOf, termNumbers, type ExecutionAmounts, type ExecutionRow } from './executionStatement';
import { contractLevel, contractRows, withoutDropped } from './variations';

/**
 * At which level the amounts of the lines are shown: as direct costs (the
 * prices of the estimate rows), or at the level the client pays at, with the
 * markups of the contract sum spread evenly over the lines.
 */
export type ProgressLevel = 'direct' | 'contract';

export interface ProgressReportAmounts {
  budgetAmount: number;
  /** Executed in the terms before the one of the report. */
  previousAmount: number;
  /** Executed in the term of the report. */
  termAmount: number;
  /** Executed up to and including the term of the report. */
  toDateAmount: number;
  /** Share complete up to and including this term, 1 = complete; null when nothing is budgeted. */
  share: number | null;
}

/** A measurement line of the term under its post: the factors as typed and what they come to. */
export interface ProgressReportLine {
  description: string;
  count: number | null;
  length: number | null;
  width: number | null;
  height: number | null;
  value: number;
}

export interface ProgressReportRow extends ProgressReportAmounts {
  kind: 'chapter' | 'post';
  code: string;
  description: string;
  depth: number;
  /** Posts: the unit and the quantity done up to and including this term. */
  unit?: string;
  quantity?: number;
  /** Posts: the measurement lines of this term, when the term was measured that way. */
  lines?: ProgressReportLine[];
}

export interface ProgressReport {
  /** The number the term goes by on paper. */
  termNumber: number;
  /** Free text of the term, e.g. "ruwbouw gereed"; may be empty. */
  termName: string;
  /** Period the term covers, ISO YYYY-MM-DD; null when not filled in. */
  periodStart: string | null;
  periodEnd: string | null;
  level: ProgressLevel;
  /** Chapters with their sums and the posts below them, in the order of the estimate. */
  rows: ProgressReportRow[];
  /** Sum of the lines, at the level of the report. */
  totals: ProgressReportAmounts;
  /**
   * The same progress at contract level, for a report in direct costs: the
   * line under the total that says what it comes to for the client. Null in a
   * report that is at contract level already.
   */
  contractTotals: ProgressReportAmounts | null;
  /** Variation orders are agreed: the sum at contract level is the one after them, and is called that. */
  variations: boolean;
  /** Posts with booked quantities that are no line of the estimate any more; they are in none of the amounts. */
  missing: number;
  /** Decimals of the measurement factors and outcomes, as set for the project. */
  decimals: number;
}

const scaled = (row: ExecutionAmounts, factor: number, share: number | null): ProgressReportAmounts => ({
  budgetAmount: row.budgetAmount * factor,
  previousAmount: row.previousAmount * factor,
  termAmount: row.termAmount * factor,
  toDateAmount: row.toDateAmount * factor,
  share,
});

/** The rows of chapters that do not count, without those inside them that do. */
function hiddenRows(rows: readonly ExecutionRow[], excluded: ReadonlySet<string>, approved: ReadonlySet<string>): Set<string> {
  const hidden = new Set<string>();
  const above: { depth: number; out: boolean; id: string }[] = [];
  for (const row of rows) {
    while (above.length > 0 && above[above.length - 1].depth >= row.depth) above.pop();
    const out = excluded.has(row.id) || (!approved.has(row.id) && (above[above.length - 1]?.out ?? false));
    if (out) hidden.add(row.id);
    // A chapter that counts keeps the chapters above it on paper.
    else for (const chapter of above) hidden.delete(chapter.id);
    if (row.kind === 'chapter') above.push({ depth: row.depth, out, id: row.id });
  }
  return hidden;
}

/**
 * The report for one term; null when the term does not exist. `items` are the
 * rows of the chosen variant with their totals (see `variantCalculatedItems`),
 * `contractSum` is the sum the client pays, excl. VAT (see `effectiveContractSum`),
 * and `estimated` true when that is the estimate total for want of an agreed sum.
 */
export function buildProgressReport(
  items: readonly CostItem[],
  data: ExecutionData,
  termId: string,
  contractSum: number,
  level: ProgressLevel = 'direct',
  decimals: number = MEASUREMENT_DECIMALS,
  estimated = false,
): ProgressReport | null {
  const index = data.terms.findIndex(term => term.id === termId);
  if (index < 0) return null;
  const term = data.terms[index];
  const statement = buildExecutionStatement(items, data, termId);
  const contract = contractLevel(data, termId, statement, contractSum, estimated);
  // Dropped work is not to be done any more: the lines and their share go by what stays.
  const stays = withoutDropped(statement, contract);
  const share = progressOf(stays.totals);
  // What the terms before this one came to, as they stood themselves: this term is the difference, as on its payment certificate.
  const before = index > 0 ? buildExecutionStatement(items, data, data.terms[index - 1].id) : null;
  const contractBefore = before && contractLevel(data, data.terms[index - 1].id, before, contractSum, estimated);
  const previous = contractBefore?.toDate ?? 0;
  // The sum agreed (with the agreed variations) is the sum agreed, also when the estimate behind it is empty.
  const atContract: ProgressReportAmounts = {
    budgetAmount: contract.sumAfter, previousAmount: previous, termAmount: contract.toDate - previous, toDateAmount: contract.toDate,
    share: contract.sumAfter !== 0 && share !== null ? contract.toDate / contract.sumAfter : share,
  };
  const atLevel = level === 'contract' ? contractRows(statement.rows, contract) : null;
  const earlier = level === 'contract' && before && contractBefore ? contractRows(before.rows, contractBefore) : null;
  const shareAt = (value: { budget: number; toDate: number }, row: ExecutionRow) => (value.budget !== 0 ? value.toDate / value.budget : contract.factor === 0 ? progressOf(row) : null);
  const split = (value: { budget: number; toDate: number }, past: number) =>
    ({ budgetAmount: value.budget, previousAmount: past, termAmount: value.toDate - past, toDateAmount: value.toDate });
  // Work of an order nobody agreed to yet is in none of the amounts at contract level, so it is no line there either.
  const left = atLevel ? hiddenRows(statement.rows, new Set(contract.excluded), new Set(contract.approved)) : null;
  // Orders without a row of the estimate: a line of their own, so the lines add up to the total.
  const loose = (atLevel?.loose ?? []).map((order): ProgressReportRow => ({
    kind: 'post', code: order.number, description: order.description, depth: 0,
    ...split({ budget: order.amount, toDate: order.toDate }, earlier?.loose.find(other => other.id === order.id)?.toDate ?? 0),
    share: order.amount !== 0 ? order.toDate / order.amount : null,
  }));
  return {
    termNumber: termNumbers(data)[index],
    termName: term.description,
    periodStart: term.periodStart ?? null,
    periodEnd: term.periodEnd ?? null,
    level,
    rows: [...stays.rows.filter(row => !left?.has(row.id)).map((row): ProgressReportRow => {
      const value = atLevel?.values.get(row.id);
      const amounts = value ? { ...split(value, earlier?.values.get(row.id)?.toDate ?? 0), share: shareAt(value, row) } : scaled(row.gone ? { ...row, budgetAmount: row.toDateAmount } : row, 1, row.gone ? null : progressOf(row));
      const base: ProgressReportRow = { kind: row.kind, code: row.code, description: row.description, depth: row.depth, ...amounts };
      if (row.kind !== 'post') return base;
      // Only plain lines are stored with a term; a formula or a subtotal never gets here.
      const lines = (term.lines?.[row.id] ?? []).map(line => ({
        description: line.description, count: line.count, length: line.length, width: line.width, height: line.height, value: lineValue(line, decimals),
      }));
      return { ...base, unit: row.unit, quantity: row.toDate, ...(lines.length > 0 ? { lines } : {}) };
    }), ...loose],
    totals: level === 'contract' ? atContract : scaled(stays.totals, 1, share),
    contractTotals: level === 'contract' ? null : atContract,
    variations: Math.abs(contract.variations) >= 0.005,
    missing: statement.missing,
    decimals,
  };
}
