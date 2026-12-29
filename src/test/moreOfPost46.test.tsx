// Issue #46: extra work that is more of a post of the contract. The order names the post and how much more, the estimate stays as it is.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ExecutionView } from '@/components/execution/ExecutionView';
import i18next from '@/i18n/config';
import { contractDocument } from '@/services/execution/contractChanges';
import { buildExecutionStatement, layContract, readExecution } from '@/services/execution/executionStatement';
import { contractDeviations, contractLevel, setVariations } from '@/services/execution/variations';
import { makeCostItem } from '@/services/importers/core';
import { useAppStore } from '@/state/appStore';
import { recalculateItems } from '@/services/calculation/calculator';
import type { CostItem, ExecutionData, VariationOrder } from '@/types/costModel';

const store = () => useAppStore.getState();
const items = (wall = 100): CostItem[] => recalculateItems([
  makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
  makeCostItem({ id: 'a', code: '21.10', description: 'Wand', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: wall, materialPrice: 50 }),
  makeCostItem({ id: 'b', code: '21.20', description: 'Vloer', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10, materialPrice: 200 }),
]);
/** 7000 direct for 8400 agreed: the factor is 1.2. */
const SUM = 8400;
const laid = (quantities: Record<string, number> = {}, variations: VariationOrder[] = []): ExecutionData =>
  setVariations(layContract({ terms: [{ id: 't1', number: 1, description: '', quantities }] }, items(), SUM, false, '2026-10-01'), variations);
const order = (patch: Partial<VariationOrder> = {}): VariationOrder => ({ id: 'v1', number: 'MW-01', description: 'Wand', extraOf: 'a', extraQuantity: 10, ...patch });
const levelOf = (data: ExecutionData, rows = items()) => contractLevel(data, 't1', buildExecutionStatement(rows, data, 't1'), SUM);

describe('more of a post of the contract (issue #46)', () => {
  it('counts for the quantity at the price of the contract, once agreed, and leaves the contract alone', () => {
    expect(levelOf(laid({}, [order()])).sumAfter).toBeCloseTo(8400);
    const level = levelOf(laid({}, [order({ approvedOn: '2026-10-05' })]));
    expect([level.contractSum, level.sumAfter]).toEqual([expect.closeTo(8400), expect.closeTo(9000)]);
  });

  it('what is done past the quantity agreed is its progress, up to the quantity; a share filled in on the order goes first', () => {
    const agreed = order({ approvedOn: '2026-10-05', amount: 600 });
    const done = (quantity: number, data = laid({ a: quantity }, [agreed])) => levelOf(data).orderValues[0].toDate;
    expect([done(80), done(100), done(105), done(130)]).toEqual([0, 0, expect.closeTo(300), expect.closeTo(600)]);
    const shared = laid({ a: 105 }, [agreed]);
    shared.terms[0].orderShares = { v1: 0.2 };
    expect(done(105, shared)).toBeCloseTo(120);
    // Two orders on one post: the first is filled first.
    const two = levelOf(laid({ a: 115 }, [agreed, order({ id: 'v2', approvedOn: '2026-10-05', amount: 600 })]));
    expect(two.orderValues.map(value => Math.round(value.toDate))).toEqual([600, 300]);
  });

  it('is never less work, and never next to work of its own', () => {
    const [less, own] = setVariations({ terms: [] }, [order({ less: true }), order({ id: 'v2', chapterId: 'h1' })]).variations!;
    expect(less.extraOf).toBeUndefined();
    expect(own.extraOf).toBeUndefined();
  });

  it('an estimate that holds the extra quantity too is no change without an order; more than that is', () => {
    const data = laid({}, [order()]);
    const found = (wall: number) => contractDeviations(data, buildExecutionStatement(items(wall), data, null)).map(row => row.id);
    expect([found(100), found(110), found(120)]).toEqual([[], [], ['a']]);
  });

  it('a report shows it by name after the contract sum once agreed, and not at all before', () => {
    const schedule = { contract: { contractor: '', contractNumber: '', contractSum: SUM, retentionPercent: 0, advancePayment: 0 } as never };
    const shown = (patch: Partial<VariationOrder>) => contractDocument('begroting', items(), { ...schedule, execution: laid({}, [order(patch)]) }).changes;
    expect(shown({})).toBeNull();
    expect(shown({ approvedOn: '2026-10-05', amount: 600 })).toMatchObject({ orders: [{ label: 'MW-01 Wand', amount: 600 }], after: 9000 });
  });
});

describe('choosing the post on the row of the extra work (issue #46)', () => {
  let host: HTMLDivElement, root: Root;
  const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent === text)!;
  const orders = () => readExecution(store().schedule.execution).variations ?? [];
  const select = () => host.querySelector<HTMLSelectElement>('.exec-variation-work')!;
  const choose = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select(), value);
    select().dispatchEvent(new Event('change', { bubbles: true }));
  });
  const type = async (selector: string, value: string) => {
    const input = host.querySelector<HTMLInputElement>(selector)!;
    await act(async () => input.focus());
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => input.blur());
  };

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    store().addDocument({ id: `doc-more-${Math.random()}`, items: items() });
    store().setSchedule({ execution: laid(), contract: { contractor: '', contractNumber: '', contractSum: SUM, retentionPercent: 0, advancePayment: 0 } as never });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<ExecutionView />));
    await act(async () => button('Meerwerk').click());
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); localStorage.clear(); });

  it('the post gives the name, the quantity the amount; the estimate does not change', async () => {
    const before = JSON.stringify(store().items);
    expect([...select().options].map(option => [option.text.trim(), option.disabled])).toEqual([
      ['eigen bedrag, geen post', false], ['21 BETONWERK', false], ['21.10 Wand', false], ['21.20 Vloer', false],
    ]);
    await choose('a');
    await type('.exec-order-quantity', '10');
    expect(orders()[0]).toMatchObject({ description: 'Wand', extraOf: 'a', extraQuantity: 10 });
    expect(host.querySelector<HTMLInputElement>('.exec-order-amount input')!.value).toContain('600');
    expect(JSON.stringify(store().items)).toBe(before);
    // Agreed: the amount is fixed, and another quantity is another amount.
    await act(async () => host.querySelector<HTMLInputElement>('tbody.exec-order input[type="checkbox"]')!.click());
    expect(orders()[0].amount).toBe(600);
    await type('.exec-order-quantity', '20');
    expect(orders()[0]).toMatchObject({ amount: 1200, extraQuantity: 20 });
  });

  it('a typed price stays, and without a post the amount it came to stays', async () => {
    await choose('b');
    await type('.exec-order-quantity', '2');
    await choose('');
    expect(orders()[0]).toMatchObject({ amount: 480 });
    expect(orders()[0].extraOf).toBeUndefined();
    await choose('a');
    await type('.exec-order-quantity', '3');
    expect(orders()[0]).toMatchObject({ amount: 480, extraQuantity: 3 });
  });
});
