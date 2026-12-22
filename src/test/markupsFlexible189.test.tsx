// #189: markups get their own name, their own place in the order and their
// own base (on the direct costs or on the amount above them).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAppStore } from '@/state/appStore';
import { changeLanguage } from '@/i18n/config';
import { UrenStaartView } from '@/components/grid/WpCalcBottomPanel';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { markupBlocks } from '@/services/calculation/markupBlocks';
import { bc3MarkupsLeftOut } from '@/services/export/bc3Exporter';
import type { CostItem, RowType } from '@/types/costModel';

const initial = useAppStore.getState();
const store = () => useAppStore.getState();

function line(total: number): CostItem {
  return {
    // A post without lines, priced on its own: the direct costs.
    ...makeStaartItem('begrotingspost', 'Concrete', null, 0),
    unit: 'st', quantity: 1, materialPrice: total, unitPrice: total, total,
  };
}

const markup = (rowType: RowType, name: string, pct: number | null, n: number) => makeStaartItem(rowType, name, pct, 9000 + n);
const byName = (name: string) => store().items.find(i => i.description === name)!;
const amountOf = (name: string) => byName(name).staartItemBreakdown?.subtotaal ?? NaN;
const markupNames = () => store().items.filter(i => i.rowType.startsWith('staart_')).map(i => i.description);

function load(items: CostItem[]) {
  useAppStore.setState(initial, true);
  store().addDocument({ id: 'markups-189', items });
  store().setItems(store().items);
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
});

describe('moveMarkup (#189)', () => {
  beforeEach(() => load([
    line(1000),
    markup('staart_ak', 'Overheads:', 10, 0),
    markup('staart_winst', 'Profit:', 5, 1),
    markup('staart_afronding', 'Rounding', null, 2),
  ]));

  it('changes the order the markups are calculated in', () => {
    expect(amountOf('Overheads:')).toBeCloseTo(100);
    expect(amountOf('Profit:')).toBeCloseTo(55);

    store().moveMarkup(byName('Profit:').id, byName('Overheads:').id, 'before');

    expect(markupNames()).toEqual(['Profit:', 'Overheads:', 'Rounding']);
    expect(amountOf('Profit:')).toBeCloseTo(50);
    expect(amountOf('Overheads:')).toBeCloseTo(105);
    // Markup rows stay after the estimate itself, numbered in their new order.
    expect(store().items[0].description).toBe('Concrete');
    const order = store().items.filter(i => i.rowType.startsWith('staart_')).map(i => i.sortOrder);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('ignores a move onto itself or onto a row that is not a markup', () => {
    const before = store().items;
    store().moveMarkup(byName('Profit:').id, byName('Profit:').id, 'before');
    store().moveMarkup(byName('Profit:').id, byName('Concrete').id, 'before');
    expect(store().items).toBe(before);
  });

  it('does not move rounding or tax', () => {
    const before = store().items;
    store().moveMarkup(byName('Rounding').id, byName('Overheads:').id, 'before');
    store().moveMarkup(byName('Profit:').id, byName('Rounding').id, 'after');
    expect(store().items).toBe(before);
  });
});

describe('moveMarkup keeps a markup in its block (#189)', () => {
  beforeEach(() => load([
    line(1000),
    markup('staart_abk', 'General overheads:', 6, 0),
    markup('staart_winst', 'Profit:', 5, 1),
  ]));

  it('does not move a markup across the cost price', () => {
    const before = store().items;
    store().moveMarkup(byName('Profit:').id, byName('General overheads:').id, 'before');
    store().moveMarkup(byName('General overheads:').id, byName('Profit:').id, 'after');
    expect(store().items).toBe(before);
  });
});

describe('markupBlocks (#189)', () => {
  const m = (rowType: RowType, n: number) => markup(rowType, rowType, 5, n);

  it('puts the overheads and own markups right below them in the cost price', () => {
    const b = markupBlocks([m('staart_abk', 0), m('staart_ukk', 1), m('staart_ak', 2), m('staart_ukk', 3), m('staart_btw', 4)]);
    expect(b.costPriceRows).toBe(2);
    expect(b.mixed).toBe(false);
    expect(b.markups.map(i => b.inCostPrice(i))).toEqual([true, true, false, false]);
  });

  it('has no cost price block without overheads', () => {
    const b = markupBlocks([m('staart_ukk', 0), m('staart_ak', 1), m('staart_wr', 2)]);
    expect(b.costPriceRows).toBe(0);
    expect(b.markups.some(i => b.inCostPrice(i))).toBe(false);
  });

  it('marks an overhead below another markup as mixed, without a cost price line', () => {
    const b = markupBlocks([m('staart_ak', 0), m('staart_abk', 1), m('staart_wr', 2)]);
    expect(b.mixed).toBe(true);
    expect(b.costPriceRows).toBe(0);
    expect(b.markups.map(i => b.inCostPrice(i))).toEqual([false, true, false]);
  });
});

describe('BC3 export warning (#189)', () => {
  const flat = (rowType: RowType, pct: number, n: number) => ({ ...markup(rowType, rowType, pct, n), staartBasis: 'kostprijs' as const });

  it('warns only when a Spanish-style markup cannot be written as one coefficient', () => {
    expect(bc3MarkupsLeftOut([line(1000), flat('staart_ak', 13, 0), flat('staart_wr', 6, 1)])).toBe(false);
    expect(bc3MarkupsLeftOut([line(1000), flat('staart_ak', 13, 0), flat('staart_ak', 2, 1), flat('staart_wr', 6, 2)])).toBe(true);
    expect(bc3MarkupsLeftOut([line(1000), markup('staart_ak', 'AK', 10, 0), markup('staart_ak', 'AK2', 2, 1)])).toBe(false);
  });
});

describe('addMarkup (#189)', () => {
  beforeEach(() => load([
    line(1000),
    markup('staart_ak', 'Overheads:', 10, 0),
    markup('staart_btw', 'VAT:', 21, 1),
    markup('staart_afronding', 'Rounding', null, 2),
  ]));

  it('adds a markup of 0 % below the markups, above tax and rounding', () => {
    const id = store().addMarkup('New markup');
    expect(markupNames()).toEqual(['Overheads:', 'New markup', 'VAT:', 'Rounding']);
    const added = store().items.find(i => i.id === id)!;
    expect(added.staartPercentage).toBe(0);
    expect(added.total).toBe(0);
  });

  it('counts two own markups both in the total', () => {
    const a = store().addMarkup('Site costs');
    const b = store().addMarkup('Sawing loss');
    store().updateItem(a, 'staartPercentage', 10);
    store().updateItem(b, 'staartPercentage', 10);
    // 1000 + 10 % = 1100, + 10 % = 1210, + 10 % = 1331.
    expect(amountOf('Site costs')).toBeCloseTo(110);
    expect(amountOf('Sawing loss')).toBeCloseTo(121);
    expect(estimateTotals(store().items).excl).toBeCloseTo(1331);
  });

  it('adds a markup inside the cost price: below the overheads, on the direct costs', () => {
    load([
      line(1000),
      markup('staart_abk', 'General overheads:', 6, 0),
      markup('staart_winst', 'Profit:', 5, 1),
      markup('staart_afronding', 'Rounding', null, 2),
    ]);
    const id = store().addMarkup('Site costs', true);
    expect(markupNames()).toEqual(['General overheads:', 'Site costs', 'Profit:', 'Rounding']);
    expect(store().items.find(i => i.id === id)!.staartBasis).toBe('kostprijs');
    store().updateItem(id, 'staartPercentage', 10);
    // 10 % of the direct costs, and profit is calculated on the cost price that includes it.
    expect(amountOf('Site costs')).toBeCloseTo(100);
    const blocks = markupBlocks(store().items);
    expect(blocks.costPriceRows).toBe(2);
    expect(amountOf('Profit:')).toBeCloseTo((1000 + 60 + 100) * 0.05);
  });

  it('a removed markup no longer counts', () => {
    store().deleteItem(byName('Overheads:').id);
    expect(markupNames()).toEqual(['VAT:', 'Rounding']);
    expect(estimateTotals(store().items).excl).toBeCloseTo(1000);
  });
});

describe('markups panel (#189)', () => {
  let root: Root | undefined;
  let node: HTMLDivElement;

  async function render(items: CostItem[]) {
    load(items);
    node = document.createElement('div');
    document.body.appendChild(node);
    root = createRoot(node);
    await act(async () => root!.render(<UrenStaartView />));
  }

  afterEach(async () => {
    if (root) await act(async () => root!.unmount());
    root = undefined;
    node.remove();
  });

  const names = () => [...node.querySelectorAll<HTMLInputElement>('.hm-input-name')].map(i => i.value);
  const rowOf = (name: string) => [...node.querySelectorAll('tr.hm-markup')]
    .find(tr => tr.querySelector<HTMLInputElement>('.hm-input-name')?.value === name)!;
  const rowLabels = () => [...node.querySelectorAll('tr')].map(tr =>
    tr.querySelector<HTMLInputElement>('.hm-input-name')?.value ?? tr.querySelector('td')?.textContent ?? '');

  it('lists the markups in the order they are calculated in', async () => {
    // Mexico: office overheads (staart_ak) come first and are calculated first.
    await render([
      line(1000),
      markup('staart_ak', 'Indirectos de oficina central:', 6, 0),
      markup('staart_risico', 'Financiamiento:', 1, 1),
      markup('staart_winst', 'Utilidad:', 10, 2),
    ]);
    expect(names()).toEqual(['Indirectos de oficina central', 'Financiamiento', 'Utilidad']);
  });

  it('renames a markup and keeps the trailing colon the reports print', async () => {
    await render([line(1000), markup('staart_winst', 'Profit:', 5, 0)]);
    const input = rowOf('Profit').querySelector<HTMLInputElement>('.hm-input-name')!;
    await act(async () => { input.focus(); input.value = 'Beneficio industrial'; input.blur(); });
    expect(markupNames()).toEqual(['Beneficio industrial:']);

    // An empty name does not stick.
    const again = rowOf('Beneficio industrial').querySelector<HTMLInputElement>('.hm-input-name')!;
    await act(async () => { again.focus(); again.value = '  '; again.blur(); });
    expect(markupNames()).toEqual(['Beneficio industrial:']);
    expect(again.value).toBe('Beneficio industrial');

    // One undo step brings the old name back.
    await act(async () => store().setItems(store().undo()!));
    expect(markupNames()).toEqual(['Profit:']);
  });

  it('chooses the base per markup', async () => {
    await render([
      line(1000),
      markup('staart_ak', 'Overheads:', 10, 1),
      markup('staart_winst', 'Profit:', 5, 2),
    ]);
    const select = rowOf('Profit').querySelector<HTMLSelectElement>('select')!;
    expect(select.value).toBe('cumulatief');
    expect(amountOf('Profit:')).toBeCloseTo(55);
    // The list names each base with the amount that goes with it.
    expect([...select.options].map(o => o.textContent)).toEqual([
      'Without markups above — 1,000.00',
      'With markups above — 1,100.00',
    ]);

    await act(async () => {
      select.value = 'kostprijs';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(byName('Profit:').staartBasis).toBe('kostprijs');
    expect(amountOf('Profit:')).toBeCloseTo(50);
    expect(rowOf('Profit').querySelector<HTMLSelectElement>('select')!.value).toBe('kostprijs');
  });

  it('counts the markups above in the overhead on subcontracting only when chosen', async () => {
    await render([
      line(1000),
      { ...line(500), id: 'sub', description: 'Painter', resourceType: 'onderaannemer' },
      markup('staart_abk', 'General overheads:', 6, 0),
      markup('staart_ak_oa', 'Subcontracting overhead:', 10, 1),
      markup('staart_risico', 'Risk:', 10, 2),
    ]);
    const select = () => rowOf('Subcontracting overhead').querySelector<HTMLSelectElement>('select')!;
    expect(select().value).toBe('kostprijs');
    expect(amountOf('Subcontracting overhead:')).toBeCloseTo(50);
    expect([...select().options].map(o => o.textContent)).toEqual([
      'Without markups above — 500.00',
      'With markups above — 560.00',
    ]);

    const choose = (value: string) => act(async () => {
      select().value = value;
      select().dispatchEvent(new Event('change', { bubbles: true }));
    });
    await choose('cumulatief');
    expect(byName('Subcontracting overhead:').staartBasis).toBe('cumulatief');
    expect(amountOf('Subcontracting overhead:')).toBeCloseTo(56);
    expect(amountOf('Risk:')).toBeCloseTo(161.6); // over 1500 + 60 + 56
    await choose('kostprijs');
    expect(byName('Subcontracting overhead:').staartBasis).toBeNull();
    expect(amountOf('Subcontracting overhead:')).toBeCloseTo(50);
  });

  it('keeps the list short and says on hover which costs an overhead takes', async () => {
    await render([line(1000), markup('staart_abk', 'General overheads:', 6, 0)]);
    const select = rowOf('General overheads').querySelector<HTMLSelectElement>('select')!;
    expect(select.options[0].textContent).toMatch(/^Without markups above/);
    expect(select.title).toContain('Direct costs without subcontracting and provisional sums');
  });

  it('adds a markup with the cursor in its name, and removes one', async () => {
    await render([line(1000), markup('staart_winst', 'Profit:', 5, 0)]);
    await act(async () => node.querySelector<HTMLButtonElement>('.hm-add-button')!.click());
    expect(names()).toEqual(['Profit', 'New markup']);
    expect((document.activeElement as HTMLInputElement).value).toBe('New markup');

    await act(async () => rowOf('Profit').querySelector<HTMLButtonElement>('.hm-remove')!.click());
    expect(names()).toEqual(['New markup']);
    // Undo brings it back.
    await act(async () => store().setItems(store().undo()!));
    expect(names()).toEqual(['Profit', 'New markup']);
  });

  const press = async (name: string, key: string) => {
    const grip = rowOf(name).querySelector<HTMLButtonElement>('.hm-grip')!;
    await act(async () => { grip.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); });
  };

  it('moves a markup with the arrow keys on its handle, within its own block', async () => {
    await render([
      line(1000),
      markup('staart_abk', 'General overheads:', 6, 0),
      markup('staart_risico', 'Risk:', 3, 1),
      markup('staart_winst', 'Profit:', 5, 2),
    ]);
    expect(rowLabels()).toContain('Cost price');

    await press('Risk', 'ArrowDown');
    expect(names()).toEqual(['General overheads', 'Profit', 'Risk']);

    // Not above "Cost price", and an overhead not below it.
    await press('Profit', 'ArrowUp');
    await press('General overheads', 'ArrowDown');
    expect(names()).toEqual(['General overheads', 'Profit', 'Risk']);
    expect(rowLabels()).toContain('Cost price');

    // At the bottom already: nothing moves.
    await press('Risk', 'ArrowDown');
    expect(names()).toEqual(['General overheads', 'Profit', 'Risk']);
  });

  it('offers a line to add a markup in each block', async () => {
    await render([
      line(1000),
      markup('staart_abk', 'General overheads:', 6, 0),
      markup('staart_winst', 'Profit:', 5, 1),
    ]);
    const buttons = [...node.querySelectorAll<HTMLButtonElement>('.hm-add-button')];
    expect(buttons.map(b => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['+ Markup on direct costs', '+ Markup on cost price']);
    await act(async () => buttons[0].click());
    expect(names()).toEqual(['General overheads', 'New markup', 'Profit']);
  });

  it('has one line to add a markup when the estimate has no cost price block', async () => {
    await render([line(1000), markup('staart_ak', 'Gastos generales:', 13, 0)]);
    expect([...node.querySelectorAll('.hm-add-button')].map(b => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['+ Add markup']);
  });
});
