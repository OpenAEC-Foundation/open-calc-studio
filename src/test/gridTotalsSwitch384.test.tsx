import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CostGrid } from '@/components/grid/CostGrid';
import { useAppStore } from '@/state/appStore';
import { makeCostItem } from '@/services/importers/core';
import { createDefaultItems } from '@/data/defaultBudget';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { changeLanguage } from '@/i18n/config';
import { formatMoneyKeepZero } from '@/utils/formatting';

const initial = useAppStore.getState();
const state = () => useAppStore.getState();
let node: HTMLDivElement, root: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  useAppStore.setState(initial, true);
  await changeLanguage('en');
  const doc = (id: string, price: number) => state().addDocument({
    id, fileName: id, items: [makeCostItem({ id: `${id}-p`, rowType: 'begrotingspost', quantity: 1, normUnitPrice: price }), ...createDefaultItems()],
  });
  doc('one', 1000);
  doc('two', 50);
  useAppStore.setState({ settings: { ...initial.settings, gridTotalsExpanded: true }, viewportHeight: 600, scrollTop: 0, hiddenColumns: {}, isEditing: false });
  node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.unstubAllGlobals(); });

describe('the open totals under the table follow the estimate you switch to (#384)', () => {
  it.each(['st', 'wpcalc', 'simple'] as const)('in %s', async gridView => {
    useAppStore.setState({ gridView });
    await act(async () => root.render(<CostGrid />));
    for (const id of ['one', 'two', 'one']) {
      const before = node.querySelector('.grid-totals');
      const switched = state().activeDocumentId !== id;
      await act(async () => state().setActiveDocument(id));
      // Built anew, not only given other text.
      if (switched) expect(node.querySelector('.grid-totals')).not.toBe(before);
      const totals = estimateTotals(state().items);
      for (const key of ['direct', 'markups', 'excl', 'incl'] as const) {
        const shown = [...node.querySelectorAll(`[data-total="${key}"]`)].map(row => row.lastElementChild?.textContent);
        expect(shown, `${id} ${key}`).toEqual([formatMoneyKeepZero(totals[key], 'EUR')]);
      }
    }
  });
});
