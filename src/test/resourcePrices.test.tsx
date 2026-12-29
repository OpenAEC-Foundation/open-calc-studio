// #292: change the price of a resource once for the whole estimate.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ResourcePriceDialog } from '@/components/library/ResourcePriceDialog';
import { changeLanguage } from '@/i18n/config';
import { makeCostItem } from '@/services/importers/core';
import { capturePriceOrigin, previewPriceUpdates } from '@/services/pricing/priceUpdates';
import { parseLibraryJson } from '@/services/pricing/libraryJson';
import { pricedResources } from '@/services/pricing/resourcePrices';
import { resourceTotals } from '@/services/report/costOverviews';
import { useAppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';
import { freshEstimate, modified, refused, run, store } from './commandsHelper';

const line = (id: string, fields: Partial<CostItem> = {}) => makeCostItem({
  id, rowType: 'regel', parentId: 'item', code: 'B1', description: 'Brick', unit: 'st', resourceType: 'materiaal', quantity: 1, normUnitPrice: 10, ...fields,
});
/** One chapter with one item with these lines, and no markups. */
function estimate(...lines: CostItem[]): void {
  freshEstimate();
  store().setItems([
    makeCostItem({ id: 'chapter', rowType: 'chapter', parentId: null, description: 'Walls' }),
    makeCostItem({ id: 'item', rowType: 'begrotingspost', parentId: 'chapter', description: 'Wall', quantity: 1 }),
    ...lines,
  ]);
}
const list = () => pricedResources(store().items, store().schedule);
const idOf = (rowId: string) => list().resources.find((resource) => resource.rowIds.includes(rowId))!.id;
const row = (id: string) => store().items.find((item) => item.id === id)!;
const prices = (...ids: string[]) => ids.map((id) => row(id).normUnitPrice);

describe('which lines are one resource', () => {
  it('needs the same kind, code, description, unit and price', () => {
    estimate(line('a', { quantity: 2 }), line('b', { quantity: 3 }), line('code', { code: 'B2' }), line('text', { description: 'Block' }),
      line('unit', { unit: 'm²' }), line('kind', { resourceType: 'materieel' }), line('price', { normUnitPrice: 11 }));
    const { resources } = list();
    expect(resources).toHaveLength(6);
    expect(resources.find(({ rowIds }) => rowIds.includes('a'))).toMatchObject({ rowIds: ['a', 'b'], quantity: 5, price: 10 });
    expect(new Set(resources.map(({ id }) => id)).size).toBe(6);
  });

  it('keeps prices apart that are the same in cents, while the overview adds them up', () => {
    estimate(line('a', { normUnitPrice: 0.012, quantity: 100 }), line('b', { normUnitPrice: 0.014, quantity: 100 }));
    expect(list().resources.map(({ price }) => price)).toEqual([0.012, 0.014]);
    expect(resourceTotals(store().items)).toMatchObject([{ price: 0.01, quantity: 200 }]);
  });

  it('keeps lines without a code and a description apart, and leaves empty lines out', () => {
    const bare = { code: '', description: '' };
    estimate(line('a', bare), line('b', bare), line('empty', { ...bare, normUnitPrice: null }));
    expect(list().resources.map(({ rowIds }) => rowIds)).toEqual([['a'], ['b']]);
  });

  it('counts a norm without a wage as usage, and takes lines without a price or quantity along', () => {
    estimate(line('a', { quantity: 10, normQuantity: 2 }), line('none', { normUnitPrice: null, quantity: null }));
    expect(list().resources).toMatchObject([{ price: null, quantity: 0, rowIds: ['none'] }, { price: 10, quantity: 20, rowIds: ['a'] }]);
  });

  it('puts the resources with the most lines first, then by code', () => {
    estimate(line('one', { code: 'A1' }), line('a', { code: 'C3' }), line('b', { code: 'C3' }), line('two', { code: 'B2' }));
    expect(list().resources.map(({ code }) => code)).toEqual(['C3', 'A1', 'B2']);
  });

  it('leaves out lines with only a wage and counts them, and percentages over the lines above', () => {
    estimate(line('a'), line('group', { tariefGroep: 'A', normQuantity: 1, normUnitPrice: null }), line('own', { labourRate: 50, normQuantity: 1, normUnitPrice: null }),
      line('stored', { normUnitPrice: null, laborPrice: 30 }), line('indirect', { percentageBase: 'running', normQuantity: 0.03 }));
    expect(list()).toMatchObject({ wageLines: 3, resources: [{ rowIds: ['a'] }] });
  });
});

describe('resourcePrice.* (#292)', () => {
  it('takes a material line in a rate group along, as an imported WP-Calc estimate has them, and leaves the wage', async () => {
    const group = { tariefGroep: 'A' as const };
    estimate(line('material', { ...group, normQuantity: 0, materialPrice: 10, laborPrice: 0, quantity: 4 }),
      line('withWage', { ...group, normQuantity: 0.5, quantity: 2 }), line('ownRate', { labourRate: 40, normQuantity: 0.5 }),
      line('wage', { ...group, normQuantity: 1, normUnitPrice: 0 }));
    store().updateTarieven({ A: 60, B: 43, C: 82 });
    expect(list()).toMatchObject({ wageLines: 1, resources: [{ price: 10, quantity: 7, rowIds: ['material', 'withWage', 'ownRate'] }] });
    // 4 × 10 + 2 × (10 + 30) + (10 + 20) + 60; then 12 instead of 10 on 7 pieces.
    expect(await run('resourcePrice.set', { changes: [{ id: idOf('material'), price: 12 }] }))
      .toEqual({ changed: 3, totalWithoutVat: { before: expect.closeTo(210, 8), after: expect.closeTo(224, 8) } });
    expect(['material', 'withWage', 'ownRate', 'wage'].map((id) => row(id).laborPrice)).toEqual([0, 30, 20, 60]);
    expect(row('wage').normUnitPrice).toBe(0);
  });

  it('lists the resources and changes one in one undo step', async () => {
    estimate(line('a', { quantity: 2 }), line('b', { quantity: 3 }), line('other', { normUnitPrice: 11 }));
    const listed = await run('resourcePrice.list', { search: 'brick b1' });
    expect(listed).toMatchObject({ total: 2, resources: [{ code: 'B1', resourceKind: 'material', unit: 'st', price: 10, quantity: 5, rowCount: 2 }, { price: 11, rowCount: 1 }] });
    expect(modified()).toBe(false);
    const steps = store().undoStack.length;
    expect(await run('resourcePrice.set', { changes: [{ id: listed.resources[0].id, price: 12.345 }] }))
      .toEqual({ changed: 2, totalWithoutVat: { before: 61, after: expect.closeTo(72.725, 8) } });
    expect(prices('a', 'b', 'other')).toEqual([12.345, 12.345, 11]);
    expect(store().undoStack).toHaveLength(steps + 1);
    expect(row('a').history?.slice(-1)[0]).toMatchObject({ field: 'normUnitPrice' });
    await run('edit.undo');
    expect(prices('a', 'b', 'other')).toEqual([10, 10, 11]);
  });

  it('changes several resources in one step, also into the price of another', async () => {
    estimate(line('a'), line('b', { normUnitPrice: 11 }));
    const steps = store().undoStack.length;
    await run('resourcePrice.set', { changes: [{ id: idOf('a'), price: 11 }, { id: idOf('b'), price: 20 }] });
    expect(prices('a', 'b')).toEqual([11, 20]);
    expect(store().undoStack).toHaveLength(steps + 1);
  });

  it('only changes rows that still have the old price', async () => {
    estimate(line('a'), line('b'));
    const id = idOf('a');
    store().updateItem('b', 'normUnitPrice', 13);
    expect(await run('resourcePrice.set', { changes: [{ id, price: 12, rowIds: ['a', 'b'] }] })).toMatchObject({ changed: 1, skippedRowIds: ['b'] });
    expect(prices('a', 'b')).toEqual([12, 13]);
    expect(await refused('resourcePrice.set', { changes: [{ id, price: 14 }] })).toContain('resourcePrice.list');
    const now = idOf('a');
    expect(await refused('resourcePrice.set', { changes: [{ id: now, price: 14 }, { id: now, price: 15 }] })).toContain('twice');
  });

  it('leaves no undo step when the price stays the same', async () => {
    estimate(line('a'));
    const steps = store().undoStack.length;
    expect(await run('resourcePrice.set', { changes: [{ id: idOf('a'), price: 10 }] })).toMatchObject({ changed: 0 });
    expect(store().undoStack).toHaveLength(steps);
  });

  it('changes only the chosen variant, with the lines it shares', async () => {
    estimate(line('shared'), line('one'), line('two'));
    store().toggleBranchesEnabled();
    const one = store().addBranch('One', 'main'), two = store().addBranch('Two', 'main');
    useAppStore.setState((state) => ({ items: state.items.map((item) => item.id === 'one' ? { ...item, branchId: one } : item.id === 'two' ? { ...item, branchId: two } : item) }));
    store().setSchedule({ activeBranchId: one });
    expect(list().resources).toMatchObject([{ rowIds: ['shared', 'one'], quantity: 2 }]);
    expect(await run('resourcePrice.set', { changes: [{ id: idOf('one'), price: 12 }] })).toMatchObject({ totalWithoutVat: { before: 20, after: 24 } });
    expect(prices('shared', 'one', 'two')).toEqual([12, 12, 10]);
  });

  it('makes a library price an own price, which the price updates leave alone', async () => {
    estimate(line('a'));
    store().setSchedule({ currency: 'EUR' });
    const library = (price: number) => parseLibraryJson({ id: 'own', version: '1', currency: 'EUR', resources: [{ id: 'brick', code: 'B1', description: 'Brick', unit: 'st', defaultUnitPrice: price }] });
    const [article] = library(10);
    useAppStore.setState((state) => ({ items: state.items.map((item) => item.id === 'a' ? { ...item, resourceLibraryId: article.id, priceOrigin: capturePriceOrigin(article, 'EUR') } : item) }));
    await run('resourcePrice.set', { changes: [{ id: idOf('a'), price: 12 }] });
    expect(row('a')).toMatchObject({ normUnitPrice: 12, resourceLibraryId: article.id, priceOrigin: { price: 10, locked: true } });
    expect(previewPriceUpdates(store().items, store().schedule, library(15)).rows).toMatchObject([{ status: 'override' }]);
  });
});

describe('a percentage over what is not in the list', () => {
  const mixed = () => {
    estimate(line('a', { quantity: 2 }), line('wage', { tariefGroep: 'A', normQuantity: 1, normUnitPrice: null }), line('own', { labourRate: 40, normQuantity: 0.5 }));
    store().updateTarieven({ A: 60, B: 43, C: 82 });
  };

  it('raises wages and leaves the prices of the list alone, in one undo step with the changes', async () => {
    mixed();
    const steps = store().undoStack.length;
    // 2 × 12 + 60 × 1.1 + (12 + 20 × 1.1)
    expect(await run('resourcePrice.set', { changes: [{ id: idOf('a'), price: 12 }], otherPricesFactor: 1.1 }))
      .toEqual({ changed: 2, totalWithoutVat: { before: expect.closeTo(110, 8), after: expect.closeTo(124, 8) } });
    expect(prices('a', 'own')).toEqual([12, 12]);
    expect(row('own').labourRate).toBe(44);
    expect(store().undoStack).toHaveLength(steps + 1);
    await run('edit.undo');
    expect(prices('a', 'own')).toEqual([10, 10]);
    expect(row('own').labourRate).toBe(40);
    expect((await run('project.summary')).labourRates.A).toBe(60);
  });

  it('works without changes to the list, and asks for one of the two', async () => {
    mixed();
    expect(await run('resourcePrice.set', { otherPricesFactor: 1.5 })).toMatchObject({ changed: 0, totalWithoutVat: { after: expect.closeTo(150, 8) } });
    expect(await refused('resourcePrice.set', {})).toContain('otherPricesFactor');
  });

  it('gives the same total as project.scalePrices when every price rises', async () => {
    mixed();
    await run('project.scalePrices', { factor: 1.1 });
    const whole = (await run('project.summary')).directCosts;
    await run('edit.undo');
    await run('resourcePrice.set', { changes: [{ id: idOf('a'), price: 11 }], otherPricesFactor: 1.1 });
    expect((await run('project.summary')).directCosts).toBeCloseTo(whole, 8);
  });
});

describe('the window', () => {
  let node: HTMLDivElement, root: Root;
  beforeAll(async () => { await changeLanguage('en'); });
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); store().closeDialog(); });
  const open = async () => { store().openDialog('resourcePrices'); await act(async () => root.render(<ResourcePriceDialog />)); };
  const apply = () => [...document.querySelectorAll('button')].find((button) => button.textContent === 'Apply')!;
  const type = async (text: string, index = 0) => act(async () => {
    const field = document.querySelectorAll<HTMLInputElement>('input.rp-new-price')[index];
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

  it('shows the new total before it changes anything, and closes after Apply', async () => {
    estimate(line('a', { quantity: 2 }), line('b', { quantity: 3 }), line('wage', { tariefGroep: 'A', normUnitPrice: null }));
    await open();
    expect(apply().disabled).toBe(true);
    await type('abc');
    expect(apply().disabled).toBe(true);
    await type('12');
    expect(document.querySelector('tfoot')!.textContent).toMatch(/50\.00.*60\.00/);
    expect(document.querySelector('[role=status]')!.textContent).toMatch(/\+.*10\.00.*Lines that change: 2/);
    expect(prices('a', 'b')).toEqual([10, 10]);
    await act(async () => apply().click());
    expect(prices('a', 'b')).toEqual([12, 12]);
    expect(store().activeDialog).toBeNull();
    expect(store().undoStack.slice(-1)[0].description).toBe('Resource prices');
  }, 30_000); // the first dialog of a file renders slowly under a full run

  const put = async (selector: string, text: string) => act(async () => {
    const field = document.querySelector<HTMLInputElement>(selector)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const newPrices = () => [...document.querySelectorAll<HTMLInputElement>('input.rp-new-price')].map(({ value }) => value);

  it('fills in a percentage, wages too, and a price can still be changed', async () => {
    estimate(line('a', { quantity: 2 }), line('b', { code: 'B2', normUnitPrice: 1200 }), line('wage', { tariefGroep: 'A', normQuantity: 1, normUnitPrice: null }));
    store().updateTarieven({ A: 60, B: 43, C: 82 });
    await open();
    await put('.rp-percent input', '-100');
    expect(apply().disabled).toBe(true);
    await put('.rp-percent input', '10');
    expect(newPrices()).toEqual(['11.00', '1320.00']);
    expect(document.querySelector('tfoot')!.textContent).toMatch(/1,280\.00.*1,408\.00/);
    expect(document.querySelector('[role=status]')!.textContent).toContain('Lines that change: 3');
    const change = () => [...document.querySelectorAll('tbody .rp-change')].map(({ textContent }) => textContent);
    const own = () => document.querySelectorAll('tbody input.rp-own').length;
    expect([change(), own()]).toEqual([['+10%', '+10%'], 0]);
    await type('10.55');
    expect([change(), own()]).toEqual([['+5.5%', '+10%'], 1]);
    // Emptied and left: it follows the percentage again.
    await type('');
    await act(async () => { document.querySelector('input.rp-new-price')!.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    expect([newPrices(), own()]).toEqual([['11.00', '1320.00'], 0]);
    await type('12');
    await act(async () => apply().click());
    expect(prices('a', 'b')).toEqual([12, 1320]);
    expect(row('wage').laborPrice).toBe(66);
  });

  it('goes to the price below with Enter, and stays in the last one', async () => {
    estimate(line('a'), line('b', { code: 'B2' }));
    await open();
    const fields = [...document.querySelectorAll<HTMLInputElement>('input.rp-new-price')];
    const enter = () => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
    fields[0].focus();
    await enter();
    expect(document.activeElement).toBe(fields[1]);
    await enter();
    expect(document.activeElement).toBe(fields[1]);
    expect(store().activeDialog).toBe('resourcePrices');
  });

  it('leaves the wages alone when the box is off', async () => {
    estimate(line('a'), line('wage', { tariefGroep: 'A', normQuantity: 1, normUnitPrice: null }));
    store().updateTarieven({ A: 60, B: 43, C: 82 });
    await open();
    await put('.rp-percent input', '-5');
    await act(async () => document.querySelector<HTMLInputElement>('.rp-tools input[type=checkbox]')!.click());
    await act(async () => apply().click());
    expect(prices('a')).toEqual([9.5]);
    expect(row('wage').laborPrice).toBe(60);
  });

  it('shows what follows the percentage outside the list, also when every price is typed', async () => {
    estimate(line('a'), line('wage', { tariefGroep: 'A', normQuantity: 1, normUnitPrice: null }));
    store().setItems([...store().items, makeCostItem({ id: 'fixed', rowType: 'begrotingspost', parentId: 'chapter', description: 'Fixed', quantity: 1, normUnitPrice: 100 })]);
    await open();
    const outside = () => [...document.querySelectorAll('tfoot .rp-outside')].map((tr) => tr.querySelector('.rp-change')!.textContent);
    expect(outside()).toEqual(['', '']);
    await type('12');
    await put('.rp-percent input', '10');
    expect(newPrices()).toEqual(['12']);
    expect(outside()).toEqual(['+10%', '+10%']);
    await act(async () => document.querySelector<HTMLInputElement>('.rp-tools input[type=checkbox]')!.click());
    expect(outside()).toEqual(['', '+10%']);
  });

  it('takes a price on an item along, also when the wages stay', async () => {
    estimate(line('a'));
    store().setItems([...store().items, makeCostItem({ id: 'fixed', rowType: 'begrotingspost', parentId: 'chapter', description: 'Fixed', quantity: 1, normUnitPrice: 100 })]);
    await open();
    await put('.rp-percent input', '10');
    await act(async () => apply().click());
    expect(prices('a')).toEqual([11]);
    expect(row('fixed').normUnitPrice).toBeCloseTo(110, 8);
  });

  it('only says so when the estimate has no resources', async () => {
    estimate();
    await open();
    const window = document.querySelector('.resource-price-dialog')!;
    expect(window.textContent).toContain('No resources found');
    expect(window.querySelectorAll('input, table')).toHaveLength(0);
    await act(async () => window.querySelector<HTMLButtonElement>('.modal-footer button')!.click());
    expect(store().activeDialog).toBeNull();
  });

  it('says which lines it left alone when the estimate changed meanwhile', async () => {
    estimate(line('a'), line('b'));
    await open();
    await type('12');
    await act(async () => store().updateItem('b', 'normUnitPrice', 13));
    await act(async () => apply().click());
    expect(prices('a', 'b')).toEqual([12, 13]);
    expect(document.querySelector('[role=alert]')!.textContent).toContain('Lines changed: 1.');
    expect(document.querySelector('[role=alert]')!.textContent).toContain('was open: 1.');
    expect(store().activeDialog).toBe('resourcePrices');
    expect(document.querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it('closes when another estimate comes to the front', async () => {
    estimate(line('a'));
    await open();
    await act(async () => { store().addDocument(); });
    expect(store().activeDialog).toBeNull();
  });
});
