import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { changeLanguage } from '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import { CostGrid } from '@/components/grid/CostGrid';
import StatusBar from '@/components/layout/StatusBar';
import { getColumnsForView } from '@/components/grid/gridConstants';

// Amounts on screen follow the active variant: the "+" row under a chapter in UI-2
// and the sum of a cell selection in the status bar.

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
let chapter: string, post: string, root: Root, node: HTMLDivElement;

/** One item: a line of 100 in the main estimate and one of 11 that only counts in variant "v1". */
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  await changeLanguage('en');
  useAppStore.setState(initial, true);
  s().addDocument({ id: 'variant-doc', items: [] });
  s().toggleBranchesEnabled();
  s().addBranch('Option', 'main', 'v1');
  chapter = s().addChapter(null);
  post = s().addItem(chapter);
  s().updateItem(post, 'quantity', 1);
  for (const [price, branchId] of [[100, undefined], [11, 'v1']] as const) {
    const line = s().addRegel(post);
    s().updateItem(line, 'quantity', 1);
    s().updateItem(line, 'normUnitPrice', price);
    s().updateItem(line, 'resourceType', 'materiaal');
    if (branchId) s().updateItem(line, 'branchId', branchId);
  }
  s().setGridView('wpcalc');
  s().setViewportHeight(800);
  s().setActiveBranch('main');
  node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
});

afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
});

const cell = (row: string, column: string) => node.querySelector(`[data-grid-item-id="${row}"] [data-col="${column}"]`)!.textContent;

it('totals the "+" row under a chapter over the active variant', async () => {
  await act(async () => root.render(<CostGrid />));
  expect(cell(`footer:${chapter}`, 'total')).toBe(cell(post, 'total'));
  expect(cell(`footer:${chapter}`, 'total')).toContain('100');

  await act(async () => s().setActiveBranch('v1'));
  expect(cell(`footer:${chapter}`, 'total')).toBe(cell(post, 'total'));
  expect(cell(`footer:${chapter}`, 'total')).toContain('111');
});

// Total counts the item only, a cost column also the line below it.
it.each([['total', '100.00', '111.00'], ['materiaalTotal', '200.00', '211.00']])('sums a selection in %s over the variant that is active now', async (key, main, option) => {
  const col = getColumnsForView('wpcalc', true).findIndex(column => column.key === key);
  // The item and its first line, which is in both variants.
  const row = s().getGridRows().findIndex(item => item.id === post);
  await act(async () => root.render(<StatusBar />));
  await act(async () => s().setCellSelection({ row, col }, { row: row + 1, col }));
  const sum = () => node.querySelector('.status-selection .status-item-value')!.textContent;
  expect(sum()).toContain(main);

  await act(async () => s().setActiveBranch('v1'));
  expect(sum()).toContain(option);
});
