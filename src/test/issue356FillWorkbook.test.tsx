import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import '@/i18n/config';
import FillPricesDialog from '@/components/quantity/FillPricesDialog';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { parseXlsxTabular } from '@/services/importers/workbookReader';
import { fillWorkbook, type PriceColumn } from '@/services/export/fillWorkbook';
import type { CostItem } from '@/types/costModel';

let root: Root;
const show = async (element: ReactElement) => {
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  root = createRoot(host);
  await act(async () => root.render(element));
};
afterEach(async () => { if (root) await act(async () => root.unmount()); document.body.replaceChildren(); });

let order = 0;
const post = (code: string, description: string, quantity: number, price: number | null) =>
  makeCostItem({ id: `${code}-${order}`, code, description, rowType: 'begrotingspost', sortOrder: order++, quantity, materialPrice: price, unit: 'st' });
const markup = (percentage: number) => makeCostItem({ id: 'ak', rowType: 'staart_ak', description: 'AK', staartPercentage: percentage, sortOrder: order++ });

const MAPPING: PriceColumn[] = ['code', 'description', 'ignore', 'quantity', 'unitPrice', 'total'];

/** A DPGF: a title, headings, a table that starts in column B, totals in formulas, a second sheet. */
function dpgf(edit: (ws: XLSX.WorkSheet) => void = () => {}): Uint8Array {
  const ws = XLSX.utils.sheet_add_aoa({} as XLSX.WorkSheet, [
    ['DPGF Lot PV'], [],
    ['N°', 'Désignation', 'U', 'Quantité', 'P.U. HT', 'Total HT'],
    ['1', 'Modules & câbles'],
    ['1.1', 'Module 500 Wc', 'u', 10, null, null],
    ['1.2', 'Onduleur <50 kW>', 'u', 2, null, null],
    ['1.3', 'Câble', 'ml', 80, null, null],
    [null, 'Total HT', null, null, null, null],
  ], { origin: 'B1' });
  for (const row of [5, 6]) ws[`G${row}`] = { t: 'n', v: 0, f: `E${row}*F${row}` };
  ws.G8 = { t: 'n', v: 0, f: 'SUM(G5:G7)' };
  ws.F5 = { t: 'n', v: 0, z: '#,##0.00 "€"' };
  ws['!merges'] = [XLSX.utils.decode_range('B1:G1')];
  ws['!ref'] = 'B1:G10';
  edit(ws);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Page de garde']]), 'Garde');
  XLSX.utils.book_append_sheet(wb, ws, 'Lot PV');
  return new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer);
}
const estimate = (...extra: CostItem[]) => recalculateItems([post('1.1', 'Module 500 Wc', 10, 100), post('1.2', 'Onduleur <50 kW>', 2, 500.005), post('1.3', 'Câble', 80, 2), ...extra]);
const fill = (file: Uint8Array, items: CostItem[], spreadMarkups = false) => fillWorkbook(file, parseXlsxTabular(file), MAPPING, items, { spreadMarkups });
const parts = (file: Uint8Array): Map<string, string> => {
  const zip = XLSX.CFB.read(file, { type: 'array' }) as { FullPaths: string[]; FileIndex: { size: number; content: unknown }[] };
  return new Map(zip.FullPaths.map((path, i) => [path, zip.FileIndex[i]] as const).filter(([, entry]) => entry.size > 0)
    .map(([path, entry]) => [path.replace(/^[^/]*\//, ''), new TextDecoder().decode(Uint8Array.from(entry.content as ArrayLike<number>))]));
};
const lot = (file: Uint8Array) => XLSX.read(file, { type: 'array', cellNF: true, cellFormula: true }).Sheets['Lot PV'];

describe('prices in the Excel file of the client (#356)', () => {
  it('fills the prices, and amounts that are no formula', () => {
    const result = fill(dpgf(), estimate());
    const ws = lot(result.bytes);
    expect([ws.F5.v, ws.F6.v, ws.F7.v]).toEqual([100, 500.01, 2]);
    expect([ws.G5.f, ws.G6.f, ws.G8.f]).toEqual(['E5*F5', 'E6*F6', 'SUM(G5:G7)']);
    expect([ws.G7.v, ws.G7.f]).toEqual([160, undefined]);
    expect(ws.F5.z).toBe('#,##0.00 "€"');
    expect(result).toMatchObject({ filled: 3, issues: [], fileTotal: 2160.02 });
  });

  it('leaves every other part of the file, and every other cell, byte for byte', () => {
    const file = dpgf();
    const before = parts(file), after = parts(fill(file, estimate()).bytes);
    expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
    const changed = [...before].filter(([path, text]) => after.get(path) !== text).map(([path]) => path);
    expect(changed.sort()).toEqual(['xl/workbook.xml', 'xl/worksheets/sheet2.xml']);
    const others = (xml: string) => xml.replace(/<c r="(F[567]|G7)"[^>]*?(\/>|>.*?<\/c>)/g, '');
    expect(others(after.get('xl/worksheets/sheet2.xml')!)).toBe(others(before.get('xl/worksheets/sheet2.xml')!));
    expect(after.get('xl/workbook.xml')).toContain('fullCalcOnLoad="1"');
  });

  it('spreads the markups over the prices only when asked', () => {
    const items = estimate(markup(10));
    expect(lot(fill(dpgf(), items).bytes).F5.v).toBe(100);
    expect(lot(fill(dpgf(), items, true).bytes).F5.v).toBe(110);
  });

  it('keeps a price that is a formula, and says so', () => {
    const file = dpgf((ws) => { ws.F6 = { t: 'n', v: 0, f: '2*3' }; });
    const result = fill(file, estimate());
    expect(lot(result.bytes).F6.f).toBe('2*3');
    expect(result.filled).toBe(2);
    expect(result.issues).toEqual([expect.objectContaining({ status: 'formulaPrice', code: '1.2' })]);
  });

  it('names what has no match, no price or another quantity', () => {
    const items = recalculateItems([post('1.1', 'Module 500 Wc', 12, 100), post('1.2', 'Onduleur <50 kW>', 2, null), post('9', 'Extra', 1, 5)]);
    const result = fill(dpgf(), items);
    expect(result.issues.map((issue) => [issue.status, issue.code])).toEqual([['otherQuantity', '1.1'], ['noPrice', '1.2'], ['notInEstimate', '1.3'], ['notInFile', '9']]);
    expect(lot(result.bytes).E5.v).toBe(10);
    expect(result.fileTotal).toBe(1000);
  });

  it('does not guess between equal rows: in order when there are as many, otherwise none', () => {
    const file = dpgf((ws) => { for (const row of [5, 6, 7]) { ws[`B${row}`] = { t: 's', v: '1' }; ws[`C${row}`] = { t: 's', v: 'Pose' }; } });
    const equal = (n: number) => recalculateItems(Array.from({ length: n }, (_, i) => post('1', 'Pose', 1, i + 1)));
    const ws = lot(fill(file, equal(3)).bytes);
    expect([ws.F5.v, ws.F6.v, ws.F7.v]).toEqual([1, 2, 3]);
    expect(fill(file, equal(2)).filled).toBe(0);
  });

  it('shows the result before saving, and saves under the same name', async () => {
    const file = dpgf();
    const url = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: url, revokeObjectURL: vi.fn() });
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    const onClose = vi.fn();
    await show(<FillPricesDialog bytes={file} table={parseXlsxTabular(file)} mapping={MAPPING} items={estimate(markup(10), post('9', 'Extra', 1, 5))} fileName="DPGF.xlsx" onClose={onClose} />);
    const box = document.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(box.checked).toBe(true);
    expect(document.body.textContent).toContain('Extra');
    expect(document.body.textContent).not.toMatch(/fillPrices\.|quantityUpdate\.|workspace\./);
    await act(async () => { document.querySelector<HTMLButtonElement>('.cmd-btn-primary')!.click(); });
    expect(names).toEqual(['DPGF.xlsx']);
    expect(onClose).toHaveBeenCalled();
    click.mockRestore();
  });
});

describe('what the check of #356 found', () => {
  it('leaves a row empty when the code is there with another description or unit', () => {
    const items = recalculateItems([post('1.1', 'Câble 6 mm²', 10, 1.5), { ...post('1.2', 'Onduleur <50 kW>', 2, 500), unit: 'kg' }, post('1.3', 'Câble', 80, 2)]);
    const table = parseXlsxTabular(dpgf());
    const result = fillWorkbook(dpgf(), table, ['code', 'description', 'unit', 'quantity', 'unitPrice', 'total'], items.map((i) => (i.code === '1.3' ? { ...i, unit: 'm' as const } : i)), { spreadMarkups: false });
    expect(result.issues.map((issue) => [issue.status, issue.code])).toEqual([['otherDescription', '1.1'], ['otherUnit', '1.2']]);
    const ws = lot(result.bytes);
    expect([ws.F5?.v || 0, ws.F6?.v, ws.F7.v]).toEqual([0, undefined, 2]);
  });

  it('does not swap prices between rows with the same code', () => {
    const file = dpgf((ws) => { ws.B6 = { t: 's', v: '1.1' }; });
    const items = recalculateItems([post('1.1', 'Onduleur', 2, 9000), post('1.1', 'Module', 10, 100)]);
    expect(fill(file, items).filled).toBe(0);
  });

  it('keeps four decimals below 1', () => {
    const items = recalculateItems([post('1.1', 'Module 500 Wc', 10, 0.0349)]);
    expect(lot(fill(dpgf(), items).bytes).F5.v).toBe(0.0349);
  });

  it('spreads the markups over a list without quantities, and names its rows without a match', () => {
    const file = dpgf((ws) => { for (const row of [5, 6, 7]) delete ws[`E${row}`]; });
    const items = recalculateItems([{ ...post('1.1', 'Module 500 Wc', 0, 100), quantity: null }, markup(10)]);
    const result = fillWorkbook(file, parseXlsxTabular(file), ['code', 'description', 'unit', 'quantity', 'unitPrice', 'total'], items, { spreadMarkups: true });
    expect(lot(result.bytes).F5.v).toBe(110);
    expect(result.issues.map((issue) => issue.code)).toEqual(['1.2', '1.3']);
  });

  it('fills the sheet that was chosen, and never prefers a hidden one', () => {
    const table = (lotName: string, n: number) => XLSX.utils.aoa_to_sheet([['N°', 'Désignation', 'U', 'Quantité', 'P.U. HT', 'Total HT'], ...Array.from({ length: n }, (_, i) => [`${i + 1}`, `${lotName} ${i + 1}`, 'u', 1, null, null])]);
    const wb = XLSX.utils.book_new();
    for (const [name, n] of [['Lot 1', 3], ['Lot 2', 2], ['Listes', 9]] as const) XLSX.utils.book_append_sheet(wb, table(name, n), name);
    XLSX.utils.book_set_sheet_visibility(wb, 'Listes', 1);
    const file = new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer);
    const first = parseXlsxTabular(file);
    expect([first.source?.sheet, first.otherSheets?.map((sheet) => sheet.source?.sheet)]).toEqual(['Lot 1', ['Lot 2']]);
    const result = fillWorkbook(file, first.otherSheets![0], ['code', 'description', 'unit', 'quantity', 'unitPrice', 'total'], recalculateItems([post('1', 'Lot 2 1', 1, 70)]), { spreadMarkups: false });
    const sheets = XLSX.read(result.bytes, { type: 'array' }).Sheets;
    expect([sheets['Lot 2'].E2.v, sheets['Lot 1'].E2]).toEqual([70, undefined]);
  });
});
