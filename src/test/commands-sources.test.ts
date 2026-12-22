import { beforeEach, describe, expect, it, vi } from 'vitest';
import { freshEstimate, modified, refused, run, store } from './commandsHelper';
import type { TakeoffModel } from '@/services/ifc/ifcTakeoff';
import type { PdfSource, SavedPdfMeasurement } from '@/types/pdfWorkspace';

const wall = (expressId: number, globalId: string, volume: number) => ({ id: `e${expressId}`, expressId, globalId, name: `Wall ${globalId}`, type: 'IfcWall',
  quantities: [{ key: 'Qto/NetVolume', label: 'NetVolume', kind: 'volume' as const, value: volume, unit: 'm³' }] });
const old: TakeoffModel = { id: 'old', fileName: 'a.ifc', elements: [wall(1, 'A', 2), wall(2, 'B', 3)] };
const next: TakeoffModel = { id: 'next', fileName: 'b.ifc', elements: [wall(11, 'A', 2), wall(12, 'B', 5)] };
const loading = vi.hoisted(() => ({ model: null as unknown }));
vi.mock('@/services/ifc/ifcTakeoff', async original => ({ ...await original<typeof import('@/services/ifc/ifcTakeoff')>(), parseTakeoff: async () => loading.model }));
vi.mock('@ifc-lite/geometry', () => ({ GeometryProcessor: class { async init() {} async *processStreaming() {} dispose() {} } }));

const measurement = (id: string, value: number): SavedPdfMeasurement => ({ id, label: `Wall ${id}`, type: 'length', page: 2, value, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], mmPerPoint: 100, origin: 'open-calc-studio' });
const drawing = (id: string, value: number): PdfSource => ({ id, fileName: `${id}.pdf`, dataBase64: 'JVBERi0=', pageScales: { 2: 50 * 25.4 / 72 }, measurements: [measurement(`${id}-m`, value)] });

let item: string;
const row = () => store().items.find(entry => entry.id === item)!;
const load = async (model: TakeoffModel) => { loading.model = model; return run('model.add', { fileName: model.fileName, dataBase64: 'YQ==' }); };

beforeEach(() => {
  const id = freshEstimate();
  item = store().addItem(store().addChapter(null));
  store().setSchedule({ pdfWorkspace: { version: 1, activeSourceId: 'plan', sources: [drawing('plan', 4), drawing('plan2', 6)] } });
  store().updateDocument(id, { isModified: false });
});

describe('drawing and quantity', () => {
  it('lists drawings with a scale as on the drawing, without the bytes', async () => {
    const { drawings } = await run('drawing.list');
    expect(drawings[0]).toEqual({ id: 'plan', fileName: 'plan.pdf', scales: [{ page: 2, ratio: 50 }], measurements: [{ id: 'plan-m', name: 'Wall plan-m', kind: 'length', page: 2, value: 4, unit: 'm' }] });
  });

  it('links a row in one undo step, and says where the quantity comes from', async () => {
    await run('quantity.linkMeasurement', { rowId: item, drawingId: 'plan', measurementId: 'plan-m' });
    expect(row()).toMatchObject({ quantity: 4, unit: 'm', quantityLink: { source: 'pdf', measurementId: 'plan-m' } });
    expect(store().undoStack).toHaveLength(1);
    expect(modified()).toBe(true);
    expect(await run('quantity.getSource', { rowId: item })).toMatchObject({ quantitySource: 'drawing', status: 'linked', quantity: 4, sources: [{ drawingId: 'plan', page: 2, measurementId: 'plan-m' }] });
    // The same link again changes nothing.
    expect(await run('quantity.linkMeasurement', { rowId: item, drawingId: 'plan', measurementId: 'plan-m' })).toMatchObject({ id: item, quantity: 4, quantitySource: 'drawing' });
    expect(store().undoStack).toHaveLength(1);
    await run('quantity.unlink', { rowId: item });
    expect(row().quantity).toBe(4);
    expect(row().quantityLink ?? null).toBeNull();
    expect(await refused('quantity.unlink', { rowId: item })).toContain('no link');
    expect(await run('quantity.getSource', { rowId: item })).toMatchObject({ quantitySource: 'manual', quantity: 4 });
  });

  it('takes the place of a link to an Excel file, and says when resources have another quantity', async () => {
    const resource = store().addRegel(item);
    store().updateItems([{ id: resource, field: 'quantity', value: 9 }, { id: item, field: 'excelLink', value: { filePath: 'C:/a.xlsx', sheet: 'Sheet1', cell: 'B2' } }]);
    expect(await run('quantity.getSource', { rowId: item })).toMatchObject({ quantitySource: 'excel', status: 'unchecked', sources: [{ path: 'C:/a.xlsx', sheet: 'Sheet1', cell: 'B2' }] });
    expect((await run('quantity.linkMeasurement', { rowId: item, drawingId: 'plan', measurementId: 'plan-m' })).note).toContain('another quantity');
    expect(row().excelLink ?? null).toBeNull();
  });

  it('links a row to a cell, and takes a new value over when it is linked again', async () => {
    const { id: sheetId } = await run('sheet.add', { name: 'Walls' });
    await run('sheet.setCells', { id: sheetId, cells: { A1: 'Wall', B1: '2.5', B2: '=B1*2' } });
    expect(await run('quantity.linkCell', { rowId: item, sheetId, cell: 'b2' })).toMatchObject({ id: item, quantity: 5, quantitySource: 'sheet' });
    expect(row().quantityLink).toEqual({ source: 'spreadsheet', sheetId, cellRef: 'B2' });
    expect(store().undoStack).toHaveLength(1);
    await run('sheet.setCells', { id: sheetId, cells: { B1: 4 } });
    expect(await run('quantity.getSource', { rowId: item })).toMatchObject({ status: 'different', quantity: 5, sourceValue: 8, sources: [{ sheetId, name: 'Walls', cell: 'B2' }] });
    expect((await run('review.list', { category: 'source' })).issues).toMatchObject([{ rowId: item, problem: 'differentQuantity', quantitySource: 'sheet', sourceValue: 8 }]);
    expect((await run('quantity.linkCell', { rowId: item, sheetId, cell: 'B2' })).quantity).toBe(8);
    expect(await refused('quantity.linkCell', { rowId: item, sheetId, cell: 'A1' })).toContain('no number');
    expect(await refused('quantity.linkCell', { rowId: item, sheetId, cell: 'C1' })).toContain('no number');
    expect(await refused('quantity.linkCell', { rowId: item, sheetId, cell: 'Z9' })).toContain('no cell Z9');
  });

  it('does not link over measurement lines or to a chapter', async () => {
    store().setMeasurementLines(item, [{ id: 'l', description: '', count: 3, length: null, width: null, height: null }]);
    expect(await refused('quantity.linkMeasurement', { rowId: item, drawingId: 'plan', measurementId: 'plan-m' })).toContain('row.setMeasurementLines');
    expect(await refused('quantity.linkMeasurement', { rowId: row().parentId, drawingId: 'plan', measurementId: 'plan-m' })).toContain('is not an item');
    expect(await refused('quantity.linkMeasurement', { rowId: item, drawingId: 'plan', measurementId: 'plan2-m' })).toContain('drawing.list');
  });

  it('shows a page without marking the estimate as unsaved, and tells the viewer to open it there', async () => {
    store().setActiveContentTab('grid');
    await run('drawing.show', { id: 'plan2', page: 2 });
    expect(store()).toMatchObject({ activeContentTab: 'pdf', pdfPage: 2, pdfTargetPage: { sourceId: 'plan2', page: 2 }, activeSubSheetId: null });
    expect(store().schedule.pdfWorkspace!.activeSourceId).toBe('plan2');
    expect(modified()).toBe(false);
  });

  it('removes a drawing; the row keeps its quantity and its source is gone', async () => {
    await run('quantity.linkMeasurement', { rowId: item, drawingId: 'plan', measurementId: 'plan-m' });
    expect(await run('drawing.remove', { id: 'plan' })).toEqual({ removedIds: ['plan'] });
    expect(row().quantity).toBe(4);
    expect(await refused('quantity.showSource', { rowId: item })).toContain('gone');
    const { counts, issues } = await run('review.list', { category: 'source' });
    expect(counts.source).toBe(1);
    expect(issues[0]).toMatchObject({ rowId: item, problem: 'missingSource' });
  });

  it('refuses a measurement without a scale or a calibration on one point', async () => {
    const points = [{ x: 1, y: 1 }, { x: 1, y: 1 }];
    expect(await refused('drawing.measure', { id: 'plan', page: 1, kind: 'length', points })).toContain('drawing.calibrate');
    expect(await refused('drawing.calibrate', { id: 'plan', page: 1, points, meters: 2 })).toContain('the same');
  });

  it('compares two versions of a drawing', async () => {
    const { measurements } = await run('drawing.compare', { fromId: 'plan', toId: 'plan2' });
    expect(measurements.map((entry: { status: string }) => entry.status)).toEqual(['removed', 'added']);
    expect(await refused('drawing.compare', { fromId: 'plan', toId: 'plan' })).toContain('same');
  });
});

describe('model, viewer and modelUpdate', () => {
  it('selects, isolates and takes a quantity over', async () => {
    expect(await load(old)).toEqual({ id: 'old', elementCount: 2 });
    expect(await run('model.list')).toEqual({ models: [{ id: 'old', fileName: 'a.ifc', elementCount: 2 }] });
    expect(await run('model.listElements', { search: 'wall b' })).toMatchObject({ total: 1, elements: [{ id: 2, quantities: [{ name: 'Qto/NetVolume', value: 3, unit: 'm³' }] }] });
    expect(await refused('viewer.setIsolated', { on: true })).toContain('viewer.select');
    expect(await refused('viewer.select', {})).toContain('one of the two');
    expect(await run('viewer.select', { search: 'wall' })).toEqual({ selected: 2 });
    await run('viewer.setIsolated', { on: true });
    expect((await run('viewer.getSelection')).elementIds).toEqual([1, 2]);

    expect(await run('model.takeoff', { quantity: 'Qto/NetVolume' })).toEqual({ value: 5, unit: 'm³' });
    expect(store().undoStack).toHaveLength(0);
    expect(await run('model.takeoff', { quantity: 'Qto/NetVolume', rowId: item })).toMatchObject({ value: 5, unit: 'm³', row: { id: item, quantity: 5, quantitySource: 'model' } });
    expect(row()).toMatchObject({ quantity: 5, unit: 'm³' });
    expect((await run('quantity.getSource', { rowId: item })).sources).toEqual([{ modelId: 'old', name: 'a.ifc', elementCount: 2, quantity: 'Qto/NetVolume' }]);
    expect(store().undoStack).toHaveLength(1);
    expect(await run('model.takeoff', { quantity: 'count' })).toEqual({ value: 2, unit: 'st' });
    expect(await refused('model.takeoff', { quantity: 'Other', rowId: item })).toBeTruthy();
  });

  it('takes the quantities of a new version over after a preview', async () => {
    await load(old);
    await run('model.takeoff', { quantity: 'Qto/NetVolume', elementIds: [1, 2], rowId: item });
    await load(next);
    expect(await run('quantity.showSource', { rowId: item })).toMatchObject({ modelId: 'old', loaded: false });
    const { proposalId, counts, rows, elementCounts, elements } = await run('modelUpdate.preview', { fromId: 'old', toId: 'next' });
    expect(rows).toEqual([expect.objectContaining({ rowId: item, status: 'changed', before: 5, after: 7 })]);
    expect(counts).toEqual({ changed: 1 });
    expect(elementCounts).toEqual({ renumbered: 1, changed: 1 });
    expect(elements).toHaveLength(1);
    expect(row().quantity).toBe(5);
    expect(await run('modelUpdate.apply', { proposalId, rowIds: [item] })).toEqual({ changed: 1 });
    expect(row().quantity).toBe(7);
    await run('edit.undo');
    expect(row().quantity).toBe(5);
    expect(await refused('modelUpdate.discard', { proposalId })).toMatch(/proposal/);
    expect(await refused('modelUpdate.preview', { fromId: 'old', toId: 'x' })).toContain('model.list');
  });

  it('says when no row takes its quantity from the model', async () => {
    await load(old);
    await load(next);
    expect(await run('modelUpdate.preview', { fromId: 'old', toId: 'next' })).toMatchObject({ proposalId: expect.any(String), total: 0, rows: [], note: expect.stringContaining('model.takeoff') });
  });
});

describe('review', () => {
  it('finds a row without a price and shows the checks', async () => {
    store().updateItem(item, 'quantity', 2);
    const { issues } = await run('review.list');
    expect(issues).toContainEqual(expect.objectContaining({ rowId: item, category: 'price', problem: 'missingPrice' }));
    expect(await run('review.list', { limit: 1, offset: issues.length })).toMatchObject({ total: issues.length, offset: issues.length, issues: [] });
    await run('review.show', { category: 'price' });
    expect(store()).toMatchObject({ activeContentTab: 'review', reviewFilter: 'price' });
  });
});
