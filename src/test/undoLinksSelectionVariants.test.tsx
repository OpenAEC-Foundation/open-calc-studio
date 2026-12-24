// What undo leaves behind (linked quantities, the selection, variants).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { freshEstimate, run, store } from './commandsHelper';
import { changeLanguage } from '@/i18n/config';
import { undoHere } from '@/commands/buttons';
import { askDeleteSheet } from '@/components/grid/deleteSheet';
import { BranchTreeEditor } from '@/components/panels/BranchTreeEditor';
import { useQuantityLinkSync } from '@/hooks/useQuantityLinkSync';

let node: HTMLDivElement, root: Root;
let chapter: string, d: string, e: string, f: string;
const item = (id: string) => store().items.find((i) => i.id === id)!;
const select = (id: string) => store().setActiveCell(store().getGridRows().findIndex((r) => r.id === id), 2, id);
/** The row that the grid shows as active; pasting and adding use activeItemId. */
const shownActive = () => store().getGridRows()[store().activeRow]?.id;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  freshEstimate();
  chapter = (await run('row.add', { rows: [{ kind: 'chapter', values: { description: 'H' } }] })).rows[0].id;
  [d, e, f] = (await run('row.add', {
    parentId: chapter, rows: ['D', 'E', 'F'].map((description) => ({ kind: 'item', values: { description, quantity: 1 } })),
  })).rows.map((r: { id: string }) => r.id);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

function Sync() { useQuantityLinkSync(); return null; }

it('undo of another edit leaves a linked quantity at the value of its cell', async () => {
  const sheet = store().addSubSheet('Hoeveelheden');
  store().setSubSheetCell(sheet, 'A1', '10');
  store().updateItem(d, 'quantityLink', { source: 'spreadsheet', sheetId: sheet, cellRef: 'A1' });
  // The estimate is in front, so Ctrl+Z is about the estimate and not the spreadsheet.
  store().setActiveContentTab('grid');
  await act(async () => root.render(<Sync />));
  expect(item(d).quantity).toBe(10);

  await act(async () => { await run('row.set', { id: e, values: { description: 'E2' } }); });
  await act(async () => { store().setSubSheetCell(sheet, 'A1', '20'); });
  expect(item(d).quantity).toBe(20);

  await act(async () => { undoHere(); });
  expect(item(e).description).toBe('E');
  expect(store().subSheets.find((s) => s.id === sheet)!.cells.A1.value).toBe('20');
  expect(item(d).quantity).toBe(20);
});

it('undo of another edit leaves a linked measurement line at the value of its cell', async () => {
  const sheet = store().addSubSheet('Maten');
  store().setSubSheetCell(sheet, 'A1', '10');
  const link = { source: 'spreadsheet' as const, sheetId: sheet, cellRef: 'A1', field: 'length' as const };
  store().setMeasurementLines(d, [{ id: 'l1', description: '', count: null, length: 10, width: null, height: null, link }]);
  store().setActiveContentTab('grid');
  await act(async () => root.render(<Sync />));
  expect(item(d).quantity).toBe(10);

  await act(async () => { await run('row.set', { id: e, values: { description: 'E2' } }); });
  await act(async () => { store().setSubSheetCell(sheet, 'A1', '20'); });
  expect(item(d).quantity).toBe(20);

  await act(async () => { undoHere(); });
  expect(item(e).description).toBe('E');
  expect(item(d).measurementLines![0].length).toBe(20);
  expect(item(d).quantity).toBe(20);
});

it('deleting a sheet names a row of which only a measurement line is linked to it', () => {
  const sheet = store().addSubSheet('Maten');
  const link = { source: 'spreadsheet' as const, sheetId: sheet, cellRef: 'A1', field: 'length' as const };
  store().setMeasurementLines(d, [{ id: 'l1', description: '', count: null, length: 10, width: null, height: null, link }]);
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
  askDeleteSheet(sheet);
  expect(ask).toHaveBeenCalledWith(expect.stringMatching(/ D$/));
  expect(store().subSheets.some((s) => s.id === sheet)).toBe(true);
});

it('after undo of a deleted row, the marked row is the one that commands work on', async () => {
  select(e);
  await run('row.remove', { ids: [e] });
  expect(shownActive()).toBe(store().activeItemId);
  undoHere();
  expect(item(e)).toBeTruthy();
  expect(shownActive()).toBe(store().activeItemId);
});

it('after undo of a row inserted above, the marked row is the active one too', async () => {
  select(f);
  await run('row.add', { rows: [{ kind: 'item' }], parentId: chapter, beforeId: e });
  expect(shownActive()).toBe(f);
  undoHere();
  expect(shownActive()).toBe(store().activeItemId);
});

it('undo after deleting a variant in the panel puts no rows in a variant that is gone', async () => {
  await run('variant.setEnabled', { on: true });
  const variant = (await run('variant.add', { name: 'Alternatief' })).id as string;
  await run('variant.assignRows', { variantId: variant, rowIds: [e] });
  expect(item(e).branchId).toBe(variant);
  await run('row.set', { id: d, values: { description: 'D2' } });

  vi.spyOn(window, 'confirm').mockReturnValue(true);
  await act(async () => root.render(<BranchTreeEditor />));
  const remove = [...node.querySelectorAll('button')].filter((b) => b.textContent === '✕');
  expect(remove).toHaveLength(1);
  await act(async () => remove[0].click());
  expect(store().schedule.branches!.map((b) => b.id)).not.toContain(variant);
  expect(item(e).branchId).toBe('main');

  await act(async () => { undoHere(); });
  const known = store().schedule.branches!.map((b) => b.id);
  expect(store().items.map((i) => i.branchId).filter((id) => id && !known.includes(id))).toEqual([]);
});
