// Issue #142: the payment certificate of a term ("termijnstaat"). From the
// value of the work the earlier terms go off; retention and advance come off
// what is left, and VAT on top.
import { describe, expect, it } from 'vitest';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import {
  addTerm, lockTerm, milestoneShare, milestoneTerm, milestonesTotal, reachMilestone, readExecution, removeTerm, setMilestones, setSettleBy, setTermQuantities, unlockTerm, updateTerm,
} from '@/services/execution/executionStatement';
import { buildPaymentCertificate } from '@/services/execution/paymentCertificate';
import type { CostItem, ExecutionData, PaymentTerms } from '@/types/costModel';

/** Chapter 21 with two posts: 100 m² at 50 (or another price) and 10 m² at 200; 7000 in direct costs. */
function sampleItems(priceA = 50): CostItem[] {
  return recalculateItems([
    makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'a', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: priceA }),
    makeCostItem({ id: 'b', code: '21.20', description: 'Vloer beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10 }),
    makeCostItem({ id: 'b1', description: 'Beton', rowType: 'regel', depth: 2, parentId: 'b', quantity: 10, normQuantity: 0, normUnitPrice: 200 }),
  ]);
}

const twoTerms: ExecutionData = {
  terms: [
    { id: 't1', number: 1, description: 'ruwbouw', periodStart: '2026-10-01', periodEnd: '2026-10-31', quantities: { a: 40 } },
    { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: { a: 25, b: 5 } },
  ],
};

/** Contract sum 8400 on 7000 of direct costs, 5% retention, an advance of 700 and 21% VAT. */
const agreed: PaymentTerms = { contractSum: 8400, retentionPercent: 5, advancePayment: 700, vatShare: 0.21, vatPercent: 21 };

/** A schedule of five milestones that add up to the whole sum. */
const schedule = [
  { id: 'm1', description: 'Bij opdracht', percent: 10 },
  { id: 'm2', description: 'Begane grondvloer gereed', percent: 20 },
  { id: 'm3', description: 'Ruwbouw gereed', percent: 30 },
  { id: 'm4', description: 'Wind- en waterdicht', percent: 25 },
  { id: 'm5', description: 'Oplevering', percent: 15 },
];

describe('milestone payment schedule (issue #142)', () => {
  /** Term 1 reaches the first two milestones, term 2 the third. */
  const reached = setSettleBy(reachMilestone(reachMilestone(reachMilestone(setMilestones(twoTerms, schedule), 'm1', 't1'), 'm2', 't1'), 'm3', 't2'), 'milestones');
  /** The same terms without a schedule. */
  const measured = setMilestones(reached, []);

  it('a term is settled by the milestones reached in it, not by the measured work', () => {
    expect(milestoneShare(schedule, reached, 't1')).toBe(0.3);
    expect(milestoneShare(schedule, reached, 't2')).toBe(0.6);
    // 30% of 8400; the 40 m² booked on post a (2400 by measurement) plays no part.
    expect(buildPaymentCertificate(sampleItems(), reached, 't1', agreed)).toMatchObject({
      basis: 'milestones', share: 0.3, valueToDate: 2520, previous: 0, thisTerm: 2520, retention: 126,
      // 30% of the advance of 700.
      advance: 210, payableExclVat: 2184,
      milestones: [{ percent: 10, amount: 840, term: 1 }, { percent: 20, amount: 1680, term: 1 }, { percent: 30, term: null }, { term: null }, { term: null }],
    });
    expect(buildPaymentCertificate(sampleItems(), reached, 't2', agreed)).toMatchObject({
      basis: 'milestones', share: 0.6, valueToDate: 5040, previous: 2520, thisTerm: 2520, advance: 210,
      milestones: [{ term: 1 }, { term: 1 }, { description: 'Ruwbouw gereed', percent: 30, amount: 2520, term: 2 }, { term: null }, { term: null }],
    });
    // A term without a milestone has nothing to pay.
    const three: ExecutionData = { ...reached, terms: [...reached.terms, { id: 't3', description: '', quantities: { b: 5 } }] };
    expect(buildPaymentCertificate(sampleItems(), three, 't3', agreed)).toMatchObject({ valueToDate: 5040, previous: 5040, thisTerm: 0, payableInclVat: 0, milestones: [{ term: 1 }, { term: 1 }, { term: 2 }, { term: null }, { term: null }] });
    // Without a schedule the same terms follow the measured work.
    expect(measured.milestones).toBeUndefined();
    expect(measured.terms.map(term => term.milestones)).toEqual([undefined, undefined]);
    expect(buildPaymentCertificate(sampleItems(), measured, 't1', agreed)).toMatchObject({ basis: 'work', valueToDate: 2400, milestones: [] });
    expect(measured.settleBy).toBeUndefined();
  });

  it('a schedule alone changes nothing: the certificate counts milestones only when chosen, also in what a lock keeps', () => {
    const byWork = setSettleBy(reached, 'work');
    expect(byWork.settleBy).toBeUndefined();
    expect(byWork.milestones).toEqual(schedule);
    expect(buildPaymentCertificate(sampleItems(), byWork, 't1', agreed)).toMatchObject({ basis: 'work', valueToDate: 2400, milestones: [] });
    expect(lockTerm(byWork, 't1', sampleItems(), agreed, '2026-11-02').terms[0].locked?.milestones).toBeUndefined();
    // No schedule, no choice; the choice survives the project file.
    expect(setSettleBy(twoTerms, 'milestones')).toEqual(twoTerms);
    expect(readExecution(JSON.parse(JSON.stringify(reached))).settleBy).toBe('milestones');
    expect(readExecution({ ...reached, settleBy: 'other' }).settleBy).toBeUndefined();
  });

  it('agreed extra or less work comes on top of the milestones, as an amount of its own', () => {
    // Extra work is filled in on the order itself; here all of it is done in term 2.
    const done = { ...reached, terms: reached.terms.map(term => (term.id === 't2' ? { ...term, orderShares: { v1: 1 } } : term)) };
    const order = (amount: number, data: ExecutionData = done): ExecutionData => ({ ...data, variations: [{ id: 'v1', number: 'MW-01', description: 'Extra raam', amount, approvedOn: '2026-11-10' }] });
    // Agreed in November: term 1 is not touched.
    expect(buildPaymentCertificate(sampleItems(), order(1000), 't1', agreed)).toMatchObject({ share: 0.3, valueToDate: 2520, variationWork: 0, variations: 0, contractSumAfter: 8400 });
    // 60% of 8400 is 5040, and 1000 of extra work on top; the advance keeps following the milestones.
    const extra = buildPaymentCertificate(sampleItems(), order(1000), 't2', agreed)!;
    expect(extra).toMatchObject({
      share: 0.6, contractSum: 8400, variations: 1000, contractSumAfter: 9400, valueToDate: 6040, variationWork: 1000, previous: 2520, thisTerm: 3520, retention: 176, advance: 210, payableExclVat: 3134,
    });
    expect(extra.valueToDate - extra.variationWork).toBe(extra.share! * extra.contractSum);
    // Nothing filled in yet: agreed, and nothing to pay for it.
    expect(buildPaymentCertificate(sampleItems(), order(1000, reached), 't2', agreed)).toMatchObject({ contractSumAfter: 9400, valueToDate: 5040, variationWork: 0, orders: [{ number: 'MW-01', description: 'Extra raam', amount: 1000, share: 0 }] });
    // Less work comes off at once.
    expect(buildPaymentCertificate(sampleItems(), order(-1000), 't2', agreed)).toMatchObject({ share: 0.6, valueToDate: 4040, variationWork: -1000, thisTerm: 1520 });
    // Settled by the measured work the orders are part of its value, and no amount of their own.
    expect(buildPaymentCertificate(sampleItems(), setSettleBy(order(1000), 'work'), 't2', agreed)).toMatchObject({ basis: 'work', valueToDate: 6100, variationWork: 0 });
  });

  it('a milestone is in one term at most, and can go back to "still to come"', () => {
    expect(milestoneTerm(reached, 'm3')).toBe('t2');
    expect(milestoneTerm(reached, 'm4')).toBeNull();
    const moved = reachMilestone(reached, 'm2', 't2');
    expect(moved.terms.map(term => term.milestones)).toEqual([['m1'], ['m3', 'm2']]);
    const back = reachMilestone(reachMilestone(moved, 'm1', null), 'm1', null);
    expect(back.terms[0].milestones).toBeUndefined();
    expect(reachMilestone(reached, 'm3', 't2')).toBe(reached);
    expect(reachMilestone(reached, 'm4', 'nope')).toBe(reached);
    // A term that goes takes its milestones along: they are still to come again.
    expect(milestoneTerm(removeTerm(reached, 't2'), 'm3')).toBeNull();
  });

  it('a locked term keeps its milestones and the schedule of that day', () => {
    const data = lockTerm(reached, 't1', sampleItems(), agreed, '2026-11-02');
    expect(data.terms[0].locked?.milestones).toEqual(schedule);
    // What is settled stays where it is; nothing new goes onto the locked term.
    expect(reachMilestone(data, 'm1', 't2')).toBe(data);
    expect(reachMilestone(data, 'm2', null)).toBe(data);
    expect(reachMilestone(data, 'm4', 't1')).toBe(data);
    expect(milestoneTerm(reachMilestone(data, 'm4', 't2'), 'm4')).toBe('t2');
    // Afterwards the first milestone is set to 15% and the sum goes up: term 1 stays, term 2 takes it off as it stood.
    const today: PaymentTerms = { ...agreed, contractSum: 10000 };
    const changed = setMilestones(data, schedule.map(m => (m.id === 'm1' ? { ...m, percent: 15 } : m)));
    expect(buildPaymentCertificate(sampleItems(), changed, 't1', today)).toMatchObject({ contractSum: 8400, valueToDate: 2520, thisTerm: 2520 });
    // 65% of 10000 by now, less the 2520 of term 1.
    expect(buildPaymentCertificate(sampleItems(), changed, 't2', today)).toMatchObject({ contractSum: 10000, share: 0.65, valueToDate: 6500, previous: 2520, thisTerm: 3980 });
    // A milestone that leaves the schedule stays on the locked term, and goes from the open one.
    const fewer = setMilestones(data, schedule.filter(m => m.id !== 'm1' && m.id !== 'm3'));
    expect(fewer.terms.map(term => term.milestones)).toEqual([['m1', 'm2'], undefined]);
    expect(buildPaymentCertificate(sampleItems(), fewer, 't1', today)).toMatchObject({ valueToDate: 2520 });
    // The lock survives reading the file back.
    expect(readExecution(JSON.parse(JSON.stringify(data)))).toEqual(data);
  });

  it('the schedule is read from the file, whatever it holds, and every change of the terms keeps it', () => {
    const stored = { milestones: [...schedule, null, { id: 'm1', description: 'dubbel', percent: 5 }, { description: 'zonder id', percent: 5 }, { id: 'm6', description: 7, percent: 250 }, { id: 'm7', percent: 'veel' }] };
    // A schedule can be there before the first term.
    expect(readExecution(stored)).toEqual({ terms: [], milestones: [...schedule, { id: 'm6', description: '', percent: 100 }, { id: 'm7', description: '', percent: 0 }] });
    expect(readExecution({ terms: [], milestones: 'none' })).toEqual({ terms: [] });
    let data = addTerm(setMilestones({ terms: [] }, schedule), 't1', {});
    data = updateTerm(data, 't1', { description: 'ruwbouw' });
    data = setTermQuantities(data, 't1', { a: 10 });
    data = reachMilestone(data, 'm1', 't1');
    data = unlockTerm(lockTerm(data, 't1', sampleItems(), agreed, '2026-11-02'), 't1');
    data = removeTerm(addTerm(data, 't2', {}), 't2');
    expect(data.milestones).toEqual(schedule);
    expect(data.terms.map(term => term.milestones)).toEqual([['m1']]);
    expect(milestonesTotal(schedule)).toBe(100);
    expect(milestonesTotal([{ id: 'a', description: '', percent: 33.3 }, { id: 'b', description: '', percent: 33.3 }, { id: 'c', description: '', percent: 33.4 }])).toBe(100);
    expect(milestonesTotal(undefined)).toBe(0);
    // Milestones on a term: text ids only, each once.
    expect(readExecution({ terms: [{ id: 't1', description: '', quantities: {}, milestones: ['m1', 'm1', 4, '', 'm2'] }] }).terms[0].milestones).toEqual(['m1', 'm2']);
  });
});

describe('payment certificate of a term (issue #142)', () => {
  it('the first term: the value of the work, less retention and the advance in step with the work, plus VAT', () => {
    // 40 m² of post a is 2000 of 7000 in direct costs, so 2400 of the contract sum.
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 't1', agreed)).toEqual({
      termNumber: 1, termName: 'ruwbouw', periodStart: '2026-10-01', periodEnd: '2026-10-31', lockedDate: null,
      contractSum: 8400, variations: 0, contractSumAfter: 8400, share: 2000 / 7000,
      valueToDate: 2400, previous: 0, thisTerm: 2400, variationWork: 0, takenOff: { toDate: 0, before: 0 }, orders: [],
      retentionPercent: 5, retention: 120,
      // 2400 of 8400 is done, so that share of the advance of 700 is settled.
      advance: 200,
      payableExclVat: 2080, vatPercent: 21, vat: 436.8, payableInclVat: 2516.8,
      missing: 0, basis: 'work', milestones: [], contractNumber: '', signing: null,
    });
  });

  it('what a term settled of the advance stays settled, whatever is added to the estimate or taken back afterwards', () => {
    const one: ExecutionData = { terms: [twoTerms.terms[0], { id: 't2', description: '', quantities: { a: -10 } }] };
    // Term 1 is locked: 2400 of 8400, so 200 of the advance is settled.
    const data = lockTerm(one, 't1', sampleItems(), agreed, '2026-11-02');
    // Then 5000 comes into the estimate without an order: that changes nothing. Term 2 takes back ten m² of post a.
    const extra = makeCostItem({ id: 'c', code: '21.30', description: 'Meerwerk', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'st', quantity: 1, materialPrice: 5000 });
    const items = recalculateItems([...sampleItems(), extra]);
    // 1500 of 7000 in direct costs is 1800 of 8400. In step with the work 150 of the advance would be settled by now; the 200 of term 1 is not handed back.
    expect(buildPaymentCertificate(items, data, 't2', agreed)).toMatchObject({
      contractSum: 8400, valueToDate: 1800, previous: 2400, thisTerm: -600, retention: -30, advance: 0, payableExclVat: -570,
    });
    // A third term that brings the work to half settles what is left up to half of the advance: 350 less the 200.
    const three: ExecutionData = { ...data, terms: [...data.terms, { id: 't3', description: '', quantities: { b: 10 } }] };
    expect(buildPaymentCertificate(items, three, 't3', agreed)).toMatchObject({ valueToDate: 4200, previous: 1800, thisTerm: 2400, advance: 150 });
  });

  it('never more is settled than the advance, also when it was lowered after a term was locked', () => {
    const data = lockTerm(twoTerms, 't1', sampleItems(), agreed, '2026-11-02');
    // 200 is settled in term 1; afterwards the advance is set to 150.
    expect(buildPaymentCertificate(sampleItems(), data, 't2', { ...agreed, advancePayment: 150 })).toMatchObject({ thisTerm: 2700, advance: 0 });
  });

  it('posts that fell out of the estimate are counted on the certificate', () => {
    const gone: ExecutionData = { terms: [{ id: 't1', description: '', quantities: { a: 40, gone: 3 } }] };
    expect(buildPaymentCertificate(sampleItems(), gone, 't1', agreed)).toMatchObject({ valueToDate: 2400, missing: 1 });
  });

  it('a later term pays what it adds to the earlier terms', () => {
    const certificate = buildPaymentCertificate(sampleItems(), twoTerms, 't2', agreed)!;
    // 4250 of 7000 in direct costs is 5100 of the contract sum; term 1 came to 2400.
    expect(certificate).toMatchObject({
      termNumber: 2, periodStart: null, periodEnd: '2026-11-30',
      valueToDate: 5100, previous: 2400, thisTerm: 2700, retention: 135, advance: 225,
      payableExclVat: 2340, vat: 491.4, payableInclVat: 2831.4,
    });
    expect(certificate.share).toBeCloseTo(4250 / 7000);
  });

  it('a locked term keeps its certificate; the next one takes it off as it stood', () => {
    const data = lockTerm(twoTerms, 't1', sampleItems(), agreed, '2026-11-02');
    // Afterwards post a gets dearer, a higher sum is agreed and the retention is dropped.
    const later = sampleItems(60);
    const today: PaymentTerms = { contractSum: 9000, retentionPercent: 0, advancePayment: 700, vatShare: 0.21, vatPercent: 21 };
    expect(buildPaymentCertificate(later, data, 't1', today)).toMatchObject({
      lockedDate: '2026-11-02', contractSum: 8400, valueToDate: 2400, thisTerm: 2400, retention: 120, advance: 200, payableInclVat: 2516.8,
    });
    // Term 2: 4250 of the 7000 in the contract is 5464.29 of 9000. Term 1 comes off as 2400, as it stood.
    expect(buildPaymentCertificate(later, data, 't2', today)).toMatchObject({
      lockedDate: null, contractSum: 9000, valueToDate: 5464.29, previous: 2400, thisTerm: 3064.29, retentionPercent: 0, retention: 0,
      // 700 × 5464.29 / 9000 is settled by now, of which 200 in term 1.
      advance: 225, payableExclVat: 2839.29, vat: 596.25, payableInclVat: 3435.54,
    });
  });

  it('the advance is settled once, also when more is done than was budgeted', () => {
    const over: ExecutionData = { terms: [{ id: 't1', description: '', quantities: { a: 100, b: 10 } }, { id: 't2', description: '', quantities: { a: 10 } }] };
    expect(buildPaymentCertificate(sampleItems(), over, 't1', agreed)).toMatchObject({ share: 1, valueToDate: 8400, advance: 700 });
    // Ten more m² of post a: 500 in direct costs, 600 at contract level, and no advance left to settle.
    expect(buildPaymentCertificate(sampleItems(), over, 't2', agreed)).toMatchObject({ thisTerm: 600, retention: 30, advance: 0, payableExclVat: 570 });
  });

  it('a correction below zero gives a certificate below zero', () => {
    const back: ExecutionData = { terms: [{ id: 't1', description: '', quantities: { a: 40 } }, { id: 't2', description: '', quantities: { a: -10 } }] };
    expect(buildPaymentCertificate(sampleItems(), back, 't2', agreed)).toMatchObject({ valueToDate: 1800, previous: 2400, thisTerm: -600, retention: -30, advance: -50, payableExclVat: -520 });
  });

  it('without retention, advance or VAT those lines are zero; two VAT rates have no single percentage', () => {
    const plain: PaymentTerms = { contractSum: 7000, retentionPercent: 0, advancePayment: 0, vatShare: 0 };
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 't1', plain)).toMatchObject({
      valueToDate: 2000, thisTerm: 2000, retention: 0, advance: 0, payableExclVat: 2000, vatPercent: null, vat: 0, payableInclVat: 2000,
    });
    const mixed: PaymentTerms = { ...plain, vatShare: 0.15 };
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 't1', mixed)).toMatchObject({ vatPercent: null, vat: 300, payableInclVat: 2300 });
  });

  it('an estimate without amounts has nothing to pay, and an unknown term has no certificate', () => {
    expect(buildPaymentCertificate([], twoTerms, 't2', agreed)).toMatchObject({ share: null, valueToDate: 0, previous: 0, thisTerm: 0, payableInclVat: 0 });
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 'nope', agreed)).toBeNull();
  });

  it('amounts are rounded per line to the decimals of the currency', () => {
    const odd: PaymentTerms = { contractSum: 10000, retentionPercent: 3.3, advancePayment: 0, vatShare: 0.21, vatPercent: 21 };
    // 2000 / 7000 of 10000 is 2857.142857…
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 't1', odd)).toMatchObject({ valueToDate: 2857.14, retention: 94.29, payableExclVat: 2762.85, vat: 580.2, payableInclVat: 3343.05 });
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 't1', odd, 0)).toMatchObject({ valueToDate: 2857, retention: 94, payableExclVat: 2763, vat: 580, payableInclVat: 3343 });
    // A currency with three decimals: the paper shows two, so the lines are in cents.
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 't1', odd, 3)).toMatchObject({ valueToDate: 2857.14, retention: 94.29, payableExclVat: 2762.85 });
  });
});
