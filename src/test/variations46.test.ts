// Issue #46: meer- en minderwerk. The contract is laid down once; variation
// orders on top of it count only once the client agreed.
import { describe, expect, it } from 'vitest';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { buildExecutionStatement, buildTermsOverview, lockTerm, readExecution, setOrderShare, setTermQuantities, valueBefore } from '@/services/execution/executionStatement';
import { buildPaymentCertificate } from '@/services/execution/paymentCertificate';
import { buildProgressReport } from '@/services/execution/progressReport';
import {
  agreeOrder, canRelayBaseline, chapterSums, contractDeviations, contractLevel, countsFrom, layBaseline, orderAmount, nextVariationNumber, setVariations, withoutDropped,
} from '@/services/execution/variations';
import type { CostItem, ExecutionData, PaymentTerms, VariationOrder } from '@/types/costModel';

/** Chapter 21 of 7000 in direct costs; with `extra` also chapter 90 (meerwerk) of 1000. */
function sampleItems(extra = false): CostItem[] {
  return recalculateItems([
    makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'a', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: 50 }),
    makeCostItem({ id: 'b', code: '21.20', description: 'Vloer beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10, materialPrice: 200 }),
    ...(extra ? [
      makeCostItem({ id: 'h2', code: '90', description: 'MEERWERK', rowType: 'chapter', depth: 0, parentId: null }),
      makeCostItem({ id: 'c', code: '90.10', description: 'Extra wand', rowType: 'begrotingspost', depth: 1, parentId: 'h2', unit: 'm²', quantity: 10, materialPrice: 100 }),
    ] : []),
  ]);
}

/** 8400 agreed on 7000 of direct costs: a factor of 1.2. No retention or VAT, an advance of 700. */
const agreed: PaymentTerms = { contractSum: 8400, retentionPercent: 0, advancePayment: 700, vatShare: 0 };

/** One term: 40 m² of post a (2000 direct) and 5 m² of the extra wall c (500 direct). */
const oneTerm: ExecutionData = { terms: [{ id: 't1', number: 1, description: '', periodEnd: '2026-10-31', quantities: { a: 40, c: 5 } }] };

const order = (patch: Partial<VariationOrder>): VariationOrder => ({ id: 'v1', number: 'MW-01', description: 'Extra wand', ...patch });
const levelOf = (data: ExecutionData, items: CostItem[], termId: string | null = 't1') =>
  contractLevel(data, termId, buildExecutionStatement(items, data, termId), agreed.contractSum);

describe('meer- en minderwerk (issue #46)', () => {
  it('without orders the value of the work is what it was', () => {
    const data: ExecutionData = { terms: [{ ...oneTerm.terms[0], quantities: { a: 40 } }] };
    expect(levelOf(data, sampleItems())).toMatchObject({ contractSum: 8400, variations: 0, sumAfter: 8400, factor: 1.2, toDate: 2400 });
  });

  it('the work of a chapter whose order is not agreed yet stays out', () => {
    const data = setVariations(oneTerm, [order({ chapterId: 'h2' })]);
    const level = levelOf(data, sampleItems(true));
    // The extra chapter is not contract work, so it does not thin out the factor.
    expect(level.factor).toBeCloseTo(1.2);
    expect(level.toDate).toBeCloseTo(2400);
    expect(level.sumAfter).toBe(8400);
    expect(level.excluded).toEqual(['h2']);
  });

  it('an agreed order adds its chapter to the sum and its work to the value', () => {
    const data = setVariations(oneTerm, [order({ chapterId: 'h2', approvedOn: '2026-10-15' })]);
    const level = levelOf(data, sampleItems(true));
    expect(level.variations).toBeCloseTo(1200);
    expect(level.sumAfter).toBeCloseTo(9600);
    expect(level.toDate).toBeCloseTo(3000);
    expect(level.variationWork).toBeCloseTo(600);
    expect(level.approved).toEqual(['h2']);
  });

  it('a bare amount is billed whole in the term it was agreed in', () => {
    const data = setVariations({ terms: [{ ...oneTerm.terms[0], quantities: { a: 40 } }] }, [order({ amount: -430, approvedOn: '2026-10-15' })]);
    expect(levelOf(data, sampleItems())).toMatchObject({ variations: -430, sumAfter: 7970, toDate: 1970, variationWork: -430 });
    // Not agreed: it counts for nothing.
    const open = setVariations(data, [order({ amount: -430 })]);
    expect(levelOf(open, sampleItems())).toMatchObject({ variations: 0, sumAfter: 8400 });
  });

  it('extra work as a bare amount is billed by the share filled in on the order; without one nothing is billed', () => {
    const later = (id: string, number: number, periodEnd: string) => ({ id, number, description: '', periodEnd, quantities: {} });
    const terms: ExecutionData = { terms: [{ ...oneTerm.terms[0], quantities: { a: 40 } }, later('t2', 2, '2026-11-30'), later('t3', 3, '2026-12-31')] };
    const data = setVariations(terms, [order({ amount: 1000, approvedOn: '2026-10-15' })]);
    const billed = (of: ExecutionData, termId: string) => levelOf(of, sampleItems(), termId).orderValues[0].toDate;
    expect(billed(data, 't1')).toBe(0);
    const half = setOrderShare(data, 't1', 'v1', 0.5);
    expect(levelOf(half, sampleItems())).toMatchObject({ variations: 1000, sumAfter: 9400, toDate: 2900, variationWork: 500 });
    // A term without a share of its own goes by the one before it.
    expect(billed(half, 't2')).toBe(500);
    const done = setOrderShare(half, 't3', 'v1', 1);
    expect([billed(done, 't1'), billed(done, 't2'), billed(done, 't3')]).toEqual([500, 500, 1000]);
    // The stand of today is the one of the latest term.
    expect(contractLevel(done, null, buildExecutionStatement(sampleItems(), done, null), agreed.contractSum).orderValues[0].toDate).toBe(1000);
    // Taken away nothing is billed again; a file keeps it; a locked term does not change.
    expect(billed(setOrderShare(half, 't1', 'v1', null), 't1')).toBe(0);
    expect(setOrderShare(half, 't1', 'v1', null).terms[0]).not.toHaveProperty('orderShares');
    expect(readExecution(JSON.parse(JSON.stringify(half))).terms[0].orderShares).toEqual({ v1: 0.5 });
    const locked = lockTerm(half, 't1', sampleItems(), agreed, '2026-11-01');
    expect(setOrderShare(locked, 't1', 'v1', 1)).toBe(locked);
    expect(billed(locked, 't1')).toBe(500);
    // Less work comes off whole, whatever share stands there.
    const less = setOrderShare(setVariations(terms, [order({ amount: -430, approvedOn: '2026-10-15' })]), 't1', 'v1', 0.5);
    expect(billed(less, 't1')).toBe(-430);
  });

  it('work added without an order is not in the contract: it counts for nothing, and is listed', () => {
    const data = layBaseline({ terms: [{ ...oneTerm.terms[0], quantities: { a: 40 } }] }, buildExecutionStatement(sampleItems(), { terms: [] }, null), 8400, '2026-10-01');
    expect(data.baseline).toMatchObject({ date: '2026-10-01', contractSum: 8400, directTotal: 7000 });
    // Chapter 90 comes in without an order: the contract stays what it was, 8400 over 7000.
    const later = setTermQuantities(data, 't1', { c: 5 });
    expect(levelOf(later, sampleItems(true))).toMatchObject({ factor: 1.2, sumAfter: 8400 });
    expect(levelOf(later, sampleItems(true)).toDate).toBeCloseTo(2400);
    expect(contractDeviations(later, buildExecutionStatement(sampleItems(true), later, 't1'))).toEqual([
      { id: 'c', code: '90.10', description: 'Extra wand', unit: 'm²', before: null, after: 10, gone: false, priceChanged: true },
    ]);
    // In an order the post is no deviation.
    const ordered = setVariations(later, [order({ chapterId: 'h2' })]);
    expect(contractDeviations(ordered, buildExecutionStatement(sampleItems(true), ordered, 't1'))).toEqual([]);
    expect(levelOf(ordered, sampleItems(true)).factor).toBeCloseTo(1.2);
  });

  it('the first lock lays the contract down and keeps how the orders stood', () => {
    const items = sampleItems(true);
    const data = setVariations(oneTerm, [order({ chapterId: 'h2', approvedOn: '2026-10-15' })]);
    const locked = lockTerm(data, 't1', items, agreed, '2026-11-01');
    expect(locked.baseline).toMatchObject({ date: '2026-11-01', contractSum: 8400, directTotal: 7000 });
    expect(Object.keys(locked.baseline!.posts).sort()).toEqual(['a', 'b']);
    expect(locked.terms[0].locked).toMatchObject({ contractSum: 8400, factor: 1.2, approved: ['h2'] });
    expect(locked.terms[0].locked!.variations).toBeCloseTo(1200);
    expect(canRelayBaseline(locked)).toBe(false);
    // An order taken back later leaves the locked term as it was.
    const after = setVariations(locked, []);
    expect(levelOf(after, items).toDate).toBeCloseTo(3000);
    expect(levelOf(after, items).sumAfter).toBeCloseTo(9600);
    // And it survives a save and a load.
    const reread = readExecution(JSON.parse(JSON.stringify(locked)));
    expect(reread.baseline).toEqual(locked.baseline);
    expect(reread.variations).toEqual(locked.variations);
    expect(reread.terms[0].locked).toMatchObject({ factor: 1.2, approved: ['h2'] });
    expect(reread.terms[0].locked!.value!.toDate).toBeCloseTo(3000);
  });

  it('the payment certificate names the variations and settles the advance against the contract sum', () => {
    const data = setVariations(oneTerm, [order({ chapterId: 'h2', approvedOn: '2026-10-15' })]);
    const certificate = buildPaymentCertificate(sampleItems(true), data, 't1', agreed);
    expect(certificate).toMatchObject({ contractSum: 8400, variations: 1200, contractSumAfter: 9600, valueToDate: 3000 });
    expect(certificate!.share).toBeCloseTo(3000 / 9600);
    // The advance goes in step with the contract work (2400), against the contract sum.
    expect(certificate!.advance).toBeCloseTo(200, 2);
  });

  it('the overview and the progress report count the same way', () => {
    const items = sampleItems(true);
    const data = setVariations(oneTerm, [order({ chapterId: 'h2' })]);
    const overview = buildTermsOverview(items, data, agreed.contractSum);
    expect(overview.termValues[0]).toBeCloseTo(2400);
    expect(overview.level.sumAfter).toBe(8400);
    const report = buildProgressReport(items, data, 't1', agreed.contractSum, 'contract');
    expect(report!.totals.toDateAmount).toBeCloseTo(2400);
    expect(report!.totals.budgetAmount).toBe(8400);
  });

  it('an order with a chapter keeps the amount of the day it was agreed', () => {
    const items = sampleItems(true);
    const rows = buildExecutionStatement(items, oneTerm, 't1').rows;
    const agreedOrder = agreeOrder(order({ chapterId: 'h2' }), '2026-10-15', rows, 1.2);
    expect(agreedOrder).toMatchObject({ approvedOn: '2026-10-15', amount: 1200 });
    // The chapter doubles afterwards: the amount stays, and what was done still counts for what it was worth that day.
    const bigger = recalculateItems(items.map(item => (item.id === 'c' ? { ...item, quantity: 20 } : item)));
    const level = levelOf(setVariations(oneTerm, [agreedOrder]), bigger);
    expect(level.variations).toBe(1200);
    expect(level.variationWork).toBeCloseTo(600);
    expect(level.toDate).toBeCloseTo(3000);
    // Taken back, it lets go of the amount again.
    expect(agreeOrder(agreedOrder, '', rows, 1.2)).toEqual(order({ chapterId: 'h2' }));
    // A price typed by hand stays when it is agreed, and when that is taken back.
    const typed = agreeOrder(order({ chapterId: 'h2', amount: 999 }), '2026-10-15', rows, 1.2);
    expect(typed.amount).toBe(999);
    expect(agreeOrder(typed, '', rows, 1.2).amount).toBe(999);
  });

  it('an order counts from the term its day of agreement falls in', () => {
    const items = sampleItems(true);
    const two: ExecutionData = {
      terms: [oneTerm.terms[0], { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: {}, orderShares: { v2: 1 } }],
      variations: [order({ chapterId: 'h2', approvedOn: '2026-11-05' }), order({ id: 'v2', number: 'MW-02', amount: 300, approvedOn: '2026-11-10' })],
    };
    expect(levelOf(two, items, 't1')).toMatchObject({ variations: 0, excluded: ['h2'] });
    expect(levelOf(two, items, 't1').toDate).toBeCloseTo(2400);
    const second = levelOf(two, items, 't2');
    expect(second.variations).toBeCloseTo(1500);
    // The wall of term 1 (600) and the bare 300 both come in with term 2, also in what the term adds.
    expect(second.toDate).toBeCloseTo(3300);
    expect(second.toDate - valueBefore(items, two, 't2', 8400)).toBeCloseTo(900);
    expect(second.counted).toEqual(['v1', 'v2']);
    // Locked, term 1 keeps which orders it counted; term 2 then still takes them in.
    const locked = lockTerm(two, 't1', items, agreed, '2026-11-01');
    expect(locked.terms[0].locked!.orders).toBeUndefined();
    expect(levelOf(locked, items, 't2').toDate - valueBefore(items, locked, 't2', 8400)).toBeCloseTo(900);
    expect(two.variations!.map(entry => countsFrom(two, entry))).toEqual([1, 1]);
    // Agreed in the period of a term that was locked without it: from the next one.
    expect(countsFrom(locked, order({ id: 'v3', amount: 5, approvedOn: '2026-10-20' }))).toBe(1);
    expect(countsFrom(two, order({ amount: 5, approvedOn: '2026-12-24' }))).toBeNull();
    expect(countsFrom(two, order({ amount: 5 }))).toBeNull();
  });

  it('an agreed order whose chapter is gone goes on as an amount, and what a locked term billed stays billed', () => {
    const data = setVariations({ terms: [{ ...oneTerm.terms[0], quantities: { a: 40 } }] }, [order({ chapterId: 'gone', amount: 500, approvedOn: '2026-10-15' })]);
    expect(levelOf(data, sampleItems())).toMatchObject({ variations: 500, toDate: 2400, variationWork: 0 });
    expect(levelOf(setOrderShare(data, 't1', 'v1', 1), sampleItems())).toMatchObject({ variations: 500, toDate: 2900, variationWork: 500 });
    // Half of the wall was billed on term 1, 600 of 1200. Then chapter 90 is deleted: term 2 takes nothing back.
    const two = setVariations({ terms: [oneTerm.terms[0], { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: {} }] }, [order({ chapterId: 'h2', amount: 1200, approvedOn: '2026-10-15' })]);
    const locked = lockTerm(two, 't1', sampleItems(true), agreed, '2026-11-01');
    expect(levelOf(locked, sampleItems(), 't2').orderValues[0].toDate).toBeCloseTo(600);
    expect(levelOf(setOrderShare(locked, 't2', 'v1', 1), sampleItems(), 't2').orderValues[0].toDate).toBe(1200);
  });

  it('an order on a chapter inside the chapter of another order counts its work once', () => {
    // Chapter 90 (1000 direct) with 90.1 (400 direct) in it; both are orders, half of each post is done.
    const items = recalculateItems([
      ...sampleItems(true),
      makeCostItem({ id: 'h3', code: '90.1', description: 'KOZIJN', rowType: 'chapter', depth: 1, parentId: 'h2' }),
      makeCostItem({ id: 'd', code: '90.1.10', description: 'Kozijn', rowType: 'begrotingspost', depth: 2, parentId: 'h3', unit: 'st', quantity: 4, materialPrice: 100 }),
    ]);
    const data: ExecutionData = {
      terms: [{ ...oneTerm.terms[0], quantities: { a: 40, c: 5, d: 2 } }],
      variations: [order({ chapterId: 'h2', approvedOn: '2026-10-15' }), order({ id: 'v2', number: 'MW-02', chapterId: 'h3', approvedOn: '2026-10-15' })],
    };
    const level = levelOf(data, items);
    // 1000 and 400 at 1.2, not 1400 and 400.
    expect(level.variations).toBeCloseTo(1680);
    expect(level.variationWork).toBeCloseTo(840);
    expect(level.toDate).toBeCloseTo(2400 + 840);
  });

  it('without an agreed sum the estimate total holds the orders once', () => {
    const items = sampleItems(true);
    const data = setVariations(oneTerm, [order({ chapterId: 'h2', approvedOn: '2026-10-15' })]);
    // 9600 is the whole estimate at 1.2, chapter 90 included.
    const level = contractLevel(data, 't1', buildExecutionStatement(items, data, 't1'), 9600, true);
    expect(level.contractSum).toBeCloseTo(8400);
    expect(level.sumAfter).toBeCloseTo(9600);
    expect(level.factor).toBeCloseTo(1.2);
  });

  describe('dropped work', () => {
    // 20 of the 100 m² wall is a post of its own: b (2000 direct, 2400 at 1.2) is dropped.
    const dropped = (patch: Partial<VariationOrder> = {}) => order({ number: 'MW-05', less: true, droppedId: 'b', amount: -2400, approvedOn: '2026-10-15', ...patch });
    const all: ExecutionData = { terms: [{ ...oneTerm.terms[0], quantities: { a: 100 } }] };
    const at = (data: ExecutionData, items: CostItem[], today: number, estimated: boolean) => contractLevel(data, 't1', buildExecutionStatement(items, data, 't1'), today, estimated);
    const without = () => recalculateItems(sampleItems().filter(item => item.id !== 'b'));

    it('proposes what the work is worth, less what was done of it', () => {
      const open = order({ less: true, droppedId: 'b' });
      expect(orderAmount(open, buildExecutionStatement(sampleItems(), all, 't1').rows, 1.2)).toBeCloseTo(-2400);
      const started: ExecutionData = { terms: [{ ...oneTerm.terms[0], quantities: { b: 1 } }] };
      const amount = orderAmount(open, buildExecutionStatement(sampleItems(), started, 't1').rows, 1.2);
      expect(amount).toBeCloseTo(-2160);
      // What was done stays billed.
      expect(levelOf(setVariations(started, [dropped({ amount })]), sampleItems()).toDate).toBeCloseTo(240);
    });

    it('comes off once, whether it stays in the estimate or not, with an agreed sum or without', () => {
      const data = setVariations(all, [dropped()]);
      for (const level of [at(data, sampleItems(), 8400, false), at(data, without(), 8400, false), at(data, sampleItems(), 8400, true), at(data, without(), 6000, true)]) {
        expect(level.contractSum).toBeCloseTo(8400);
        expect(level.sumAfter).toBeCloseTo(6000);
        expect(level.factor).toBeCloseTo(1.2);
        // Everything that is left is done: the last bill ends at the sum after changes.
        expect(level.toDate).toBeCloseTo(6000);
      }
    });

    it('of work dropped in part the rest is billed by its progress, and at once when the row is gone', () => {
      const data = setVariations(all, [dropped({ amount: -2000, worth: 2400 })]);
      const items = sampleItems();
      expect(levelOf(data, items)).toMatchObject({ sumAfter: 6400, finished: [] });
      expect(levelOf(data, items).toDate).toBeCloseTo(6000);
      expect(levelOf(data, items).orderValues).toMatchObject([{ rowId: 'b', amount: -2000, rest: 400, toDate: 0 }]);
      // A tenth of the post is 240 of those 400; all of it is not more than the 400.
      const booked = (b: number) => levelOf(setTermQuantities(data, 't1', { b }), items).toDate;
      expect(booked(1)).toBeCloseTo(6240);
      expect(booked(10)).toBeCloseTo(6400);
      const gone = levelOf(data, without());
      expect(gone.toDate).toBeCloseTo(6400);
      expect(gone.orderValues).toMatchObject([{ rest: 400, toDate: 400 }]);
      expect(gone.orderValues[0].rowId).toBeUndefined();
    });

    it('keeps the worth of the day of agreement, whatever happens to the row', () => {
      const cut = (quantity: number) => recalculateItems(sampleItems().map(item => (item.id === 'b' ? { ...item, quantity } : item)));
      const rows = buildExecutionStatement(sampleItems(), all, 't1').rows;
      const agreedOrder = agreeOrder(order({ number: 'MW-05', less: true, droppedId: 'b' }), '2026-10-15', rows, 1.2);
      expect(agreedOrder).toMatchObject({ amount: -2400, worth: 2400 });
      const data = setVariations(all, [agreedOrder]);
      expect(data.variations![0].worth).toBe(2400);
      for (const [items, today, estimated] of [[cut(0), 8400, false], [cut(4), 8400, false], [cut(0), 6000, true], [cut(4), 6960, true]] as const) {
        const level = at(data, items, today, estimated);
        expect(level.sumAfter).toBeCloseTo(6000);
        expect(level.factor).toBeCloseTo(1.2);
        expect(level.toDate).toBeCloseTo(6000);
        expect(level.finished).toEqual(['b']);
      }
      // Also in a term before the agreement: the post that is gone does not move its worth to the others.
      const early: ExecutionData = { ...data, variations: [{ ...agreedOrder, approvedOn: '2026-12-01' }] };
      expect(at(early, without(), 8400, false)).toMatchObject({ sumAfter: 8400, counted: [] });
      expect(at(early, without(), 8400, false).toDate).toBeCloseTo(6000);
      // Another day keeps it, no day lets it go, and so does a file without the day.
      expect(agreeOrder(agreedOrder, '2026-10-20', buildExecutionStatement(cut(4), all, 't1').rows, 1.2)).toMatchObject({ amount: -2400, worth: 2400 });
      expect(agreeOrder(agreedOrder, '', rows, 1.2)).toEqual(order({ number: 'MW-05', less: true, droppedId: 'b' }));
      expect(setVariations(all, [{ ...agreedOrder, approvedOn: undefined }]).variations![0].worth).toBeUndefined();
    });

    it('partly done work that is then cut from the estimate stays billed for what was done', () => {
      const started: ExecutionData = { terms: [{ ...oneTerm.terms[0], quantities: { a: 100, b: 4 } }] };
      const rows = buildExecutionStatement(sampleItems(), started, 't1').rows;
      const agreedOrder = agreeOrder(order({ less: true, droppedId: 'b' }), '2026-10-15', rows, 1.2);
      expect(agreedOrder.amount).toBeCloseTo(-1440);
      const data = setVariations(started, [agreedOrder]);
      const smaller = recalculateItems(sampleItems().map(item => (item.id === 'b' ? { ...item, quantity: 4 } : item)));
      for (const items of [sampleItems(), smaller, without()]) {
        expect(levelOf(data, items).sumAfter).toBeCloseTo(6960);
        expect(levelOf(data, items).toDate).toBeCloseTo(6960);
      }
    });

    it('without an amount and without its row an agreed order counts for nothing', () => {
      const rows = buildExecutionStatement(without(), all, 't1').rows;
      const agreedOrder = agreeOrder(order({ less: true, droppedId: 'b' }), '2026-10-15', rows, 1.2);
      expect(agreedOrder.amount).toBeUndefined();
      expect(levelOf(setVariations(all, [agreedOrder]), without())).toMatchObject({ variations: 0, counted: [] });
    });

    it('the advance is settled over the work that is left, and never makes a term negative', () => {
      // Two terms: 20 m² of the wall, then the floor is dropped; the rest of the wall comes in term 3.
      const data: ExecutionData = {
        terms: [
          { id: 't1', number: 1, description: '', periodEnd: '2026-10-31', quantities: { a: 20 } },
          { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: {} },
          { id: 't3', number: 3, description: '', periodEnd: '2026-12-31', quantities: { a: 80 } },
        ],
        variations: [dropped({ approvedOn: '2026-11-10', worth: 2400 })],
      };
      const terms = data.terms.map(term => buildPaymentCertificate(sampleItems(), data, term.id, { ...agreed, advancePayment: 2100 })!);
      expect(terms.map(term => term.thisTerm)).toEqual([1200, 0, 4800]);
      expect(terms[1].payableExclVat).toBe(0);
      expect(terms.every(term => term.payableExclVat >= 0)).toBe(true);
      // Everything done: the whole advance is settled, and together it is the sum after changes less the advance.
      expect(terms.reduce((sum, term) => sum + term.advance, 0)).toBeCloseTo(2100);
      expect(terms.reduce((sum, term) => sum + term.payableExclVat, 0)).toBeCloseTo(6000 - 2100);
      const locked = readExecution(JSON.parse(JSON.stringify(lockTerm(data, 't2', sampleItems(), { ...agreed, advancePayment: 2100 }, '2026-12-01'))));
      expect(data.terms.map(term => buildPaymentCertificate(sampleItems(), locked, term.id, { ...agreed, advancePayment: 2100 })!.payableExclVat)).toEqual(terms.map(term => term.payableExclVat));
    });

    it('next to milestones a deduction larger than the term moves on to the next', () => {
      const data: ExecutionData = {
        terms: [
          { id: 't1', number: 1, description: '', periodEnd: '2026-10-31', quantities: {}, milestones: ['m1'] },
          { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: {}, milestones: ['m2'] },
          { id: 't3', number: 3, description: '', periodEnd: '2026-12-31', quantities: {}, milestones: ['m3'] },
        ],
        milestones: [{ id: 'm1', description: '', percent: 10 }, { id: 'm2', description: '', percent: 20 }, { id: 'm3', description: '', percent: 70 }],
        settleBy: 'milestones',
        variations: [dropped({ approvedOn: '2026-11-10', worth: 2400 })],
      };
      const terms = data.terms.map(term => buildPaymentCertificate(sampleItems(), data, term.id, { ...agreed, advancePayment: 0 })!);
      expect(terms.map(term => term.thisTerm)).toEqual([840, 0, 5160]);
      // 2520 of milestones, of which 1680 was taken off so far.
      expect(terms[1]).toMatchObject({ valueToDate: 840, variationWork: -1680 });
      expect(terms[2]).toMatchObject({ valueToDate: 6000, variationWork: -2400 });
      // More billed already than there is left to bill at all: that does come back.
      const late = { ...data, milestones: [{ id: 'm1', description: '', percent: 90 }, { id: 'm2', description: '', percent: 5 }, { id: 'm3', description: '', percent: 5 }] };
      expect(data.terms.map(term => buildPaymentCertificate(sampleItems(), late, term.id, { ...agreed, advancePayment: 0 })!.thisTerm)).toEqual([7560, -1560, 0]);
    });

    describe('by its quantity', () => {
      // 4 of the 10 m² floor are done; the floor is worth 2400, so 240 per m².
      const started: ExecutionData = { terms: [{ ...oneTerm.terms[0], quantities: { a: 100, b: 4 } }] };
      const rowsOf = (data: ExecutionData, items = sampleItems()) => buildExecutionStatement(items, data, 't1').rows;
      const open = (patch: Partial<VariationOrder> = {}) => order({ less: true, droppedId: 'b', ...patch });
      const todo = (data: ExecutionData, items = sampleItems()) => withoutDropped(buildExecutionStatement(items, data, 't1'), levelOf(data, items));
      const floor = (data: ExecutionData) => todo(data).rows.find(row => row.id === 'b')!;

      it('nothing filled in means what is not done yet, and that is fixed on the day of agreement', () => {
        const agreedOrder = agreeOrder(open(), '2026-10-15', rowsOf(started), 1.2);
        expect(agreedOrder).toMatchObject({ amount: -1440, worth: 2400, droppedQuantity: 6, droppedOf: 10 });
        const data = setVariations(started, [agreedOrder]);
        expect(levelOf(data, sampleItems())).toMatchObject({ sumAfter: 6960, orderValues: [{ rest: 960, keptQuantity: 4 }] });
        expect(levelOf(data, sampleItems()).toDate).toBeCloseTo(6960);
        // What stays is 4 m², all of it done: nothing is left to do, not in the chapter and not in the total.
        expect(floor(data)).toMatchObject({ budgetQuantity: 4, ofQuantity: 10, budgetAmount: 800, toDateAmount: 800 });
        expect(todo(data).totals).toMatchObject({ budgetAmount: 5800, toDateAmount: 5800 });
        expect(todo(data).rows[0]).toMatchObject({ kind: 'chapter', budgetAmount: 5800 });
        // The estimate itself did not change, and taking the day away lets go of all of it.
        expect(rowsOf(data).find(row => row.id === 'b')).toMatchObject({ budgetQuantity: 10 });
        expect(agreeOrder(agreedOrder, '', rowsOf(started), 1.2)).toEqual(open());
      });

      it('a quantity of its own sets the amount, and what stays is billed as it gets done', () => {
        const agreedOrder = agreeOrder(open({ droppedQuantity: 3 }), '2026-10-15', rowsOf(started), 1.2);
        expect(agreedOrder).toMatchObject({ amount: -720, droppedQuantity: 3, droppedOf: 10 });
        const at = (b: number) => levelOf(setTermQuantities(setVariations(started, [agreedOrder]), 't1', { b }), sampleItems()).toDate;
        expect(at(4)).toBeCloseTo(6000 + 960);
        expect(at(7)).toBeCloseTo(6000 + 1680);
        expect(at(9)).toBeCloseTo(6000 + 1680);
        expect(agreeOrder(agreedOrder, '', rowsOf(started), 1.2)).toEqual(open({ droppedQuantity: 3 }));
      });

      it('another price than the work was worth is billed at once; the quantity stays', () => {
        // 6 m² are worth 1440, but the contractor gives back 1000.
        const data = setVariations(started, [agreeOrder(open({ amount: -1000 }), '2026-10-15', rowsOf(started), 1.2)]);
        expect(data.variations![0]).toMatchObject({ amount: -1000, droppedQuantity: 6 });
        expect(levelOf(data, sampleItems())).toMatchObject({ sumAfter: 7400 });
        expect(levelOf(data, sampleItems()).toDate).toBeCloseTo(7400);
        expect(floor(data)).toMatchObject({ budgetQuantity: 4 });
      });

      it('the whole floor: struck through, and in none of the sums', () => {
        const data = setVariations(all, [agreeOrder(open(), '2026-10-15', rowsOf(all), 1.2)]);
        expect(data.variations![0]).toMatchObject({ amount: -2400, droppedQuantity: 10 });
        expect(levelOf(data, sampleItems()).finished).toEqual(['b']);
        expect(floor(data)).toMatchObject({ gone: true, budgetQuantity: 10 });
        expect(todo(data).totals.budgetAmount).toBe(5000);
      });

      it('more done than estimated leaves nothing to drop, and never adds up to extra work', () => {
        const over = setTermQuantities(started, 't1', { b: 12 });
        expect(orderAmount(open(), rowsOf(over), 1.2)).toBe(0);
        expect(agreeOrder(open(), '2026-10-15', rowsOf(over), 1.2)).toMatchObject({ amount: 0, droppedQuantity: 0 });
      });

      it('no line of a report comes to more than it has, and the lines add up', () => {
        const chapter = agreeOrder(order({ less: true, droppedId: 'h1' }), '2026-10-15', rowsOf(setTermQuantities(started, 't1', { a: 40 })), 1.2);
        const data = setVariations(setTermQuantities(started, 't1', { a: 40 }), [chapter]);
        const report = buildProgressReport(sampleItems(), data, 't1', agreed.contractSum, 'contract')!;
        const posts = report.rows.filter(row => row.kind === 'post');
        expect(posts.map(row => row.share)).toEqual([expect.closeTo(1), expect.closeTo(1)]);
        expect(posts.reduce((sum, row) => sum + row.budgetAmount, 0)).toBeCloseTo(report.totals.budgetAmount);
      });

      it('survives a save and a lock', () => {
        const data = setVariations(started, [agreeOrder(open(), '2026-10-15', rowsOf(started), 1.2)]);
        const locked = readExecution(JSON.parse(JSON.stringify(lockTerm(data, 't1', sampleItems(), agreed, '2026-11-01'))));
        expect(locked.variations).toEqual(data.variations);
        expect(floor(locked)).toMatchObject({ budgetQuantity: 4, ofQuantity: 10 });
      });
    });

    it('counts for nothing until it is agreed', () => {
      expect(levelOf(setVariations(all, [dropped({ approvedOn: undefined })]), sampleItems())).toMatchObject({ variations: 0, sumAfter: 8400, counted: [] });
    });

    it('a chapter can be dropped too; next to milestones the client pays the milestones less the order', () => {
      const items = sampleItems(true);
      const data: ExecutionData = {
        terms: [{ ...oneTerm.terms[0], quantities: { a: 100, b: 10 }, milestones: ['m1'] }],
        variations: [dropped({ droppedId: 'h2', amount: -1050 })],
        milestones: [{ id: 'm1', description: 'Klaar', percent: 100 }],
      };
      // 8400 over 8000 direct: chapter 90 is worth 1050.
      expect(levelOf(data, items)).toMatchObject({ sumAfter: 7350 });
      expect(levelOf(data, items).toDate).toBeCloseTo(7350);
      const certificate = buildPaymentCertificate(items, { ...data, settleBy: 'milestones' }, 't1', { ...agreed, advancePayment: 0 });
      expect(certificate!.payableExclVat).toBe(7350);
    });

    it('survives a save and a lock', () => {
      const data = setVariations(all, [dropped()]);
      expect(readExecution(JSON.parse(JSON.stringify(data))).variations).toEqual([dropped()]);
      const locked = readExecution(JSON.parse(JSON.stringify(lockTerm(data, 't1', sampleItems(), agreed, '2026-11-01'))));
      expect(levelOf(locked, sampleItems())).toMatchObject({ sumAfter: 6000 });
      expect(levelOf(locked, sampleItems()).orderValues).toEqual(levelOf(data, sampleItems()).orderValues);
    });
  });

  it('extra work without prices is billed by the share filled in on the order', () => {
    const items = recalculateItems(sampleItems(true).map(item => (item.id === 'c' ? { ...item, materialPrice: 0, unitPrice: 0 } : item)));
    const data = setOrderShare(setVariations(oneTerm, [order({ chapterId: 'h2', amount: 600, approvedOn: '2026-10-15' })]), 't1', 'v1', 1);
    const level = levelOf(data, items);
    expect(level.sumAfter).toBeCloseTo(9000);
    expect(level.toDate).toBeCloseTo(2400 + 600);
    const report = buildProgressReport(items, data, 't1', agreed.contractSum, 'contract')!;
    const top = report.rows.filter(row => row.depth === 0);
    expect(top.reduce((sum, row) => sum + row.toDateAmount, 0)).toBeCloseTo(report.totals.toDateAmount);
    expect(top.reduce((sum, row) => sum + row.budgetAmount, 0)).toBeCloseTo(report.totals.budgetAmount);
    expect(top.find(row => row.code === '90')).toMatchObject({ budgetAmount: 600, toDateAmount: 600, share: 1 });
  });

  it('an amount below zero stays less work once it is emptied', () => {
    expect(setVariations(oneTerm, [order({ amount: -500 })]).variations![0].less).toBe(true);
    expect(setVariations(oneTerm, [order({ amount: 500 })]).variations![0].less).toBeUndefined();
  });

  it('a post that is no longer in the estimate is reported, unless an order dropped it', () => {
    const items = sampleItems();
    const data = lockTerm({ terms: [{ ...oneTerm.terms[0], quantities: { a: 40 } }] }, 't1', items, agreed, '2026-11-01');
    const left = recalculateItems(items.filter(item => item.id !== 'b'));
    const gone = (state: ExecutionData, rows = left) => contractDeviations(state, buildExecutionStatement(rows, state, null));
    expect(gone(data, items)).toEqual([]);
    expect(gone(data)).toEqual([{ id: 'b', code: '21.20', description: 'Vloer beton', unit: 'm²', before: 10, after: 0, gone: true, priceChanged: false }]);
    expect(gone(setVariations(data, [order({ less: true, droppedId: 'b' })]))).toEqual([]);
    // The chapter it was in, dropped as a whole.
    expect(gone(setVariations(data, [order({ less: true, droppedId: 'h1' })]), [])).toEqual([]);
  });

  it('the lines of the progress report at contract level add up to its totals', () => {
    const items = sampleItems(true);
    const data: ExecutionData = {
      terms: [{ ...oneTerm.terms[0], quantities: { a: 40, b: 2, c: 5 }, orderShares: { v2: 1 } }, { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: { a: 10 } }],
      variations: [
        order({ chapterId: 'h2', amount: 1500, approvedOn: '2026-11-05' }), order({ id: 'v2', number: 'MW-02', description: 'Los', amount: 300, approvedOn: '2026-10-10' }),
        order({ id: 'v3', number: 'MW-03', less: true, droppedId: 'b', amount: -1900, approvedOn: '2026-11-06' }),
      ],
    };
    for (const state of [data, lockTerm(data, 't1', items, agreed, '2026-11-01'), lockTerm(data, 't2', items, agreed, '2026-12-01')]) {
      for (const termId of ['t1', 't2']) {
        const report = buildProgressReport(items, state, termId, agreed.contractSum, 'contract')!;
        const posts = report.rows.filter(row => row.kind === 'post');
        for (const key of ['budgetAmount', 'previousAmount', 'termAmount', 'toDateAmount'] as const) {
          expect(posts.reduce((sum, row) => sum + row[key], 0), `${termId} ${key}`).toBeCloseTo(report.totals[key]);
        }
        const chapters = report.rows.filter(row => row.kind === 'chapter').reduce((sum, row) => sum + row.toDateAmount, 0);
        expect(chapters + 300).toBeCloseTo(report.totals.toDateAmount);
        // Not agreed in term 1: chapter 90 is no line there.
        expect(report.rows.some(row => row.code === '90')).toBe(termId === 't2');
        expect(posts[posts.length - 1]).toMatchObject({ code: 'MW-02', description: 'Los', budgetAmount: 300, share: 1 });
      }
    }
  });

  it('an order changed after it was billed puts the difference in the next term', () => {
    const items = sampleItems();
    const two: ExecutionData = {
      terms: [{ ...oneTerm.terms[0], quantities: { a: 40 }, orderShares: { v1: 1 } }, { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: {} }],
      variations: [order({ amount: 5000, approvedOn: '2026-10-10' })],
    };
    const later = setVariations(lockTerm(two, 't1', items, agreed, '2026-11-01'), [order({ amount: 6000, approvedOn: '2026-10-10' })]);
    const adds = levelOf(later, items, 't2').toDate - valueBefore(items, later, 't2', 8400);
    expect(adds).toBeCloseTo(1000);
    expect(buildTermsOverview(items, later, 8400).termValues[1]).toBeCloseTo(1000);
    expect(buildPaymentCertificate(items, later, 't2', agreed)!.thisTerm).toBe(1000);
  });

  it('a new order gets the number after the highest one', () => {
    expect(nextVariationNumber([], 'MW')).toBe('MW-01');
    expect(nextVariationNumber([order({ number: 'MW-02' }), order({ id: 'v2', number: 'eigen 7' })], 'MW')).toBe('MW-08');
  });

  it('a chapter inside another chosen chapter counts once', () => {
    const rows = [
      { kind: 'chapter', id: 'x', depth: 0, budgetAmount: 100, toDateAmount: 10, termAmount: 5 },
      { kind: 'chapter', id: 'y', depth: 1, budgetAmount: 40, toDateAmount: 4, termAmount: 2 },
      { kind: 'chapter', id: 'z', depth: 0, budgetAmount: 7, toDateAmount: 1, termAmount: 1 },
    ] as unknown as Parameters<typeof chapterSums>[0];
    expect(chapterSums(rows, new Set(['x', 'y']))).toEqual({ budget: 100, toDate: 10 });
    expect(chapterSums(rows, new Set(['y', 'z']))).toEqual({ budget: 47, toDate: 5 });
  });

  it('broken orders and contracts from a file are left out', () => {
    const data = readExecution({
      terms: [],
      baseline: { date: 'gisteren', contractSum: 1, directTotal: 1 },
      variations: [{ id: 'v1', number: 'MW-01', description: 'ok', amount: 5, approvedOn: '2026-13' }, { id: 'v1' }, { number: 'zonder id' }, null],
    });
    expect(data.baseline).toBeUndefined();
    expect(data.variations).toEqual([{ id: 'v1', number: 'MW-01', description: 'ok', amount: 5 }]);
  });
});
