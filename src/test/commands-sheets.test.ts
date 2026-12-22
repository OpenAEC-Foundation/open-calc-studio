import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setNumberFormatPreference } from '@/utils/formatting';
import { freshEstimate, modified, refused, run, store } from './commandsHelper';

let id: string;
beforeEach(async () => { freshEstimate(); ({ id } = await run('sheet.add', { name: 'Walls' })); });
afterEach(() => setNumberFormatPreference('auto'));

const saved = () => store().updateDocument(store().activeDocumentId, { isModified: false });

describe('sheet.* (#236)', () => {
  it('adds, lists, renames, shows and removes a spreadsheet', async () => {
    expect(await run('sheet.list')).toEqual({ sheets: [{ id, name: 'Walls', columns: 10, rows: 50 }] });
    expect(store().activeSubSheetId).toBeNull();
    expect(await run('sheet.rename', { id, name: ' Roof ' })).toMatchObject({ id, name: 'Roof' });
    expect((await run('sheet.get', { id })).name).toBe('Roof');
    await run('sheet.show', { id });
    expect(store()).toMatchObject({ activeSubSheetId: id, activeContentTab: 'spreadsheet' });
    expect(await run('sheet.remove', { id })).toEqual({ removedIds: [id] });
    expect(await run('sheet.list')).toEqual({ sheets: [] });
    expect(await refused('sheet.get', { id })).toBe(`sheet.get: there is no spreadsheet ${id}; sheet.list has the ids.`);
  });

  it.each(['nl-NL', 'en-US'] as const)('reads a decimal point when the app writes %s', async notation => {
    setNumberFormatPreference(notation);
    const { cells } = await run('sheet.setCells', { id, cells: { a1: 'Wall', B1: '2.5', B2: 1.234, B3: '=B1*3+0.5', B4: '=SUM(B1:B2)', C1: '21.01.003', C2: '=A1*2' } });
    expect(cells).toEqual({
      A1: { value: 'Wall' }, B1: { value: '2.5', result: 2.5 }, B2: { value: '1.234', result: 1.234 },
      B3: { value: '=B1*3+0.5', result: 8 }, B4: { value: '=SUM(B1:B2)', result: expect.closeTo(3.734) },
      C1: { value: '21.01.003' }, C2: { value: '=A1*2', result: null },
    });
    expect((await run('sheet.get', { id })).cells).toEqual(cells);
    // On the screen it is there the way the app writes it, and giving back what was read changes nothing.
    const kept = store().subSheets[0].cells;
    expect(kept.B1.value).toBe(notation === 'nl-NL' ? '2,5' : '2.5');
    await run('sheet.setCells', { id, cells: { B1: cells.B1.value, B2: cells.B2.value } });
    expect(store().subSheets[0].cells).toEqual(kept);
    // A cell that follows is calculated again.
    await run('sheet.setCells', { id, cells: { B1: 10 } });
    expect((await run('sheet.get', { id })).cells.B3.result).toBe(30.5);
  });

  it('keeps the looks of a cell and clears it with an empty text', async () => {
    await run('sheet.format', { id, cells: ['A1', 'a2'], values: { bold: true, numberFormat: 'currency', decimals: 3 } });
    await run('sheet.setCells', { id, cells: { A1: 7 } });
    expect(store().subSheets[0].cells).toMatchObject({ A1: { value: '7', computed: 7, bold: true, format: 'currency', decimals: 3 }, A2: { value: '', bold: true } });
    await run('sheet.setCells', { id, cells: { A1: '' } });
    expect((await run('sheet.get', { id })).cells).toEqual({});
    expect(store().subSheets[0].cells.A1.bold).toBe(true);
  });

  it('refuses a cell, row or column outside the spreadsheet, without doing the rest', async () => {
    expect(await refused('sheet.setCells', { id, cells: { A1: 'x', K1: 'y' } })).toBe('sheet.setCells: there is no cell K1; this spreadsheet goes from A1 to J50.');
    expect(await refused('sheet.setCells', { id, cells: { A1: 'x', a1: 'y' } })).toContain('twice');
    expect(await refused('sheet.format', { id, cells: ['A51'], values: { bold: true } })).toContain('no cell A51');
    expect(await refused('sheet.setColumnWidth', { id, column: 'K', width: 100 })).toContain('A to J');
    expect(await refused('sheet.setRowColor', { id, row: 51 })).toContain('has 50');
    expect(store().subSheets[0].cells).toEqual({});
  });

  it('sets borders, a row colour, a width and the zoom', async () => {
    await run('sheet.setBorders', { id, cells: ['A1', 'B1'], borders: 'thickOuter' });
    await run('sheet.setRowColor', { id, row: 1, color: '#ffeeaa' });
    await run('sheet.setColumnWidth', { id, column: 'b', width: 120 });
    await run('sheet.setZoom', { id, zoom: 150 });
    const [sheet] = store().subSheets;
    expect(sheet).toMatchObject({ rowColors: { 0: '#ffeeaa' }, columnWidths: { B: 120 }, zoomLevel: 1.5 });
    expect(sheet.cells.A1.borders).toHaveProperty('left.width', 2);
    expect(sheet.cells.A1.borders).not.toHaveProperty('right');
    await run('sheet.setRowColor', { id, row: 1 });
    expect(store().subSheets[0].rowColors).toEqual({});
    await run('sheet.setBorders', { id, cells: ['A1', 'D4'], borders: 'none' });
    expect(store().subSheets[0].cells.A1.borders).toBeUndefined();
    expect(store().subSheets[0].cells.D4).toBeUndefined();
  });

  it('takes back one command at a time, and leaves no step when nothing changed', async () => {
    expect(await refused('sheet.undo', { id })).toContain('nothing to take back');
    await run('sheet.setCells', { id, cells: { A1: 1, A2: 2 } });
    saved();
    const steps = store().spreadsheetUndo.length;
    await run('sheet.setCells', { id, cells: { A1: 1 } });
    await run('sheet.format', { id, cells: ['A1'], values: { bold: false } });
    await run('sheet.rename', { id, name: 'Walls' });
    expect(store().spreadsheetUndo).toHaveLength(steps);
    expect(modified()).toBe(false);
    await run('sheet.undo', { id });
    expect((await run('sheet.get', { id })).cells).toEqual({});
    expect(modified()).toBe(true);
    await run('sheet.redo', { id });
    expect((await run('sheet.get', { id })).cells.A2.result).toBe(2);
    expect(await refused('sheet.redo', { id })).toContain('nothing to do again');
    expect(store().undoStack).toEqual([]);
  });
});
