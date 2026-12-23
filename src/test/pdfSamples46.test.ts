import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { handleApiExport } from '@/services/mcp/apiExports';
import { recalculateItems } from '@/services/calculation/calculator';
import { buildExecutionStatement, layContract, lockTerm, setTermLines, setTermQuantities } from '@/services/execution/executionStatement';
import { paymentTermsOf } from '@/services/execution/paymentTerms';
import { agreeOrder, setVariations } from '@/services/execution/variations';
import { makeCostItem } from '@/services/importers/core';
import { generatePrintHtml } from '@/services/print/printService';
import type { CostItem, ExecutionData } from '@/types/costModel';

const invoke = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined);
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock('@tauri-apps/api/path', () => ({ tempDir: async () => '/tmp', join: async (...p: string[]) => p.join('/') }));
const s = () => useAppStore.getState();
const line = (id: string, description: string, count: number, length: number, width?: number) => ({ id, description, count, length, ...(width ? { width } : {}) });
const post = (id: string, parentId: string, code: string, description: string, unit: string, quantity: number, price: number, extra: Partial<CostItem> = {}) =>
  makeCostItem({ id, code, description, rowType: 'begrotingspost', depth: 1, parentId, unit, quantity, materialPrice: price, unitPrice: price, ...extra });
const chapter = (id: string, code: string, description: string) => makeCostItem({ id, code, description, rowType: 'chapter', depth: 0, parentId: null });
const tail = (rowType: 'staart_ak' | 'staart_wr' | 'staart_btw', description: string, staartPercentage: number) => makeCostItem({ id: rowType, description, rowType, depth: 0, parentId: null, staartPercentage });
const tails = [tail('staart_ak', 'Algemene kosten', 8), tail('staart_wr', 'Winst en risico', 5), tail('staart_btw', 'BTW hoog', 21)];
const base = [
  chapter('h1', '21', 'BETONWERK'),
  post('a', 'h1', '21.10', 'Wand beton, dik 200 mm, met een lange omschrijving die over meer dan een regel van het rapport loopt', 'm²', 100, 50, { measurementLines: [line('m1', 'Voorgevel', 2, 10, 2.5), line('m2', 'Achtergevel', 1, 20, 2.5)] } as Partial<CostItem>),
  post('b', 'h1', '21.20', 'Vloer beton <200 mm', 'm²', 80, 65),
  chapter('h2', '22', 'METSELWERK'),
  post('c', 'h2', '22.10', 'Metselwerk schoon', 'm²', 240, 92.5),
  post('d', 'h2', '22.20', 'Lateien', 'st', 12, 140),
];
const estimate = (...items: CostItem[]) => recalculateItems([...items, ...tails]);
const before = estimate(...base);
const now = estimate(...base, chapter('h3', 'VO-01', 'Dakkapel'), post('e', 'h3', '1', 'Dakkapel plaatsen', 'st', 1, 5200), chapter('h4', 'VO-03', 'Schutting'), post('f', 'h4', '1', 'Schutting plaatsen', 'm', 20, 85));

it('writes the requests', async () => {
  mkdirSync('pdf-samples', { recursive: true });
  s().setSettings({ ...s().settings, reportLocale: 'nl' });
  s().addDocument({ id: 'pdf', items: now });
  const contract = { contractor: 'Bouwbedrijf Voorbeeld', contractNumber: 'OK-2026-14', contractSum: 48500, retentionPercent: 5, advancePayment: 4000, paymentDays: 30 } as never;
  let data: ExecutionData = { terms: [
    { id: 't1', number: 1, description: 'ruwbouw', periodStart: '2026-10-01', periodEnd: '2026-10-31', quantities: {} },
    { id: 't2', number: 2, description: '', periodStart: '2026-11-01', periodEnd: '2026-11-30', quantities: {} },
  ] };
  data = layContract(data, before, 48500, false, '2026-10-01');
  data = setTermQuantities(data, 't1', { b: 40 });
  data = setTermLines(data, 't1', 'a', [line('l1', 'Voorgevel', 1, 10, 2.5), line('l2', 'Voorgevel deel 2', 1, 6, 2.5)] as never, 2);
  s().setSchedule({ name: 'Woonhuis Voorbeeldstraat', projectName: 'Woonhuis Voorbeeldstraat', projectNumber: '2026-042', client: 'Familie Voorbeeld', author: 'OCS', contract, execution: data });
  data = lockTerm(data, 't1', now, paymentTermsOf(s().schedule.contract, now), '2026-11-02');
  data = setTermQuantities(data, 't2', { a: 45, b: 40, c: 130, d: 14, e: 1 });
  const rows = buildExecutionStatement(now, data, 't2').rows;
  const factor = 48500 / 34260;
  const orders = [
    agreeOrder({ id: 'v1', number: 'VO-01', description: 'Dakkapel', chapterId: 'h3' }, '2026-11-05', rows, factor),
    agreeOrder({ id: 'v2', number: 'VO-02', description: 'Lateien deels vervallen', less: true, droppedId: 'd', droppedQuantity: 4, droppedOf: 12 } as never, '2026-11-06', rows, factor),
    { id: 'v3', number: 'VO-03', description: 'Schutting NIET AKKOORD', chapterId: 'h4' },
    agreeOrder({ id: 'v4', number: 'VO-04', description: 'Extra schilderwerk', amount: 750 }, '2026-11-10', rows, factor),
  ];
  data = setVariations(data, orders);
  s().setSchedule({ execution: data });
  const save = async (name: string, reportView: string) => {
    invoke.mockClear();
    await handleApiExport('export_pdf_request', { reportView, outputPath: '/tmp/x.pdf' });
    const call = invoke.mock.calls.find(c => /^generate_/.test(String(c[0])))!;
    writeFileSync(`pdf-samples/${name}.${call[0]}.json`, JSON.stringify((call[1] as { request: unknown }).request));
    if (reportView !== 'ibis') writeFileSync(`pdf-samples/${name}.html`, await generatePrintHtml(s().schedule, s().items, reportView as never));
  };
  await save('1-termijnstaat', 'termijnstaat');
  await save('2-stand-direct', 'standvanhetwerk');
  s().setReportProgressAtContract(true);
  await save('3-stand-aanneemsom', 'standvanhetwerk');
  await save('4-meetstaat', 'afmetingenstaat');
  await save('5-hoofdaanneming', 'hoofdaanneming');
  await save('6-bouw1', 'bouw1');
  await save('7-ibis', 'ibis');
  s().setSchedule({ execution: { ...data, settleBy: 'milestones', milestones: [{ id: 'x', description: 'Start bouw', percent: 20 }, { id: 'y', description: 'Ruwbouw gereed', percent: 50 }, { id: 'z', description: 'Oplevering', percent: 30 }], terms: [data.terms[0], { ...data.terms[1], milestones: ['x', 'y'] }] } as ExecutionData });
  await save('8-termijnstaat-mijlpalen', 'termijnstaat');
  s().setSchedule({ execution: data, country: 'ES' });
  s().setSettings({ ...s().settings, reportLocale: 'es' });
  await save('9-resumen', 'resumen');
  expect(invoke).toHaveBeenCalled();
});
