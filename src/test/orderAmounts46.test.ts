// Issue #46: what an agreed order bills stays what was agreed, whatever changes around it afterwards.
import { describe, expect, it } from 'vitest';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { buildExecutionStatement, layContract, lockTerm, setSettleBy, setTermQuantities } from '@/services/execution/executionStatement';
import { buildPaymentCertificate } from '@/services/execution/paymentCertificate';
import { buildProgressReport } from '@/services/execution/progressReport';
import { agreeOrder, contractLevel, setVariations } from '@/services/execution/variations';
import type { CostItem, ExecutionData, PaymentTerms, VariationOrder } from '@/types/costModel';

const chapter = (id: string, code: string) => makeCostItem({ id, code, description: id, rowType: 'chapter', depth: 0, parentId: null });
const post = (id: string, under: string, quantity: number, materialPrice: number) =>
  makeCostItem({ id, code: id, description: id, rowType: 'begrotingspost', depth: 1, parentId: under, unit: 'm²', quantity, materialPrice });

/** The contract: 10 m² at 100. The extra work: chapter x with post c, and post d where asked for. */
const contractItems = () => recalculateItems([chapter('h', '21'), post('a', 'h', 10, 100)]);
const withExtra = (priceC = 100, d?: number): CostItem[] =>
  recalculateItems([chapter('h', '21'), post('a', 'h', 10, 100), chapter('x', '90'), post('c', 'x', d ? 1 : 10, priceC), ...(d ? [post('d', 'x', 1, d)] : [])]);
const terms = (contractSum = 1000): PaymentTerms => ({ contractSum, retentionPercent: 0, advancePayment: 0, vatShare: 0 });
const twoTerms: ExecutionData = { terms: [{ id: 't1', number: 1, description: '', periodEnd: '2026-10-31', quantities: {} }, { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: {} }] };

/** The order for chapter x, agreed in term 1. */
function agreedExtra(items: CostItem[], contract = contractItems()): ExecutionData {
  const data = layContract(twoTerms, contract, 1000, false, '2026-10-01');
  const order: VariationOrder = { id: 'v', number: 'MW-01', description: 'Extra', chapterId: 'x' };
  return setVariations(data, [agreeOrder(order, '2026-10-10', buildExecutionStatement(items, data, 't1').rows, 1, [order])]);
}
const billed = (items: CostItem[], data: ExecutionData, id: string, sum = 1000) => buildPaymentCertificate(items, data, id, terms(sum))!;

describe('what an agreed order bills (issue #46)', () => {
  it('another contract sum bills nothing more of it, and all of it once it is done', () => {
    const items = withExtra();
    const locked = lockTerm(setTermQuantities(agreedExtra(items), 't1', { c: 5 }), 't1', items, terms(), '2026-11-01');
    expect(billed(items, locked, 't1').thisTerm).toBe(500);
    expect(billed(items, locked, 't2', 1200).thisTerm).toBe(0);
    // Also with a lower sum the whole order gets paid.
    expect(billed(items, setTermQuantities(locked, 't2', { c: 5 }), 't2', 800).thisTerm).toBe(500);
  });

  it('another price in the estimate bills nothing else, also when that is no price at all', () => {
    const items = withExtra();
    const locked = lockTerm(setTermQuantities(agreedExtra(items), 't1', { c: 5 }), 't1', items, terms(), '2026-11-01');
    const done = setTermQuantities(locked, 't2', { c: 5 });
    for (const price of [0, 40, 300]) {
      expect(billed(withExtra(price), locked, 't2').thisTerm).toBe(0);
      expect(billed(withExtra(price), done, 't2').thisTerm).toBe(500);
    }
  });

  it('more taken back than was done gives back what was billed, and no more', () => {
    const items = withExtra();
    const data = setTermQuantities(setTermQuantities(agreedExtra(items), 't1', { c: 2 }), 't2', { c: -3 });
    expect(billed(items, data, 't1').valueToDate).toBe(200);
    expect(billed(items, data, 't2')).toMatchObject({ valueToDate: 0, thisTerm: -200 });
  });

  it('the report spreads it over its posts at the prices agreed on', () => {
    const data = setTermQuantities(agreedExtra(withExtra(100, 100)), 't1', { c: 1, d: 1 });
    const report = buildProgressReport(withExtra(300, 100), data, 't1', 1000, 'contract')!;
    expect(report.rows.filter(row => row.code === 'c' || row.code === 'd').map(row => row.toDateAmount)).toEqual([100, 100]);
  });

  it('extra work next to milestones is paid when it is done, also when omitted work is still to come off', () => {
    const items = recalculateItems([chapter('h', '21'), post('a', 'h', 7, 100), post('b', 'h', 3, 100), chapter('x', '90'), post('c', 'x', 10, 5)]);
    const contract = recalculateItems([chapter('h', '21'), post('a', 'h', 7, 100), post('b', 'h', 3, 100)]);
    const start = agreedExtra(items, contract);
    const less: VariationOrder = { id: 'less', number: 'MW-02', description: '', less: true, droppedId: 'b' };
    const data = setTermQuantities(setSettleBy({
      ...start,
      milestones: [{ id: 'm1', description: '', percent: 10 }, { id: 'm2', description: '', percent: 20 }, { id: 'm3', description: '', percent: 70 }],
      variations: [...start.variations!, agreeOrder(less, '2026-11-10', buildExecutionStatement(items, start, 't2').rows, 1, [...start.variations!, less])],
      terms: [{ ...start.terms[0], milestones: ['m1'] }, { ...start.terms[1], milestones: ['m2'] }, { id: 't3', number: 3, description: '', periodEnd: '2026-12-31', quantities: {}, milestones: ['m3'] }],
    }, 'milestones'), 't2', { c: 10 });
    // 100; then 300 less the 300 that is omitted stays at 100, and the 50 of extra work comes on top; in the end 1000 - 300 + 50.
    expect(['t1', 't2', 't3'].map(id => billed(items, data, id).thisTerm)).toEqual([100, 50, 600]);
  });

  it('omitted posts leave no cent behind that no term can bill', () => {
    const items = recalculateItems([chapter('h', '21'), post('a', 'h', 1, 100), post('b', 'h', 1, 100), post('c', 'h', 1, 100)]);
    const data = layContract(twoTerms, items, 100, false, '2026-10-01');
    const { rows } = buildExecutionStatement(items, data, 't1');
    const orders: VariationOrder[] = ['a', 'b', 'c'].map(id => ({ id: `v-${id}`, number: id, description: '', less: true, droppedId: id }));
    const all = setVariations(data, orders.map(order => agreeOrder(order, '2026-10-10', rows, 100 / 300, orders)));
    const level = contractLevel(all, 't1', buildExecutionStatement(items, all, 't1'), 100);
    expect(level.sumAfter).toBeCloseTo(0.01, 6);
    expect(level.toDate).toBeCloseTo(level.sumAfter, 6);
  });
});
