/** After + the keyboard belongs to the new estimate, not to the button (found while testing #278). */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { CostGrid } from '@/components/grid/CostGrid';
import { FileTabBar } from '@/components/layout/FileTabBar';
import { useAppStore } from '@/state/appStore';

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
let node: HTMLDivElement, root: Root;

const frame = () => act(async () => { await new Promise((done) => requestAnimationFrame(() => done(null))); });
/** As a browser does it: the key goes to what has the focus, and Enter on a button clicks it. */
async function press(key: string) {
  await act(async () => {
    const target = document.activeElement ?? document.body;
    const goesOn = target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    if (goesOn && key === 'Enter' && target instanceof HTMLButtonElement) target.click();
  });
  await frame();
}
const plus = () => node.querySelector<HTMLButtonElement>('.file-tab-add')!;
async function clickPlus() {
  await act(async () => { plus().focus(); plus().click(); });
  await frame();
}

beforeAll(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useAppStore.setState(initial, true);
  s().addDocument({ id: 'before', items: [] });
  useAppStore.setState({ gridView: 'st', viewportHeight: 600, activeContentTab: 'grid' });
  node = document.body.appendChild(document.createElement('div'));
  root = createRoot(node);
  await act(async () => root.render(<><FileTabBar /><CostGrid /></>));
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

it('typing after + fills the first row, and Enter makes no second estimate', async () => {
  await clickPlus();
  expect(s().documents).toHaveLength(2);
  await press('B');
  const editor = node.querySelector<HTMLInputElement>('.grid-cell-editor')!;
  expect(editor.value).toBe('B');
  editor.focus();
  await press('Enter');
  expect(s().documents).toHaveLength(2);
  expect(s().getGridRows().filter((row) => !row.id.startsWith('footer:')).map((row) => row.description)).toEqual(['B']);
});

it('Enter right after + makes a row, not another estimate', async () => {
  await clickPlus();
  await press('Enter');
  expect(s().documents).toHaveLength(2);
  expect(s().getGridRows().length).toBeGreaterThan(0);
});

it('without the table in view the button lets go as well', async () => {
  await act(async () => root.render(<FileTabBar />));
  await clickPlus();
  await press('Enter');
  expect(s().documents).toHaveLength(2);
});

it('a dialog that opens meanwhile keeps the focus', async () => {
  const dialog = node.appendChild(document.createElement('div'));
  dialog.setAttribute('role', 'dialog');
  const button = dialog.appendChild(document.createElement('button'));
  await act(async () => { plus().focus(); plus().click(); button.focus(); });
  await frame();
  expect(document.activeElement).toBe(button);
});
