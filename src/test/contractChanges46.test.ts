import { describe, expect, it } from 'vitest';
import { recalculateItems } from '@/services/calculation/calculator';
import { contractDocument, contractSummary } from '@/services/execution/contractChanges';
import { droppedRows } from '@/services/execution/droppedRows';
import { buildExecutionStatement, layContract, setTermQuantities } from '@/services/execution/executionStatement';
import { buildPaymentCertificate } from '@/services/execution/paymentCertificate';
import { buildProgressReport } from '@/services/execution/progressReport';
import { agreeOrder, setVariations } from '@/services/execution/variations';
import { contractChangeLines } from '@/services/print/contractChangeLines';
import { paymentCertificateLines } from '@/services/print/paymentCertificateHtml';
import { estimateTotals } from '@/services/grid/estimateTotals';
import type { CostItem, CostSchedule, ExecutionData, VariationOrder } from '@/types/costModel';
import { makeCostItem } from '@/services/importers/core';

const post = (id: string, parentId: string, quantity: number, price: number, description: string) =>
  makeCostItem({ id, code: id, description, rowType: 'begrotingspost', depth: 1, parentId, unit: 'm²', quantity, materialPrice: price, unitPrice: price });
const chapter = (id: string, code: string, description: string) => makeCostItem({ id, code, description, rowType: 'chapter', depth: 0, parentId: null });
const tail = makeCostItem({ id: 'ak', description: 'AK', rowType: 'staart_ak', depth: 0, parentId: null, staartPercentage: 20 });
const base = [chapter('h1', '21', 'BETONWERK'), post('a', 'h1', 100, 50, 'Wand'), post('b', 'h1', 10, 200, 'Vloer')];
const extra = [chapter('h2', 'VO-01', 'Extra wand'), post('c', 'h2', 10, 100, 'Extra wand')];
const estimate = (...items: CostItem[]) => recalculateItems([...items, tail]);
const before = estimate(...base);
const now = estimate(...base, ...extra);
const terms: ExecutionData = { terms: [{ id: 't1', number: 1, description: '', periodEnd: '2026-10-31', quantities: { a: 50 } }] };
const laid = layContract(terms, before, 8400, true, '2026-10-01');
const rows = buildExecutionStatement(now, laid, 't1').rows;
const order = (patch: Partial<VariationOrder>): VariationOrder => ({ id: 'v1', number: 'VO-01', description: 'Extra wand', ...patch });
const more = agreeOrder(order({ chapterId: 'h2' }), '2026-10-10', rows, 1.2);
const less = agreeOrder(order({ id: 'v2', number: 'VO-02', description: 'Vloer', less: true, droppedId: 'b' }), '2026-10-10', rows, 1.2);
const waiting = order({ id: 'v3', number: 'VO-03', description: 'Dakkapel', amount: 350 });
const schedule = (...orders: VariationOrder[]) => ({ execution: setVariations(laid, orders) }) as unknown as CostSchedule;
const t = ((key: string) => key) as never;

describe('what was agreed stands apart from what is estimated (issue #46)', () => {
  it('tells contract, extra, omitted and waiting apart, and nothing without an order', () => {
    expect(contractSummary(now, schedule())).toBeNull();
    const sums = contractSummary(now, schedule(more, less, waiting))!;
    expect(sums.contract).toBeCloseTo(8400);
    expect(sums.extra).toBeCloseTo(1200);
    expect(sums.omitted).toBeCloseTo(-2400);
    expect(sums.after).toBeCloseTo(7200);
    expect(sums.pending).toBeCloseTo(350);
    // The amount agreed counts, not what the work comes to in the estimate.
    expect(contractSummary(now, schedule({ ...more, amount: 1100 }))!.after).toBeCloseTo(9500);
  });

  it('a report prints the contract sum, the agreed orders by name and the sum after them', () => {
    expect(estimateTotals(now).excl).toBeCloseTo(9600);
    const { items, changes } = contractDocument('hoofdaanneming', now, schedule(more, less, waiting));
    expect(items.map(item => item.id)).toEqual(['h1', 'a', 'b', 'ak']);
    expect(estimateTotals(items).excl).toBeCloseTo(8400);
    expect(contractChangeLines(changes, t).map(line => [line.label, Math.round(line.amount), line.strong])).toEqual([
      ['certificate.extraWork VO-01 Extra wand', 1200, false], ['certificate.omittedWork VO-02 Vloer', -2400, false], ['certificate.contractSumAfter', 7200, true],
    ]);
    // Not agreed yet: out of the report, and nothing said about it.
    const open = contractDocument('hoofdaanneming', now, schedule(order({ chapterId: 'h2' })));
    expect(estimateTotals(open.items).excl).toBeCloseTo(8400);
    expect(open.changes).toBeNull();
    // Without orders, and for a report of the term, the rows are the rows.
    expect(contractDocument('hoofdaanneming', now, schedule()).items).toBe(now);
    expect(contractDocument('standvanhetwerk', now, schedule(more)).items).toBe(now);
  });

  it('says the contract sum when the estimate comes to something else by now', () => {
    const dearer = estimate(chapter('h1', '21', 'BETONWERK'), post('a', 'h1', 100, 60, 'Wand'), base[2], ...extra);
    expect(contractDocument('bouw1', dearer, schedule(more)).changes!.contractSum).toBeCloseTo(8400);
  });

  it('the payment certificate has every order by name', () => {
    const data = setTermQuantities(setVariations(laid, [more, less]), 't1', { c: 5 });
    const certificate = buildPaymentCertificate(now, data, 't1', { contractSum: 9600, estimated: true, retentionPercent: 0, advancePayment: 0, vatShare: 0 })!;
    expect(certificate.orders).toMatchObject([{ number: 'VO-01', amount: 1200, share: 0.5 }, { number: 'VO-02', amount: -2400, share: null }]);
    expect(paymentCertificateLines(certificate, { t, intlLocale: 'nl-NL' }).slice(0, 4).map(line => [line.label, line.share, line.amount])).toEqual([
      ['totals.contractSumExclVat', '', 8400], ['certificate.extraWork VO-01 Extra wand', '50%', 1200], ['certificate.omittedWork VO-02 Vloer', '', -2400], ['certificate.contractSumAfter', '', 7200],
    ]);
  });

  it('the progress report in direct costs has the extra work apart from the contract work', () => {
    const data = setTermQuantities(setVariations(laid, [more, less]), 't1', { c: 5 });
    const report = buildProgressReport(now, data, 't1', 9600, 'direct', 3, true)!;
    expect(report.rows.map(row => [row.code, row.omitted ?? false])).toEqual([['21', false], ['a', false], ['b', true]]);
    expect(report.totals.budgetAmount).toBeCloseTo(5000);
    expect(report.orders).toMatchObject([{ code: 'VO-01', description: 'Extra wand', change: 'extra', share: 0.5 }]);
    // At the level the client pays at the extra work stands among the rows, and says what it is.
    expect(buildProgressReport(now, data, 't1', 9600, 'contract', 3, true)!.rows.find(row => row.code === 'VO-01')).toMatchObject({ kind: 'chapter', change: 'extra' });
    expect(report.orders[0].toDateAmount).toBeCloseTo(600);
    expect(report.contractTotals!.budgetAmount).toBeCloseTo(7200);
    expect(report.contractTotals!.toDateAmount).toBeCloseTo(3600);
  });

  it('a row that is dropped whole is known with what is under it, a part of it is not', () => {
    expect([...droppedRows([less], now)]).toEqual(['b']);
    expect([...droppedRows([{ id: 'x', number: '', description: '', droppedId: 'h1', approvedOn: '2026-10-10' }], now)]).toEqual(['h1', 'a', 'b']);
    expect(droppedRows([{ ...less, droppedQuantity: 4 }], now).size).toBe(0);
    expect(droppedRows([{ ...less, approvedOn: undefined }], now).size).toBe(0);
  });
});
