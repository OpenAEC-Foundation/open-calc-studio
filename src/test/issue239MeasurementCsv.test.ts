import { describe, expect, it } from 'vitest';
import { autoDetectMapping, buildFromMapping, parseCsv, type ColumnMapping } from '@/services/importers/genericTabularImporter';
import { recalculateItems } from '@/services/calculation/calculator';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { fileContentFor } from '@/services/ifcx/ifcxFile';
import { createDefaultSchedule } from '@/data/defaultBudget';

/**
 * #239: an area measured in another program must stay an area after a CSV import, and be traceable.
 * Own fixture in the layout Planispan writes (commit a0f6612, version 2.18.0): BOM, commas, a decimal
 * point, CRLF, the default columns plus pdf_name. One rectangle of 3 x 4 m on page 2: 12 m².
 */
const HEADERS = 'page,page_label,measurement_id,name,type,calibration_id,calibration_name,calibration_mode,length,perimeter,area,count,unit,area_unit,pdf_name';
const ROOM = '2,A-02,meting-0001,Woonkamer,Rectangle,cal-1,1:100,uniform,,14.00,12.00,,m,m²,plattegrond.pdf';
const csv = (...rows: string[]) => parseCsv(`\uFEFF${[HEADERS, ...rows].join('\r\n')}\r\n`, 'plattegrond-measurements');
const imported = (...rows: string[]) => { const data = csv(...rows); return buildFromMapping(data, autoDetectMapping(data.headers)); };
const SOURCE = 'page: 2\npage_label: A-02\nmeasurement_id: meting-0001\npdf_name: plattegrond.pdf';

describe('measurement CSV (#239)', () => {
  it('suggests the area with its own unit, not the unit of lengths', () => {
    const data = csv(ROOM);
    const mapping = autoDetectMapping(data.headers);
    const field = (header: string) => mapping[data.headers.indexOf(header)];
    expect(field('area')).toBe('quantity');
    expect(field('area_unit')).toBe('unit');
    expect(field('unit')).toBe('ignore');
    expect(field('name')).toBe('description');
    for (const header of ['page', 'measurement_id', 'pdf_name']) expect(field(header)).toBe('note');
    expect(mapping.filter((f) => f === 'unit')).toHaveLength(1);
  });

  it('imports 12 m² with the source in the note', () => {
    const { items, warnings } = imported(ROOM);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ rowType: 'begrotingspost', description: 'Woonkamer', quantity: 12, unit: 'm²', notes: SOURCE });
    expect(warnings).toEqual([]);
  });

  it.each(['trial.ifcCalc', 'trial.ifcx'])('is the same after saving and reopening %s', (path) => {
    const json = serializeProject(createDefaultSchedule(), recalculateItems(imported(ROOM).items));
    const { items } = deserializeProject(fileContentFor(path, json));
    expect(items.find((i) => i.description === 'Woonkamer')).toMatchObject({ quantity: 12, unit: 'm²', notes: SOURCE });
  });

  it('keeps lengths and counts as items without a quantity, and says so', () => {
    const { items, warnings } = imported(
      '1,A-01,meting-0002,Plint,Line,cal-1,1:100,uniform,5.25,,,,m,,plattegrond.pdf',
      ROOM,
      '1,A-01,meting-0003,Deuren,Count,,,,,,,4,,,plattegrond.pdf',
    );
    expect(items.map((i) => [i.rowType, i.parentId, i.quantity])).toEqual([
      ['begrotingspost', null, null], ['begrotingspost', null, 12], ['begrotingspost', null, null],
    ]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(': 2.');
  });

  it('keeps an area without a name and a unit we do not know', () => {
    const { items, warnings } = imported('3,A-03,meting-0004,,Polygon,cal-1,1:100,uniform,,40.00,99.5,,ft,ft²,plan.pdf');
    expect(items[0]).toMatchObject({ description: 'meting-0004', quantity: 99.5, unit: 'ft²' });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('ft²');
  });

  it('links lengths when the user chooses length and unit', () => {
    const data = csv('1,A-01,meting-0002,Plint,Line,cal-1,1:100,uniform,5.25,,,,m,,plan.pdf');
    const choice: Record<string, ColumnMapping[number]> = { name: 'description', length: 'quantity', unit: 'unit' };
    const { items } = buildFromMapping(data, data.headers.map((h) => choice[h] ?? 'ignore'));
    expect(items[0]).toMatchObject({ quantity: 5.25, unit: 'm' });
  });

  it('leaves an ordinary table with a Unit column alone', () => {
    expect(autoDetectMapping(['Description', 'Quantity', 'Unit', 'Area', 'Page'])).toEqual(['description', 'quantity', 'unit', 'ignore', 'ignore']);
  });
});
