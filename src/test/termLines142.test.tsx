// Issue #142: measurement lines of a post in one term, in the execution view.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ExecutionView } from '@/components/execution/ExecutionView';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';
import { makeCostItem } from '@/services/importers/core';
import { lockTerm, readExecution, setTermLines } from '@/services/execution/executionStatement';
import { paymentTermsOf } from '@/services/execution/paymentTerms';
import type { CostItem, ExecutionData, MeasurementLine } from '@/types/costModel';

/** Chapter 21 with two posts: 100 m² at 50 and 10 m² at 200. */
function sampleItems(): CostItem[] {
  return [
    makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'a', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: 50 }),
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
const contract = { contractor: 'Bouwbedrijf De Wit', contractNumber: '2026-014', contractSum: 8400, retentionPercent: 5, advancePayment: 700 };
const wall: MeasurementLine = { id: 'l1', description: 'As 1–4', count: 1, length: 5, width: null, height: 3 };

const s = () => useAppStore.getState();
const initial = useAppStore.getState();
async function type(el: HTMLInputElement, value: string, key: 'Enter' | 'blur' = 'blur') {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    if (key === 'Enter') el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    else el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}

describe('measurement lines of a post in a term (issue #142)', () => {
  let node: HTMLDivElement, root: Root;
  const execution = () => readExecution(s().schedule.execution);
  const button = (text: string) => [...node.querySelectorAll('button')].find(b => b.textContent === text)!;
  const toggles = () => [...node.querySelectorAll<HTMLButtonElement>('.exec-lines-toggle')];
  const lines = () => node.querySelector<HTMLTableElement>('.exec-lines')!;
  const field = (line: number, column: string) => lines().querySelectorAll<HTMLInputElement>(`input[data-column="line-${column}"]`)[line];
  const cells = (row: HTMLTableRowElement) => [...row.cells].map(cell => (cell.textContent ?? '').replace(/\s/g, ' ').trim());
  /** The quantity field of post a: the first of its column, chapters have none. */
  const postQuantity = () => node.querySelector<HTMLInputElement>('input[data-column="toDate"]')!;

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    useAppStore.setState(initial, true);
    s().addDocument({ id: 'l142', items: sampleItems() });
    s().setSchedule({ execution: twoTerms, contract });
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    await act(async () => root.render(<ExecutionView />));
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

  it('the arrow at a post folds out its lines of the term; their sum is what the term books on the post', async () => {
    expect(toggles().map(toggle => toggle.getAttribute('aria-label'))).toEqual(['Meetregels: 21.10 Wand beton', 'Meetregels: 21.20 Vloer beton']);
    expect(toggles()[0].getAttribute('aria-expanded')).toBe('false');
    expect(node.querySelector('.exec-lines')).toBeNull();
    await act(async () => toggles()[0].click());
    expect(toggles()[0].getAttribute('aria-expanded')).toBe('true');
    expect(lines().getAttribute('aria-label')).toBe('Meetregels · Deze termijn: 21.10 Wand beton');
    expect(cells(lines().rows[0])).toEqual(['Meetregels · Deze termijn', 'Aant.', 'Lengte', 'Breedte', 'Hoogte', 'Som', '']);

    // The first line takes over what was typed for the term, so nothing is lost.
    await act(async () => button('Regel toevoegen').click());
    expect(execution().terms[1].lines!.a).toMatchObject([{ description: '', count: 25, length: null, width: null, height: null }]);
    expect(execution().terms[1].quantities).toEqual({ a: 25, b: 5 });
    expect(document.activeElement).toBe(field(0, 'description'));
    await type(field(0, 'description'), 'As 1–4');
    await type(field(0, 'count'), '1');
    await type(field(0, 'length'), '5,00');
    await type(field(0, 'height'), '3', 'Enter');
    expect(execution().terms[1].lines!.a).toMatchObject([{ description: 'As 1–4', count: 1, length: 5, width: null, height: 3 }]);
    expect(execution().terms[1].quantities).toEqual({ a: 15, b: 5 });
    await act(async () => button('Regel toevoegen').click());
    await type(field(1, 'count'), '2');
    await type(field(1, 'length'), '2,5');
    await type(field(1, 'height'), '2');
    expect(execution().terms[1].quantities).toEqual({ a: 25, b: 5 });
    // Each line shows its outcome; the last row the sum, with the unit of the post.
    expect(cells(lines().rows[1])[5]).toBe('15,00');
    expect(cells(lines().rows[2])[5]).toBe('10,00');
    expect(cells(lines().rows[3])[1]).toBe('25,00 m²');

    // The post shows the sum and is no longer typed in itself: 40 before, 25 in this term.
    expect(toggles()[0].classList.contains('has-lines')).toBe(true);
    expect(toggles()[1].classList.contains('has-lines')).toBe(false);
    expect(postQuantity().value).toBe('65');
    expect(postQuantity().disabled).toBe(true);
    expect(postQuantity().closest('td')!.title).toBe('Som van de 2 meetregels onder deze post.');
    // A cell that cannot be read stays in the field and is not stored; an emptied one is no factor any more.
    await type(field(1, 'width'), 'breed');
    expect(field(1, 'width').getAttribute('aria-invalid')).toBe('true');
    expect(execution().terms[1].quantities.a).toBe(25);
    await type(field(1, 'width'), '');
    await type(field(1, 'height'), '');
    expect(execution().terms[1].lines!.a[1]).toMatchObject({ count: 2, length: 2.5, height: null });
    expect(execution().terms[1].quantities.a).toBe(20);

    // A line less; every change is one step back.
    await act(async () => lines().querySelectorAll<HTMLButtonElement>('.exec-line-remove button')[1].click());
    expect(execution().terms[1].quantities).toEqual({ a: 15, b: 5 });
    await act(async () => { const restored = s().undo(); if (restored) s().setItems(restored); });
    expect(execution().terms[1].quantities).toEqual({ a: 20, b: 5 });
    // Without lines the post is typed in again.
    await act(async () => lines().querySelectorAll<HTMLButtonElement>('.exec-line-remove button')[1].click());
    await act(async () => lines().querySelector<HTMLButtonElement>('.exec-line-remove button')!.click());
    expect(execution().terms[1].lines).toBeUndefined();
    expect(postQuantity().disabled).toBe(false);
    expect(postQuantity().value).toBe('40');
  });

  it('a share for the whole chapter leaves a post with lines alone', async () => {
    await act(async () => s().setSchedule({ execution: setTermLines(twoTerms, 't2', 'a', [wall], 3) }));
    expect(execution().terms[1].quantities).toEqual({ a: 15, b: 5 });
    await type(node.querySelector<HTMLInputElement>('input[data-column="chapterShare"]')!, '80', 'Enter');
    expect(execution().terms[1].quantities).toEqual({ a: 15, b: 8 });
  });

  it('a locked term shows its lines to read', async () => {
    const items = s().items;
    const measured = setTermLines(twoTerms, 't2', 'a', [wall], 3);
    await act(async () => s().setSchedule({ execution: lockTerm(measured, 't2', items, paymentTermsOf(contract, items), '2026-12-01') }));
    expect(toggles()[0].classList.contains('has-lines')).toBe(true);
    await act(async () => toggles()[0].click());
    expect(field(0, 'description').value).toBe('As 1–4');
    expect([...lines().querySelectorAll('input')].every(input => input.disabled)).toBe(true);
    expect(lines().querySelector('button')).toBeNull();
    expect(cells(lines().rows[2])[1]).toBe('15,00 m²');
    // Another term starts with every post folded.
    await act(async () => node.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([data-tab])')[1].click());
    expect(node.querySelector('.exec-lines')).toBeNull();
    expect(toggles()[0].classList.contains('has-lines')).toBe(false);
  });

  it('more done than budgeted warns that the certificate comes out above the contract sum, unless milestones count', async () => {
    const warnings = () => [...node.querySelectorAll('.exec-warnings p')].map(p => (p.textContent ?? '').replace(/\s/g, ' '));
    // Term 2: wall 120 of 100 m² and floor 5 of 10: 6000 + 1000 = all of the 7000 budgeted, no more.
    await type(postQuantity(), '120');
    expect(warnings()).toEqual([]);
    await type(postQuantity(), '130');
    expect(warnings()).toEqual(['Het werk tot nu staat op 107,1% van de begroting. De termijnstaat komt daardoor boven de aanneemsom uit.']);
    // A schedule alone changes nothing; once the certificate counts milestones, the warning goes.
    await act(async () => { s().setSchedule({ execution: { ...execution(), milestones: [{ id: 'm1', description: 'ruwbouw gereed', percent: 40 }] } }); });
    expect(warnings()).toHaveLength(1);
    await act(async () => { s().setSchedule({ execution: { ...execution(), settleBy: 'milestones' } }); });
    expect(warnings()).toEqual(['De termijnstaat rekent met mijlpalen. In deze termijn is geen mijlpaal bereikt, dus er is niets te betalen.Mijlpalen']);
  });

  it('the quantity of this term alone can be typed too; the total moves along, and with lines it is their sum', async () => {
    const termField = () => node.querySelector<HTMLInputElement>('input[data-column="term"]')!;
    // Term 2 of post a: 25 m² on top of the 40 of term 1.
    expect(termField().value).toBe('25');
    expect(termField().getAttribute('aria-label')).toBe('Deze termijn, Hoeveelheid: 21.10 Wand beton');
    await type(termField(), '30');
    expect(execution().terms[1].quantities.a).toBe(30);
    expect(postQuantity().value).toBe('70');
    await act(async () => { s().setSchedule({ execution: setTermLines(execution(), 't2', 'a', [wall], 2) }); });
    expect(termField().value).toBe('15');
    expect(termField().disabled).toBe(true);
  });
});
