// #271: deleting a spreadsheet from its tab, what depends on it, and getting it back (knownbug 56).
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { redoHere, undoHere } from '@/commands/buttons';
import { SubSheetTabBar } from '@/components/grid/SubSheetTabBar';
import { SubSheetEditor } from '@/components/grid/SubSheetEditor';
import { useQuantityLinkSync } from '@/hooks/useQuantityLinkSync';
import { changeLanguage } from '@/i18n/config';
import { getQuantityOrigin } from '@/services/quantity/quantityOrigin';
import { useAppStore } from '@/state/appStore';
import { freshEstimate, modified, refused, run, store } from './commandsHelper';

let node: HTMLDivElement, root: Root;
let walls: string, roof: string, row: string;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  freshEstimate();
  ({ id: walls } = await run('sheet.add', { name: 'Walls' }));
  ({ id: roof } = await run('sheet.add', { name: 'Roof' }));
  const { rows: [chapter] } = await run('row.add', { rows: [{ kind: 'chapter', children: [{ kind: 'item' }] }] });
  row = chapter.children[0].id;
  store().updateItem(row, 'description', 'Bricks');
  useAppStore.setState({ activeContentTab: 'grid', activeSubSheetId: null });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.restoreAllMocks();
});

const names = () => store().subSheets.map((sheet) => sheet.name);
const item = () => store().items.find(({ id }) => id === row)!;
const status = () => getQuantityOrigin(item(), store()).status;
/** As in the desktop app: the answer comes later. */
const answer = (ok: boolean) => vi.spyOn(window, 'confirm').mockImplementation((async () => ok) as never);

function Sync() { useQuantityLinkSync(); return null; }
const show = () => act(async () => root.render(<><Sync /><SubSheetTabBar sheetsOnly /></>));

async function link() {
  await run('sheet.setCells', { id: walls, cells: { A1: 5 } });
  await run('quantity.linkCell', { rowId: row, sheetId: walls, cell: 'A1' });
}

async function openMenu(name: string) {
  const tab = [...node.querySelectorAll<HTMLElement>('.subsheet-tab')].find((el) => el.textContent === name)!;
  await act(async () => { tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })); });
  return [...node.querySelectorAll<HTMLElement>('.subsheet-tab-menu [role="menuitem"]')];
}
async function deleteTab(name: string) {
  const entry = (await openMenu(name)).find((el) => el.textContent === 'Delete')!;
  await act(async () => { entry.click(); });
}

describe('the menu of a sheet tab', () => {
  it('has Delete, opens upwards from the bottom of the window, and works with the keyboard', async () => {
    await show();
    const entries = await openMenu('Walls');
    expect(entries.map((el) => el.textContent)).toEqual(['Rename', 'Delete']);
    expect(document.activeElement).toBe(entries[0]);
    await act(async () => { entries[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    expect(document.activeElement).toBe(entries[1]);
    // The tabs are at the bottom of the window: downwards the second entry fell outside it.
    expect(readFileSync('src/components/grid/SubSheetEditor.css', 'utf8')).toMatch(/\.subsheet-tab-menu\s*\{\s*transform: translateY\(-100%\);/);
  });

  it('deletes an empty sheet at once', async () => {
    const confirm = answer(false);
    await show();
    await deleteTab('Walls');
    expect(confirm).not.toHaveBeenCalled();
    expect(names()).toEqual(['Roof']);
  });

  it('asks first for a sheet with something in it, and Cancel keeps it', async () => {
    const confirm = answer(false);
    await run('sheet.setCells', { id: walls, cells: { A1: 'note' } });
    await show();
    await deleteTab('Walls');
    expect(confirm).toHaveBeenCalledWith('Delete this sheet?');
    expect(names()).toEqual(['Walls', 'Roof']);
    answer(true);
    await deleteTab('Walls');
    expect(names()).toEqual(['Roof']);
  });

  it('names the rows that take their quantity from the sheet', async () => {
    await link();
    const confirm = answer(false);
    await show();
    await deleteTab('Walls');
    expect(confirm.mock.calls[0][0]).toMatch(/^Delete this sheet\?\n\nThese rows take their quantity from this sheet\..*\n.*Bricks$/);
    expect(names()).toEqual(['Walls', 'Roof']);
  });
});

describe('a quantity from a sheet that is deleted', () => {
  it('keeps its number and is reported, and follows the sheet again after undo', async () => {
    await link();
    answer(true);
    await show();
    await deleteTab('Walls');
    expect([item().quantity, status()]).toEqual([5, 'missing']);
    // Another sheet with a number in the same cell is not its source.
    await act(async () => { await run('sheet.setCells', { id: roof, cells: { A1: 99 } }); });
    expect([item().quantity, status()]).toEqual([5, 'missing']);
    await act(async () => { await run('sheet.undo', { id: walls }); });
    expect([item().quantity, status()]).toEqual([5, 'linked']);
    await act(async () => { await run('sheet.setCells', { id: walls, cells: { A1: 8 } }); });
    expect(item().quantity).toBe(8);
  });
});

describe('undo of a deleted sheet (knownbug 56)', () => {
  it('brings it back in its place from the estimate, and redo deletes it again', async () => {
    await run('sheet.setCells', { id: walls, cells: { A1: 5 } });
    await run('sheet.remove', { id: walls });
    store().updateDocument(store().activeDocumentId, { isModified: false });
    const { items } = store();
    undoHere();
    expect(names()).toEqual(['Walls', 'Roof']);
    expect(store().subSheets[0].cells.A1.computed).toBe(5);
    expect(modified()).toBe(true);
    redoHere();
    expect(names()).toEqual(['Roof']);
    undoHere();
    expect(names()).toEqual(['Walls', 'Roof']);
    expect(store().items).toBe(items);
    // The steps from before the removal are still there.
    await run('sheet.undo', { id: walls });
    expect(store().subSheets[0].cells.A1).toBeUndefined();
  });

  it('goes over a later change in the estimate first', async () => {
    await run('sheet.remove', { id: walls });
    await run('row.set', { id: row, values: { description: 'Stones' } });
    undoHere();
    expect([item().description, names()]).toEqual(['Bricks', ['Roof']]);
  });

  it('opens the sheet again when no sheet is open', async () => {
    await run('sheet.show', { id: walls });
    await run('sheet.remove', { id: walls });
    expect(store().activeSubSheetId).toBeNull();
    undoHere();
    expect(store().activeSubSheetId).toBe(walls);
    redoHere();
    expect(store().activeSubSheetId).toBeNull();
  });

  it('Ctrl+Z in another sheet brings it back first, then undoes in that sheet', async () => {
    await run('sheet.setCells', { id: roof, cells: { A1: 1 } });
    await run('sheet.remove', { id: walls });
    await run('sheet.show', { id: roof });
    await act(async () => root.render(<SubSheetEditor sheetId={roof} />));
    const grid = node.querySelector<HTMLElement>('.subsheet-container')!;
    grid.focus();
    const undo = () => act(async () => { grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); });
    await undo();
    expect(names()).toEqual(['Walls', 'Roof']);
    expect(store().subSheets[1].cells.A1.computed).toBe(1);
    await undo();
    expect(store().subSheets[1].cells.A1).toBeUndefined();
  });

  it('does not delete it again after a new change in another sheet', async () => {
    await run('sheet.remove', { id: walls });
    undoHere();
    await run('sheet.show', { id: roof });
    await run('sheet.setCells', { id: roof, cells: { A1: 1 } });
    redoHere();
    expect(names()).toEqual(['Walls', 'Roof']);
  });

  it('refuses a sheet that was never there', async () => {
    expect(await refused('sheet.undo', { id: 'nothing' })).toContain('there is no spreadsheet nothing');
  });
});
