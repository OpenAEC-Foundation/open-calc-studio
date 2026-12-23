import { describe, expect, it } from 'vitest';
import '@/i18n/config';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { recalculateItems } from '@/services/calculation/calculator';
import { buildExportRequest } from '@/services/export/wpcalcExporter';
import { makeCostItem } from '@/services/importers/core';
import type { CostItem } from '@/types/costModel';

type Request = ReturnType<typeof buildExportRequest>;
type Row = Request['items'][number];

const RATES = { A: 64, B: 43, C: 82 };
const cents = (n: number) => Math.round(n * 100) / 100;
const chapter = () => makeCostItem({ id: 'h', rowType: 'chapter', description: 'Werk' });

/** What emit_data_row (src-tauri/src/wpcalc_export.rs) writes: aantal × (prijs + norm × tarief). */
function amountInFile(request: Request, row: Row): number {
  const rates: Record<string, number> = request.schedule.tarieven;
  return (row.quantity ?? 0) * ((row.materialPrice ?? 0) + (row.normQuantity ?? 0) * (row.labourRate ?? rates[row.tariefGroep ?? 'A'] ?? 0));
}

/** The rows the Rust side reaches: chapters at the top, their items and lines, and the lines of those items. */
function rowsInFile(request: Request): { path: string[]; row: Row }[] {
  const under = (id: string | null) => request.items.filter(i => i.parentId === id).sort((a, b) => a.sortOrder - b.sortOrder);
  return under(null).filter(i => i.rowType === 'chapter').flatMap(top => under(top.id).flatMap(child =>
    child.rowType === 'begrotingspost' || child.rowType === 'bewakingspost'
      ? under(child.id).map(row => ({ path: [top.description, child.description, row.description], row }))
      : [{ path: [top.description, child.description], row: child }]));
}
const totalInFile = (request: Request) => cents(rowsInFile(request).reduce((sum, { row }) => sum + amountInFile(request, row), 0));
const directCosts = (items: CostItem[]) => cents(items.filter(i => !i.parentId && !i.rowType.startsWith('staart_')).reduce((sum, i) => sum + i.total, 0));

describe('.calc export: amount per line', () => {
  it('gives every line the same amount in the .calc file as in the app', () => {
    const line = (id: string, fields: object) => makeCostItem({ id, parentId: 'p', rowType: 'regel', description: id, quantity: 10, ...fields });
    const schedule = createDefaultSchedule();
    const items = recalculateItems([
      chapter(),
      makeCostItem({ id: 'p', parentId: 'h', rowType: 'begrotingspost', description: 'Wand', quantity: 10 }),
      line('typed price', { normUnitPrice: 25, resourceType: 'materiaal' }),
      line('usage norm', { normUnitPrice: 100, normQuantity: 0.4, resourceType: 'materiaal' }),
      line('percentage', { unit: '%', normQuantity: 0.05, percentageBase: 'running' }),
      line('edited import', { materialPrice: 12, normUnitPrice: 15, normQuantity: 0, tariefGroep: 'A' }),
      line('direct wage', { laborPrice: 20, resourceType: 'arbeid' }),
      line('hours', { normQuantity: 0.5, tariefGroep: 'A', resourceType: 'arbeid' }),
    ], { A: 64, B: 43, C: 82 });
    const request = buildExportRequest(schedule, items);
    const inFile = Object.fromEntries(request.items.filter(i => i.rowType === 'regel').map(i => [i.description,
      cents(amountInFile(request, i))]));
    const inApp = Object.fromEntries(items.filter(i => i.rowType === 'regel').map(i => [i.description, cents(i.total)]));
    expect(inApp).toEqual({ 'typed price': 250, 'usage norm': 400, percentage: 32.5, 'edited import': 150, 'direct wage': 200, hours: 320 });
    expect(inFile).toEqual(inApp);
  });
});

describe('.calc export: three levels', () => {
  const schedule = { ...createDefaultSchedule(), name: 'Woning' };
  const row = (id: string, parentId: string | null, rowType: CostItem['rowType'], fields: Partial<CostItem> = {}) =>
    makeCostItem({ id, parentId, rowType, description: id, ...fields });

  it('holds every amount of nested chapters, loose items, own prices and sub-items', () => {
    const items = recalculateItems([
      row('los', null, 'begrotingspost', { quantity: 2, normUnitPrice: 10 }),
      row('h1', null, 'chapter'),
      row('p1', 'h1', 'begrotingspost', { quantity: 3, normUnitPrice: 20, laborPrice: 5 }),
      row('h1a', 'h1', 'chapter'),
      row('p2', 'h1a', 'begrotingspost', { quantity: 1 }),
      row('r1', 'p2', 'regel', { quantity: 4, normUnitPrice: 25 }),
      row('sub', 'p2', 'bewakingspost', { quantity: 1 }),
      row('r2', 'sub', 'regel', { quantity: 2, normQuantity: 0.5, tariefGroep: 'B' }),
      row('p3', 'h1', 'begrotingspost', { quantity: 5, materialPrice: 7 }),
      row('noot', 'p3', 'tekstregel'),
      row('p4', 'h1', 'begrotingspost', { quantity: 5, normUnitPrice: 999 }),
      row('r3', 'p4', 'regel', { quantity: 5, normUnitPrice: 2 }),
      makeStaartItem('staart_abk', 'ABK', 6, 99),
    ], RATES);
    expect(directCosts(items)).toBe(20 + 75 + 100 + 43 + 35 + 10);
    const request = buildExportRequest(schedule, items);
    expect(totalInFile(request)).toBe(directCosts(items));
    expect(rowsInFile(request).map(({ path }) => path.join(' > '))).toEqual([
      'Woning > los > los',
      'h1 > p1 > p1',
      'h1 > p3 > p3',
      'h1 > p3 > noot',
      'h1 > p4 > r3',
      'h1a > p2 > r1',
      'h1a > p2 > sub',
      'h1a > p2 > r2',
    ]);
    expect(rowsInFile(request).find(({ row: r }) => r.id === 'sub')!.row.rowType).toBe('tekstregel');
    expect(request.warnings).toHaveLength(1);
    expect(request.items.some(i => i.rowType.startsWith('staart_'))).toBe(false);
  });

  it('has no warning for an estimate that already has three levels', () => {
    const items = recalculateItems([
      row('h1', null, 'chapter'), row('p1', 'h1', 'begrotingspost', { quantity: 1 }),
      row('r1', 'p1', 'regel', { quantity: 1, normUnitPrice: 5 }), row('leeg', null, 'witregel'),
    ]);
    const request = buildExportRequest(schedule, items);
    expect(request.warnings).toEqual([]);
    expect(request.items.map(i => i.id)).toEqual(['h1', 'p1', 'r1']);
  });

  it('follows the rounding rule of the estimate (#83)', () => {
    const rounded = { ...schedule, priceRounding: { line: 2, unitPrice: 2, total: 2 } };
    const items = recalculateItems([
      row('h1', null, 'chapter'), row('p1', 'h1', 'begrotingspost', { quantity: 300 }),
      row('r1', 'p1', 'regel', { quantity: 300, normQuantity: 0.333, normUnitPrice: 1.234 }),
      row('p2', 'h1', 'begrotingspost', { quantity: 300, normUnitPrice: 1.236 }),
    ], RATES, rounded.priceRounding);
    expect(directCosts(items)).toBe(123 + 372);
    expect(totalInFile(buildExportRequest(rounded, items))).toBe(495);
  });
});
