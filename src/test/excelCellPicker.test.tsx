import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import i18next from '@/i18n/config';
import ExcelCellPicker from '@/components/common/ExcelCellPicker';
import { parseExcelFile, pickerCellValue, updateAllExcelLinks } from '@/services/excel/excelLinkService';
import type { CostItem, ExcelLink } from '@/types/costModel';
import { loadWorkbookReader } from '@/services/importers/loadWorkbookReader';

const files = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock('@tauri-apps/plugin-fs', () => ({
  readFile: async (path: string) => {
    const bytes = files.get(path);
    if (!bytes) throw Error(`missing ${path}`);
    return bytes;
  },
}));

/** Workbook with one sheet; `cells` maps addresses to values. */
function workbookBytes(cells: Record<string, number | string>): Uint8Array {
  const ws: XLSX.WorkSheet = {};
  const range = { s: { r: Infinity, c: Infinity }, e: { r: 0, c: 0 } };
  for (const [addr, v] of Object.entries(cells)) {
    ws[addr] = { t: typeof v === 'number' ? 'n' : 's', v };
    const { r, c } = XLSX.utils.decode_cell(addr);
    range.s.r = Math.min(range.s.r, r); range.s.c = Math.min(range.s.c, c);
    range.e.r = Math.max(range.e.r, r); range.e.c = Math.max(range.e.c, c);
  }
  ws['!ref'] = XLSX.utils.encode_range(range);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Blad1');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

// Used range B3:D6, B4 = 42.
const OFFSET_SHEET = { B3: 'Item', C3: 'Qty', D6: 'end', B4: 42, C5: 7 };

describe('Excel link service with a sheet that does not start at A1 (knownbugs 79)', () => {
  it('maps picker data back to the real Excel address', async () => {
    const parsed = await parseExcelFile(new File([workbookBytes(OFFSET_SHEET) as BlobPart], 'offset.xlsx'));
    const sheet = parsed.sheets.Blad1;
    expect(sheet.ref).toBe('B3:D6');
    expect(sheet.origin).toEqual({ row: 2, col: 1 });
    expect(sheet.data[1][0]).toBe(42);
    expect(pickerCellValue(sheet, 'B4')).toBe(42);
    expect(pickerCellValue(sheet, 'C5')).toBe(7);
    expect(pickerCellValue(sheet, 'A2')).toBeNull();
  });

  it('refresh reads the stored address', async () => {
    files.set('C:/offset.xlsx', workbookBytes(OFFSET_SHEET));
    const item = { id: 'a', quantity: 1, excelLink: { filePath: 'C:/offset.xlsx', sheet: 'Blad1', cell: 'B4' } } as unknown as CostItem;
    const { updatedItems, errors } = await updateAllExcelLinks([item]);
    expect(errors).toEqual([]);
    expect(updatedItems[0].quantity).toBe(42);
  });

  // #88: SheetJS stores #REF! as error code 23; that must never become the quantity.
  it('refresh keeps the quantity and reports an Excel error cell or a formula without a stored result', async () => {
    const ws = {
      '!ref': 'A1:A2',
      A1: { t: 'e', v: 0x17, w: '#REF!', f: '#REF!*2' },
      A2: { t: 'n', f: '1+1' },
    } as XLSX.WorkSheet;
    const wb = { SheetNames: ['Blad1'], Sheets: { Blad1: ws } } as XLSX.WorkBook;
    files.set('C:/errors.xlsx', new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer));
    const link = (cell: string) => ({ filePath: 'C:/errors.xlsx', sheet: 'Blad1', cell });
    // One item per call, so each error is checked on its own.
    const ref = await updateAllExcelLinks([{ id: 'ref', quantity: 5, excelLink: link('A1') } as unknown as CostItem]);
    expect(ref.updatedItems[0].quantity).toBe(5);
    expect(ref.updateCount).toBe(0);
    expect(ref.errors).toEqual([expect.stringContaining('#REF!')]);

    const noCache = await updateAllExcelLinks([{ id: 'nocache', quantity: 6, excelLink: link('A2') } as unknown as CostItem]);
    expect(noCache.updatedItems[0].quantity).toBe(6);
    expect(noCache.updateCount).toBe(0);
    expect(noCache.errors).toEqual([expect.stringContaining('nooit in Excel is berekend')]);
  });

  // A real file (openpyxl) writes <f>C2*4</f><v/>; SheetJS drops that cell unless sheetStubs is on.
  it('refresh reports a formula without a stored result in a real openpyxl file', async () => {
    const path = 'C:/openpyxl.xlsx';
    files.set(path, new Uint8Array(readFileSync(resolve(__dirname, 'fixtures/imports/issue88-openpyxl-formula-without-result.xlsx'))));
    const { updatedItems, errors } = await updateAllExcelLinks([{ id: 'w', quantity: 3, excelLink: { filePath: path, sheet: 'Begroting', cell: 'C3' } } as unknown as CostItem]);
    expect(updatedItems[0].quantity).toBe(3);
    expect(errors).toEqual([expect.stringContaining('nooit in Excel is berekend')]);
  });

  // XlsxWriter writes 0 as the result of every formula and sets fullCalcOnLoad.
  // Several items linked to one file: the file is read once and each item is judged.
  it('refresh does not take a placeholder 0 from an uncalculated file, for several items on one file', async () => {
    const path = 'C:/xlsxwriter.xlsx';
    files.set(path, new Uint8Array(readFileSync(resolve(__dirname, 'fixtures/imports/issue88-uncalculated-placeholder-zero.xlsx'))));
    const link = (cell: string) => ({ filePath: path, sheet: 'Begroting', cell });
    const { updatedItems, updateCount, errors } = await updateAllExcelLinks([
      { id: 'formula', quantity: 7, excelLink: link('B3') },
      { id: 'literal', quantity: 1, excelLink: link('B2') },
    ] as unknown as CostItem[]);
    expect(updatedItems.map((i) => i.quantity)).toEqual([7, 20]);
    expect(updateCount).toBe(1);
    expect(errors).toEqual([expect.stringContaining('B3')]);
  });
});

// De Excel-bibliotheek wordt pas bij gebruik geladen; de tests hangen niet af van hoe lang dat duurt.
beforeAll(() => loadWorkbookReader(), 60_000);

describe('ExcelCellPicker', () => {
  let root: Root;
  let node: HTMLDivElement;
  const onSelect = vi.fn<(link: ExcelLink, value: number | null) => void>();
  const onCancel = vi.fn();

  const render = async (open: boolean, initialLink: ExcelLink | null) => {
    await act(async () => {
      root.render(<ExcelCellPicker open={open} initialLink={initialLink} onSelect={onSelect} onCancel={onCancel} />);
    });
    // Let the async file load settle.
    await vi.waitFor(async () => { await act(async () => {}); expect(node.querySelector('.excel-picker-loading')).toBeNull(); });
  };
  const cellWithText = (text: string) =>
    [...node.querySelectorAll<HTMLTableCellElement>('td.excel-picker-cell')].find(td => td.textContent === text)!;
  const clickSelect = async () => {
    const btn = node.querySelector<HTMLButtonElement>('.modal-btn-primary')!;
    await act(async () => { btn.click(); });
  };

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('en');
    files.clear();
    onSelect.mockReset();
    node = document.createElement('div');
    document.body.append(node);
    root = createRoot(node);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
  });

  it('stores the clicked cell address on a sheet starting at B3 (knownbugs 79)', async () => {
    files.set('C:/offset.xlsx', workbookBytes(OFFSET_SHEET));
    await render(true, { filePath: 'C:/offset.xlsx', sheet: 'Blad1', cell: 'D6' });
    const headers = [...node.querySelectorAll('th.excel-picker-col-header')].map(th => th.textContent);
    expect(headers).toEqual(['B', 'C', 'D']);
    expect(node.querySelector('td.excel-picker-row-header')!.textContent).toBe('3');
    await act(async () => { cellWithText('42').click(); });
    await clickSelect();
    expect(onSelect).toHaveBeenCalledWith({ filePath: 'C:/offset.xlsx', sheet: 'Blad1', cell: 'B4' }, 42);
  });

  it('does not carry the previous value into the next item (knownbugs 67)', async () => {
    files.set('C:/a.xlsx', workbookBytes({ A1: 42 }));
    files.set('C:/b.xlsx', workbookBytes({ A1: 1, A2: 7 }));

    // Item A: pick the cell with 42.
    await render(true, { filePath: 'C:/a.xlsx', sheet: 'Blad1', cell: 'A1' });
    await act(async () => { cellWithText('42').click(); });
    await clickSelect();
    expect(onSelect).toHaveBeenLastCalledWith({ filePath: 'C:/a.xlsx', sheet: 'Blad1', cell: 'A1' }, 42);

    // Close; the component stays mounted (as in CostGrid).
    await render(false, null);

    // Item B is linked to A2 = 7; press Select straight away.
    await render(true, { filePath: 'C:/b.xlsx', sheet: 'Blad1', cell: 'A2' });
    await clickSelect();
    expect(onSelect).toHaveBeenLastCalledWith({ filePath: 'C:/b.xlsx', sheet: 'Blad1', cell: 'A2' }, 7);
  });

  // #88: the picker shows why a cell has no value and never offers #REF! as 23.
  it('shows an Excel error cell with its text and reason, and selects it without a value', async () => {
    const ws = {
      '!ref': 'A1:A2',
      A1: { t: 'n', v: 4 },
      A2: { t: 'e', v: 0x17, w: '#REF!', f: '#REF!*2' },
    } as XLSX.WorkSheet;
    const wb = { SheetNames: ['Blad1'], Sheets: { Blad1: ws } } as XLSX.WorkBook;
    files.set('C:/errors.xlsx', new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer));
    await render(true, { filePath: 'C:/errors.xlsx', sheet: 'Blad1', cell: 'A1' });
    const errorCell = cellWithText('#REF!');
    expect(errorCell.classList.contains('issue')).toBe(true);
    expect(errorCell.title).toBe('Excel error #REF!: this cell has no usable value.');
    await act(async () => { errorCell.click(); });
    expect(node.querySelector('.excel-picker-issue')!.textContent).toBe('Excel error #REF!: this cell has no usable value.');
    expect(node.querySelector('.excel-picker-ref')!.textContent).toBe('Blad1!A2');
    await clickSelect();
    expect(onSelect).toHaveBeenLastCalledWith({ filePath: 'C:/errors.xlsx', sheet: 'Blad1', cell: 'A2' }, null);
  });

  it('does not offer the placeholder 0 of a file never calculated in Excel', async () => {
    const path = 'C:/xlsxwriter.xlsx';
    files.set(path, new Uint8Array(readFileSync(resolve(__dirname, 'fixtures/imports/issue88-uncalculated-placeholder-zero.xlsx'))));
    await render(true, { filePath: path, sheet: 'Begroting', cell: 'B3' });
    expect(node.querySelector('.excel-picker-issue')!.textContent).toBe(
      'Formula never calculated in Excel: no usable value. Open the file in Excel, save it and choose again.',
    );
    expect(cellWithText('=?')).toBeDefined();
    await clickSelect();
    expect(onSelect).toHaveBeenLastCalledWith({ filePath: path, sheet: 'Begroting', cell: 'B3' }, null);
    // A literal number in the same file still works.
    await act(async () => { cellWithText('20').click(); });
    expect(node.querySelector('.excel-picker-issue')).toBeNull();
    await clickSelect();
    expect(onSelect).toHaveBeenLastCalledWith({ filePath: path, sheet: 'Begroting', cell: 'B2' }, 20);
  });

  it('never passes a stale value when the linked file cannot be read', async () => {
    files.set('C:/a.xlsx', workbookBytes({ A1: 42 }));
    await render(true, { filePath: 'C:/a.xlsx', sheet: 'Blad1', cell: 'A1' });
    await act(async () => { cellWithText('42').click(); });
    await render(false, null);

    await render(true, { filePath: 'C:/missing.xlsx', sheet: 'Blad1', cell: 'A1' });
    await clickSelect();
    expect(onSelect).toHaveBeenLastCalledWith({ filePath: 'C:/missing.xlsx', sheet: 'Blad1', cell: 'A1' }, null);
  });
});
