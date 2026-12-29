// Ctrl+S and Ctrl+N while a cell is still open.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { freshEstimate, run, store } from './commandsHelper';
import { changeLanguage } from '@/i18n/config';
import { CostGrid } from '@/components/grid/CostGrid';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { deserializeProject } from '@/services/file/fileService';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import { useAppStore } from '@/state/appStore';

let node: HTMLDivElement, root: Root;
let documentId: string, post: string;
let blobs: Blob[];
const urls = URL as unknown as { createObjectURL?: (b: Blob) => string; revokeObjectURL?: (u: string) => void };
const { createObjectURL, revokeObjectURL } = urls;

function Shortcuts() { useKeyboardShortcuts(); return null; }
const render = () => act(async () => root.render(<><Shortcuts /><CostGrid /></>));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  // Without the desktop app, Save downloads the file.
  blobs = [];
  urls.createObjectURL = (blob) => { blobs.push(blob); return 'blob:test'; };
  urls.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await changeLanguage('en');
  documentId = freshEstimate();
  const chapter = (await run('row.add', { rows: [{ kind: 'chapter', values: { description: 'H' } }] })).rows[0].id;
  post = (await run('row.add', { parentId: chapter, rows: [{ kind: 'item', values: { description: 'Oud', quantity: 1 } }] })).rows[0].id;
  useAppStore.setState({ gridView: 'st', viewportHeight: 800, scrollTop: 0, showHoeveelheid: true, hiddenColumns: {}, isEditing: false } as never);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  urls.createObjectURL = createObjectURL; urls.revokeObjectURL = revokeObjectURL;
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => { el.focus(); });
  const prototype = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const press = (el: HTMLElement, key: string) => act(async () => {
  el.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }));
});
async function openDescription() {
  const row = store().getGridRows().findIndex((r) => r.id === post);
  const col = getColumnsForView('st', false).findIndex((c) => c.key === 'description');
  await act(async () => { store().setActiveCell(row, col, post); store().startEditing(); });
  const editor = node.querySelector<HTMLInputElement | HTMLTextAreaElement>('.grid-cell-editor');
  expect(editor).not.toBeNull();
  return editor!;
}
/** The row as it is in the file that was saved. */
async function savedRow() {
  await vi.waitFor(() => expect(blobs).toHaveLength(1));
  const text = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blobs[0]);
  });
  return deserializeProject(text).items.find((i) => i.id === post)!;
}

it('Ctrl+S saves the text of the cell that is still open', async () => {
  await render();
  const editor = await openDescription();
  await type(editor, 'Nieuw');
  await press(editor, 's');
  expect((await savedRow()).description).toBe('Nieuw');
});

it('Ctrl+N does not lose the text of the cell that is still open', async () => {
  await render();
  const editor = await openDescription();
  await type(editor, 'Nieuw');
  await press(editor, 'n');
  expect(store().documents).toHaveLength(2);
  await act(async () => { store().setActiveDocument(documentId); });
  expect(store().items.find((i) => i.id === post)!.description).toBe('Nieuw');
});

it('Ctrl+S saves the number of a measurement cell that is still open', async () => {
  store().setMeasurementLines(post, [newMeasurementLine({ id: 'l1', description: 'Noord', count: 1, length: 10, height: 3 })]);
  await render();
  const cell = node.querySelector<HTMLInputElement>(`[data-ml="${post}:l1:count"]`);
  expect(cell).not.toBeNull();
  await type(cell!, '2');
  await press(cell!, 's');
  const saved = await savedRow();
  expect(saved.measurementLines![0].count).toBe(2);
  expect(saved.quantity).toBe(60);
});
