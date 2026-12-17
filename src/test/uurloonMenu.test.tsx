// #173: de Uurloon-cel heeft een klein menu met A, B, C (met bedrag) en
// "geen groep". Klikken kiest meteen; een getypt bedrag blijft een eigen
// uurloon en wordt niet stil een groep (vroeger maakte "82" er C van).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GridCellEditor } from '@/components/grid/GridCellEditor';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { useAppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';
import i18next from '@/i18n/config';

let node: HTMLDivElement, root: Root;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('nl');
  useAppStore.setState({ gridView: 'wpcalc', schedule: { ...useAppStore.getState().schedule, branchesEnabled: false } });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

const item = { id: 'r1', rowType: 'regel', depth: 1, description: 'Metselen', quantity: 10, unit: 'm²', normQuantity: 1, tariefGroep: 'A' } as unknown as CostItem;
const col = getColumnsForView('wpcalc', false).findIndex((c) => c.key === 'tarief');
const style = { position: 'absolute' as const, top: 24, left: 100, width: 70, height: 24 };

async function open(typed?: string) {
  const onCommit = vi.fn();
  act(() => useAppStore.getState().startEditing(typed));
  await act(async () => root.render(<GridCellEditor item={item} colIndex={col} style={style} onCommit={onCommit} />));
  return onCommit;
}
const options = () => [...node.querySelectorAll<HTMLButtonElement>('.grid-tarief-option')];

it('toont A, B, C met bedrag en "geen groep"; de huidige groep is gemarkeerd', async () => {
  await open();
  const texts = options().map((b) => b.textContent?.replace(/ /g, ' '));
  expect(texts).toHaveLength(4);
  expect(texts[0]).toMatch(/^A€ /);
  expect(texts[3]).toBe('geen groep');
  expect(options()[0].classList.contains('is-current')).toBe(true);
});

it('klikken op B kiest B, en het wegklikken daarna legt niets anders vast', async () => {
  const onCommit = await open('8');
  act(() => { options()[1].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); });
  expect(onCommit).toHaveBeenCalledTimes(1);
  expect(onCommit).toHaveBeenCalledWith(item, col, 'B');
});

it('een getypt bedrag blijft een bedrag', async () => {
  const onCommit = await open('82');
  const input = node.querySelector<HTMLInputElement>('input.grid-cell-editor')!;
  act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
  expect(onCommit).toHaveBeenCalledWith(item, col, '82');
});
