// Issue #142: the report "Stand van het werk", the execution statement of one
// term as a document. The figures are worked out here; print and PDF lay them out.
import { describe, expect, it } from 'vitest';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { buildProgressReport } from '@/services/execution/progressReport';
import { setTermLines } from '@/services/execution/executionStatement';
import type { CostItem, ExecutionData } from '@/types/costModel';

/** Chapter 21 with two posts: 100 m² at 50 and 10 m² at 200, 7000 in direct costs. */
function sampleItems(): CostItem[] {
  return recalculateItems([
    makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'a', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: 50 }),
    makeCostItem({ id: 'b', code: '21.20', description: 'Vloer beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10 }),
    makeCostItem({ id: 'b1', description: 'Beton', rowType: 'regel', depth: 2, parentId: 'b', quantity: 10, normQuantity: 0, normUnitPrice: 200 }),
    makeCostItem({ id: 'h2', code: '22', description: 'LEEG', rowType: 'chapter', depth: 0, parentId: null }),
  ]);
}

const twoTerms: ExecutionData = {
  terms: [
    { id: 't1', number: 1, description: 'ruwbouw', periodStart: '2026-10-01', periodEnd: '2026-10-31', quantities: { a: 40 } },
    { id: 't2', number: 3, description: '', quantities: { a: 25, b: 5, gone: 2 } },
  ],
};

describe('report "Stand van het werk" (issue #142)', () => {
  it('has the term it is about: number, name and period', () => {
    const first = buildProgressReport(sampleItems(), twoTerms, 't1', 7000)!;
    expect(first).toMatchObject({ termNumber: 1, termName: 'ruwbouw', periodStart: '2026-10-01', periodEnd: '2026-10-31' });
    // The number on paper is the stored one, not the place in the list.
    const second = buildProgressReport(sampleItems(), twoTerms, 't2', 7000)!;
    expect(second).toMatchObject({ termNumber: 3, termName: '', periodStart: null, periodEnd: null });
  });

  it('is nothing for a term that does not exist', () => {
    expect(buildProgressReport(sampleItems(), twoTerms, 'nope', 7000)).toBeNull();
    expect(buildProgressReport(sampleItems(), { terms: [] }, 't1', 7000)).toBeNull();
  });

  it('lists chapters with their sums and the posts below them, split into previous terms, this term and total', () => {
    const report = buildProgressReport(sampleItems(), twoTerms, 't2', 7000)!;
    expect(report.rows.map(row => `${row.kind}:${row.code}`)).toEqual(['chapter:21', 'post:21.10', 'post:21.20']);
    expect(report.rows[0]).toMatchObject({ description: 'BETONWERK', depth: 0, budgetAmount: 7000, previousAmount: 2000, termAmount: 2250, toDateAmount: 4250 });
    expect(report.rows[0].share).toBeCloseTo(4250 / 7000);
    expect(report.rows[1]).toMatchObject({ description: 'Wand beton', depth: 1, budgetAmount: 5000, previousAmount: 2000, termAmount: 1250, toDateAmount: 3250 });
    expect(report.rows[1].share).toBeCloseTo(0.65);
    expect(report.rows[2]).toMatchObject({ budgetAmount: 2000, previousAmount: 0, termAmount: 1000, toDateAmount: 1000 });
    expect(report.rows[2].share).toBeCloseTo(0.5);
    expect(report.totals).toMatchObject({ budgetAmount: 7000, previousAmount: 2000, termAmount: 2250, toDateAmount: 4250 });
    // A quantity booked on a post that left the estimate is in none of the amounts, and is counted.
    expect(report.missing).toBe(1);
  });

  it('an earlier term does not see what came after it', () => {
    const report = buildProgressReport(sampleItems(), twoTerms, 't1', 7000)!;
    expect(report.totals).toMatchObject({ previousAmount: 0, termAmount: 2000, toDateAmount: 2000 });
    expect(report.missing).toBe(0);
  });

  it('in direct costs the contract sum is one more line: the same progress with the markups', () => {
    const report = buildProgressReport(sampleItems(), twoTerms, 't2', 8400)!;
    expect(report.level).toBe('direct');
    expect(report.totals.budgetAmount).toBe(7000);
    expect(report.contractTotals).toMatchObject({ budgetAmount: 8400 });
    expect(report.contractTotals!.previousAmount).toBeCloseTo(2400);
    expect(report.contractTotals!.termAmount).toBeCloseTo(2700);
    expect(report.contractTotals!.toDateAmount).toBeCloseTo(5100);
    expect(report.contractTotals!.share).toBeCloseTo(4250 / 7000);
  });

  it('at contract level every line carries its share of the markups and the lines add up to the contract sum', () => {
    const report = buildProgressReport(sampleItems(), twoTerms, 't2', 8400, 'contract')!;
    expect(report.level).toBe('contract');
    expect(report.contractTotals).toBeNull();
    expect(report.rows[1].budgetAmount).toBeCloseTo(6000);
    expect(report.rows[1].toDateAmount).toBeCloseTo(3900);
    // The share complete is the same at both levels.
    expect(report.rows[1].share).toBeCloseTo(0.65);
    const posts = report.rows.filter(row => row.kind === 'post');
    expect(posts.reduce((sum, row) => sum + row.budgetAmount, 0)).toBeCloseTo(8400);
    expect(posts.reduce((sum, row) => sum + row.toDateAmount, 0)).toBeCloseTo(report.totals.toDateAmount);
    expect(report.totals.budgetAmount).toBe(8400);
    expect(report.totals.termAmount).toBeCloseTo(2700);
  });

  it('says that orders are agreed, from the term they count in', () => {
    const order = { id: 'v1', number: 'MW-01', description: 'Extra raam', amount: 500 };
    const data: ExecutionData = { ...twoTerms, variations: [{ ...order, approvedOn: '2026-11-10' }] };
    expect(buildProgressReport(sampleItems(), data, 't1', 7000)).toMatchObject({ variations: false, contractTotals: { budgetAmount: 7000 } });
    expect(buildProgressReport(sampleItems(), data, 't2', 7000)).toMatchObject({ variations: true, contractTotals: { budgetAmount: 7500 } });
    // Not agreed yet: the sum is the one of the contract.
    expect(buildProgressReport(sampleItems(), { ...twoTerms, variations: [order] }, 't2', 7000)).toMatchObject({ variations: false, contractTotals: { budgetAmount: 7000 } });
  });

  it('an estimate without amounts keeps the agreed sum and has nothing complete', () => {
    const empty = recalculateItems([
      makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
      makeCostItem({ id: 'a', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 0 }),
    ]);
    const data: ExecutionData = { terms: [{ id: 't1', description: '', quantities: {} }] };
    const report = buildProgressReport(empty, data, 't1', 8400, 'contract')!;
    expect(report.totals).toEqual({ budgetAmount: 8400, previousAmount: 0, termAmount: 0, toDateAmount: 0, share: null });
  });

  it('a post has its unit and quantity done; the measurement lines of the term go along with it', () => {
    const data = setTermLines(twoTerms, 't2', 'a', [
      { id: 'l1', description: 'As 1–4', count: 1, length: 5, width: null, height: 3 },
      { id: 'l2', description: '', count: 2, length: 2.5, width: null, height: 2.125 },
    ], 3);
    const report = buildProgressReport(sampleItems(), data, 't2', 7000, 'direct', 3)!;
    expect(report.decimals).toBe(3);
    expect(report.rows[0]).not.toHaveProperty('quantity');
    // 40 in term 1 and 15 + 10.625 measured in term 2.
    expect(report.rows[1]).toMatchObject({ unit: 'm²', quantity: 65.625 });
    expect(report.rows[1].lines).toEqual([
      { description: 'As 1–4', count: 1, length: 5, width: null, height: 3, value: 15 },
      { description: '', count: 2, length: 2.5, width: null, height: 2.125, value: 10.625 },
    ]);
    expect(report.rows[2]).toMatchObject({ unit: 'm²', quantity: 5 });
    expect(report.rows[2]).not.toHaveProperty('lines');
  });
});
