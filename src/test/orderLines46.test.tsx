// Issue #46: extra and omitted work stands in the estimate itself, on a line under the post or chapter it is about.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CostGrid } from '@/components/grid/CostGrid';
import { extraPlace, extraPostIn, moreOfPost, storedExecution } from '@/components/execution/orderActions';
import i18next from '@/i18n/config';
import { recalculateItems } from '@/services/calculation/calculator';
import { contractSummary } from '@/services/execution/contractChanges';
import { layContract } from '@/services/execution/executionStatement';
import { orderLines, placeOrderLines, withLineQuantity } from '@/services/execution/orderLines';
import { setVariations } from '@/services/execution/variations';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { makeCostItem } from '@/services/importers/core';
import { useAppStore } from '@/state/appStore';
import { freshEstimate } from './commandsHelper';
import type { CostItem, CostSchedule, VariationOrder } from '@/types/costModel';

const store = () => useAppStore.getState();
const post = (id: string, parentId: string, sortOrder: number, quantity: number, price: number) =>
  makeCostItem({ id, code: id, description: `Post ${id}`, rowType: 'begrotingspost', depth: 1, parentId, sortOrder, unit: 'm²', quantity, materialPrice: price });
const estimate = (): CostItem[] => recalculateItems([
  makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null, sortOrder: 0 }),
  post('a', 'h1', 4, 100, 50), post('b', 'h1', 9, 10, 200),
  makeCostItem({ id: 'h2', code: '22', description: 'METSELWERK', rowType: 'chapter', depth: 0, parentId: null, sortOrder: 1 }),
  post('c', 'h2', 0, 20, 100),
]);
/** 9000 direct for 10800 agreed: the factor is 1.2. */
const contract = { contractor: '', contractNumber: '', contractSum: 10800, retentionPercent: 0, advancePayment: 0 } as unknown as CostSchedule['contract'];
const more: VariationOrder = { id: 'more', number: 'VO-01', description: 'More wall', extraOf: 'a', extraQuantity: 50 };
const less: VariationOrder = { id: 'less', number: 'VO-02', description: 'Less wall', less: true, droppedId: 'a', droppedQuantity: 50 };
const chapterLess: VariationOrder = { id: 'chapter', number: 'VO-03', description: 'No concrete', less: true, droppedId: 'h1' };
const executionWith = (...orders: VariationOrder[]) =>
  setVariations(layContract({ terms: [{ id: 't1', number: 1, description: '', quantities: {} }] }, estimate(), 10800, false, '2026-10-01'), orders);
const scope = (...orders: VariationOrder[]) => ({ execution: executionWith(...orders), contract });

describe('what the lines say (issue #46)', () => {
  it('extra work adds the quantity, omitted work takes it off, at the price of the post', () => {
    const [extra, dropped] = orderLines(estimate(), scope(more, less));
    expect(extra).toMatchObject({ rowId: 'a', quantity: 50, unit: 'm²', price: 50, total: 2500, amount: expect.closeTo(3000), less: false, agreed: false });
    expect(dropped).toMatchObject({ rowId: 'a', quantity: -50, price: 50, total: -2500, amount: expect.closeTo(-3000), less: true });
  });

  it('a chapter that is dropped is an amount without a quantity', () => {
    expect(orderLines(estimate(), scope(chapterLess))[0]).toMatchObject({ rowId: 'h1', quantity: undefined, price: undefined, ofPost: false, total: -7000 });
  });

  it('an agreed price shows in the price per unit; work with rows of its own and bare amounts have no line', () => {
    const agreed = { ...more, approvedOn: '2026-10-05', amount: 2400 };
    expect(orderLines(estimate(), scope(agreed))[0]).toMatchObject({ total: 2000, price: 40, agreed: true });
    expect(orderLines(estimate(), scope({ id: 'x', number: 'VO-09', description: '', amount: 100 }, { id: 'y', number: 'VO-10', description: '', chapterId: 'h2' }))).toEqual([]);
  });

  it('a line comes after everything under its row, that of the post before that of its chapter', () => {
    const rows = estimate();
    const placed = (list: CostItem[], ...orders: VariationOrder[]) => [...placeOrderLines(list, orderLines(rows, scope(...orders)))].map(([id, lines]) => [id, lines.map(line => line.id)]);
    expect(placed(rows, more, chapterLess)).toEqual([['a', ['more']], ['b', ['chapter']]]);
    expect(placed(rows, chapterLess, { ...more, extraOf: 'b' })).toEqual([['b', ['more', 'chapter']]]);
    // Folded away: the line of the post goes with it, that of the chapter stays.
    expect(placed(rows.filter(row => row.parentId !== 'h1'), more, chapterLess)).toEqual([['h1', ['chapter']]]);
  });

  it('another quantity takes the amount along; more than there is to drop is refused', () => {
    const agreed = { ...less, approvedOn: '2026-10-05', amount: -3000, worth: 6000, droppedOf: 100 };
    expect(withLineQuantity(estimate(), scope(agreed), 'less', 20)![0]).toMatchObject({ droppedQuantity: 20, amount: -1200 });
    expect(withLineQuantity(estimate(), scope(less), 'less', 101)).toBeNull();
    expect(withLineQuantity(estimate(), scope(more), 'more', 500)![0]).toMatchObject({ extraQuantity: 500 });
  });
});

describe('the lines in the estimate (issue #46)', () => {
  let node: HTMLDivElement, root: Root;
  beforeAll(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
  const show = async (gridView: string, ...orders: VariationOrder[]) => {
    freshEstimate();
    useAppStore.setState({
      gridView, viewportHeight: 800, scrollTop: 0, showHoeveelheid: true, hiddenColumns: {}, isEditing: false, undoStack: [], redoStack: [],
      schedule: { ...store().schedule, branchesEnabled: false, currency: 'EUR', ...scope(...orders) }, items: estimate(),
    } as never);
    await act(async () => root.render(<CostGrid />));
  };
  const line = (id: string) => node.querySelector<HTMLElement>(`[data-order-line="${id}"]`)!;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('en');
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

  it.each(['st', 'wpcalc'])('stand under the post with their quantity and amount, in the view %s', async (view) => {
    await show(view, more, { ...less, approvedOn: '2026-10-05', amount: -3000, worth: 6000, droppedOf: 100 });
    const order = [...node.querySelectorAll('[data-grid-item-id], [data-order-line]')].map(row => row.getAttribute('data-grid-item-id') ?? row.getAttribute('data-order-line'));
    expect(order.slice(0, 5)).toEqual(['h1', 'a', 'more', 'less', 'b']);
    expect(line('more').textContent).toContain('not agreed yet');
    expect(line('more').querySelector('input')!.value).toBe('+50.00');
    expect(line('less').textContent).not.toContain('not agreed yet');
    expect(line('less').querySelector('input')!.value).toBe('-50.00');
    expect(line('less').textContent).toMatch(/2[.,]500/);
    // The post is not struck through, and keeps its quantity.
    expect(node.querySelector('.is-dropped')).toBeNull();
  });

  it('the room for the lines is counted, and no total of the estimate has them in it', async () => {
    await show('st');
    const height = () => parseFloat(node.querySelector<HTMLElement>('[role="grid"] > [role="presentation"]')!.style.height);
    const before = height();
    const total = estimateTotals(store().items).excl;
    await show('st', more, less);
    expect(height()).toBe(before + 48);
    expect(estimateTotals(store().items).excl).toBe(total);
  });

  it('a quantity typed on the line is stored on the order, in one step to undo', async () => {
    await show('st', less);
    const input = line('less').querySelector('input')!;
    await act(async () => input.focus());
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '30');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => input.blur());
    expect(storedExecution().variations![0].droppedQuantity).toBe(30);
    expect(line('less').querySelector('input')!.value).toBe('-30.00');
    await act(async () => store().undo());
    expect(storedExecution().variations![0].droppedQuantity).toBe(50);
  });

  it('extra work on a post is a line under it; in a chapter it is a post of its own at the end of it', async () => {
    await show('st');
    expect([extraPlace('a'), extraPlace('h1'), extraPlace('nothing')]).toEqual(['post', 'chapter', null]);
    let orderId: string | null = null;
    await act(async () => { orderId = moreOfPost('a'); });
    expect(line(orderId!).textContent).toContain('Post a');
    let postId = '';
    await act(async () => { postId = extraPostIn('h1'); });
    const rows = [...node.querySelectorAll('[data-grid-item-id]')].map(row => row.getAttribute('data-grid-item-id'));
    expect(rows).toEqual(['h1', 'a', 'b', postId, 'h2', 'c']);
    expect(storedExecution().variations![1]).toMatchObject({ chapterId: postId });
    // Not agreed yet: the contract sum does not move.
    expect(contractSummary(store().items, store().schedule)!.after).toBeCloseTo(10800);
    // A second one in the same chapter, and nothing left after undoing both.
    await act(async () => { extraPostIn('h1'); });
    expect(storedExecution().variations).toHaveLength(3);
    const back = () => { const items = store().undo(); if (items) store().setItems(items); };
    await act(async () => { back(); back(); });
    expect(store().items).toHaveLength(5);
    expect(storedExecution().variations).toHaveLength(1);
  });

  it('what a post was raised by goes to the line, and the post back to the contract, in one step', async () => {
    await show('st');
    await act(async () => store().updateItems([{ id: 'a', field: 'quantity', value: 130 }]));
    const steps = store().undoStack.length;
    await act(async () => { moreOfPost('a'); });
    expect(storedExecution().variations![0]).toMatchObject({ extraOf: 'a', extraQuantity: 30 });
    expect(store().items.find(item => item.id === 'a')!.quantity).toBe(100);
    expect(store().undoStack).toHaveLength(steps + 1);
  });

  it('no extra work in a chapter that is dropped; keys typed on a line do not reach the estimate', async () => {
    await show('st', chapterLess, more);
    expect([extraPlace('h1'), extraPlace('h2')]).toEqual([null, 'chapter']);
    const input = line('more').querySelector('input')!;
    const reached: string[] = [];
    const listen = (event: KeyboardEvent) => reached.push(event.key);
    document.body.addEventListener('keydown', listen);
    await act(async () => { for (const key of ['Delete', 'v', 's']) input.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true })); });
    document.body.removeEventListener('keydown', listen);
    expect(reached).toEqual(['s']);
    expect(store().items.find(item => item.id === 'a')!.quantity).toBe(100);
  });

  it('extra work with a post of its own says that it is not agreed yet', async () => {
    await show('st', { id: 'own', number: 'VO-05', description: 'Post c', chapterId: 'c' });
    expect(node.querySelector('[data-grid-item-id="c"]')!.textContent).toContain('not agreed yet');
    expect(node.querySelector('[data-grid-item-id="a"]')!.textContent).not.toContain('not agreed yet');
  });

  it('an order of its own keeps its price when it becomes a post in a chapter', async () => {
    const own: VariationOrder = { id: 'own', number: 'VO-05', description: 'Lintel', amount: 750 };
    await show('st', own);
    let postId = '';
    await act(async () => { postId = extraPostIn('h2', own); });
    expect(storedExecution().variations).toEqual([expect.objectContaining({ id: 'own', chapterId: postId, amount: 750, description: 'Lintel' })]);
    expect(store().items.find(item => item.id === postId)).toMatchObject({ parentId: 'h2', code: 'VO-05', description: 'Lintel' });
  });
});
