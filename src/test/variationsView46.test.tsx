// Issue #46: the tab "Meer- en minderwerk" in the execution view.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutionView } from '@/components/execution/ExecutionView';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';
import { getReportContext } from '@/i18n/reportI18n';
import { makeCostItem } from '@/services/importers/core';
import { readExecution, setTermQuantities } from '@/services/execution/executionStatement';
import { paymentCertificateLines } from '@/services/print/paymentCertificateHtml';
import type { PaymentCertificate } from '@/services/execution/paymentCertificate';
import type { CostItem, ExecutionData } from '@/types/costModel';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }));

/** Chapter 21 (7000 direct) and chapter 90 meerwerk (1000 direct), no markups. */
function sampleItems(): CostItem[] {
  return [
    makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'a', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: 50 }),
    makeCostItem({ id: 'b', code: '21.20', description: 'Vloer beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10, materialPrice: 200 }),
    makeCostItem({ id: 'h2', code: '90', description: 'MEERWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'c', code: '90.10', description: 'Extra wand', rowType: 'begrotingspost', depth: 1, parentId: 'h2', unit: 'm²', quantity: 10, materialPrice: 100 }),
  ];
}

const oneTerm: ExecutionData = { terms: [{ id: 't1', number: 1, description: '', periodEnd: '2026-10-31', quantities: { a: 40, c: 5 } }] };
/** 8400 agreed on the 7000 of chapter 21: a factor of 1.2. */
const contract = { contractor: '', contractNumber: '', contractSum: 8400, retentionPercent: 0, advancePayment: 0 };

const s = () => useAppStore.getState();
const initial = useAppStore.getState();
async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
}

describe('variation orders in the execution view (issue #46)', () => {
  let node: HTMLDivElement, root: Root;
  const execution = () => readExecution(s().schedule.execution);
  const button = (text: string) => [...node.querySelectorAll('button')].find(b => b.textContent === text);
  const tab = () => node.querySelector<HTMLButtonElement>('[role="tab"][data-tab="variations"]')!;
  const rows = () => [...node.querySelectorAll<HTMLTableRowElement>('.exec-variations tbody tr:not(.exec-milestone-add)')];
  const cells = (row: HTMLTableRowElement) => [...row.cells].map(cell => (cell.textContent ?? '').replace(/\s/g, ' ').trim());
  const choose = (el: HTMLSelectElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    useAppStore.setState(initial, true);
    s().addDocument({ id: 'v46', items: sampleItems() });
    s().setSchedule({ execution: oneTerm, contract });
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    await act(async () => root.render(<ExecutionView />));
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

  it('the tab comes after the terms, before Mijlpalen, and starts with an intro', async () => {
    const after = [...node.querySelectorAll<HTMLButtonElement>('[role="tab"][data-tab]')].map(el => el.textContent);
    expect(after).toEqual(['Meer- en minderwerk', 'Mijlpalen']);
    await act(async () => tab().click());
    expect(tab().getAttribute('aria-selected')).toBe('true');
    expect(rows()).toEqual([]);
    expect(node.querySelector('.exec-variations-foot')!.textContent).toMatch(/Leg hier opdrachten voor meer- en minderwerk vast/);
    expect(node.querySelector('.exec-variations-foot [role="status"]')!.textContent).toBe('Het contract is nog niet vastgelegd. Dat gebeurt vanzelf bij het vastzetten van de eerste termijn.');
  });

  it('an order gets a number, a chapter and the day it was agreed; then it counts', async () => {
    await act(async () => tab().click());
    await act(async () => button('Opdracht toevoegen')!.click());
    expect(execution().variations).toEqual([{ id: expect.any(String), number: 'MW-01', description: '' }]);
    expect(document.activeElement?.classList.contains('exec-variation-description')).toBe(true);
    await type(rows()[0].querySelector<HTMLInputElement>('.exec-variation-description')!, 'Extra wand');
    const chapter = rows()[0].querySelector<HTMLSelectElement>('.exec-milestone-chapter select')!;
    expect([...chapter.options].map(option => option.textContent)).toEqual(['los bedrag', '21 BETONWERK', '90 MEERWERK']);
    await choose(chapter, 'h2');
    // 1000 direct at the factor of the contract (8400 / 7000): the meerwerk chapter is no contract work.
    expect(cells(rows()[0])[3]).toBe('€ 1.200,00');
    expect(rows()[0].classList.contains('exec-variation-open')).toBe(true);
    expect(cells(node.querySelector<HTMLTableRowElement>('.exec-variations tfoot tr')!)).toEqual(['Totaal akkoord', '€ 0,00', '']);
    await type(rows()[0].querySelector<HTMLInputElement>('input[type="date"]')!, '2026-10-15');
    expect(execution().variations).toEqual([{ id: expect.any(String), number: 'MW-01', description: 'Extra wand', chapterId: 'h2', approvedOn: '2026-10-15' }]);
    const foot = [...node.querySelectorAll<HTMLTableRowElement>('.exec-variations tfoot tr')].map(cells);
    expect(foot).toEqual([['Totaal akkoord', '€ 1.200,00', ''], ['Aanneemsom na wijzigingen', '€ 9.600,00', '']]);
  });

  it('an order without a chapter is an amount of its own', async () => {
    await act(async () => tab().click());
    await act(async () => button('Opdracht toevoegen')!.click());
    const amount = () => rows()[0].cells[3].querySelector<HTMLInputElement>('input')!;
    await type(amount(), '-430');
    expect(execution().variations![0].amount).toBe(-430);
    await type(amount(), 'veel');
    expect(amount().getAttribute('aria-invalid')).toBe('true');
    expect(execution().variations![0].amount).toBe(-430);
    await act(async () => button('Opdracht toevoegen')!.click());
    expect(execution().variations!.map(order => order.number)).toEqual(['MW-01', 'MW-02']);
    await act(async () => rows()[0].querySelector<HTMLButtonElement>('.exec-milestone-remove button')!.click());
    expect(execution().variations!.map(order => order.number)).toEqual(['MW-02']);
  });

  it('the contract is laid down by hand, and the posts that differ from it show below', async () => {
    await act(async () => tab().click());
    await act(async () => button('Contract nu vastleggen')!.click());
    expect(execution().baseline).toMatchObject({ contractSum: 8400, directTotal: 8000 });
    expect(node.querySelector('.exec-variations-foot [role="status"]')!.textContent).toMatch(/^Contract vastgelegd op .+: €\s8\.400,00\.$/);
    expect(button('Opnieuw vastleggen')).toBeDefined();
    expect(node.querySelector('.exec-deviations')).toBeNull();
    // In the contract post 21.20 had 8 m²; now it has 10, without an order: it is listed.
    const laid = execution();
    await act(async () => s().setSchedule({ execution: { ...laid, baseline: { ...laid.baseline!, posts: { ...laid.baseline!.posts, b: { quantity: 8, price: 200 } } } } }));
    expect(node.querySelector('.exec-deviations summary')!.textContent).toBe('Posten die zonder opdracht afwijken van het contract: 1');
    expect(node.querySelector('.exec-deviations li')!.textContent).toBe('21.20 Vloer beton · 8 → 10 m²');
  });

  it('the contract row of a term says the sum after changes once an order is agreed', async () => {
    const agreed = { ...setTermQuantities(oneTerm, 't1', {}), variations: [{ id: 'v1', number: 'MW-01', description: 'Extra wand', chapterId: 'h2', approvedOn: '2026-10-15' }] };
    await act(async () => s().setSchedule({ execution: agreed }));
    const contractRow = node.querySelector<HTMLTableRowElement>('.exec-total--contract')!;
    expect(cells(contractRow)[1]).toBe('Aanneemsom na wijzigingen');
    expect(cells(contractRow)[2]).toBe('€ 9.600,00');
  });

  it('the payment certificate shows the variations under the contract sum', async () => {
    const ctx = await getReportContext('nl');
    const certificate = {
      termNumber: 1, termName: '', periodStart: null, periodEnd: '2026-10-31', lockedDate: null,
      contractSum: 8400, variations: 1200, contractSumAfter: 9600, share: 0.3125, valueToDate: 3000, previous: 0, thisTerm: 3000,
      retentionPercent: 0, retention: 0, advance: 0, payableExclVat: 3000, vatPercent: null, vat: 0, payableInclVat: 3000,
      basis: 'work', milestones: [], missing: 0,
    } as unknown as PaymentCertificate;
    expect(paymentCertificateLines(certificate, ctx).slice(0, 4).map(line => [line.label, line.amount])).toEqual([
      ['Aanneemsom excl. BTW', 8400], ['Meer- en minderwerk, akkoord', 1200], ['Aanneemsom na wijzigingen', 9600], ['Waarde van het werk t/m deze termijn', 3000],
    ]);
    // Without variations the two lines stay away.
    expect(paymentCertificateLines({ ...certificate, variations: 0 }, ctx).map(line => line.label)).not.toContain('Aanneemsom na wijzigingen');
  });
});
