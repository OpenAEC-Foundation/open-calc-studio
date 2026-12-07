import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CostGrid } from '@/components/grid/CostGrid';
import { SplitGridPane } from '@/components/grid/SplitGridPane';
import { useAppStore } from '@/state/appStore';
import { makeCostItem } from '@/services/importers/core';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { getGrandTotal, getStaartBreakdown, recalculateItems } from '@/services/calculation/calculator';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { changeLanguage } from '@/i18n/config';
import { formatMoneyKeepZero } from '@/utils/formatting';
import { loadSettings, saveSettings } from '@/utils/settings';

const initial = useAppStore.getState();
const state = () => useAppStore.getState();
let node: HTMLDivElement, root: Root;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  useAppStore.setState(initial, true); await changeLanguage('en');
  state().setSchedule({ currency: 'EUR', branchesEnabled: false });
  state().setItems([
    makeCostItem({ id: 'p', rowType: 'begrotingspost', quantity: 1, normUnitPrice: 10 }),
    makeStaartItem('staart_ukk', 'Legacy markup', 10, 1),
    makeStaartItem('staart_winst', 'Profit', 5, 2),
    makeStaartItem('staart_afronding', 'Rounding', null, 3),
    makeStaartItem('staart_btw', 'VAT', 21, 4),
  ]);
  useAppStore.setState({ settings: { ...initial.settings, gridTotalsExpanded: false }, viewportHeight: 600, scrollTop: 0, hiddenColumns: {}, isEditing: false });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.unstubAllGlobals(); });
const renderGrid = async () => { await act(async () => root.render(<CostGrid />)); };
const textAmount = (key: string) => node.querySelector(`[data-total="${key}"]`)?.lastElementChild?.textContent;
const money = (amount: number) => formatMoneyKeepZero(amount, state().schedule.currency);

describe('expandable closing calculation (#151)', () => {
  it.each(['st', 'wpcalc', 'simple', 'inschrijfstaat'] as const)('shows existing calculator results and opens markups in %s', async gridView => {
    useAppStore.setState({ gridView }); await renderGrid();
    const toggle = node.querySelector<HTMLButtonElement>('.grid-total-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(node.querySelector('.grid-total-details')).toBeNull();
    await act(async () => toggle.click());
    const breakdown = getStaartBreakdown(state().items);
    expect(textAmount('direct')).toBe(money(breakdown.kostprijs));
    expect(textAmount('markups')).toBe(money(breakdown.aanneemsom - breakdown.kostprijs));
    expect(textAmount('rounding')).toBe(money(breakdown.afronding));
    expect(textAmount('excl')).toBe(money(breakdown.aanneemsom + breakdown.afronding));
    expect(textAmount('vat')).toBe(money(breakdown.btwAmount + breakdown.btwLaagAmount));
    expect(textAmount('incl')).toBe(money(getGrandTotal(state().items)));
    expect(state().settings.gridTotalsExpanded).toBe(true);
    const markupButton = node.querySelector<HTMLButtonElement>('[data-total="markups"] button')!;
    await act(async () => markupButton.click());
    expect(state().activeContentTab).toBe('urenstaart');
  });
  it('ends at the excluding-VAT total when there is no VAT', async () => {
    state().setItems(state().items.filter(i => !['staart_btw', 'staart_btw_laag'].includes(i.rowType)));
    useAppStore.setState({ settings: { ...state().settings, gridTotalsExpanded: true } });
    await renderGrid();
    expect(textAmount('vat')).toBeUndefined(); expect(textAmount('incl')).toBeUndefined();
    expect(node.querySelector('.grid-total-detail:last-child')?.getAttribute('data-total')).toBe('excl');
    expect(node.querySelector('.grid-total-toggle')?.textContent).toBe('Total excl. VAT');
  });
  it('follows the active variant, even with collapsed parent rows', async () => {
    state().setSchedule({ branchesEnabled: true, activeBranchId: 'a', branches: [
      { id: 'main', name: 'Main', parentId: null }, { id: 'a', name: 'A', parentId: 'main' }, { id: 'b', name: 'B', parentId: 'main' },
    ] });
    state().setItems([
      makeCostItem({ id: 'h', rowType: 'chapter', isCollapsed: true }),
      makeCostItem({ id: 'a', parentId: 'h', rowType: 'begrotingspost', branchId: 'a', quantity: 1, normUnitPrice: 20 }),
      makeCostItem({ id: 'b', parentId: 'h', rowType: 'begrotingspost', branchId: 'b', quantity: 1, normUnitPrice: 30 }),
    ]);
    useAppStore.setState({ settings: { ...state().settings, gridTotalsExpanded: true } });
    await renderGrid(); expect(textAmount('direct')).toBe(money(20));
    await act(async () => state().setActiveBranch('b'));
    expect(textAmount('direct')).toBe(money(30));
  });
  it('preserves actual VAT and explicit rounding instead of changing prices for display', () => {
    state().updateItem(state().items.find(i => i.rowType === 'staart_afronding')!.id, 'staartVastBedrag', 0.44);
    const totals = estimateTotals(state().items), before = JSON.stringify(state().items);
    expect(totals.rounding).toBe(0.44);
    expect(totals.incl).toBeCloseTo(totals.excl + totals.vat, 10);
    expect(totals.markups).toBeGreaterThan(1); // legacy UKK and Bouw 1 profit both count
    expect(JSON.stringify(state().items)).toBe(before);
  });
  it('restores the expanded preference through the normal settings store', async () => {
    await saveSettings({ ...state().settings, gridTotalsExpanded: true });
    expect((await loadSettings()).gridTotalsExpanded).toBe(true);
  });
  it('uses the document variant and a real excluding-VAT amount in the split pane', async () => {
    const schedule = { ...state().schedule, branchesEnabled: true, activeBranchId: 'a', branches: [
      { id: 'main', name: 'Main', parentId: null }, { id: 'a', name: 'A', parentId: 'main' }, { id: 'b', name: 'B', parentId: 'main' },
    ] };
    const items = recalculateItems([
      makeCostItem({ id: 'a', rowType: 'begrotingspost', branchId: 'a', quantity: 1, normUnitPrice: 20 }),
      makeCostItem({ id: 'b', rowType: 'begrotingspost', branchId: 'b', quantity: 1, normUnitPrice: 30 }),
      makeStaartItem('staart_btw', 'VAT', 21, 3),
    ]);
    state().addDocument({ id: 'split-totals', items, schedule });
    await act(async () => root.render(<SplitGridPane documentId="split-totals" onClose={() => {}} />));
    expect(node.querySelector('tfoot .split-col-total')?.textContent).toBe('20.00');
    expect(node.querySelectorAll('tbody tr')).toHaveLength(1);
  });
});
