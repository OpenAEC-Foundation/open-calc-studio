// Issue #46: meer- en minderwerk. The contract is laid down once; variation
// orders on top of it count only once the client agreed.
import { describe, expect, it } from 'vitest';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { buildExecutionStatement, buildTermsOverview, lockTerm, readExecution, setTermQuantities } from '@/services/execution/executionStatement';
import { buildPaymentCertificate } from '@/services/execution/paymentCertificate';
import { buildProgressReport } from '@/services/execution/progressReport';
import {
  agreeOrder, canRelayBaseline, chapterSums, contractDeviations, contractLevel, layBaseline, nextVariationNumber, setVariations,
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
    expect(levelOf(data, sampleItems())).toMatchObject({ contractSum: 8400, variations: 0, sumAfter: 8400, factor: 1.2, toDate: 2400, term: 2400 });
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
    expect(levelOf(data, sampleItems())).toMatchObject({ variations: -430, sumAfter: 7970, toDate: 1970, term: 1970, variationWork: -430 });
    // Not agreed: it counts for nothing.
    const open = setVariations(data, [order({ amount: -430 })]);
    expect(levelOf(open, sampleItems())).toMatchObject({ variations: 0, sumAfter: 8400 });
  });

  it('work added without an order spreads the sum over more work, and is listed', () => {
    const data = layBaseline({ terms: [{ ...oneTerm.terms[0], quantities: { a: 40 } }] }, buildExecutionStatement(sampleItems(), { terms: [] }, null), 8400, '2026-10-01');
    expect(data.baseline).toMatchObject({ date: '2026-10-01', contractSum: 8400, directTotal: 7000 });
    // Chapter 90 comes in without an order: it is contract work, 8400 over 8000.
    const later = setTermQuantities(data, 't1', { c: 5 });
    expect(levelOf(later, sampleItems(true))).toMatchObject({ factor: 1.05, sumAfter: 8400 });
    expect(levelOf(later, sampleItems(true)).toDate).toBeCloseTo(2625);
    expect(contractDeviations(later, buildExecutionStatement(sampleItems(true), later, 't1'))).toEqual([
      { id: 'c', code: '90.10', description: 'Extra wand', unit: 'm²', before: null, after: 10, priceChanged: true },
    ]);
    // In an order the post is no deviation, and the contract work has its factor back.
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
    // The chapter doubles afterwards: the amount stays, the work is billed in step with it.
    const bigger = recalculateItems(items.map(item => (item.id === 'c' ? { ...item, quantity: 20 } : item)));
    const level = levelOf(setVariations(oneTerm, [agreedOrder]), bigger);
    expect(level.variations).toBe(1200);
    expect(level.variationWork).toBeCloseTo(300);
    expect(level.toDate).toBeCloseTo(2700);
    // Taken back, it lets go of the amount again.
    expect(agreeOrder(agreedOrder, '', rows, 1.2)).toEqual(order({ chapterId: 'h2' }));
    // A price typed by hand stays when it is agreed.
    expect(agreeOrder(order({ chapterId: 'h2', amount: 999 }), '2026-10-15', rows, 1.2).amount).toBe(999);
  });

  it('an order counts from the term its day of agreement falls in', () => {
    const items = sampleItems(true);
    const two: ExecutionData = {
      terms: [oneTerm.terms[0], { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: {} }],
      variations: [order({ chapterId: 'h2', approvedOn: '2026-11-05' }), order({ id: 'v2', number: 'MW-02', amount: 300, approvedOn: '2026-11-10' })],
    };
    expect(levelOf(two, items, 't1')).toMatchObject({ variations: 0, excluded: ['h2'] });
    expect(levelOf(two, items, 't1').toDate).toBeCloseTo(2400);
    const second = levelOf(two, items, 't2');
    expect(second.variations).toBeCloseTo(1500);
    // The wall of term 1 (600) and the bare 300 both come in with term 2, also in what the term adds.
    expect(second.toDate).toBeCloseTo(3300);
    expect(second.term).toBeCloseTo(900);
    expect(second.counted).toEqual(['v1', 'v2']);
    // Locked, term 1 keeps which orders it counted; term 2 then still takes them in.
    const locked = lockTerm(two, 't1', items, agreed, '2026-11-01');
    expect(locked.terms[0].locked!.orders).toBeUndefined();
    expect(levelOf(locked, items, 't2').term).toBeCloseTo(900);
  });

  it('an agreed order whose chapter is gone is billed as an amount', () => {
    const data = setVariations({ terms: [{ ...oneTerm.terms[0], quantities: { a: 40 } }] }, [order({ chapterId: 'gone', amount: 500, approvedOn: '2026-10-15' })]);
    expect(levelOf(data, sampleItems())).toMatchObject({ variations: 500, toDate: 2900, variationWork: 500 });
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
    expect(chapterSums(rows, new Set(['x', 'y']))).toEqual({ budget: 100, toDate: 10, term: 5 });
    expect(chapterSums(rows, new Set(['y', 'z']))).toEqual({ budget: 47, toDate: 5, term: 3 });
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
