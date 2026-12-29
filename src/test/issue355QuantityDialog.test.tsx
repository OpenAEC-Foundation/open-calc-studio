import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import '@/i18n/config';
import QuantityUpdateDialog from '@/components/quantity/QuantityUpdateDialog';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { proposeQuantityUpdate } from '@/services/quantity/quantityUpdate';
import { useAppStore } from '@/state/appStore';

let root: Root;
const show = async (element: ReactElement) => {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  root = createRoot(host);
  await act(async () => root.render(element));
};
afterEach(async () => { if (root) await act(async () => root.unmount()); document.body.replaceChildren(); });

it('applies the ticked rows only, and has a text for every status (#355)', async () => {
  const post = (id: string, code: string, quantity: number, sortOrder: number) =>
    makeCostItem({ id, code, description: `Item ${id}`, rowType: 'begrotingspost', sortOrder, quantity, materialPrice: 10, unit: 'st' });
  useAppStore.getState().addDocument({ id: 'q', items: [] });
  useAppStore.setState({ items: recalculateItems([post('a', 'A', 1, 0), post('b', 'B', 2, 1), post('c', 'C', 3, 2), post('d', '', 4, 3)]) });
  const plan = proposeQuantityUpdate([{ code: 'A', quantity: 5 }, { code: 'B', quantity: 6 }, { code: 'X', quantity: 1 }]);
  const onClose = vi.fn();
  await show(<QuantityUpdateDialog plan={plan} onClose={onClose} />);
  expect(document.body.textContent).not.toMatch(/quantityUpdate\.|workspace\.|importPanel\./);
  const boxes = document.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
  expect(boxes).toHaveLength(2);
  await act(async () => boxes[1].click());
  await act(async () => { document.querySelector<HTMLButtonElement>('.cmd-btn-primary')!.click(); });
  expect(useAppStore.getState().items.map((item) => item.quantity)).toEqual([5, 2, 3, 4]);
  expect(onClose).toHaveBeenCalled();
});
