/**
 * DXF drawings in the measure workspace (#161): parsing, totals per layer,
 * limits for hostile files, and the page on which such a drawing is measured.
 */
import { describe, expect, it } from 'vitest';
import { dxfLayers } from '@/components/viewers/DxfLayers';
import { DXF_PAGE_SIZE, dxfFrame, dxfPageSize, measurableShapes, metersPerUnitFor, mmPerPointFor, nearestShape, shapeCentre, shapesOnPage, shapesValue } from '@/services/measurement/dxfPage';
import { bulgePolyline, countModelEntities, DXF_LIMITS, DxfReadError, type DxfLimits, parseDxfPlan } from '@/services/measurement/dxfPlan';
import { measurePoints } from '@/services/pdf/pdfWorkspace';
import { dxf, entities, header, sample } from './helpers/dxfSample';

describe('parseDxfPlan', () => {
  const plan = parseDxfPlan(sample, 'floor.dxf');
  const totals = Object.fromEntries(dxfLayers(plan.shapes).map(({ name, shapes, blocks }) => [name, {
    shapes: shapes.length, length: shapesValue(shapes, 'length', 1), area: shapesValue(shapes, 'area', 1), blocks: Object.fromEntries(blocks.map(([block, found]) => [block, found.length])) }]));

  it('reads the unit from $INSUNITS', () => {
    expect(plan.metersPerUnit).toBe(0.001);
    expect(parseDxfPlan(dxf(...header(0), ...entities, '0', 'EOF'), 'x.dxf').metersPerUnit).toBeNull();
  });

  it('totals the length of all lines on a layer', () => {
    expect(totals.WALLS.length).toBeCloseTo(7000);
    expect(totals.WALLS.shapes).toBe(2);
    expect(shapesValue(plan.shapes.filter(shape => shape.layer === 'WALLS'), 'length', plan.metersPerUnit!)).toBeCloseTo(7);
  });

  it('gives a closed polyline its area and perimeter', () => {
    expect(totals.ROOMS.area).toBeCloseTo(2_000_000);
    expect(totals.ROOMS.length).toBeCloseTo(6000);
    expect(shapesValue(plan.shapes.filter(shape => shape.layer === 'ROOMS'), 'area', plan.metersPerUnit!)).toBeCloseTo(2);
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

  it('measures on the page what the drawing says', () => {
    const plan = parseDxfPlan(sample, 'floor.dxf'), frame = dxfFrame(plan.shapes), size = dxfPageSize(frame), onPage = shapesOnPage(plan, frame);
    expect(Math.max(size.width, size.height)).toBeCloseTo(DXF_PAGE_SIZE);
    const scale = mmPerPointFor(frame, .001);
    expect(metersPerUnitFor(frame, scale)).toBeCloseTo(.001, 12);
    expect(measurePoints(onPage[0].paths[0], 'length', scale)).toBeCloseTo(3);
    expect(measurePoints(onPage.find(shape => shape.layer === 'ROOMS')!.paths[0], 'area', scale)).toBeCloseTo(2);
    // Everything lies on the page, with y down: the top of the 4 m wall is above its foot.
    for (const p of onPage.flatMap(shape => shape.paths.flat())) expect(p.x > 0 && p.y > 0 && p.x < size.width && p.y < size.height).toBe(true);
    const [foot, top] = onPage[1].paths[0]; expect(top.y).toBeLessThan(foot.y);
  });

  it('finds the shape under the pointer, its middle, and what can be measured', () => {
    const { shapes } = parseDxfPlan(sample, 'floor.dxf');
    expect(nearestShape(shapes, { x: 2500, y: 20 }, 50)?.id).toMatch(/^A1/);
    expect(nearestShape(shapes, { x: 2500, y: 3000 }, 50)).toBeUndefined();
    expect(shapeCentre(shapes[0])).toEqual({ x: 1500, y: 0 });
    expect(measurableShapes(shapes, 'area').map(shape => shape.layer)).toEqual(['ROOMS', 'COLUMNS']);
    expect(shapesValue(shapes, 'count', .001)).toBe(shapes.length);
  });

  it('gives a single line and an empty drawing a page too', () => {
    const line = dxfFrame([{ id: 'a', layer: '0', type: 'LINE', length: 10, paths: [[{ x: 0, y: 0 }, { x: 10, y: 0 }]] }]);
    expect(line.height).toBeGreaterThan(.9);
    expect(dxfFrame([])).toEqual({ left: 0, top: 100, width: 100, height: 100 });
  });
});
