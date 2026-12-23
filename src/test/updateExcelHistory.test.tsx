// "Update Excel" in the ribbon.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import i18next from '@/i18n/config';
import { freshEstimate, modified, run, store } from './commandsHelper';

const files = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock('@tauri-apps/plugin-fs', () => ({
  readFile: async (path: string) => {
    const bytes = files.get(path);
    if (!bytes) throw Error(`missing ${path}`);
    return bytes;
  },
}));

const { default: HomeTab } = await import('@/components/ribbon/HomeTab');

let node: HTMLDivElement, root: Root;
let linked: string;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  const id = freshEstimate();
  const chapter = (await run('row.add', { rows: [{ kind: 'chapter', values: { description: 'H' } }] })).rows[0].id;
  linked = (await run('row.add', { parentId: chapter, rows: [{ kind: 'item', values: { description: 'P', quantity: 1 } }] })).rows[0].id;
  store().updateItem(linked, 'excelLink', { filePath: 'C:/link.xlsx', sheet: 'Blad1', cell: 'A1' });
  store().updateDocument(id, { isModified: false });
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[42]]), 'Blad1');
  files.set('C:/link.xlsx', new Uint8Array(XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer));
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

const quantity = () => store().items.find((i) => i.id === linked)!.quantity;

async function clickUpdate() {
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  await act(async () => root.render(<HomeTab />));
  const button = [...node.querySelectorAll<HTMLButtonElement>('button')]
    .find((b) => b.textContent?.includes(i18next.t('home.updateExcel', { ns: 'ribbon' })));
  expect(button).toBeTruthy();
  await act(async () => { button!.click(); });
  // The message comes last, when everything has been applied.
  for (let i = 0; i < 200 && !alert.mock.calls.length; i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
  }
  expect(alert).toHaveBeenCalledTimes(1);
}

it('an update that changes a quantity marks the estimate as not saved', { timeout: 20000 }, async () => {
  await clickUpdate();
  expect(quantity()).toBe(42);
  expect(modified()).toBe(true);
});

it('an update that changes nothing makes no undo step', { timeout: 20000 }, async () => {
  store().updateItem(linked, 'quantity', 42);
  const steps = store().undoStack.length;
  await clickUpdate();
  expect(quantity()).toBe(42);
  expect(store().undoStack).toHaveLength(steps);
});
