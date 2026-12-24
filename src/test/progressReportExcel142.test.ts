// Issue #142: the report "Stand van het werk" as an Excel file. Same rows and
// figures as the PDF, with real numbers the client can calculate on.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { useAppStore } from '@/state/appStore';
import { getReportContext } from '@/i18n/reportI18n';
import { progressReportFor } from '@/services/print/progressReportRequest';
import {
  progressReportFileName, progressReportSheet, progressReportWorkbook, saveProgressReportExcel,
} from '@/services/export/progressReportExporter';
import { makeCostItem } from '@/services/importers/core';
import type { CostItem, ExecutionData } from '@/types/costModel';

const s = () => useAppStore.getState();
const initial = useAppStore.getState();

/** Chapter 21 with two posts: 100 m² at 50 and 10 m² at 200, 7000 in direct costs and no markups. */
function sampleItems(): CostItem[] {
  return [
    makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'a', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: 50 }),
    makeCostItem({ id: 'b', code: '21.20', description: 'Vloer beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10 }),
    makeCostItem({ id: 'b1', description: 'Beton', rowType: 'regel', depth: 2, parentId: 'b', quantity: 10, normQuantity: 0, normUnitPrice: 200 }),
  ];
}

const twoTerms: ExecutionData = {
  terms: [
    { id: 't1', number: 1, description: 'ruwbouw', periodStart: '2026-10-01', periodEnd: '2026-10-31', quantities: { a: 40 } },
    { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: { a: 25, b: 5 } },
  ],
};

describe('report "Stand van het werk" as Excel (issue #142)', () => {
  beforeEach(() => {
    useAppStore.setState(initial, true);
    const { settings, setSettings } = useAppStore.getState();
    setSettings({ ...settings, reportLocale: 'nl' });
    s().addDocument({ id: 'issue-142-excel', items: sampleItems() });
    s().setSchedule({ projectName: 'Woning: Dijkstraat 4', execution: twoTerms });
  });

  const report = () => progressReportFor('standvanhetwerk', s().items, s().schedule)!;

  it('the sheet has the heading, the columns of the report, the lines and both totals', async () => {
    const ctx = await getReportContext();
    const sheet = progressReportSheet(report(), ctx, 'Woning Dijkstraat');
    expect(sheet.rows.slice(0, 3)).toEqual([['Stand van het werk'], ['Woning Dijkstraat'], ['Termijn 2 · t/m 30 november 2026']]);
    expect(sheet.rows[sheet.headerRow]).toEqual(['Code', 'Omschrijving', 'Begroot', 'Hoev. gereed', 'Eh.', 'Vorige termijnen', 'Deze termijn', 'Totaal gereed', '% gereed']);
    // Post a: 5000 budgeted, 2000 before, 1250 now, 3250 in total, 65%. Posts sit one level in.
    expect(sheet.rows[sheet.headerRow + 1]).toEqual(['21', 'BETONWERK', 7000, null, null, 2000, 2250, 4250, expect.closeTo(4250 / 7000, 6)]);
    expect(sheet.rows[sheet.headerRow + 2]).toEqual(['21.10', '  Wand beton', 5000, 65, 'm²', 2000, 1250, 3250, 0.65]);
    expect(sheet.rows[sheet.headerRow + 3]).toEqual(['21.20', '  Vloer beton', 2000, 5, 'm²', 0, 1000, 1000, 0.5]);
    expect(sheet.rows[sheet.headerRow + 4]).toEqual(['', 'Totaal · Directe kosten', 7000, null, null, 2000, 2250, 4250, expect.closeTo(4250 / 7000, 6)]);
    expect(sheet.rows[sheet.lastFigureRow].slice(0, 3)).toEqual(['', 'Aanneemsom excl. BTW', 7000]);
    expect(String(sheet.rows[sheet.rows.length - 1][0])).toContain('zonder opslagen');
  });

  it('at contract sum level there is one total, in whole cents', async () => {
    s().setReportProgressAtContract(true);
    s().setSchedule({ contract: { contractor: '', contractNumber: '', contractSum: 8000.01, retentionPercent: 0, advancePayment: 0 } });
    const sheet = progressReportSheet(report(), await getReportContext(), '');
    const total = sheet.rows[sheet.lastFigureRow];
    expect(total.slice(0, 3)).toEqual(['', 'Aanneemsom excl. BTW', 8000.01]);
    expect(sheet.rows.filter((row) => row[1] === 'Aanneemsom excl. BTW')).toHaveLength(1);
    for (const row of sheet.rows.slice(sheet.headerRow + 1, sheet.lastFigureRow + 1)) {
      for (const value of [row[2], row[5], row[6], row[7]]) expect(Math.abs((value as number) * 100 - Math.round((value as number) * 100))).toBeLessThan(1e-6);
    }
    expect(String(sheet.rows[sheet.rows.length - 1][0])).toContain('aanneemsom');
  });

  it('with agreed extra work the sum is called the one after changes, at both levels (issue #46)', async () => {
    const order = { id: 'v1', number: 'MW-01', description: 'Extra raam', amount: 500 };
    const ctx = await getReportContext();
    const totals = () => { const sheet = progressReportSheet(report(), ctx, ''); return sheet.rows.slice(sheet.headerRow + 1, sheet.lastFigureRow + 1).filter(row => /^(Totaal|Aanneemsom)/.test(String(row[1]))).map(row => row.slice(1, 3)); };
    s().setSchedule({ execution: { ...twoTerms, variations: [order] } });
    expect(totals()).toEqual([['Totaal · Directe kosten', 7000], ['Aanneemsom excl. BTW', 7000]]);
    s().setSchedule({ execution: { ...twoTerms, variations: [{ ...order, approvedOn: '2026-11-10' }] } });
    expect(totals()).toEqual([['Totaal · Directe kosten', 7000], ['Aanneemsom na wijzigingen', 7500]]);
    s().setReportProgressAtContract(true);
    expect(totals()).toEqual([['Aanneemsom na wijzigingen', 7500]]);
  });

  it('the workbook opens again with numbers, an amount notation and a percentage', async () => {
    const ctx = await getReportContext();
    const bytes = await progressReportWorkbook(report(), ctx, 'Woning Dijkstraat');
    const book = XLSX.read(bytes, { type: 'array', cellNF: true });
    expect(book.SheetNames).toEqual(['Stand van het werk']);
    const ws = book.Sheets[book.SheetNames[0]];
    const row = progressReportSheet(report(), ctx, 'Woning Dijkstraat').headerRow + 2; // post a
    const cell = (c: number) => ws[XLSX.utils.encode_cell({ r: row, c })];
    expect(cell(0)).toMatchObject({ t: 's', v: '21.10' });
    expect(cell(2)).toMatchObject({ t: 'n', v: 5000, z: '#,##0.00' });
    // The quantity keeps the decimals of the project: two at least, three at most.
    expect(cell(3)).toMatchObject({ t: 'n', v: 65, z: '#,##0.00#' });
    expect(cell(4)).toMatchObject({ t: 's', v: 'm²' });
    expect(cell(7)).toMatchObject({ t: 'n', v: 3250, z: '#,##0.00' });
    expect(cell(8)).toMatchObject({ t: 'n', v: 0.65, z: '0.0%' });
  });

  it('a post without a budgeted amount has an empty share, not 0%', async () => {
    const empty = makeCostItem({ id: 'c', code: '21.30', description: 'Stelpost', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'st', quantity: 0 });
    s().addDocument({ id: 'issue-142-excel-empty', items: [...sampleItems(), empty] });
    s().setSchedule({ execution: twoTerms });
    const ctx = await getReportContext();
    const sheet = progressReportSheet(report(), ctx, '');
    const line = sheet.rows.find((row) => row[0] === '21.30')!;
    expect(line[8]).toBeNull();
    const ws = XLSX.read(await progressReportWorkbook(report(), ctx, ''), { type: 'array' }).Sheets['Stand van het werk'];
    expect(ws[XLSX.utils.encode_cell({ r: sheet.rows.indexOf(line), c: 8 })]).toBeUndefined();
  });

  it('the file is named after the project, the report and the term', async () => {
    const ctx = await getReportContext();
    expect(progressReportFileName(report(), ctx, 'Woning: Dijkstraat 4/6')).toBe('Woning Dijkstraat 4 6 - Stand van het werk 2.xlsx');
    expect(progressReportFileName(report(), ctx, '')).toBe('Stand van het werk 2.xlsx');
  });

  it('saving hands the browser one file of the chosen term, and says so when there is no term', async () => {
    if (!URL.createObjectURL) URL.createObjectURL = () => '';
    if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};
    const made = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:state-of-the-work');
    const names: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    try {
      s().setReportTermId('t1');
      expect(await saveProgressReportExcel(s().schedule, s().items)).toEqual({ saved: true });
      expect(names).toEqual(['Woning Dijkstraat 4 - Stand van het werk 1.xlsx']);
      expect((made.mock.calls[0][0] as Blob).size).toBeGreaterThan(1000);

      s().setSchedule({ execution: undefined });
      expect(await saveProgressReportExcel(s().schedule, s().items)).toEqual({ saved: false, reason: 'Er is nog geen termijn. Maak er een in Uitvoering.' });
      expect(names).toHaveLength(1);
    } finally {
      made.mockRestore();
      click.mockRestore();
    }
  });
});
