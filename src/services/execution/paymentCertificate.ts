/**
 * Payment certificate of one term (issue #142, "termijnstaat"): what the
 * client owes for the term. From the value of the work up to this term the
 * earlier terms go off; of what is left the retention is withheld and the
 * advance is settled; VAT comes on top.
 *
 * Amounts are at contract level (the contract sum holds the markups), excl.
 * VAT until the last two lines, and rounded per line so the paper adds up.
 */
import type { CostItem, ExecutionData, PaymentTerms } from '@/types/costModel';
import { buildExecutionStatement, milestoneShare, progressOf, termMilestones, termNumbers, termPaymentTerms } from './executionStatement';
import { contractLevel, type ContractLevel } from './variations';

export interface PaymentCertificate {
  termNumber: number;
  termName: string;
  periodStart: string | null;
  periodEnd: string | null;
  /** The day the term was locked; null while it is open, and then the certificate is provisional. */
  lockedDate: string | null;
  contractSum: number;
  /** Variation orders agreed up to this term, at contract level; 0 without any. */
  variations: number;
  /** Contract sum plus the agreed variations. */
  contractSumAfter: number;
  /** Share of the work complete up to this term, 1 = all of it; null when nothing is budgeted. */
  share: number | null;
  /** Value of the work up to and including this term. */
  valueToDate: number;
  /** The agreed orders by name; `share` is how much of extra work is billed, null for what comes off. Empty when a locked term kept no names. */
  orders: { number: string; description: string; amount: number; share: number | null }[];
  /** What the earlier terms came to. */
  previous: number;
  /** What this term adds: the value to date less the earlier terms. */
  thisTerm: number;
  /** With milestones: the part of the value that comes from variation orders and not from the milestones. */
  variationWork: number;
  /** The part of that from orders that drop work: with milestones a term can hold some of it back. Up to this term, and up to the one before. */
  takenOff: { toDate: number; before: number };
  retentionPercent: number;
  /** Withheld from this term. */
  retention: number;
  /** Part of the advance settled in this term. */
  advance: number;
  payableExclVat: number;
  /** The VAT rate in percent, when the estimate has one rate. */
  vatPercent: number | null;
  vat: number;
  payableInclVat: number;
  /** Posts with booked quantities that are no longer in the estimate; they do not count. */
  missing: number;
  /**
   * What the value is taken from: the measured stand of the work, or the
   * milestones reached (a contract with a milestone payment schedule).
   */
  basis: 'work' | 'milestones';
  /** With milestones: the whole schedule, each with its amount and the number of the term it was reached in; null while it is still to come. */
  milestones: { description: string; percent: number; amount: number; term: number | null }[];
  /** The contract reference, printed in front of the term; empty when there is none. */
  contractNumber: string;
  /** Place, date and the two parties to sign, when the contract data ask for boxes to sign; else null. */
  signing: { place: string; date: string; contractor: string; client: string } | null;
}

/**
 * The part of an advance that is settled once this value of work is reached,
 * of `whole`, the contract work that is to be done: in step with the work,
 * never more than the advance. With all the work dropped it is due at once.
 */
function advanceSettled(terms: PaymentTerms, value: number, whole: number): number {
  if (terms.advancePayment <= 0 || terms.contractSum <= 0) return 0;
  return terms.advancePayment * (whole < 0.005 ? 1 : Math.min(1, Math.max(0, value / whole)));
}

/**
 * `items` are the rows of the chosen variant with their totals (see
 * `variantCalculatedItems`); `today` what an open term counts with (see
 * `paymentTermsOf`). A locked term counts with what it kept, and the term
 * before it comes off as it stood on its own certificate. The advance is
 * followed from the first term on: what an earlier term settled stays settled,
 * also when the contract sum grew since. Amounts are in cents at the finest,
 * as the paper shows them. Null for an unknown term.
 *
 * With a milestone payment schedule the value is the share of the contract
 * sum that fell due with the milestones reached up to the term; the measured
 * stand of the work then plays no part. Dropped work comes off the milestones
 * reached, but a term does not hand back what an earlier one billed for them
 * as long as more is to come: what is left to take off moves on to the next.
 * Everything after that line is the same.
 */
export function buildPaymentCertificate(items: readonly CostItem[], data: ExecutionData, termId: string, today: PaymentTerms, digits = 2): PaymentCertificate | null {
  const index = data.terms.findIndex(term => term.id === termId);
  if (index < 0) return null;
  const term = data.terms[index];
  const scale = 10 ** Math.min(2, Math.max(0, digits));
  const round = (value: number) => { const rounded = Math.round(value * scale) / scale; return rounded === 0 ? 0 : rounded; };

  // Every certificate from the first one on: each takes the value of the one before and what is settled of the advance so far.
  let terms = today;
  let statement = buildExecutionStatement(items, data, data.terms[0].id);
  let level: ContractLevel = contractLevel(data, data.terms[0].id, statement, today.contractSum, today.estimated);
  let valueToDate = 0, previous = 0, thisTerm = 0, variationWork = 0, advance = 0, settled = 0;
  let takenOff = { toDate: 0, before: 0 };
  // What the extra work came to in the term before: that is billed on its own, next to the milestones.
  let extraBefore = 0;
  for (let at = 0; at <= index; at++) {
    const id = data.terms[at].id;
    terms = termPaymentTerms(data, id, today);
    if (at > 0) statement = buildExecutionStatement(items, data, id);
    level = contractLevel(data, id, statement, today.contractSum, today.estimated);
    previous = valueToDate;
    const milestones = termMilestones(data, id);
    // Agreed variation work is billed by its progress, also next to a milestone schedule.
    const reached = milestones ? round(level.contractSum * milestoneShare(milestones, data, id)) : 0;
    const extra = level.variationWork - level.dropped;
    valueToDate = round(milestones ? Math.max(reached + level.dropped, Math.min(previous - extraBefore, reached, level.contractSum + level.dropped)) + extra : level.toDate);
    extraBefore = extra;
    variationWork = milestones ? round(valueToDate - reached) : 0;
    takenOff = { toDate: milestones ? round(variationWork - (level.variationWork - level.dropped)) : round(level.dropped), before: takenOff.toDate };
    thisTerm = round(valueToDate - previous);
    // The advance goes in step with the contract work, measured against what is to be done of it: extra work leaves it be, dropped work is not to be done.
    const whole = level.contractSum + level.dropped;
    const contractDone = valueToDate - round(level.variationWork - level.dropped);
    advance = advanceSettled({ ...terms, contractSum: level.contractSum }, contractDone, whole) - settled;
    if (thisTerm >= 0) {
      // A term that adds work never hands back advance, and as long as work is to come it does not go below zero for it.
      if (contractDone < whole - 0.005) advance = Math.min(advance, thisTerm - round(thisTerm * terms.retentionPercent / 100));
      advance = Math.max(0, advance);
    }
    // No more is settled than there is left.
    advance = round(Math.min(advance, Math.max(0, terms.advancePayment - settled)));
    settled = round(settled + advance);
  }
  const schedule = termMilestones(data, termId);
  const retention = round(thisTerm * terms.retentionPercent / 100);
  const payableExclVat = round(thisTerm - retention - advance);
  const vat = round(payableExclVat * terms.vatShare);
  return {
    termNumber: termNumbers(data)[index],
    termName: term.description,
    periodStart: term.periodStart ?? null,
    periodEnd: term.periodEnd ?? null,
    lockedDate: term.locked?.date ?? null,
    contractSum: round(level.contractSum),
    variations: round(level.variations),
    contractSumAfter: round(level.sumAfter),
    orders: Math.abs(level.orderValues.reduce((sum, order) => sum + order.amount, 0) - level.variations) < 0.01
      ? level.orderValues.map(({ number, description, amount, toDate, rest }) => ({ number, description, amount: round(amount), share: rest === undefined && amount > 0 ? toDate / amount : null })) : [],
    share: schedule ? milestoneShare(schedule, data, termId) : level.sumAfter !== 0 && progressOf(statement.totals) !== null ? level.toDate / level.sumAfter : progressOf(statement.totals),
    valueToDate, previous, thisTerm, variationWork, takenOff,
    retentionPercent: terms.retentionPercent,
    retention, advance, payableExclVat,
    vatPercent: terms.vatShare > 0 ? terms.vatPercent ?? null : null,
    vat,
    payableInclVat: round(payableExclVat + vat),
    // Posts that fell out of the estimate do not touch an amount that comes from milestones.
    missing: schedule ? 0 : statement.missing,
    basis: schedule ? 'milestones' : 'work',
    milestones: schedule
      ? schedule.map(({ id, description, percent }) => {
        const at = data.terms.slice(0, index + 1).findIndex(other => other.milestones?.includes(id));
        return { description, percent, amount: round(level.contractSum * percent / 100), term: at < 0 ? null : termNumbers(data)[at] };
      })
      : [],
    // The paper side: filled in from the contract data by `paymentCertificateFor`.
    contractNumber: '',
    signing: null,
  };
}
