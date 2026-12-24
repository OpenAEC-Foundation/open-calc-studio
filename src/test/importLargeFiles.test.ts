import { describe, expect, it } from 'vitest';
import { generateIfcCostFile } from '@/services/ifc/ifcCostGenerator';
import { parseIfcCostFile } from '@/services/ifc/ifcCostParser';
import { xmlRecordTable } from '@/services/importers/xmlRecordTable';
import { createDefaultSchedule } from '@/data/defaultBudget';
import type { CostItem } from '@/types/costModel';

const item = (id: string, parentId: string | null, over: Partial<CostItem> = {}): CostItem => ({
  id, parentId, sortOrder: 0, code: id, description: id, unit: 'st', quantity: 1, materialPrice: null, laborPrice: null, unitPrice: 2, total: 2,
  isCollapsed: false, depth: 0, notes: '', ifcGuid: '', rowType: 'chapter', staartPercentage: null, nr: '', normQuantity: null, normFactor: null,
  normDivisor: null, normUnitPrice: null, resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null, ...over,
} as CostItem);

describe('reading files with many rows', () => {
  it('gives every row of an IFC cost file its depth', () => {
    const items = [
      item('a', null), item('b', 'a'), item('c', 'b', { rowType: 'begrotingspost' }), item('c2', 'b', { rowType: 'begrotingspost', sortOrder: 1 }),
      item('d', null, { sortOrder: 1 }), item('e', 'd', { rowType: 'begrotingspost' }),
    ];
    const schedule = { ...createDefaultSchedule(), name: 'n', description: '', client: '', author: '', projectNumber: '' };
    const read = parseIfcCostFile(generateIfcCostFile(schedule, items)).items;
    expect(Object.fromEntries(read.map((i) => [i.description, i.depth]))).toMatchObject({ a: 0, b: 1, c: 2, c2: 2, d: 0, e: 1 });
  });

  it('gives the same table for an XML price list read twice in a row, under the name asked for', async () => {
    const xml = '<l><p><code>1</code><omschrijving>Zand</omschrijving><prijs>3</prijs></p><p><code>2</code><omschrijving>Grind</omschrijving><prijs>4</prijs></p></l>';
    const first = xmlRecordTable(xml, ''), second = xmlRecordTable(xml, 'lijst.xml');
    expect(first!.rows).toHaveLength(2);
    expect(second).toEqual({ ...first, sourceName: 'lijst.xml' });
    expect(xmlRecordTable(xml.replace('Zand', 'Klei'), 'x')!.rows[0]).toContain('Klei');
    expect(() => xmlRecordTable('<l><p>', 'x')).toThrow();
    await Promise.resolve();
    expect(xmlRecordTable(xml, 'x')!.rows).toEqual(first!.rows);
  });
});
