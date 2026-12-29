// #291: resource list, largest items and costs per chapter, for every country.
import { describe, expect, it } from 'vitest';
import { makeReportContext } from '@/i18n/reportI18n';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { getKostprijs, recalculateItems } from '@/services/calculation/calculator';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { makeCostItem } from '@/services/importers/core';
import { printHtmlNow } from '@/services/print/printService';
import { projectDocumentFor } from '@/services/print/reportRequest';
import { floorAreaOf, largestItems, resourceTotals } from '@/services/report/costOverviews';
import { buildProjectDocument, type ProjectDocument } from '@/services/report/projectDocuments';
import type { ProjectDocumentView } from '@/services/report/projectDocumentViews';
import type { CostItem, CostSchedule, RowType } from '@/types/costModel';

const OVERVIEWS = ['listadoRecursos', 'largestItems', 'chapterCosts'] as const;
const row = (rowType: RowType, id: string, parentId: string | null, fields: Partial<CostItem> = {}) =>
  makeCostItem({ rowType, id, parentId, description: id, ...fields });
const post = (id: string, parentId: string | null, price: number, fields: Partial<CostItem> = {}) =>
  row('begrotingspost', id, parentId, { quantity: 1, materialPrice: price, ...fields });
const material = (id: string, parentId: string, quantity: number, price: number, fields: Partial<CostItem> = {}) =>
  row('regel', id, parentId, { quantity, normUnitPrice: price, resourceType: 'materiaal', ...fields });

/** Direct costs 900: 753 in chapter 01 (500 of it in a sub-chapter), 130 in chapter 02 and a loose item of 17. */
function estimate(): CostItem[] {
  return recalculateItems([
    row('chapter', 'Ruwbouw', null, { code: '01' }),
    row('begrotingspost', 'Wand', 'Ruwbouw', { code: '01.01', quantity: 10 }),
    row('regel', 'Timmerman', 'Wand', { quantity: 4, unit: 'uur', normUnitPrice: 50, resourceType: 'arbeid' }),
    material('Hout', 'Wand', 3, 10),
    row('regel', 'Klein materiaal', 'Wand', { quantity: 10, normQuantity: 0.1, percentageBase: 'running', unit: '%' }),
    row('chapter', 'Fundering', 'Ruwbouw', { code: '01.1' }),
    post('Beton', 'Fundering', 100, { quantity: 5 }),
    row('chapter', 'Afbouw', null, { code: '02' }),
    row('begrotingspost', 'Schilderwerk', 'Afbouw', { quantity: 1 }),
    row('regel', 'Schilder', 'Schilderwerk', { quantity: 1, normUnitPrice: 100, resourceType: 'onderaannemer' }),
    material('Hout 2', 'Schilderwerk', 2, 10, { description: 'Hout' }),
    material('Lijm', 'Schilderwerk', 1, 10),
    post('Stelpost', null, 17),
    row('staart_abk', 'Algemene bedrijfskosten', null, { staartPercentage: 10 }),
  ]);
}

const schedule = (fields: Partial<CostSchedule> = {}): CostSchedule => ({ ...createDefaultSchedule(), country: 'NL', ...fields });
const build = (view: ProjectDocumentView, items: CostItem[], fields: Partial<CostSchedule> = {}) =>
  buildProjectDocument(view, items, schedule(fields), makeReportContext('nl', 'NL'));
const cells = (doc: ProjectDocument) => doc.rows.map((r) => r.cells);
const last = (doc: ProjectDocument) => doc.rows.filter((r) => r.kind === 'grandTotal')[0];
const amountOf = (doc: ProjectDocument) => last(doc).cells[doc.columns.findIndex((c) => c.key === 'amount')];

describe('overviews for every country (#291)', () => {
  it('all add up to the direct costs of the grid, without the markups', () => {
    const items = estimate();
    expect(getKostprijs(items)).toBeCloseTo(900, 8);
    for (const view of OVERVIEWS) {
      const doc = build(view, items);
      expect(amountOf(doc), view).toBe('900,00');
      expect(last(doc).cells, view).toContain('Totaal directe kosten');
      expect(doc.rows.every((r) => r.cells.length === doc.columns.length), view).toBe(true);
    }
  });

  it('largest items: from large to small with share and cumulative share', () => {
    const doc = build('largestItems', estimate());
    expect(doc.title).toBe('Grootste posten');
    expect(cells(doc)).toEqual([
      ['', 'Beton', '500,00', '55,56', '55,56'],
      ['01.01', 'Wand', '253,00', '28,11', '83,67'],
      ['', 'Schilderwerk', '130,00', '14,44', '98,11'],
      ['', 'Stelpost', '17,00', '1,89', '100,00'],
      ['', 'Totaal directe kosten', '900,00', '', ''],
    ]);
  });

  it('costs per chapter: amount and share, with the sub-chapters and the loose items', () => {
    const doc = build('chapterCosts', estimate());
    expect(doc.title).toBe('Kosten per hoofdstuk');
    expect(doc.columns.map((c) => c.key)).toEqual(['code', 'description', 'amount', 'percent']);
    expect(cells(doc)).toEqual([
      ['01', 'Ruwbouw', '753,00', '83,67'],
      ['01.1', 'Fundering', '500,00', '55,56'],
      ['02', 'Afbouw', '130,00', '14,44'],
      ['', 'Posten zonder hoofdstuk', '17,00', '1,89'],
      ['', 'Totaal directe kosten', '900,00', ''],
    ]);
  });

  it('costs per chapter: the amount per m² only when the floor area is filled in', async () => {
    const area = (value: number | null) => ({ projectProperties: [{ id: 'bvo', name: 'BVO', value, unit: 'm²', isDefault: true }] });
    expect(floorAreaOf(area(null))).toBeNull();
    expect(floorAreaOf(area(0))).toBeNull();
    expect(floorAreaOf({})).toBeNull();
    expect(build('chapterCosts', estimate(), area(0)).columns).toHaveLength(4);
    const doc = build('chapterCosts', estimate(), area(100));
    expect(doc.columns[4]).toMatchObject({ key: 'perArea', label: 'Per m²' });
    expect(cells(doc).map((r) => r[4])).toEqual(['7,53', '5,00', '1,30', '0,17', '9,00', '', '']);
    expect(cells(doc)[6][1]).toBe('Bruto vloeroppervlak (BVO): 100 m²');
    // The PDF request gets the floor area too.
    const pdf = await projectDocumentFor('chapterCosts', estimate(), schedule(area(100)));
    expect(pdf?.columns).toHaveLength(5);
  });

  it('resource list: what is not a resource is on one line of its own', () => {
    const doc = build('listadoRecursos', estimate());
    expect(cells(doc).map((r) => [r[2], r[3], r[5]])).toEqual([
      ['Loon', '', ''], ['Timmerman', '4,00', '200,00'], ['Totaal Loon', '', '200,00'],
      ['Materiaal', '', ''], ['Hout', '5,00', '50,00'], ['Lijm', '1,00', '10,00'], ['Totaal Materiaal', '', '60,00'],
      ['Overige middelen', '', ''], ['Schilder', '1,00', '100,00'], ['Totaal Overige middelen', '', '100,00'],
      ['Totaal middelen', '', '360,00'],
      // 500 + 17 on the items themselves and 23 of the percentage line.
      ['Prijs op de post zelf en opslagregels', '', '540,00'],
      ['Totaal directe kosten', '', '900,00'],
    ]);
  });

  it('resources without a code: together with the same description, apart without any name', () => {
    const items = recalculateItems([
      row('begrotingspost', 'p', null, { quantity: 1 }),
      material('a', 'p', 1, 10, { description: 'Zand' }), material('b', 'p', 2, 10, { description: 'Zand' }),
      material('c', 'p', 1, 10, { description: 'Grind' }), material('d', 'p', 1, 12, { description: 'Zand' }),
      material('e', 'p', 1, 10, { description: '' }), material('f', 'p', 1, 10, { description: '' }),
    ]);
    expect(resourceTotals(items).map((r) => [r.description, r.price, r.quantity])).toEqual([
      ['Zand', 10, 3], ['Grind', 10, 1], ['Zand', 12, 1], ['', 10, 1], ['', 10, 1],
    ]);
  });

  it('puts a difference by rounding on its own line, so the paper adds up to the grid', () => {
    const third = 1 / 3;
    const items = recalculateItems(['a', 'b', 'c'].flatMap((id) => [row('chapter', `h${id}`, null), post(id, `h${id}`, third)]));
    for (const view of ['largestItems', 'chapterCosts'] as const) {
      const doc = build(view, items);
      expect(cells(doc).map((r) => r[2]), view).toEqual(['0,33', '0,33', '0,33', '0,01', '1,00']);
      expect(doc.rows[3].cells[1], view).toBe('Afronding');
    }
  });

  it('a line with material and wage follows the rounded amount of the grid (#83)', () => {
    const items = recalculateItems([
      row('begrotingspost', 'p', null, { quantity: 3 }), material('m', 'p', 3, 1.111, { laborPrice: 2.222 }),
    ], undefined, { line: 2, unitPrice: 2, total: 2 });
    expect(getKostprijs(items)).toBeCloseTo(9.99, 8);
    expect(resourceTotals(items).reduce((sum, r) => sum + r.amount, 0)).toBeCloseTo(9.99, 8);
    expect(amountOf(build('listadoRecursos', items))).toBe('9,99');
  });

  it('counts the chosen variant only', () => {
    const items = recalculateItems([...estimate(), post('Alleen in B', null, 1000, { branchId: 'b' })]);
    const own = schedule({ branchesEnabled: true, activeBranchId: 'main',
      branches: [{ id: 'main', parentId: null, name: 'Main' }, { id: 'b', parentId: 'main', name: 'B' }] });
    const chosen = variantCalculatedItems(items, own);
    for (const view of OVERVIEWS) {
      expect(amountOf(build(view, chosen)), view).toBe('900,00');
      const html = printHtmlNow(own, items, view, true, undefined, 'portrait', 'A4');
      expect(html, view).not.toContain('Alleen in B');
      expect(html, view).toContain('pd-grandTotal');
      expect(printHtmlNow({ ...own, activeBranchId: 'b' }, items, view), view).toMatch(/1[.,]900[.,]00/);
    }
  });

  it('gives a readable page for a total of zero and for an empty estimate', () => {
    const zero = recalculateItems([row('chapter', 'h', null), post('a', 'h', 100), post('b', 'h', -100)]);
    expect(largestItems(zero.slice(1)).map((r) => [r.share, r.cumulative])).toEqual([[null, null], [null, null]]);
    expect(cells(build('largestItems', zero))).toEqual([
      ['', 'a', '100,00', '', ''], ['', 'b', '-100,00', '', ''], ['', 'Totaal directe kosten', '0,00', '', ''],
    ]);
    expect(cells(build('chapterCosts', zero))).toEqual([['', 'h', '0,00', ''], ['', 'Totaal directe kosten', '0,00', '']]);
    for (const view of OVERVIEWS) {
      expect(JSON.stringify(build(view, zero)), view).not.toMatch(/NaN|Infinity|∞/);
      const doc = build(view, []);
      expect(doc.rows, view).toEqual([]);
      expect(doc.empty, view).toBeTruthy();
    }
  });
});
