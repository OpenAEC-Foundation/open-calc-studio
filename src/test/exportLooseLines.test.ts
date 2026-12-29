import { describe, expect, it } from 'vitest';
import '@/i18n/config';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { recalculateItems } from '@/services/calculation/calculator';
import { buildBc3 } from '@/services/export/bc3Exporter';
import { buildInschrijfstaatRows } from '@/services/export/inschrijfstaatExporter';
import { exportCuf, exportOnlv, exportRsx, exportTradxml } from '@/services/exporters';
import { looseLinesAsItems } from '@/services/exporters/looseLines';
import { importBc3 } from '@/services/importers/bc3Importer';
import { makeCostItem } from '@/services/importers/core';
import { importCuf } from '@/services/importers/cufImporter';
import { importOnlv } from '@/services/importers/onlvImporter';
import { importRsx } from '@/services/importers/rsxImporter';
import { importTradxml } from '@/services/importers/tradxmlImporter';
import type { ImportResult } from '@/services/importers/types';
import type { CostItem } from '@/types/costModel';

/** A .calc import makes calculation lines directly under a chapter (wpcalcImporter findParentId). */

const schedule = { ...createDefaultSchedule(), name: 'Test' };

const formats: [string, (items: CostItem[]) => ImportResult][] = [
  ['TradXML', items => importTradxml(exportTradxml({ schedule, items }).xml)],
  ['CUF', items => importCuf(exportCuf({ schedule, items }).xml)],
  ['RSX', items => importRsx(exportRsx({ schedule, items }).xml)],
  ['ONLV', items => importOnlv(exportOnlv({ schedule, items }).xml)],
  ['BC3', items => importBc3(buildBc3(schedule, items))],
];

/** One row of 10 × 25 in a chapter: its amount after export and import, or null when the row is gone. */
function amountAfter(rowType: 'begrotingspost' | 'regel', roundTrip: (items: CostItem[]) => ImportResult): number | null {
  const items = recalculateItems([
    makeCostItem({ id: 'h', rowType: 'chapter', code: '01', description: 'Grondwerk' }),
    makeCostItem({ id: 'r', parentId: 'h', rowType, code: '02', description: 'Zand storten', unit: 'm³', quantity: 10, normUnitPrice: 25 }),
  ]);
  expect(items[1].total).toBe(250);
  const back = roundTrip(items);
  const row = recalculateItems(back.items, undefined, back.schedule.priceRounding).find(i => i.description === 'Zand storten');
  return row ? Math.round(row.total * 100) / 100 : null;
}

describe('a calculation line directly under a chapter', () => {
  it.each(formats)('keeps its amount through %s', (_name, roundTrip) => {
    expect(amountAfter('begrotingspost', roundTrip)).toBe(250); // the same row as an item works
    expect(amountAfter('regel', roundTrip)).toBe(250);
  });

  it('is a row with its own unit price in the tender schedule, also without a chapter', () => {
    const line = (id: string, parentId: string | null) => makeCostItem({ id, parentId, rowType: 'regel', description: id, quantity: 10, normUnitPrice: 25 });
    const items = recalculateItems([makeCostItem({ id: 'h', rowType: 'chapter', description: 'Grondwerk' }), line('in', 'h'), line('los', null)]);
    const rows = buildInschrijfstaatRows(schedule, items);
    for (const id of ['in', 'los']) expect(rows.find(row => row[3] === id)?.slice(7, 9)).toEqual([25, 250]);
    expect(rows[rows.length - 1][8]).toBe(500);
  });

  it('keeps its price when it has no quantity, and leaves lines under an item alone', () => {
    const items = recalculateItems([
      makeCostItem({ id: 'h', rowType: 'chapter' }),
      makeCostItem({ id: 'r', parentId: 'h', rowType: 'regel', quantity: 0, normUnitPrice: 25, laborPrice: 5 }),
      makeCostItem({ id: 'p', parentId: 'h', rowType: 'begrotingspost', quantity: 1 }),
      makeCostItem({ id: 'q', parentId: 'p', rowType: 'regel', quantity: 1, normUnitPrice: 3 }),
    ]);
    const converted = looseLinesAsItems(items);
    expect(converted[1]).toMatchObject({ rowType: 'begrotingspost', unitPrice: 30, normUnitPrice: 25, laborPrice: 5, total: 0 });
    expect(converted[3]).toBe(items[3]);
  });
});
