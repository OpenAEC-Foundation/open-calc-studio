// #383: an estimate with only own markups gets a cost price, without a change in its total.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UrenStaartView } from '@/components/grid/WpCalcBottomPanel';
import { changeLanguage } from '@/i18n/config';
import { markupBlocks } from '@/services/calculation/markupBlocks';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { useAppStore } from '@/state/appStore';
import type { CostItem, RowType } from '@/types/costModel';

const initial = useAppStore.getState();
const store = () => useAppStore.getState();
const post = { ...makeStaartItem('begrotingspost', 'Concrete', null, 0), unit: 'st', quantity: 1, materialPrice: 1000, unitPrice: 1000, total: 1000 } as CostItem;
const markup = (rowType: RowType, name: string, pct: number | null, n: number) => makeStaartItem(rowType, name, pct, 9000 + n);
let node: HTMLDivElement, root: Root;

async function show(items: CostItem[], country?: string) {
  store().addDocument({ id: 'cost-price-383', items });
  store().setSchedule({ country });
  store().setItems(store().items);
  await act(async () => root.render(<UrenStaartView />));
}
const button = () => node.querySelector<HTMLButtonElement>('[data-add-cost-price]');
const excl = () => estimateTotals(store().items).excl;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useAppStore.setState(initial, true);
  await changeLanguage('en');
  node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

const own = () => [post, markup('staart_wr', 'My overheads:', 6, 0), markup('staart_wr', 'Guarantee:', 2, 1), markup('staart_btw', 'VAT:', 21, 2), markup('staart_afronding', 'Rounding', null, 3)];

describe('a cost price for an estimate without one (#383)', () => {
  it('adds the standard overheads at 0 % above the own markups', async () => {
    await show(own(), 'NL');
    const before = excl();
    expect(before).toBeCloseTo(1081.2);
    await act(async () => button()!.click());

    const blocks = markupBlocks(store().items);
    expect(blocks.costPriceRows).toBe(4);
    expect(blocks.mixed).toBe(false);
    expect(blocks.markups.slice(0, 4).every(i => i.staartPercentage === 0)).toBe(true);
    expect(blocks.markups.slice(4).map(i => i.description)).toEqual(['My overheads:', 'Guarantee:']);
    expect(excl()).toBe(before);
    expect(button()).toBeNull();
    expect((document.activeElement as HTMLInputElement).dataset.markup).toBe('staart_ak_oa');
    const add = [...node.querySelectorAll('.hm-add-button')].map(b => b.textContent);
    expect(add).toEqual(['+ Markup on direct costs', '+ Markup on cost price']);

    // One undo step takes them out again.
    await act(async () => store().setItems(store().undo()!));
    expect(markupBlocks(store().items).markups).toHaveLength(2);
    expect(button()).not.toBeNull();
  });

  it('a markup on the cost price then counts the overheads', async () => {
    await show([post, markup('staart_wr', 'Profit:', 10, 0)], 'NL');
    await act(async () => button()!.click());
    const overhead = store().items.find(i => i.rowType === 'staart_abk')!;
    await act(async () => store().updateItem(overhead.id, 'staartPercentage', 5));
    // 1000 + 5 % = 1050, + 10 % = 1155.
    expect(excl()).toBeCloseTo(1155);
  });

  it('can come back when all its overheads were removed and an own markup stayed', async () => {
    await show(own(), 'NL');
    await act(async () => button()!.click());
    await act(async () => { store().addMarkup('Site costs:', true); });
    for (const row of markupBlocks(store().items).markups.slice(0, 4)) await act(async () => store().deleteItem(row.id));
    const before = excl();
    await act(async () => button()!.click());
    expect(markupBlocks(store().items).costPriceRows).toBe(5);
    expect(excl()).toBe(before);
  });

  it('is not offered when there is a cost price, no markup, or in Spain', async () => {
    await show([post, markup('staart_abk', 'General overheads:', 6, 0), markup('staart_winst', 'Profit:', 5, 1)], 'NL');
    expect(button()).toBeNull();
    await act(async () => store().setItems([post]));
    expect(button()).toBeNull();
    const before = store().items;
    store().addCostPrice();
    expect(store().items).toBe(before);
    // A classic tail has its own overheads.
    await act(async () => store().setItems([post, markup('staart_ak', 'Overheads:', 10, 0), markup('staart_wr', 'Profit:', 5, 1)]));
    expect(button()).toBeNull();
    await act(async () => { store().setSchedule({ country: 'ES' }); store().setItems(own()); });
    expect(button()).toBeNull();
  });
});
