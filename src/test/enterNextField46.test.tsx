// Issue #46: Enter goes to the next field on the rows of the orders and the milestones.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutionView } from '@/components/execution/ExecutionView';
import { Field } from '@/components/execution/Field';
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
const schedule = (variations: VariationOrder[], extra: Partial<ExecutionData> = {}): ExecutionData => ({
  terms: [{ id: 't1', number: 1, description: '', periodEnd: '2026-10-31', quantities: {} }],
  variations, ...extra,
});
const extraWork: VariationOrder = { id: 'v1', number: 'MW-01', description: 'Hekwerk', amount: 500, approvedOn: '2026-10-10' };
const lessWork: VariationOrder = { id: 'v2', number: 'MW-02', description: 'Vloer', less: true, droppedId: 'b' };
const milestones: Partial<ExecutionData> = { settleBy: 'milestones', milestones: [{ id: 'm1', description: 'Start', percent: 30 }, { id: 'm2', description: 'Klaar', percent: 70 }] };

describe('Enter goes to the next field (issue #46)', () => {
  let host: HTMLDivElement;
  let root: Root;
  const show = async (execution: ExecutionData, contractSum = 7000, rows = items()) => {
    store().addDocument({ id: `doc-enter-${++count}`, items: rows });
    store().setSchedule({ execution, contract: { contractor: '', contractNumber: '', contractSum, retentionPercent: 0, advancePayment: 0 } as never });
    await act(async () => root.render(<ExecutionView />));
    await act(async () => host.querySelectorAll<HTMLButtonElement>('.exec-tablist .exec-tab')[1].click());
  };
  const type = (value: string) => act(async () => {
    const field = document.activeElement as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const press = async (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
    await act(async () => { document.activeElement!.dispatchEvent(event); });
    return event;
  };
  const enter = () => press();
  const back = () => press({ shiftKey: true });
  const focus = (field: HTMLElement) => act(async () => field.focus());
  const order = (row: number, selector: string) => host.querySelectorAll('tbody.exec-order')[row].querySelector<HTMLInputElement>(selector)!;
  const part = (row: number, field: number) => host.querySelectorAll('tbody.exec-milestone')[row].querySelectorAll<HTMLInputElement>('.exec-quantity')[field];
  /** The field has the focus, with all of its text selected. */
  const isAt = (field: HTMLInputElement, text?: string) => {
    expect(document.activeElement).toBe(field);
    if (text !== undefined) expect(field.value).toBe(text);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
  };
  const steps = () => store().undoStack.length;
  const orders = () => store().schedule.execution!.variations!;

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

  it('goes through the fields of an order and its details, and on to the next order', async () => {
    await show(schedule([extraWork, lessWork]));
    await act(async () => order(1, '.exec-item-more').click());
    await focus(order(0, '.exec-item-number'));
    await enter();
    isAt(order(0, '.exec-item-name'), 'Hekwerk');
    await enter();
    // Past the cross and the tick, to the day.
    expect(document.activeElement).toBe(order(0, '.exec-variation-date'));
    await focus(order(0, '.exec-order-amount input'));
    await enter();
    isAt(order(0, '.exec-order-share input'));
    await enter();
    isAt(order(1, '.exec-item-number'), 'MW-02');
    await enter();
    await enter();
    // Not agreed yet: no day, so from the name to the quantity and the amount.
    isAt(order(1, '.exec-order-quantity'));
    await type('4');
    await enter();
    isAt(order(1, '.exec-order-amount input'));
    await enter();
    // The last field of the last order.
    expect(document.activeElement).toBe(order(1, '.exec-variation-work'));
    expect(orders()[1].droppedQuantity).toBe(4);
  });

  it('Shift+Enter goes back, and stays on the first field', async () => {
    await show(schedule([extraWork, lessWork]));
    await focus(order(1, '.exec-item-number'));
    await back();
    isAt(order(0, '.exec-order-share input'));
    await back();
    isAt(order(0, '.exec-order-amount input'), '500,00');
    await focus(order(0, '.exec-item-number'));
    await back();
    isAt(order(0, '.exec-item-number'), 'MW-01');
  });

  it('stores once, also when the stored text differs from what was typed', async () => {
    await show(schedule([extraWork]));
    const before = steps();
    await focus(order(0, '.exec-order-amount input'));
    await type('750');
    await enter();
    isAt(order(0, '.exec-order-share input'));
    expect(orders()[0].amount).toBe(750);
    expect(steps()).toBe(before + 1);
    await back();
    isAt(order(0, '.exec-order-amount input'), '750,00');
    await focus(order(0, '.exec-item-name'));
    await type('  Hek ');
    await enter();
    expect(orders()[0].description).toBe('Hek');
    expect(steps()).toBe(before + 2);
  });

  it('finds a field that is there only since the amount was typed', async () => {
    const { amount: _amount, ...bare } = extraWork;
    await show(schedule([bare, lessWork]));
    expect(order(0, '.exec-order-share input')).toBeNull();
    await focus(order(0, '.exec-order-amount input'));
    await type('900');
    await enter();
    expect(order(0, '.exec-order-share input')).not.toBeNull();
    isAt(order(0, '.exec-order-share input'));
  });

  it('text that is refused keeps the focus', async () => {
    await show(schedule([extraWork]));
    const before = steps();
    const amount = order(0, '.exec-order-amount input');
    await focus(amount);
    await type('veel');
    await enter();
    expect(document.activeElement).toBe(amount);
    expect(amount.getAttribute('aria-invalid')).toBe('true');
    await back();
    expect(document.activeElement).toBe(amount);
    expect(amount.value).toBe('veel');
    expect(steps()).toBe(before);
  });

  it('goes through the milestones, with the amount that follows from the share selected', async () => {
    await show(schedule([extraWork], milestones));
    const before = steps();
    await focus(part(0, 0));
    await enter();
    isAt(part(0, 1), '30');
    await type('20');
    await enter();
    isAt(part(0, 2), '1.400,00');
    expect(steps()).toBe(before + 1);
    await enter();
    isAt(part(1, 0), 'Klaar');
    await enter();
    await enter();
    isAt(part(1, 2));
    // The last one: not on to the posts, and not to the orders.
    await enter();
    isAt(part(1, 2));
    expect(steps()).toBe(before + 1);
  });

  it('passes over fields that are switched off', async () => {
    // Without prices and a contract sum there is no amount to fill in.
    await show(schedule([], milestones), 0, items().map(item => ({ ...item, materialPrice: 0 })));
    expect(part(0, 2).disabled).toBe(true);
    await focus(part(0, 1));
    await enter();
    isAt(part(1, 0), 'Klaar');
  });

  it('an Enter that picks a word stays in the field', async () => {
    await show(schedule([extraWork]));
    await focus(order(0, '.exec-item-number'));
    await press({ isComposing: true });
    expect(document.activeElement).toBe(order(0, '.exec-item-number'));
  });

  it('the quantities of the posts still go down their column', async () => {
    await show(schedule([extraWork]));
    const column = [...host.querySelectorAll<HTMLInputElement>('input[data-column="toDate"]')];
    await focus(column[0]);
    await enter();
    expect(document.activeElement).toBe(column[1]);
  });

  it('anywhere else Enter only stores', async () => {
    const onCommit = vi.fn(() => true);
    await act(async () => root.render(<div><Field value="a" label="een" onCommit={onCommit} /><Field value="b" label="twee" onCommit={() => true} /></div>));
    const first = host.querySelector('input')!;
    await focus(first);
    await type('c');
    const event = await enter();
    expect(onCommit).toHaveBeenCalledExactlyOnceWith('c');
    expect(document.activeElement).toBe(first);
    expect(event.defaultPrevented).toBe(false);
    // Stored, but the value has not come back: leaving the field does not store it again.
    await act(async () => first.blur());
    expect(onCommit).toHaveBeenCalledTimes(1);
  });
});
