/**
 * The report "Stand van het werk" (issue #142): the execution statement of one
 * term as a document for the client. Everything is worked out here, so the
 * HTML print and the PDF only have to lay the figures out.
 */
import type { CostItem, ExecutionData } from '@/types/costModel';
import { lineValue, MEASUREMENT_DECIMALS } from '@/services/measurement/measurementLines';
import { buildExecutionStatement, progressOf, termNumbers, type ExecutionAmounts } from './executionStatement';
import { contractLevel } from './variations';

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
  const factor = level === 'contract' ? contract.factor : 1;
  const share = progressOf(statement.totals);
  // The sum agreed (with the agreed variations) is the sum agreed, also when the estimate behind it is empty.
  const atContract: ProgressReportAmounts = {
    budgetAmount: contract.sumAfter, previousAmount: contract.toDate - contract.term, termAmount: contract.term, toDateAmount: contract.toDate,
    share: contract.sumAfter !== 0 && share !== null ? contract.toDate / contract.sumAfter : share,
  };
  return {
    termNumber: termNumbers(data)[index],
    termName: term.description,
    periodStart: term.periodStart ?? null,
    periodEnd: term.periodEnd ?? null,
    level,
    rows: statement.rows.map((row): ProgressReportRow => {
      const base: ProgressReportRow = { kind: row.kind, code: row.code, description: row.description, depth: row.depth, ...scaled(row, factor, progressOf(row)) };
      if (row.kind !== 'post') return base;
      // Only plain lines are stored with a term; a formula or a subtotal never gets here.
      const lines = (term.lines?.[row.id] ?? []).map(line => ({
        description: line.description, count: line.count, length: line.length, width: line.width, height: line.height, value: lineValue(line, decimals),
      }));
      return { ...base, unit: row.unit, quantity: row.toDate, ...(lines.length > 0 ? { lines } : {}) };
    }),
    totals: level === 'contract' ? atContract : scaled(statement.totals, 1, share),
    contractTotals: level === 'contract' ? null : atContract,
    missing: statement.missing,
    decimals,
  };
}
