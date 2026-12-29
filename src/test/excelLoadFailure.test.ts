// The part that reads Excel is loaded on demand. When it is gone (a new website
// version while the page was open), the user gets the reason, never "bad file".
import { afterEach, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import type { CostItem } from '@/types/costModel';
import { parseExcelFileFromPath, pickerCellValue, updateAllExcelLinks } from '@/services/excel/excelLinkService';
import { prepareOwnLibraryFile } from '@/services/pricing/ownLibraryImport';
import { loadFailureText } from '@/utils/loadFailure';

const gone = vi.hoisted(() => ({ now: true }));
vi.mock('@/utils/loadFailure', () => ({ loadFailureText: () => 'Save your work and reload the page.' }));
vi.mock('@/services/importers/workbookReader', async (original) => {
  if (gone.now) throw new TypeError('Failed to fetch dynamically imported module: https://x/assets/workbookReader-old.js');
  return original();
});
afterEach(() => vi.restoreAllMocks());

it('says to reload, keeps the estimate as it is, and works again once the part is there', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const message = loadFailureText(null);
  const items = [{ id: 'a', quantity: 5, excelLink: { filePath: 'C:/x.xlsx', sheet: 'S', cell: 'A1' } }] as unknown as CostItem[];
  expect(await updateAllExcelLinks(items)).toEqual({ updatedItems: items, updateCount: 0, errors: [message] });
  await expect(parseExcelFileFromPath('C:/x.xlsx')).rejects.toThrow(message);
  await expect(prepareOwnLibraryFile('rates.xlsx', new Uint8Array())).rejects.toThrow(new Error(message));

  gone.now = false;
  await expect(prepareOwnLibraryFile('rates.xlsx', new Uint8Array([1, 2]))).rejects.not.toThrow(message);
});

it('reads a cell address like the Excel library does', () => {
  for (const cell of ['A1', 'Z9', 'AA10', 'AZ3', 'BA3', 'ZZ1', 'AAA2']) {
    const { r, c } = XLSX.utils.decode_cell(cell);
    const data = [[0, 7]];
    expect(pickerCellValue({ data, ref: '', origin: { row: r, col: c - 1 } }, cell.toLowerCase())).toBe(7);
  }
  expect(pickerCellValue({ data: [[1]], ref: '', origin: { row: 0, col: 0 } }, 'A0')).toBeNull();
});
