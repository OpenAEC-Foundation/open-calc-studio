// Issue #46: dropped work in the terms, and undo from the lists and ticks of the view.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ExecutionView } from '@/components/execution/ExecutionView';
import i18next from '@/i18n/config';
import { makeCostItem } from '@/services/importers/core';
import { useAppStore } from '@/state/appStore';
import type { ExecutionData, VariationOrder } from '@/types/costModel';

const store = () => useAppStore.getState();
let count = 0;
const items = () => [
  makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
  makeCostItem({ id: 'a', code: '21.10', description: 'Wand', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: 50 }),
  makeCostItem({ id: 'b', code: '21.20', description: 'Vloer', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10, materialPrice: 200 }),
];
/** The floor (2000 direct) dropped in November; 7000 agreed, so the factor is 1. */
const order = (patch: Partial<VariationOrder> = {}): VariationOrder =>
  ({ id: 'v1', number: 'MW-01', description: 'Geen vloer', less: true, droppedId: 'b', amount: -2000, worth: 2000, approvedOn: '2026-11-10', ...patch });
const schedule = (variations: VariationOrder[], extra: Partial<ExecutionData> = {}): ExecutionData => ({
  terms: [
    { id: 't1', number: 1, description: '', periodEnd: '2026-10-31', quantities: {} },
    { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: {} },
  ],
  variations, ...extra,
});

describe('dropped work in the terms (issue #46)', () => {
  let host: HTMLDivElement;
  let root: Root;
  const show = async (execution: ExecutionData) => {
    store().addDocument({ id: `doc-dropped-${++count}`, items: items() });
    store().setSchedule({ execution, contract: { contractor: '', contractNumber: '', contractSum: 7000, retentionPercent: 0, advancePayment: 0 } as never });
    await act(async () => root.render(<ExecutionView />));
  };
  const row = (code: string) => [...host.querySelectorAll('tbody tr')].find(tr => tr.querySelector('.exec-code')?.textContent === code)!;
  const term = async (number: number) => { await act(async () => host.querySelectorAll<HTMLButtonElement>('.exec-tablist .exec-tab')[number].click()); };
  const undo = async (on: Element) => { await act(async () => { on.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); }); };

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.setItem('ocs-term-panel-open', '1');
    await i18next.changeLanguage('nl');
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    localStorage.clear();
  });

  it('nothing can be filled in on dropped work, also not in an open term before the agreement', async () => {
    await show(schedule([order()]));
    await term(2);
    expect(row('21.20').textContent).toContain('MW-01 · vervallen');
    expect(row('21.20').className).toContain('exec-variation-open');
    expect([...row('21.20').querySelectorAll<HTMLInputElement>('.exec-quantity')].every(input => input.disabled)).toBe(true);
    expect([...row('21.10').querySelectorAll<HTMLInputElement>('.exec-quantity')].some(input => input.disabled)).toBe(false);
    await term(1);
    expect(row('21.20').className).not.toContain('exec-variation-open');
    expect([...row('21.20').querySelectorAll<HTMLInputElement>('.exec-quantity')].every(input => input.disabled)).toBe(true);
  });

  it('of work dropped in part the rest is filled in like any other', async () => {
    await show(schedule([order({ amount: -1500 })]));
    await term(2);
    expect(row('21.20').textContent).toContain('MW-01 · deels vervallen');
    expect(row('21.20').className).not.toContain('exec-variation-open');
    expect([...row('21.20').querySelectorAll<HTMLInputElement>('.exec-quantity')].some(input => input.disabled)).toBe(false);
  });

  it('+ Minderwerk opens with what is dropped; the post names it, and the quantity sets the amount', async () => {
    await show(schedule([], { terms: [{ id: 't1', number: 1, description: '', periodEnd: '2026-10-31', quantities: { b: 4 } }] }));
    await term(1);
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('.exec-orders-add .exec-add')].find(button => button.textContent === 'Minderwerk')!.click());
    const work = host.querySelector<HTMLSelectElement>('.exec-variation-work')!;
    expect(document.activeElement).toBe(work);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(work, 'b');
      work.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const stored = () => store().schedule.execution!.variations![0];
    expect(stored()).toMatchObject({ description: 'Vloer', droppedId: 'b' });
    const quantity = () => host.querySelector<HTMLInputElement>('.exec-order-quantity')!;
    expect(quantity().placeholder).toBe('6');
    expect(quantity().closest('td')!.nextElementSibling).toMatchObject({ textContent: 'm²', title: 'van 10 m²' });
    const type = async (value: string) => {
      await act(async () => {
        quantity().focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(quantity(), value);
        quantity().dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => quantity().blur());
    };
    const tick = () => host.querySelector<HTMLInputElement>('.exec-order-agreed input[type="checkbox"]')!;
    await act(async () => tick().click());
    // Ticked long after the term ended: the day falls in that term, so it counts here.
    expect(stored()).toMatchObject({ amount: -1200, droppedQuantity: 6, droppedOf: 10, approvedOn: '2026-10-31' });
    expect(row('21.20').textContent).toContain('MW-01 · 6 m² vervallen');
    expect(row('21.20').querySelectorAll('td')[2].textContent).toBe('4,00');
    expect(row('21.20').querySelectorAll('td')[2].title).toBe('4 van 10 m²');
    // The order shows its amount; the row of the floor says what is billed.
    const cells = [...host.querySelectorAll('tbody.exec-order tr')[0].querySelectorAll('td')].slice(6).map(cell => cell.textContent);
    expect(cells.every(text => text === '')).toBe(true);
    // More than there is, is refused; another quantity moves the amount along.
    await type('11');
    expect(quantity().getAttribute('aria-invalid')).toBe('true');
    await type('5');
    expect(stored()).toMatchObject({ amount: -1000, droppedQuantity: 5 });
  });

  it('Ctrl+Z works right after ticking a milestone and after another way to pay', async () => {
    await show(schedule([], { milestones: [{ id: 'm1', description: 'Start', percent: 30 }], settleBy: 'milestones' }));
    await term(2);
    const tick = () => host.querySelector<HTMLInputElement>('tbody.exec-milestone input[type="checkbox"]')!;
    await act(async () => tick().click());
    expect(store().schedule.execution!.terms[1].milestones).toEqual(['m1']);
    await undo(tick());
    expect(store().schedule.execution!.terms[1].milestones).toBeUndefined();
  });

  it('with milestones it says which extra work is still paid by the table', async () => {
    await show(schedule([{ id: 'v2', number: 'MW-02', description: 'Extra', chapterId: 'h1', amount: 500, approvedOn: '2026-11-10' }],
      { milestones: [{ id: 'm1', description: 'Start', percent: 30 }], settleBy: 'milestones' }));
    await term(2);
    // Hovering the heading of the milestones says it.
    const note = () => host.querySelector<HTMLElement>('.exec-milestones-head td.exec-description')!.title;
    expect(note()).toContain('eigen hoofdstuk (MW-02)');
    await term(1);
    expect(note()).not.toContain('eigen hoofdstuk');
  });
});
