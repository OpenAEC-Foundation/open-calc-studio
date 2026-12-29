// Issue #46: extra work the client did not agree to yet stays off every document for the client,
// and what the reviews of the terms brought up: locking in order, no contract without prices, references in the file.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutionView } from '@/components/execution/ExecutionView';
import { GridTotals } from '@/components/grid/GridTotals';
import { WorkspaceHeader } from '@/components/layout/WorkspaceHeader';
import { ContractSettings } from '@/components/report/ContractSettings';
import StatusBar from '@/components/layout/StatusBar';
import i18next from '@/i18n/config';
import { recalculateItems } from '@/services/calculation/calculator';
import { buildExecutionStatement, layContract, lockTerm, readExecution } from '@/services/execution/executionStatement';
import { agreeOrder, setVariations } from '@/services/execution/variations';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { ifcxToProject } from '@/services/ifcx/readProject';
import { projectToIfcx } from '@/services/ifcx/writeProject';
import { makeCostItem } from '@/services/importers/core';
import { handleApiExport } from '@/services/mcp/apiExports';
import { buildOfferteRequest } from '@/services/offerte/offerteRequest';
import { generatePrintHtml } from '@/services/print/printService';
import type { ProjectDocument } from '@/services/report/projectDocuments';
import { useAppStore } from '@/state/appStore';
import type { CostItem, ExecutionData, GridColumn, VariationOrder } from '@/types/costModel';
import { fullProject } from './helpers/fullProject';

const invoke = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined);
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock('@/hooks/useFileOperations', () => ({ useFileOperations: () => ({ saveFile: vi.fn() }) }));
vi.mock('@tauri-apps/api/path', () => ({ tempDir: async () => 'C:/tmp', join: async (...p: string[]) => p.join('/') }));

const post = (id: string, parentId: string, description: string, quantity: number, price: number) =>
  makeCostItem({ id, code: id, description, rowType: 'begrotingspost', depth: 1, parentId, unit: 'm²', quantity, materialPrice: price, unitPrice: price });
const chapter = (id: string, code: string, description: string) => makeCostItem({ id, code, description, rowType: 'chapter', depth: 0, parentId: null });
const base = [chapter('h1', '21', 'BETONWERK'), post('a', 'h1', 'Wand', 100, 50)];
const before = recalculateItems(base);
const now = recalculateItems([...base, chapter('h2', 'MW-01', 'Dakkapel'), post('c', 'h2', 'Dakkapel plaatsen', 10, 100)]);
const term = (id: string, number: number, periodEnd?: string) => ({ id, number, description: '', quantities: {}, ...(periodEnd ? { periodEnd } : {}) });
const laid = layContract({ terms: [term('t1', 1, '2026-10-31')] }, before, 5000, true, '2026-10-01');
const open: VariationOrder = { id: 'v1', number: 'MW-01', description: 'Dakkapel', chapterId: 'h2' };
const agreed = agreeOrder(open, '2026-10-10', buildExecutionStatement(now, laid, 't1').rows, 1);

const s = () => useAppStore.getState();
const initial = useAppStore.getState();
const plain = (html: string) => html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const withOrder = (order: VariationOrder) => s().setSchedule({ execution: setVariations(laid, [order]) });

beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(async () => {
  await i18next.changeLanguage('nl');
  useAppStore.setState(initial, true);
  s().setSettings({ ...s().settings, reportLocale: 'nl' });
  s().addDocument({ id: 'open46', items: now });
});

describe('extra work that is not agreed stays off the documents for the client (issue #46)', () => {
  const pdfRequest = async (reportView: string) => {
    invoke.mockClear();
    await handleApiExport('export_pdf_request', { reportView, outputPath: 'C:/uit/r.pdf' });
    return (invoke.mock.calls.find(call => /^generate_/.test(String(call[0])))![1] as { request: { items: CostItem[]; contractChanges?: { after: number } | null; projectDocument?: ProjectDocument | null } }).request;
  };

  it('not on the prints, not in the PDF request, not in the quotation', async () => {
    withOrder(open);
    for (const view of ['hoofdaanneming', 'bouw1', 'standvanhetwerk', 'termijnstaat'] as const) {
      const text = plain(await generatePrintHtml(s().schedule, s().items, view));
      expect(text, view).toContain('5.000,00');
      expect(text, view).not.toContain('Dakkapel');
      expect(text, view).not.toContain('6.000,00');
    }
    for (const view of ['hoofdaanneming', 'bouw1', 'ibis']) {
      const request = await pdfRequest(view);
      expect(request.items.map(item => item.id), view).toEqual(['h1', 'a']);
      expect(estimateTotals(request.items).excl, view).toBeCloseTo(5000);
      expect(request.contractChanges ?? null, view).toBeNull();
    }
    expect(buildOfferteRequest(s()).items.map(item => item.id)).toEqual(['h1', 'a']);
  });

  it('once agreed it comes after the contract sum, by name', async () => {
    withOrder(agreed);
    expect(plain(await generatePrintHtml(s().schedule, s().items, 'hoofdaanneming'))).toMatch(/Dakkapel.*1\.000,00.*6\.000,00/);
    const request = await pdfRequest('bouw1');
    expect(request.items.map(item => item.id)).toEqual(['h1', 'a']);
    expect(request.contractChanges!.after).toBeCloseTo(6000);
  });

  it('the Spanish estimate and summary list what was agreed after their total; the measurements have the work itself', async () => {
    s().setSchedule({ country: 'ES' });
    for (const view of ['presupuesto', 'presupuestoMediciones', 'resumen'] as const) {
      withOrder(open);
      expect(plain(await generatePrintHtml(s().schedule, s().items, view)), view).not.toContain('Dakkapel');
      withOrder(agreed);
      const html = await generatePrintHtml(s().schedule, s().items, view);
      expect(plain(html), view).toMatch(/5\.000,00.*Dakkapel.*1\.000,00.*6\.000,00/);
      expect(html.match(/Dakkapel/g), view).toHaveLength(1);
      const { projectDocument } = await pdfRequest(view);
      expect(projectDocument!.rows.slice(-3).map(row => row.cells.filter(Boolean).pop()), view).toEqual(['5.000,00', '1.000,00', '6.000,00']);
      expect(projectDocument!.rows.every(row => row.cells.length === projectDocument!.columns.length), view).toBe(true);
    }
    expect(plain(await generatePrintHtml(s().schedule, s().items, 'mediciones'))).toContain('Dakkapel plaatsen');
    withOrder(open);
    expect(plain(await generatePrintHtml(s().schedule, s().items, 'mediciones'))).not.toContain('Dakkapel');
  });

  it('the status bar shows the same sum as the footer', async () => {
    const shown = async (order: VariationOrder) => {
      withOrder(order);
      const node = document.createElement('div');
      const root = createRoot(node);
      await act(async () => root.render(<StatusBar />));
      const text = plain(node.innerHTML);
      await act(async () => root.unmount());
      return text;
    };
    expect(await shown(open)).toMatch(/Aanneemsom na wijzigingen excl\. BTW: .*5\.000,00/);
    expect(await shown(agreed)).toMatch(/Aanneemsom na wijzigingen excl\. BTW: .*6\.000,00/);
  });

  it('the header shows that sum too, and the contract card the sum that was laid down', async () => {
    const node = document.createElement('div');
    const root = createRoot(node);
    withOrder(open);
    await act(async () => root.render(<><WorkspaceHeader /><ContractSettings atSigning /></>));
    const header = () => plain(node.querySelector('.workspace-total')!.innerHTML);
    expect(header()).toMatch(/Aanneemsom na wijzigingen excl\. BTW.*5\.000,00/);
    expect(node.querySelector<HTMLInputElement>('#contract-sum')!.placeholder).toContain('5.000,00');
    expect(node.querySelector('#contract-sum-help')!.textContent).toMatch(/^Contractbegroting bewaard op .*5\.000,00/);
    await act(async () => withOrder(agreed));
    expect(header()).toMatch(/6\.000,00/);
    await act(async () => root.unmount());
  });

  it('the footer of the estimate counts it only once agreed', async () => {
    const columns = [{ key: 'description', align: 'left' }, { key: 'total', align: 'right' }] as unknown as GridColumn[];
    const shown = async (order: VariationOrder) => {
      withOrder(order);
      const node = document.createElement('div');
      const root = createRoot(node);
      await act(async () => root.render(<GridTotals items={s().items} columns={columns} widths={[200, 100]} />));
      const text = plain(node.innerHTML);
      await act(async () => root.unmount());
      return text;
    };
    expect(await shown(open)).toContain('5.000,00');
    expect(await shown(agreed)).toContain('6.000,00');
  });
});

describe('terms and the contract (issue #46)', () => {
  const pay = { contractSum: 5000, estimated: true, retentionPercent: 0, advancePayment: 0, vatShare: 0 };

  it('locking a term with an open one before it is the same as locking them one by one', () => {
    const data: ExecutionData = { ...setVariations(laid, [{ id: 'v1', number: 'MW-01', description: 'Los bedrag', amount: 1000, approvedOn: '2026-12-05' }]), terms: [term('t1', 1), term('t2', 2, '2026-11-30')] };
    const byOne = lockTerm(lockTerm(data, 't1', before, pay, '2026-12-10'), 't2', before, pay, '2026-12-10');
    expect(lockTerm(data, 't2', before, pay, '2026-12-10')).toEqual(byOne);
  });

  it('locking lays no contract down while nothing has a price', () => {
    const locked = lockTerm({ terms: [term('t1', 1)] }, 't1', recalculateItems([base[0], post('a', 'h1', 'Wand', 100, 0)]), { ...pay, contractSum: 0 }, '2026-10-31');
    expect(locked.terms[0].locked).toBeDefined();
    expect(locked.baseline).toBeUndefined();
  });

  it('the file refers to a row by its place in the file, also where that differs from its id', () => {
    const project = fullProject();
    const order = project.schedule.execution!.variations!.find(candidate => candidate.chapterId ?? candidate.droppedId)!;
    const id = (order.chapterId ?? order.droppedId)!;
    // The estimate itself has this id already, so the row gets another place.
    project.schedule.id = id;
    const doc = projectToIfcx(project);
    const written = JSON.stringify(doc.data.find(node => node.attributes && 'openaec::calc::execution' in node.attributes)!.attributes!['openaec::calc::execution']);
    const raw = project.items.some(item => item.id === id);
    expect(raw).toBe(true);
    expect(written).not.toContain(`"chapterId":"${id}"`);
    expect(written).not.toContain(`"droppedId":"${id}"`);
    const back = ifcxToProject(JSON.stringify(doc))!.schedule.execution!.variations!.find(candidate => candidate.id === order.id)!;
    expect(back.chapterId ?? back.droppedId).toBe(id);
  });

  it('a new first term keeps the contract an order hangs on, and the buttons that go away leave the focus on the tab', async () => {
    const node = document.createElement('div');
    document.body.append(node);
    const root = createRoot(node);
    s().setSchedule({ execution: { ...setVariations(laid, [agreed]), terms: [] } });
    s().setItems(recalculateItems(now.map(item => (item.id === 'a' ? { ...item, quantity: 200 } : item))));
    await act(async () => root.render(<ExecutionView />));
    await act(async () => node.querySelector<HTMLButtonElement>('.exec-tab-new')!.click());
    expect(readExecution(s().schedule.execution).baseline!.posts.a.quantity).toBe(100);
    await act(async () => [...node.querySelectorAll<HTMLButtonElement>('.exec-popover button')].pop()!.click());
    expect(node.querySelector('.exec-popover')).toBeNull();
    expect(document.activeElement).toBe(node.querySelector('.exec-tab[aria-haspopup="dialog"]'));
    await act(async () => root.unmount());
    node.remove();
  });
});
