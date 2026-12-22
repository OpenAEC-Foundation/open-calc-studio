import { beforeEach, describe, expect, it } from 'vitest';
import '@/i18n/config';
import { execute } from '@/commands/execute';
import type { CostItem, ResourceLibraryItem } from '@/types/costModel';
import { freshEstimate, modified, refused, run, store } from './commandsHelper';

const item = (id: string): CostItem => store().items.find(entry => entry.id === id)!;
const children = (id: string | null) => store().items.filter(entry => entry.parentId === id && !entry.rowType.startsWith('staart_')).map(entry => entry.id);

/** Two chapters; the first has a wall with labour and bricks, and a door with its own price. */
async function estimate() {
  const { rows: [a, b] } = await run('row.add', { rows: [
    { kind: 'chapter', values: { description: 'Walls' }, children: [
      { kind: 'item', values: { description: 'Brick wall', quantity: 10, unit: 'm²' }, children: [
        { kind: 'resource', values: { description: 'Mason', resourceKind: 'labour', labourRateGroup: 'A', norm: 0.5, quantity: 10, unit: 'm²' } },
        { kind: 'resource', values: { description: 'Bricks', resourceKind: 'material', price: 20, quantity: 10, unit: 'm²' } },
      ] },
      { kind: 'item', values: { description: 'Door', quantity: 2, unit: 'st', price: 300 } },
    ] },
    { kind: 'chapter', values: { description: 'Roof' } },
  ] });
  return { walls: a.id, wall: a.children[0].id, labour: a.children[0].children[0].id, bricks: a.children[0].children[1].id, door: a.children[1].id, roof: b.id };
}

const { gridView } = store();
beforeEach(() => { store().setGridView(gridView); freshEstimate(); });

describe('row.add', () => {
  it('adds a tree in one undo step and calculates it', async () => {
    const ids = await estimate();
    expect(item(ids.wall).total).toBe(10 * 0.5 * 64 + 10 * 20);
    expect(item(ids.walls).total).toBe(520 + 600);
    expect(children(ids.walls)).toEqual([ids.wall, ids.door]);
    expect(item(ids.labour)).toMatchObject({ depth: 2, rowType: 'regel', normQuantity: 0.5 });
    expect(item(ids.labour).history).toBeUndefined();
    expect(store().undoStack).toHaveLength(1);
    expect(modified()).toBe(true);
    await run('edit.undo');
    expect(children(null)).toEqual([]);
  });

  it('puts a row after another one, and gives the texts of the screen to a row without a description', async () => {
    const { walls, wall, door } = await estimate();
    const { rows: [added, note] } = await run('row.add', { parentId: walls, afterId: wall, rows: [{ kind: 'item' }, { kind: 'text', values: { description: 'Note', bold: true } }] });
    expect(children(walls)).toEqual([wall, added.id, note.id, door]);
    expect(item(note.id).textBold).toBe(true);
    const { rows: [chapter] } = await run('row.add', { rows: [{ kind: 'chapter' }] });
    expect(item(chapter.id).description).not.toBe('');
  });

  it('says what each row comes to', async () => {
    const { rows: [chapter, loose, blank] } = await run('row.add', { rows: [
      { kind: 'chapter', children: [{ kind: 'item', values: { quantity: 2, price: 5 } }] }, { kind: 'item', values: { quantity: 1, price: 3 } }, { kind: 'blankLine' },
    ] });
    expect(chapter).toEqual({ id: chapter.id, total: 10, children: [{ id: chapter.children[0].id, total: 10 }] });
    expect([loose.total, blank]).toEqual([3, { id: blank.id }]);
  });

  it('puts a row before another one, and says so when the place is unusual', async () => {
    const { walls, wall, door } = await estimate();
    const { rows: [added], note } = await run('row.add', { parentId: walls, beforeId: wall, rows: [{ kind: 'resource' }] });
    expect(children(walls)).toEqual([added.id, wall, door]);
    expect(note).toContain('usually it goes in an item');
    expect(await run('row.add', { parentId: walls, beforeId: door, rows: [{ kind: 'item' }] })).not.toHaveProperty('note');
    expect(await refused('row.add', { parentId: walls, beforeId: door, afterId: wall, rows: [{ kind: 'item' }] })).toContain('not both');
  });

  it('refuses a row in the wrong place, and then adds nothing at all', async () => {
    const { walls, wall, roof } = await estimate();
    expect(await refused('row.add', { rows: [{ kind: 'resource' }] })).toContain('top level');
    expect(await refused('row.add', { parentId: wall, rows: [{ kind: 'resource' }, { kind: 'item' }] })).toContain('kind item');
    expect(await refused('row.add', { parentId: roof, afterId: wall, rows: [{ kind: 'item' }] })).toContain('not right below');
    expect(await refused('row.add', { parentId: walls, rows: [{ kind: 'item' }, { kind: 'item', values: { norm: 1 } }] })).toContain('has no norm');
    expect(await refused('row.add', { parentId: 'nope', rows: [{ kind: 'item' }] })).toContain('row.list has the ids');
  });

  it('gives the rows of a variant that variant, also those below them', async () => {
    const { walls } = await estimate();
    store().setItems(store().items.map(entry => entry.id === walls ? { ...entry, branchId: 'b' } : entry));
    const { rows: [added] } = await run('row.add', { parentId: walls, rows: [{ kind: 'item', children: [{ kind: 'resource' }] }] });
    expect(item(added.id).branchId).toBe('b');
    expect(item(added.children[0].id).branchId).toBe('b');
  });

  it('does not depend on the view of the grid', async () => {
    const { wall } = await estimate();
    store().setGridView('wpcalc');
    const { rows: [added] } = await run('row.add', { parentId: wall, rows: [{ kind: 'resource', values: { norm: 2, price: 5, quantity: 1 } }] });
    expect(item(added.id).resourceType).toBeNull();
  });

  it('keeps the selection on its row', async () => {
    const { walls, door, wall } = await estimate();
    await run('row.show', { id: door });
    await run('row.add', { parentId: walls, afterId: wall, rows: [{ kind: 'item' }] });
    expect(store().getGridRows()[store().activeRow].id).toBe(door);
    expect((await run('row.getSelection')).rows.map((row: { id: string }) => row.id)).toEqual([door]);
  });
});

describe('row.set', () => {
  it('changes what is given, as one undo step, and says what the row is now', async () => {
    const { door } = await estimate();
    const row = await run('row.set', { id: door, values: { quantity: 3, price: 100, vatRate: 'low' } });
    expect(row).toMatchObject({ id: door, kind: 'item', quantity: 3, price: 100, unitPrice: 100, total: 300, vatRate: 'low', unit: 'st', description: 'Door' });
    expect(store().undoStack).toHaveLength(2);
    await run('edit.undo');
    expect(item(door).total).toBe(600);
  });

  it('replaces the whole price of an item, also when it was split up', async () => {
    const { door } = await estimate();
    store().updateItems([{ id: door, field: 'materialPrice', value: 40 }, { id: door, field: 'laborPrice', value: 10 }]);
    expect((await run('row.get', { id: door })).price).toBe(350);
    expect((await run('row.set', { id: door, values: { price: 100 } })).total).toBe(200);
  });

  it('leaves the parts of a price alone when the whole stays the same', async () => {
    const { door } = await estimate();
    store().updateItem(door, 'materialPrice', 40);
    await run('row.set', { id: door, values: { price: 340, code: 'D' } });
    expect(item(door)).toMatchObject({ normUnitPrice: 300, materialPrice: 40, code: 'D' });
  });

  it('replaces a typed wage on a resource without a labour rate', async () => {
    const { bricks } = await estimate();
    store().updateItem(bricks, 'laborPrice', 7);
    expect(await run('row.set', { id: bricks, values: { price: 30 } })).toMatchObject({ price: 30, total: 300 });
  });

  it('asks what a norm means before a labour rate changes that', async () => {
    const { bricks } = await estimate();
    await run('row.set', { id: bricks, values: { norm: 2 } });
    expect(await refused('row.set', { id: bricks, values: { labourRateGroup: 'A' } })).toContain('Give norm as well');
    expect(await run('row.set', { id: bricks, values: { labourRateGroup: 'A', norm: 0.1 } })).toMatchObject({ total: 10 * (20 + 6.4) });
  });

  it('says when a price does not count and when resources stay behind', async () => {
    const { wall, labour } = await estimate();
    expect((await run('row.set', { id: wall, values: { price: 9 } })).note).toContain('does not count');
    expect((await run('row.set', { id: wall, values: { quantity: 12 } })).note).toContain('2 of the resources');
    expect((await run('row.set', { id: wall, values: { description: 'Wall' } })).note).toBeUndefined();
    expect((await run('row.set', { id: labour, values: { quantity: 12 } })).note).toBeUndefined();
  });

  it('gives a row one hourly rate: a group or its own', async () => {
    const { labour } = await estimate();
    expect(await run('row.set', { id: labour, values: { labourRate: 50 } })).toMatchObject({ labourRate: 50, total: 250 });
    expect(item(labour).tariefGroep).toBeNull();
    expect(await run('row.set', { id: labour, values: { labourRateGroup: 'B' } })).toMatchObject({ labourRateGroup: 'B', total: 215 });
    expect(item(labour).labourRate ?? null).toBeNull();
    expect(await refused('row.set', { id: labour, values: { labourRateGroup: 'A', labourRate: 50 } })).toContain('not both');
  });

  it('lets what is given win from what a unit fills in', async () => {
    const { wall } = await estimate();
    const values = { resourceKind: 'labour', unit: 'uur', quantity: 4, price: 55 };
    const { rows: [priced, hours] } = await run('row.add', { parentId: wall, rows: [{ kind: 'resource', values }, { kind: 'resource', values: { resourceKind: 'labour', unit: 'uur', quantity: 4 } }] });
    expect(item(priced.id)).toMatchObject({ tariefGroep: null, normQuantity: null, total: 220 });
    expect(item(hours.id)).toMatchObject({ tariefGroep: 'A', normQuantity: 1, total: 256 });
    // Leaving hours clears group A and norm 1 that were filled in, but not when they are asked for.
    expect(await run('row.set', { id: hours.id, values: { unit: 'm²', norm: 1, labourRateGroup: 'A' } })).toMatchObject({ norm: 1, labourRateGroup: 'A', total: 256 });
  });

  it('leaves no trace when nothing changes', async () => {
    const { door } = await estimate();
    store().updateDocument(store().activeDocumentId, { isModified: false });
    const before = store();
    expect((await execute('row.set', { id: door, values: { quantity: 2, description: 'Door', vatRate: null } })).changed).toBe(false);
    expect(store().undoStack).toBe(before.undoStack);
    expect(store().items).toBe(before.items);
    expect(modified()).toBe(false);
  });

  it('refuses fields that a kind of row does not have, and rows that are markups', async () => {
    const { walls, door } = await estimate();
    expect(await refused('row.set', { id: walls, values: { quantity: 1 } })).toContain('settlement');
    expect(await refused('row.set', { id: door, values: { settlement: 'offer' } })).toContain('no settlement');
    expect(await refused('row.set', { id: door, values: { unit: 'stuks' } })).toContain('"m²"');
    const markup = store().items.find(entry => entry.rowType === 'staart_abk')!;
    expect(await refused('row.set', { id: markup.id, values: { description: 'x' } })).toContain('markup.list');
    expect(await refused('row.remove', { ids: [markup.id] })).toContain('markup.list');
  });

  it('sets several rows or none', async () => {
    const { door, wall } = await estimate();
    expect(await refused('row.setMany', { rows: [{ id: door, values: { quantity: 9 } }, { id: 'nope', values: { quantity: 1 } }] })).toContain('nope');
    expect(await refused('row.setMany', { rows: [{ id: door, values: { quantity: 9 } }, { id: door, values: { quantity: 8 } }] })).toContain('twice');
    const { rows } = await run('row.setMany', { rows: [{ id: door, values: { quantity: 1 } }, { id: wall, values: { code: '22.1' } }] });
    expect(rows).toHaveLength(2);
    expect(store().undoStack).toHaveLength(2);
  });

  it('refuses a price on a row that takes a percentage of the rows above it', async () => {
    const { labour } = await estimate();
    store().setItems(store().items.map(entry => entry.id === labour ? { ...entry, percentageBase: 'running' } : entry));
    expect(await refused('row.set', { id: labour, values: { price: 1 } })).toContain('percentage');
    expect(await run('row.set', { id: labour, values: { price: 0, code: 'P' } })).toMatchObject({ code: 'P', priceFrom: 'rowsAbove' });
  });
});

describe('row.setArticle', () => {
  const article = (more: Partial<ResourceLibraryItem>): ResourceLibraryItem => ({ id: 'a1', catalogueId: 'own', currency: store().schedule.currency, code: 'C1', description: 'Glue',
    unit: 'kg', resourceType: 'materiaal', defaultUnitPrice: 4, category: '', ...more });

  it('takes the article over and keeps the quantity and the usage', async () => {
    const { bricks, labour, wall } = await estimate();
    store().setResourceLibrary([article({}), article({ id: 'h', unit: 'uur', resourceType: 'arbeid', defaultUnitPrice: 45 }), article({ id: 'none', defaultUnitPrice: null })]);
    await run('row.set', { id: bricks, values: { norm: 2 } });
    const steps = store().undoStack.length;
    expect(await run('row.setArticle', { id: bricks, articleId: 'a1' })).toMatchObject({ code: 'C1', description: 'Glue', unit: 'kg', price: 4, norm: 2, quantity: 10, total: 80 });
    expect(store().undoStack).toHaveLength(steps + 1);
    expect(item(bricks).priceOrigin).toMatchObject({ itemId: 'a1', price: 4, locked: false });

    // Hours of an article cost its price, not the rate of a group.
    const hours = await run('row.setArticle', { id: labour, articleId: 'h' });
    expect(hours).toMatchObject({ resourceKind: 'labour', norm: 1, price: 45, total: 450 });
    expect(hours.labourRateGroup).toBeUndefined();

    expect((await run('row.setArticle', { id: bricks, articleId: 'none' })).note).toContain('no price');
    expect(item(bricks)).toMatchObject({ normUnitPrice: null, resourceLibraryId: 'none' });
    expect(item(bricks).priceOrigin).toBeUndefined();
    expect(await refused('row.setArticle', { id: wall, articleId: 'a1' })).toContain('a resource does');
  });

  it('refuses an article that cannot be priced here', async () => {
    const { bricks } = await estimate();
    store().setResourceLibrary([article({ unitSupported: false, originalUnit: 'pallet' }), article({ id: 'b' }), article({ id: 'b' }), article({ id: 'c', currency: 'XXX' })]);
    expect(await refused('row.setArticle', { id: bricks, articleId: 'a1' })).toContain('pallet');
    expect(await refused('row.setArticle', { id: bricks, articleId: 'b' })).toContain('library.select');
    expect(await refused('row.setArticle', { id: bricks, articleId: 'c' })).toContain('currencies');
    expect(await refused('row.setArticle', { id: bricks, articleId: 'nope' })).toContain('library.search');
  });
});

describe('row.move and row.remove', () => {
  it('moves rows with what is below them', async () => {
    const { walls, wall, door, roof, labour, bricks } = await estimate();
    await run('row.move', { ids: [wall], targetId: roof, position: 'last' });
    expect([children(walls), children(roof), children(wall)]).toEqual([[door], [wall], [labour, bricks]]);
    await run('row.move', { ids: [door], targetId: roof, position: 'last' });
    expect(children(roof)).toEqual([wall, door]);
    await run('row.move', { ids: [door], targetId: roof, position: 'first' });
    expect(children(roof)).toEqual([door, wall]);
    await run('row.move', { ids: [door], targetId: wall, position: 'after' });
    expect(children(roof)).toEqual([wall, door]);
    expect(store().undoStack).toHaveLength(5);
    expect((await execute('row.move', { ids: [door], targetId: roof, position: 'last' })).changed).toBe(false);
  });

  it('refuses a place where a row cannot be', async () => {
    const { walls, wall, door, labour, roof } = await estimate();
    expect(await refused('row.move', { ids: [walls], targetId: wall, position: 'before' })).toContain('target');
    expect(await refused('row.move', { ids: [wall], targetId: wall, position: 'before' })).toContain('target');
    expect(await refused('row.move', { ids: [labour], targetId: roof, position: 'after' })).toContain('top level');
    expect(await refused('row.move', { ids: [wall], targetId: door, position: 'last' })).toContain('kind item');
    expect(await refused('row.move', { ids: [door], targetId: labour, position: 'last' })).toContain('item');
  });

  it('says so when a row counts in fewer variants after a move', async () => {
    const { door, roof, wall } = await estimate();
    store().setSchedule({ branchesEnabled: true, branches: [{ id: 'main', name: 'Main', parentId: null }, { id: 'b', name: 'B', parentId: 'main' }] } as never);
    store().setItems(store().items.map(entry => entry.id === roof || entry.id === wall ? { ...entry, branchId: 'b' } : entry));
    expect((await run('row.move', { ids: [door], targetId: roof, position: 'last' })).note).toContain('only counts in variant b');
    expect(await run('row.move', { ids: [wall], targetId: roof, position: 'last' })).toEqual({ ids: [wall] });
    expect(children(roof)).toEqual([door, wall]);
  });

  it('removes rows with what is below them', async () => {
    const { walls, wall, door, labour, bricks } = await estimate();
    expect(await run('row.remove', { ids: [wall, labour] })).toEqual({ removedIds: [wall, labour, bricks] });
    expect(children(walls)).toEqual([door]);
    expect(await refused('row.remove', { ids: [door, 'nope'] })).toContain('nope');
  });
});

describe('row.indent and row.outdent', () => {
  it('changes the level, keeps the order and answers with what moved', async () => {
    const { walls, wall, labour, bricks, door, roof } = await estimate();
    expect(await run('row.outdent', { ids: [labour, bricks] })).toEqual({ movedIds: [labour, bricks] });
    expect(children(walls)).toEqual([wall, labour, bricks, door]);
    expect(store().undoStack).toHaveLength(2);
    expect(await run('row.indent', { ids: [labour, bricks] })).toEqual({ movedIds: [labour, bricks] });
    expect(children(wall)).toEqual([labour, bricks]);
    const { undoStack } = store();
    expect(await run('row.indent', { ids: [walls] })).toEqual({ movedIds: [] });
    expect(await run('row.outdent', { ids: [roof] })).toEqual({ movedIds: [] });
    expect(store().undoStack).toBe(undoStack);
  });
});

describe('edit.copy, edit.cut and edit.paste', () => {
  it('copies rows with what is below them, and leaves the estimate alone until it pastes', async () => {
    const { walls, wall, door, roof } = await estimate();
    const { undoStack } = store();
    expect((await execute('edit.copy', { ids: [wall] })).changed).toBe(false);
    expect(store().undoStack).toBe(undoStack);
    const { ids } = await run('edit.paste', { atId: roof });
    expect(ids).toHaveLength(3);
    expect(children(roof)).toEqual([ids[0]]);
    expect(item(ids[0])).toMatchObject({ description: 'Brick wall', total: item(wall).total });
    expect(children(walls)).toEqual([wall, door]);
    expect(store().undoStack).toHaveLength(2);
    expect(modified()).toBe(true);
  });
  it('moves what was cut, and only then', async () => {
    const { walls, wall, labour, bricks, door, roof } = await estimate();
    await run('edit.cut', { ids: [wall] });
    expect(children(walls)).toEqual([wall, door]);
    expect(await run('edit.paste', { atId: roof })).toEqual({ ids: [wall, labour, bricks] });
    expect([children(walls), children(roof)]).toEqual([[door], [wall]]);
    expect(await refused('edit.paste', { atId: roof })).toContain('nothing to paste');
  });
  it('keeps the row that the person is on', async () => {
    const { walls, wall, door, roof } = await estimate();
    store().revealItem(door);
    await run('edit.copy', { ids: [wall] });
    await run('edit.paste', { atId: wall });
    expect(store().activeItemId).toBe(door);
    expect(store().getGridRows()[store().activeRow].id).toBe(door);
    expect([children(walls)[0], children(walls)[2], children(roof)]).toEqual([wall, door, []]);
  });
});

describe('row.setMeasurementLines', () => {
  it('makes the quantity the sum of the lines; resources with the same quantity follow', async () => {
    const { wall, bricks } = await estimate();
    const row = await run('row.setMeasurementLines', { id: wall, lines: [{ description: 'Front', length: 5, height: 2.5 }, { count: 2, length: '=1.5+0.5', height: 3 }] });
    expect(row).toMatchObject({ quantity: 24.5, quantitySource: 'measurementLines' });
    expect(row.note).toBeUndefined();
    expect(row.measurementLines.map((line: { result: number }) => line.result)).toEqual([12.5, 12]);
    expect(row.measurementLines[1]).toMatchObject({ length: 2, formulas: { length: '=1.5+0.5' } });
    expect(item(bricks).quantity).toBe(24.5);
    expect((await run('row.get', { id: bricks })).quantitySource).toBe('item');

    const [front, side] = row.measurementLines;
    const next = await run('row.setMeasurementLines', { id: wall, lines: [{ id: side.id, count: 1 }, { id: front.id }] });
    expect(next.quantity).toBe(18.5);
    expect(next.measurementLines[0]).toMatchObject({ id: side.id, count: 1, formulas: { length: '=1.5+0.5' } });
    expect((await run('row.setMeasurementLines', { id: wall, lines: [{ id: side.id, length: 4 }] })).measurementLines[0].formulas).toBeUndefined();
    expect(await run('row.setMeasurementLines', { id: wall, lines: [] })).toMatchObject({ quantity: 12 });
    expect(item(wall).measurementLines).toBeUndefined();
  });

  it('refuses what it cannot calculate, and a quantity next to the lines', async () => {
    const { wall, labour } = await estimate();
    expect(await refused('row.setMeasurementLines', { id: labour, lines: [] })).toContain('resource');
    expect(await refused('row.setMeasurementLines', { id: wall, lines: [{ length: '=[R1.L]*2' }] })).toContain('reference');
    expect(await refused('row.setMeasurementLines', { id: wall, lines: [{ length: '2,5' }] })).toContain('decimal point');
    expect(await refused('row.setMeasurementLines', { id: wall, lines: [{ length: '1 500' }] })).toContain('no spaces');
    expect(await refused('row.setMeasurementLines', { id: wall, lines: [{ length: '=2*(3' }] })).toContain('calculated');
    expect(await refused('row.setMeasurementLines', { id: wall, lines: [{ id: 'nope' }] })).toContain('no measurement line');
    await run('row.setMeasurementLines', { id: wall, lines: [{ length: 5 }] });
    expect(await refused('row.set', { id: wall, values: { quantity: 6 } })).toContain('row.setMeasurementLines');
    expect((await run('row.set', { id: wall, values: { quantity: 5, description: 'Wall' } })).description).toBe('Wall');
    store().updateItem(wall, 'quantityLink', { source: 'pdf', measurementId: 'm', kind: 'area' } as never);
    expect(await refused('row.set', { id: wall, values: { quantity: 6 } })).toContain('quantity.unlink');
  });
});

describe('reading and showing', () => {
  it('lists rows in order, without markups, and finds them', async () => {
    const { walls, wall, door, roof, labour } = await estimate();
    const ids = async (params: object) => (await run('row.list', params)).rows.map((row: { id: string }) => row.id);
    expect((await run('row.list')).total).toBe(6);
    expect(await ids({ parentId: 'root' })).toEqual([walls, roof]);
    expect(await ids({ parentId: walls, kind: 'item' })).toEqual([wall, door]);
    expect(await ids({ search: 'wall brick' })).toEqual([wall]);
    expect(await ids({ limit: 1, offset: 2 })).toEqual([labour]);
    expect(await run('row.get', { id: labour })).toEqual({ id: labour, parentId: wall, kind: 'resource', number: item(labour).nr || undefined, description: 'Mason', quantity: 10, unit: 'm²',
      resourceKind: 'labour', norm: 0.5, labourRateGroup: 'A', labourPrice: 32, unitPrice: 32, total: 320 });
  });

  it('counts only the variant on the screen', async () => {
    const { walls, door } = await estimate();
    store().setSchedule({ branchesEnabled: true, activeBranchId: 'main', branches: [{ id: 'main', name: 'Main', parentId: null }, { id: 'b', name: 'B', parentId: 'main' }] } as never);
    store().setItems(store().items.map(entry => entry.id === door ? { ...entry, branchId: 'b' } : entry));
    expect((await run('row.get', { id: walls })).total).toBe(520);
    expect((await run('row.list', { parentId: 'root' })).rows[0].total).toBe(520);
  });

  it('opens and closes rows without an undo step', async () => {
    const { walls, wall, labour, door } = await estimate();
    const steps = store().undoStack;
    await run('row.setCollapsed', { id: walls, on: true });
    await run('row.setCollapsed', { id: walls, on: true });
    expect(item(walls).isCollapsed).toBe(true);
    await run('row.show', { id: labour });
    expect([item(walls).isCollapsed, store().activeItemId, store().activeContentTab]).toEqual([false, labour, 'grid']);
    await run('row.collapseTo', { level: 'item' });
    expect(item(wall).isCollapsed).toBe(true);
    await run('row.setMeasurementLines', { id: door, lines: [{ count: 2 }] });
    await run('row.setMeasurementLinesCollapsed', { on: true });
    expect(item(door).measurementLinesCollapsed).toBe(true);
    await run('row.setMeasurementLinesCollapsed', { id: door, on: false });
    expect(item(door).measurementLinesCollapsed).toBe(false);
    expect(store().undoStack).toHaveLength(steps.length + 1);
    expect(await refused('row.setCollapsed', { id: labour, on: true })).toContain('holds no other rows');
  });
});
