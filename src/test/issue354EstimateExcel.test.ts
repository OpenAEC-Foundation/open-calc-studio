import { beforeEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import i18next from '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import { makeReportContext, getReportContext } from '@/i18n/reportI18n';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { recalculateItems } from '@/services/calculation/calculator';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { makeCostItem } from '@/services/importers/core';
import { estimateSheet, estimateWorkbook, exportEstimateExcel, type AmountCell } from '@/services/export/estimateExcelExporter';
import type { CostItem } from '@/types/costModel';

let order = 0;
const item = (partial: Partial<CostItem> & Pick<CostItem, 'rowType'>) => makeCostItem({ sortOrder: order++, ...partial });
const post = (id: string, parentId: string | null, quantity: number | null, materialPrice: number, unit: CostItem['unit'] = 'st') =>
  item({ id, code: id, description: `Post ${id}`, rowType: 'begrotingspost', parentId, depth: parentId ? 1 : 0, quantity, materialPrice, unit });
const chapter = (id: string, parentId: string | null = null) => item({ id, code: id, description: `Lot ${id}`, rowType: 'chapter', parentId, depth: parentId ? 1 : 0 });
const tail = (rowType: CostItem['rowType'], description: string, staartPercentage: number, extra: Partial<CostItem> = {}) =>
  item({ rowType, description, staartPercentage, ...extra });
const schedule = () => ({ ...createDefaultSchedule(), name: 'Centrale PV', projectName: 'Centrale PV', client: 'Client SARL', currency: 'EUR' });

/** Works the formulas of a sheet out again, as Excel does after a change; it does not read the stored results. */
function evaluate(ws: XLSX.WorkSheet, address: string): number {
  const cell = ws[address] as XLSX.CellObject | undefined;
  if (!cell) return 0;
  if (!cell.f) return typeof cell.v === 'number' ? cell.v : 0;
  const js = cell.f
    .replace(/([A-Z])(\d+):\1(\d+)/g, (_, col: string, from: string, to: string) => Array.from({ length: +to - +from + 1 }, (_v, i) => `${col}${+from + i}`).join(','))
    .replace(/\b([A-F])(\d+)\b/g, (ref) => `V("${ref}")`).replace(/ROUND/g, 'R').replace(/SUM/g, 'S');
  return Function('V', 'S', 'R', `return ${js}`)((ref: string) => evaluate(ws, ref),
    (...n: number[]) => n.reduce((a, b) => a + b, 0), (n: number, d: number) => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d) as number;
}
const rowOf = (ws: XLSX.WorkSheet, text: string) => {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true });
  const index = rows.findIndex((row) => String(row[1] ?? '').startsWith(text));
  expect(index, text).toBeGreaterThan(-1);
  return index + 1;
};

beforeEach(async () => { order = 0; await i18next.changeLanguage('en'); useAppStore.getState().updateSettings?.({ reportLocale: 'auto' }); });

describe('estimate as a general Excel file (#354)', () => {
  const items = () => recalculateItems([
    chapter('1'), post('1.1', '1', 556, 95.5), post('1.2', '1', 1200.5, 2.35, 'm'),
    chapter('2'), chapter('2.1', '2'), post('2.1.1', '2.1', 2, 650, 'dgn'), post('2.2', '2', 1, 900, 'ls'),
    tail('staart_ak', 'Frais généraux', 8), tail('staart_wr', 'Bénéfice', 5, { staartBasis: 'kostprijs' }), tail('staart_btw', 'TVA', 20),
  ]);

  it('is in French with a French interface: headings, units and totals', async () => {
    await i18next.changeLanguage('fr');
    const ctx = await getReportContext('auto');
    const ws = XLSX.read(await estimateWorkbook(schedule(), items(), ctx), { type: 'array' }).Sheets;
    const text = JSON.stringify(XLSX.utils.sheet_to_json(Object.values(ws)[0], { header: 1 }));
    for (const word of ['Devis', 'Désignation', 'Quantité', 'Unité', 'Prix unitaire', 'Montant', 'Sous-total', 'Total HT', 'Total TTC', '"j"']) expect(text).toContain(word);
    for (const word of ['Omschrijving', 'Hoeveelheid', 'Totaal', '"st"', '"dgn"']) expect(text).not.toContain(word);
  });

  it('has formulas that work out to the totals of the estimate', async () => {
    const list = items();
    const ws = Object.values(XLSX.read(await estimateWorkbook(schedule(), list, makeReportContext('en')), { type: 'array', cellFormula: true }).Sheets)[0];
    const totals = estimateTotals(list);
    const first = rowOf(ws, 'Post 1.1');
    expect(ws[`F${first}`].f).toBe(`C${first}*E${first}`);
    for (const [label, value] of [['Subtotal 1 ', list.find((i) => i.id === '1')!.total], ['Subtotal 2 ', list.find((i) => i.id === '2')!.total],
      ['Total excl', totals.excl], ['Total incl', totals.incl]] as const) {
      const address = `F${rowOf(ws, label)}`;
      expect(ws[address].f, label).toBeTruthy();
      expect(evaluate(ws, address), label).toBeCloseTo(value, 6);
      expect(ws[address].v, label).toBeCloseTo(value, 6);
    }
    // A subchapter counts once: the chapter adds its subtotal, not the items below it again.
    expect(evaluate(ws, `F${rowOf(ws, 'Subtotal 2 ')}`)).toBeCloseTo(2200, 6);
    expect(ws[`F${rowOf(ws, 'TVA')}`].f).toBeTruthy();
    // Another quantity moves the total along, as the client expects.
    ws[`C${first}`].v = 557;
    expect(evaluate(ws, `F${rowOf(ws, 'Total excl')}`)).toBeGreaterThan(totals.excl);
  });

  it('writes the amount itself where no formula gives it', () => {
    const list = items();
    const odd = list.map((i) => (i.id === '1.1' ? { ...i, total: i.total + 10 } : i));
    const { rows } = estimateSheet(schedule(), odd, makeReportContext('en'));
    const cell = rows.find((row) => row[0] === '1.1')![5] as AmountCell;
    expect(cell).toEqual({ value: odd.find((i) => i.id === '1.1')!.total });
  });

  it('leaves out tax and markups that are not there', () => {
    const list = recalculateItems([post('1', null, 2, 10), tail('staart_ak', 'Overheads', 0), tail('staart_btw', 'VAT', 0)]);
    const labels = estimateSheet(schedule(), list, makeReportContext('en')).rows.map((row) => row[1]);
    expect(labels.filter((label) => label === 'Overheads' || label === 'VAT' || String(label).startsWith('Total incl'))).toEqual([]);
    expect(labels.some((label) => String(label).startsWith('Total excl'))).toBe(true);
  });

  it('keeps the lines of an item inside, and text starting with = as text', async () => {
    const list = recalculateItems([
      { ...post('1', null, 2, 0), description: '=1+1' },
      item({ id: 'r', rowType: 'regel', parentId: '1', depth: 1, description: 'Own cost', quantity: 2, normUnitPrice: 40 }),
    ]);
    const bytes = await estimateWorkbook(schedule(), list, makeReportContext('en'));
    const ws = Object.values(XLSX.read(bytes, { type: 'array', cellFormula: true }).Sheets)[0];
    expect(JSON.stringify(XLSX.utils.sheet_to_json(ws, { header: 1 }))).not.toContain('Own cost');
    const cell = ws[`B${rowOf(ws, '=1+1')}`];
    expect(cell.t).toBe('s');
    expect(cell.f).toBeUndefined();
  });

  it('keeps two tax rates as formulas, so a new quantity moves the right one', async () => {
    const list = recalculateItems([
      { ...chapter('1'), btwTarief: 'laag' }, post('1.1', '1', 10, 100), chapter('2'), post('2.1', '2', 5, 300),
      tail('staart_ak', 'Frais', 10), tail('staart_btw', 'Btw hoog:', 20), tail('staart_btw_laag', 'Btw laag:', 10),
    ]);
    const ws = Object.values(XLSX.read(await estimateWorkbook(schedule(), list, makeReportContext('en')), { type: 'array', cellFormula: true }).Sheets)[0];
    const end = `F${rowOf(ws, 'Total incl')}`;
    expect(evaluate(ws, end)).toBeCloseTo(1100 * 1.1 + 1650 * 1.2, 6);
    ws[`C${rowOf(ws, 'Post 1.1')}`].v = 20;
    expect(evaluate(ws, end)).toBeCloseTo(2200 * 1.1 + 1650 * 1.2, 6);
    expect(JSON.stringify(XLSX.utils.sheet_to_json(ws, { header: 1 }))).not.toMatch(/Btw/);
  });

  it('names the file after the estimate, without characters a file name cannot have', async () => {
    const { fileName } = await exportEstimateExcel({ ...schedule(), name: 'Toiture 3/4' }, items());
    expect(fileName).toMatch(/^Toiture 3 4 - .+\.xlsx$/);
  });
});
