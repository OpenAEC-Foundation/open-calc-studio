import { describe, expect, it } from 'vitest';
import { recalculateItems } from '@/services/calculation/calculator';
import { contractDocument, contractSummary } from '@/services/execution/contractChanges';
import { droppedRows } from '@/services/execution/droppedRows';
import { buildExecutionStatement, layContract, setTermQuantities } from '@/services/execution/executionStatement';
import { buildPaymentCertificate } from '@/services/execution/paymentCertificate';
import { buildProgressReport } from '@/services/execution/progressReport';
import { agreeOrder, setVariations } from '@/services/execution/variations';
import * as XLSX from 'xlsx';
import { exportInschrijfstaatAsync } from '@/services/export/inschrijfstaatExporter';
import { generateReport } from '@/services/report/reportGenerator';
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
      ['certificate.extraWork VO-01 Extra wand', 1200, false], ['certificate.omittedWork VO-02 Vloer', -2400, false], ['totals.contractSumAfterExclVat', 7200, true],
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
    const { changes } = contractDocument('bouw1', dearer, schedule(more));
    expect(changes!.contractSum).toBeCloseTo(8400);
    // The estimate above has a line "contract sum" of another amount, so this one says it is of the contract.
    expect(contractChangeLines(changes, t)[0].label).toBe('totals.contractSumExclVat · certificate.contractNumber');
  });

  it('more of a post of the contract is extra work: a report prints the quantity agreed', () => {
    const bigger = estimate(base[0], post('a', 'h1', 150, 50, 'Wand'), base[2]);
    const pending = contractDocument('hoofdaanneming', bigger, schedule(order({ chapterId: 'a' })));
    expect(pending.items.find(item => item.id === 'a')).toMatchObject({ quantity: 100, total: 5000 });
    expect(estimateTotals(pending.items).excl).toBeCloseTo(8400);
    expect(pending.changes).toBeNull();
    const agreed = agreeOrder(order({ chapterId: 'a' }), '2026-10-10', buildExecutionStatement(bigger, laid, 't1').rows, 1.2);
    const document = contractDocument('hoofdaanneming', bigger, schedule(agreed));
    expect(estimateTotals(document.items).excl).toBeCloseTo(8400);
    expect(document.changes).toMatchObject({ contractSum: null, orders: [{ amount: 3000 }], after: 11400 });
  });

  it('so does a post that is made of lines, whose quantities are for the whole post', () => {
    const lines = (quantity: number) => estimate(base[0], { ...post('a', 'h1', quantity, 0, 'Wand'), materialPrice: null },
      makeCostItem({ id: 'r', description: 'Blokken', rowType: 'regel', depth: 2, parentId: 'a', quantity, normUnitPrice: 50 }), base[2]);
    const contract = layContract(terms, lines(100), 8400, true, '2026-10-01');
    const { items } = contractDocument('bouw1', lines(150), { execution: setVariations(contract, [order({ chapterId: 'a' })]) } as unknown as CostSchedule);
    expect(items.find(item => item.id === 'r')).toMatchObject({ quantity: 100, total: 5000 });
    expect(items.find(item => item.id === 'a')).toMatchObject({ quantity: 100, unitPrice: 50, total: 5000 });
  });

  it('new work deep in a chapter of extra work is left out, also next to work of the contract', () => {
    const nested = estimate(base[0], base[1], extra[0], { ...chapter('s', '1', 'Sub'), parentId: 'h2', depth: 1 }, { ...post('b', 's', 10, 200, 'Vloer'), depth: 2 }, { ...post('c', 's', 10, 100, 'Extra wand'), depth: 2 });
    const { items } = contractDocument('hoofdaanneming', nested, schedule(order({ chapterId: 'h2' })));
    expect(items.map(item => item.id)).toEqual(['h1', 'a', 'h2', 's', 'b', 'ak']);
  });

  it('a list of the work has the extra work that is agreed, and not what is still open', () => {
    expect(contractDocument('werkbeschrijving', now, schedule(more))).toEqual({ items: now, changes: null });
    expect(contractDocument('werkbeschrijving', now, schedule(order({ chapterId: 'h2' }))).items.map(item => item.id)).toEqual(['h1', 'a', 'b', 'ak']);
    // More of a measured post: the measurement sheet keeps its lines.
    const measured = estimate(base[0], { ...post('a', 'h1', 150, 50, 'Wand'), measurementLines: [{ id: 'm', description: '', count: 150 }] } as unknown as CostItem, base[2]);
    expect(contractDocument('afmetingenstaat', measured, schedule(order({ chapterId: 'a' }))).items).toBe(measured);
  });

  it('the report as a web page and the tender schedule leave open extra work out', async () => {
    const project = (...orders: VariationOrder[]) => ({ ...schedule(...orders), name: 'Test', description: '', predefinedType: '', projectName: '', projectNumber: '', client: '', author: '' }) as unknown as CostSchedule;
    const open = generateReport(project(order({ chapterId: 'h2' })), now);
    expect(open).not.toContain('Extra wand');
    const page = generateReport(project({ ...more, description: 'Wand <100' }), now);
    expect(page).toContain('VO-01');
    expect(page).toMatch(/9[.,]600[.,]00/);
    const workbook = XLSX.read(await (await exportInschrijfstaatAsync(project(more), now)).arrayBuffer());
    const cells = JSON.stringify(XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1 }));
    expect(cells).toContain('Vloer');
    expect(cells).not.toContain('Extra wand');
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
