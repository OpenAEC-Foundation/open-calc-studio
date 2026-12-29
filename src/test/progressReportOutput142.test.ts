// Issue #142: the report "Stand van het werk" on its way out. The app works
// the figures out and sends them along to the PDF (Rust) and the HTML print.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { handleApiExport } from '@/services/mcp/apiExports';
import { generatePrintHtml } from '@/services/print/printService';
import { progressReportFor, progressReportTermId } from '@/services/print/progressReportRequest';
import { makeCostItem } from '@/services/importers/core';
import type { ProgressReport } from '@/services/execution/progressReport';
import { setTermLines } from '@/services/execution/executionStatement';
import type { CostItem, ExecutionData } from '@/types/costModel';

const invoke = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined);
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock('@tauri-apps/api/path', () => ({ tempDir: async () => 'C:/tmp', join: async (...p: string[]) => p.join('/') }));

const s = () => useAppStore.getState();
const initial = useAppStore.getState();

/** Chapter 21 with two posts: 100 m² at 50 and 10 m² at 200, 7000 in direct costs and no markups. */
function sampleItems(): CostItem[] {
  return [
    makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'a', code: '21.10', description: 'Wand <beton>', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: 50 }),
    makeCostItem({ id: 'b', code: '21.20', description: 'Vloer beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10 }),
    makeCostItem({ id: 'b1', description: 'Beton', rowType: 'regel', depth: 2, parentId: 'b', quantity: 10, normQuantity: 0, normUnitPrice: 200 }),
  ];
}

const twoTerms: ExecutionData = {
  terms: [
    { id: 't1', number: 1, description: 'ruwbouw', periodStart: '2026-10-01', periodEnd: '2026-10-31', quantities: { a: 40 } },
    { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: { a: 25, b: 5 } },
  ],
};

const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');

describe('report "Stand van het werk" on its way out (issue #142)', () => {
  beforeEach(() => {
    useAppStore.setState(initial, true);
    const { settings, setSettings } = useAppStore.getState();
    setSettings({ ...settings, reportLocale: 'nl' });
    s().addDocument({ id: 'issue-142', items: sampleItems() });
    s().setSchedule({ execution: twoTerms });
    invoke.mockClear();
  });

  const pdfRequest = async () => {
    await handleApiExport('export_pdf_request', { reportView: 'standvanhetwerk', outputPath: 'C:/uit/s.pdf' });
    const call = invoke.mock.calls.find((c) => c[0] === 'generate_pdf_report');
    return (call![1] as { request: { reportView: string; progressReport: ProgressReport | null; labels: Record<string, string> } }).request;
  };

  it('follows the latest term until one is chosen, and falls back when the chosen one is gone', () => {
    expect(progressReportTermId(s().schedule, null)).toBe('t2');
    expect(progressReportTermId(s().schedule, 't1')).toBe('t1');
    expect(progressReportTermId(s().schedule, 'deleted')).toBe('t2');
    expect(progressReportTermId({ execution: undefined }, 't1')).toBeNull();
  });

  it('sends the figures of the term along in the PDF request, with the texts of the report language', async () => {
    const request = await pdfRequest();
    expect(request.reportView).toBe('standvanhetwerk');
    expect(request.progressReport).toMatchObject({ termNumber: 2, periodEnd: '2026-11-30', level: 'direct' });
    expect(request.progressReport!.rows.map((row) => row.kind)).toEqual(['chapter', 'post', 'post']);
    expect(request.progressReport!.totals).toMatchObject({ budgetAmount: 7000, previousAmount: 2000, termAmount: 2250, toDateAmount: 4250 });
    expect(request.labels['views.standvanhetwerk']).toBe('Stand van het werk');
    expect(request.labels['progress.previous']).toBe('Vorige termijnen');
    expect(request.labels['progress.share']).toBe('% gereed');
  });

  it('the choices of the report screen decide the term and the level', async () => {
    s().setReportTermId('t1');
    s().setReportProgressAtContract(true);
    s().setSchedule({ contract: { contractor: '', contractNumber: '', contractSum: 8400, retentionPercent: 0, advancePayment: 0 } });
    const request = await pdfRequest();
    expect(request.progressReport).toMatchObject({ termNumber: 1, termName: 'ruwbouw', level: 'contract', contractTotals: null });
    expect(request.progressReport!.totals.budgetAmount).toBe(8400);
    expect(request.progressReport!.totals.toDateAmount).toBeCloseTo(2400);
  });

  it('other reports get no state of the work, and without a term there is none', async () => {
    await handleApiExport('export_pdf_request', { reportView: 'hoofdaanneming', outputPath: 'C:/uit/h.pdf' });
    const call = invoke.mock.calls.find((c) => c[0] === 'generate_pdf_report');
    expect((call![1] as { request: { progressReport: unknown } }).request.progressReport).toBeNull();
    s().setSchedule({ execution: undefined });
    expect(progressReportFor('standvanhetwerk', s().items, s().schedule)).toBeNull();
    expect((await pdfRequest()).progressReport).toBeNull();
  });

  it('the HTML print shows the term, the lines and both totals', async () => {
    const html = await generatePrintHtml(s().schedule, s().items, 'standvanhetwerk');
    const text = plain(html);
    expect(text).toContain('Stand van het werk');
    expect(text).toContain('Termijn 2 · t/m 30 november 2026');
    for (const head of ['Begroot', 'Hoev. gereed', 'Eh.', 'Vorige termijnen', 'Deze termijn', 'Totaal gereed', '% gereed']) expect(text).toContain(head);
    // Post a: 5000 budgeted, 65 m² done, 2000 before, 1250 now, 3250 in total, 65%.
    expect(text).toMatch(/21\.10 Wand &lt;beton&gt; 5\.000,00 65,00 m² 2\.000,00 1\.250,00 3\.250,00 65%/);
    expect(text).toMatch(/Totaal · Directe kosten 7\.000,00 2\.000,00 2\.250,00 4\.250,00 60,7%/);
    expect(text).toMatch(/Aanneemsom excl\. BTW 7\.000,00 2\.000,00 2\.250,00 4\.250,00 60,7%/);
    expect(text).toContain('zonder opslagen');
    // The markup rows of the estimate are no part of this document.
    expect(html).not.toContain('class="subtotal-row"');
  });

  it('with agreed extra work the sum is called the one after changes, at both levels (issue #46)', async () => {
    const order = { id: 'v1', number: 'MW-01', description: 'Extra raam', amount: 500 };
    const print = async () => plain(await generatePrintHtml(s().schedule, s().items, 'standvanhetwerk'));
    s().setSchedule({ execution: { ...twoTerms, variations: [order] } });
    expect(await print()).toMatch(/Aanneemsom excl\. BTW 7\.000,00/);

    s().setSchedule({ execution: { ...twoTerms, variations: [{ ...order, approvedOn: '2026-11-10' }], terms: [twoTerms.terms[0], { ...twoTerms.terms[1], orderShares: { v1: 1 } }] } });
    const direct = await print();
    expect(direct).toMatch(/Totaal · Directe kosten 7\.000,00 2\.000,00 2\.250,00 4\.250,00 60,7% Meer- en minderwerk, akkoord MW-01 Extra raam · Meerwerk 500,00 0,00 500,00 500,00 100% Aanneemsom na wijzigingen 7\.500,00 2\.000,00 2\.750,00 4\.750,00 63,3%/);
    expect(direct).not.toContain('Aanneemsom excl. BTW');
    const request = await pdfRequest();
    expect(request.progressReport!.variations).toBe(true);
    expect(request.labels['certificate.contractSumAfter']).toBe('Aanneemsom na wijzigingen');

    s().setReportProgressAtContract(true);
    const atContract = await print();
    // The order is a line of its own, so the lines add up to the sum after changes.
    expect(atContract).toMatch(/MW-01 Extra raam · Meerwerk 500,00 0,00 500,00 500,00 100% Aanneemsom na wijzigingen 7\.500,00/);
    expect(atContract).not.toContain('Aanneemsom excl. BTW');
  });

  it('the HTML print without a term says so', async () => {
    s().setSchedule({ execution: undefined });
    const text = plain(await generatePrintHtml(s().schedule, s().items, 'standvanhetwerk'));
    expect(text).toContain('Er is nog geen termijn.');
  });

  it('the measurement lines of the term stand small under their post, in the print and in what the PDF gets', async () => {
    s().setSchedule({ execution: setTermLines(twoTerms, 't2', 'a', [
      { id: 'l1', description: 'As 1–4', count: 1, length: 5, width: null, height: 3 },
      { id: 'l2', description: '', count: 2, length: 2.5, width: null, height: 2.125 },
    ], 3) });
    const html = await generatePrintHtml(s().schedule, s().items, 'standvanhetwerk');
    const text = plain(html);
    expect(text).toMatch(/21.10 Wand &lt;beton&gt; 5.000,00 65,625 m²/);
    expect(text).toContain('As 1–4 · 1 × 5 × 3 15,00 m²');
    expect(text).toContain('2 × 2,5 × 2,125 10,625 m²');
    expect(html.match(/class="progress-line"/g)).toHaveLength(2);
    const request = await pdfRequest();
    expect(request.progressReport!.decimals).toBe(3);
    expect(request.progressReport!.rows[1].lines).toHaveLength(2);
    expect(request.labels['progress.quantityDone']).toBe('Hoev. gereed');
  });
});
