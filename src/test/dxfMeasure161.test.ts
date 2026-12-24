/**
 * DXF drawings in the measure workspace (#161): parsing, totals per layer,
 * limits for hostile files, and putting an amount into an estimate row.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { bulgePolyline, countModelEntities, DXF_LIMITS, DxfReadError, type DxfLimits, layerTotals, parseDxfPlan } from '@/services/measurement/dxfPlan';
import { pointsAmount, toMeters } from '@/services/measurement/dxfGeometry';
import { applyDxfAmount, dxfTargetRows } from '@/services/measurement/dxfTransfer';
import { useAppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';

/** DXF text from group code / value pairs. */
const dxf = (...pairs: (string | number)[]) => pairs.join('\n') + '\n';

const header = (insunits: number) => ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', insunits, '0', 'ENDSEC'];
const tables = [
  '0', 'SECTION', '2', 'TABLES',
  '0', 'TABLE', '2', 'LAYER', '70', 2,
  '0', 'LAYER', '2', 'WALLS', '70', 0, '62', 7,
  '0', 'LAYER', '2', 'HIDDEN', '70', 0, '62', -7, // negative colour = layer off
  '0', 'ENDTAB',
  '0', 'ENDSEC',
];
const blocks = [
  '0', 'SECTION', '2', 'BLOCKS',
  // A door: a 900 long leaf.
  '0', 'BLOCK', '8', '0', '2', 'DOOR', '70', 0, '10', 0, '20', 0, '30', 0, '3', 'DOOR',
  '0', 'LINE', '8', '0', '10', 0, '20', 0, '30', 0, '11', 900, '21', 0, '31', 0,
  '0', 'ENDBLK',
  // A block that refers to itself must not loop.
  '0', 'BLOCK', '8', '0', '2', 'LOOP', '70', 0, '10', 0, '20', 0, '30', 0, '3', 'LOOP',
  '0', 'INSERT', '8', '0', '2', 'LOOP', '10', 0, '20', 0, '30', 0,
  '0', 'ENDBLK',
  '0', 'ENDSEC',
];
const entities = [
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LINE', '5', 'A1', '8', 'WALLS', '10', 0, '20', 0, '30', 0, '11', 3000, '21', 0, '31', 0,
  '0', 'LINE', '5', 'A2', '8', 'WALLS', '10', 0, '20', 0, '30', 0, '11', 0, '21', 4000, '31', 0,
  // A closed 2000 x 1000 room outline.
  '0', 'LWPOLYLINE', '5', 'B1', '8', 'ROOMS', '90', 4, '70', 1,
  '10', 0, '20', 0, '10', 2000, '20', 0, '10', 2000, '20', 1000, '10', 0, '20', 1000,
  // Two doors, one rotated and scaled.
  '0', 'INSERT', '5', 'C1', '8', 'DOORS', '2', 'DOOR', '10', 100, '20', 100, '30', 0,
  '0', 'INSERT', '5', 'C2', '8', 'DOORS', '2', 'DOOR', '10', 500, '20', 500, '30', 0, '41', 2, '42', 2, '50', 90,
  '0', 'INSERT', '5', 'C3', '8', 'DOORS', '2', 'LOOP', '10', 0, '20', 0, '30', 0,
  '0', 'INSERT', '5', 'C4', '8', 'DOORS', '2', '__proto__', '10', 0, '20', 0, '30', 0,
  '0', 'CIRCLE', '5', 'D1', '8', 'COLUMNS', '10', 0, '20', 0, '30', 0, '40', 100,
  '0', 'TEXT', '5', 'E1', '8', 'WALLS', '10', 0, '20', 0, '30', 0, '40', 250, '1', 'Kitchen',
  '0', 'ENDSEC',
];
const sample = dxf(...header(4), ...tables, ...blocks, ...entities, '0', 'EOF');

describe('parseDxfPlan', () => {
  const plan = parseDxfPlan(sample, 'floor.dxf');
  const totals = Object.fromEntries(layerTotals(plan.shapes).map(t => [t.layer, t]));

  it('reads the unit from $INSUNITS', () => {
    expect(plan.metersPerUnit).toBe(0.001);
    expect(parseDxfPlan(dxf(...header(0), ...entities, '0', 'EOF'), 'x.dxf').metersPerUnit).toBeNull();
  });

  it('totals the length of all lines on a layer', () => {
    expect(totals.WALLS.length).toBeCloseTo(7000);
    expect(totals.WALLS.shapes).toBe(2);
    expect(toMeters(totals.WALLS.length, 'length', plan.metersPerUnit)).toBeCloseTo(7);
  });

  it('gives a closed polyline its area and perimeter', () => {
    expect(totals.ROOMS.area).toBeCloseTo(2_000_000);
    expect(totals.ROOMS.length).toBeCloseTo(6000);
    expect(toMeters(totals.ROOMS.area, 'area', plan.metersPerUnit)).toBeCloseTo(2);
    expect(totals.COLUMNS.area).toBeCloseTo(Math.PI * 100 * 100);
  });

  it('counts blocks per layer and draws them where they are inserted', () => {
    expect(totals.DOORS.blocks).toEqual({ DOOR: 2 });
    const rotated = plan.shapes.find(s => s.id.startsWith('C2'))!;
    // Scaled 2x and turned 90°: the 900 leaf runs 1800 up from (500, 500).
    expect(rotated.length).toBeCloseTo(1800);
    const end = rotated.paths[0][1];
    expect(end.x).toBeCloseTo(500);
    expect(end.y).toBeCloseTo(2300);
  });

  it('leaves out text, self-referring and unknown blocks without hanging', () => {
    expect(plan.skipped.TEXT).toBe(1);
    expect(plan.skipped['INSERT LOOP']).toBe(1);
    expect(plan.skipped['INSERT __proto__']).toBe(1);
    expect(plan.shapes.some(s => s.layer === 'DOORS' && s.block === 'LOOP')).toBe(false);
  });

  it('marks layers that are off in the file as hidden', () => {
    expect(plan.hiddenLayers).toEqual(['HIDDEN']);
  });

  it('refuses files that are too large or not a DXF', () => {
    expect(() => parseDxfPlan('x'.repeat(DXF_LIMITS.maxBytes + 1), 'big.dxf')).toThrow(DxfReadError);
    try { parseDxfPlan('x'.repeat(DXF_LIMITS.maxBytes + 1), 'big.dxf'); } catch (error) { expect((error as DxfReadError).reason).toBe('size'); }
    expect(() => parseDxfPlan('not a drawing', 'x.dxf')).toThrow(DxfReadError);
  });

  it('refuses a drawing with more entities than the real limit, before parsing it', () => {
    const point = '0\nPOINT\n8\nP\n10\n0\n20\n0\n30\n0\n';
    const text = `0\nSECTION\n2\nENTITIES\n${point.repeat(DXF_LIMITS.maxEntities + 1)}0\nENDSEC\n0\nEOF\n`;
    expect(countModelEntities(text, Infinity)).toBe(DXF_LIMITS.maxEntities + 1);
    let reason: string | undefined;
    try { parseDxfPlan(text, 'many.dxf'); } catch (error) { reason = (error as DxfReadError).reason; }
    expect(reason).toBe('entities');
    // Exactly at the limit is fine.
    const atLimit = `0\nSECTION\n2\nENTITIES\n${point.repeat(DXF_LIMITS.maxEntities)}0\nENDSEC\n0\nEOF\n`;
    expect(parseDxfPlan(atLimit, 'ok.dxf').shapes).toHaveLength(DXF_LIMITS.maxEntities);
  });

  it('refuses a drawing with too many entities or points', () => {
    const reason = (limits: Partial<DxfLimits>) => {
      try { parseDxfPlan(sample, 'floor.dxf', { ...DXF_LIMITS, ...limits }); return 'none'; } catch (error) { return (error as DxfReadError).reason; }
    };
    expect(reason({ maxEntities: 3 })).toBe('entities');
    expect(reason({ maxVertices: 10 })).toBe('vertices');
    expect(reason({})).toBe('none');
  });
});

describe('geometry', () => {
  it('measures a polyline with bulges as arcs', () => {
    // Two half circles of radius 1: a full circle.
    const circle = bulgePolyline([{ x: 0, y: 0, bulge: 1 }, { x: 2, y: 0, bulge: 1 }], true);
    expect(circle.length).toBeCloseTo(2 * Math.PI);
    expect(circle.area).toBeCloseTo(Math.PI);
  });

  it('measures hand-drawn points', () => {
    const square = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
    expect(pointsAmount(square, 'length')).toBeCloseTo(6);
    expect(pointsAmount(square, 'area')).toBeCloseTo(4);
    expect(pointsAmount(square, 'count')).toBe(4);
    expect(toMeters(4, 'area', 0.01)).toBeCloseTo(0.0004);
    expect(toMeters(4, 'count', 0.01)).toBe(4);
  });
});

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'm', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'begrotingspost', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

describe('applyDxfAmount', () => {
  beforeEach(() => {
    useAppStore.setState({ items: [
      mkItem({ id: 'chapter', rowType: 'chapter' }),
      mkItem({ id: 'wall', quantity: 5 }),
      mkItem({ id: 'empty' }),
    ] });
  });
  const item = (id: string) => useAppStore.getState().items.find(i => i.id === id)!;

  it('offers only rows that can take measurement lines', () => {
    expect(dxfTargetRows(useAppStore.getState().items).map(i => i.id)).toEqual(['wall', 'empty']);
  });

  it('adds a length as a new measurement line and keeps the old quantity as a line', () => {
    expect(applyDxfAmount('wall', 7, 'length', 'floor.dxf · layer WALLS', 'line', 'undo')).toBe(true);
    const lines = item('wall').measurementLines!;
    expect(lines).toHaveLength(2);
    expect(lines[0].count).toBe(5);
    expect(lines[1]).toMatchObject({ description: 'floor.dxf · layer WALLS', length: 7, count: null });
    expect(item('wall').quantity).toBe(12);
  });

  it('adds a count in the count field', () => {
    applyDxfAmount('empty', 2, 'count', 'doors', 'line', 'undo');
    expect(item('empty').measurementLines![0]).toMatchObject({ count: 2, length: null });
    expect(item('empty').quantity).toBe(2);
  });

  it('replaces the quantity and the measurement lines', () => {
    applyDxfAmount('wall', 3, 'length', 'x', 'line', 'undo');
    applyDxfAmount('wall', 9.5, 'area', 'x', 'quantity', 'undo');
    expect(item('wall').measurementLines).toBeUndefined();
    expect(item('wall').quantity).toBe(9.5);
  });

  it('refuses a chapter', () => {
    expect(applyDxfAmount('chapter', 1, 'count', 'x', 'line', 'undo')).toBe(false);
  });
});
