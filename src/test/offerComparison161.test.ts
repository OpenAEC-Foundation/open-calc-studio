import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { CostItem, EstimateOffer } from '@/types/costModel';
import { compareOffers, offerComparisonTable, offerLinesFromItems } from '@/services/review/offerComparison';
import { tableFile } from '@/services/export/downloadTable';
import { projectToIfcx } from '@/services/ifcx/writeProject';
import { ifcxToProject } from '@/services/ifcx/readProject';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { fullProject } from './helpers/fullProject';

const row = (id: string, rowType: CostItem['rowType'], code: string, parentId: string | null, extra: Partial<CostItem> = {}) =>
  ({ id, rowType, code, parentId, description: `Row ${code}`, unit: 'm²', quantity: null, unitPrice: 0, total: 0, depth: 0, sortOrder: 0, ...extra }) as CostItem;

/** Two chapters; code 02 exists under both, 03 only once. */
const estimate = [
  row('c1', 'chapter', '01', null),
  row('i1', 'begrotingspost', '02', 'c1', { quantity: 10, unitPrice: 5, total: 50 }),
  row('i2', 'begrotingspost', '03', 'c1', { quantity: 4, unit: 'm³', unitPrice: 20, total: 80 }),
  row('c2', 'chapter', '05', null),
  row('i3', 'begrotingspost', '02', 'c2', { quantity: 2, unitPrice: 6, total: 12 }),
  row('t1', 'tekstregel', '', 'c2'),
];

const offer = (id: string, lines: EstimateOffer['lines']): EstimateOffer => ({ id, name: `${id}.bc3`, lines });

describe('offer comparison (#161)', () => {
  it('prices every offer on the estimate quantities and matches a repeated code by its chapter', () => {
    const a = offer('a', [
      { code: '02', path: '01', unit: 'm²', quantity: 12, price: 4 },
      { code: '02', path: '05', unit: 'm²', quantity: 2, price: 7 },
      { code: '03', path: 'X', unit: 'm3', quantity: 4, price: 25 },
    ]);
    const result = compareOffers(estimate, [a]);
    expect(result.rows.map(r => r.item.id)).toEqual(['i1', 'i2', 'i3']);
    // Estimate quantity 10, not the offered 12.
    expect(result.rows[0].cells[0]).toMatchObject({ status: 'ok', amount: 40 });
    // 03 is unique in the estimate: the code is enough, and m3 is m³.
    expect(result.rows[1].cells[0]).toMatchObject({ status: 'ok', amount: 100 });
    expect(result.rows[2].cells[0]).toMatchObject({ status: 'ok', amount: 14 });
    expect(result.totals).toEqual([{ amount: 154, exceptions: 0 }]);
    expect(result.estimateTotal).toBe(142);
  });

  it('reports missing, other-unit and ambiguous lines and leaves them out of the total', () => {
    const b = offer('b', [
      { code: '02', path: 'other', unit: 'm²', quantity: null, price: 4 },
      { code: '03', path: '01', unit: 'st', quantity: null, price: 9 },
    ]);
    const c = offer('c', [
      { code: '02', path: '01', unit: '', quantity: null, price: 1 },
      { code: '02', path: '05', unit: '', quantity: null, price: 1 },
      { code: '03', path: '01', unit: '', quantity: null, price: null },
    ]);
    const result = compareOffers(estimate, [b, c]);
    expect(result.rows.map(r => r.cells[0].status)).toEqual(['ambiguous', 'unit', 'ambiguous']);
    expect(result.rows.map(r => r.cells[1].status)).toEqual(['ok', 'missing', 'ok']);
    expect(result.totals).toEqual([{ amount: 0, exceptions: 3 }, { amount: 12, exceptions: 1 }]);
    expect(result.lowest).toBe(-1);
  });

  it('marks the lowest complete offer', () => {
    const lines = (price: number) => [{ code: '02', path: '01', unit: '', quantity: null, price }, { code: '02', path: '05', unit: '', quantity: null, price },
      { code: '03', path: '01', unit: '', quantity: null, price }];
    expect(compareOffers(estimate, [offer('x', lines(3)), offer('y', lines(2))]).lowest).toBe(1);
  });

  it('turns an imported estimate into offer lines with their chapter path', () => {
    expect(offerLinesFromItems(estimate)).toEqual([
      { code: '02', path: '01', unit: 'm²', quantity: 10, price: 5 },
      { code: '03', path: '01', unit: 'm³', quantity: 4, price: 20 },
      { code: '02', path: '05', unit: 'm²', quantity: 2, price: 6 },
    ]);
  });

  it('writes the comparison as a spreadsheet that reads back', async () => {
    const offers = [offer('a', [{ code: '03', path: '01', unit: 'm³', quantity: 3, price: 25 }])];
    const rows = offerComparisonTable(compareOffers(estimate, offers), offers, {
      path: 'Chapter', code: 'Code', description: 'Description', unit: 'Unit', quantity: 'Quantity', estimate: 'Estimate',
      offeredQuantity: 'Offered', price: 'Price', amount: 'Amount', total: 'Total', status: status => `[${status}]`,
    });
    expect(rows[0]).toEqual(['Chapter', 'Code', 'Description', 'Unit', 'Quantity', 'Estimate', 'a.bc3 · Offered', 'a.bc3 · Price', 'a.bc3 · Amount']);
    expect(rows[1].slice(-3)).toEqual([null, null, '[missing]']);
    expect(rows[2].slice(-3)).toEqual([3, 25, 100]);
    expect(rows[rows.length - 1]).toEqual(['Total', '', '', '', null, 142, null, null, 100]);

    const book = XLSX.read(await tableFile(rows, 'xlsx', 'Compare offers'), { type: 'array' });
    expect(book.SheetNames).toEqual(['Compare offers']);
    expect(XLSX.utils.sheet_to_json(book.Sheets['Compare offers'], { header: 1 })[2]).toEqual(['01', '03', 'Row 03', 'm³', 4, 80, 3, 25, 100]);

    const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await tableFile([['Código', 'Importe'], ['02', 1.5]], 'csv'));
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.slice(1).trim().split(/\r?\n/)).toEqual(['Código,Importe', '02,1.5']);
  });

  it('keeps the offers and the chosen one in the project file', () => {
    const project = fullProject();
    const back = ifcxToProject(JSON.stringify(projectToIfcx(project)))!;
    expect(back.schedule.offers).toEqual(project.schedule.offers);
    expect(back.schedule.offers?.[0].chosen).toBe(true);
  });

  it('keeps the offers in a native .ifcCalc file too', () => {
    const project = fullProject();
    const back = deserializeProject(serializeProject(project.schedule, project.items));
    expect(back.schedule.offers).toEqual(project.schedule.offers);
  });
});
