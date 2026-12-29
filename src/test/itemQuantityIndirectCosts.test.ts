// An item with its own price keeps counting with its quantity after the indirect
// costs made lines of that price; every other line keeps its own quantity.
import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { importBc3 } from '@/services/importers/bc3Importer';
import { makeCostItem } from '@/services/importers/core';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import type { CostItem } from '@/types/costModel';
import { freshEstimate, run, store } from './commandsHelper';

const initial = useAppStore.getState();
const byId = (id: string) => store().items.find((i) => i.id === id)!;
const linesOf = (id: string) => store().items.filter((i) => i.parentId === id);

/** Item `p` of 10 × 50 in a chapter, with these rows below it. */
function estimate(item: Partial<CostItem> = {}, below: CostItem[] = []) {
  store().setItems([
    makeCostItem({ id: 'h', rowType: 'chapter', description: 'Obra' }),
    makeCostItem({ id: 'p', rowType: 'begrotingspost', parentId: 'h', depth: 1, unit: 'm²', quantity: 10, normUnitPrice: 50, ...item }),
    ...below,
    ...store().items,
  ]);
}
const indirect = (percentage: number) => run('markup.setIndirectCosts', { percentage });

beforeEach(() => {
  useAppStore.setState(initial, true);
  freshEstimate();
});

describe('the quantity of an item with indirect costs', () => {
  it('an item on its own price keeps following its quantity after indirect costs are set', async () => {
    estimate();
    expect(byId('p').total).toBeCloseTo(500, 6);
    await indirect(5);
    expect(byId('p').total).toBeCloseTo(525, 6);

    store().updateItem('p', 'quantity', 20);
    expect(byId('p').total).toBeCloseTo(1050, 6);
    expect(byId('p').unitPrice).toBeCloseTo(52.5, 6);
    expect(linesOf('p').map((l) => l.quantity)).toEqual([20, 20]);
  });

  it('also with a code, a note below it, and after the item is renamed', async () => {
    estimate({ code: 'E03', description: 'Relleno' }, [makeCostItem({ rowType: 'tekstregel', parentId: 'p', depth: 2, description: 'Note' })]);
    await indirect(5);
    store().updateItem('p', 'description', 'Relleno de zanjas');
    store().updateItem('p', 'quantity', 20);
    expect(byId('p').total).toBeCloseTo(1050, 6);
  });

  it('in one go for several items, as the quantity links do, and undone in one step', async () => {
    estimate();
    store().setItems([...store().items, makeCostItem({ id: 'p2', rowType: 'begrotingspost', parentId: 'h', depth: 1, quantity: 2, normUnitPrice: 100 })]);
    await indirect(5);
    const steps = store().undoStack.length;
    store().pushHistory(store().items, 'quantity');
    store().updateItems([{ id: 'p', field: 'quantity', value: 20 }, { id: 'p2', field: 'quantity', value: 3 }]);
    expect([byId('p').total, byId('p2').total, byId('h').total].map((n) => Math.round(n * 100) / 100)).toEqual([1050, 315, 1365]);

    store().setItems(store().undo()!);
    expect(store().undoStack).toHaveLength(steps);
    expect(byId('p').total).toBeCloseTo(525, 6);
    expect(linesOf('p').map((l) => l.quantity)).toEqual([10, 10]);
  });

  it.each([0, null])('to %s and back again', async (none) => {
    estimate();
    await indirect(5);
    store().updateItem('p', 'quantity', none);
    expect(byId('p').total).toBe(0);
    store().updateItem('p', 'quantity', 20);
    expect(byId('p').total).toBeCloseTo(1050, 6);
  });

  it('from 0 to the sum of new measurement lines', async () => {
    estimate();
    await indirect(5);
    store().updateItem('p', 'quantity', 0);
    store().setMeasurementLines('p', [newMeasurementLine({ count: 30 })]);
    expect(byId('p').quantity).toBe(30);
    expect(byId('p').total).toBeCloseTo(1575, 6);
  });

  it('lines of the user keep their quantity, also a single one', async () => {
    estimate({ normUnitPrice: null }, [makeCostItem({ id: 'r', rowType: 'regel', parentId: 'p', depth: 2, description: 'Sand', unit: 'm²', quantity: 10, normUnitPrice: 50 })]);
    await indirect(5);
    store().updateItem('p', 'quantity', 20);
    expect(byId('r').quantity).toBe(10);
    expect(byId('p').total).toBeCloseTo(525, 6);
  });

  it('nothing follows once the user added a line or changed the quantity of one', async () => {
    estimate({ code: 'E03' });
    await indirect(5);
    const line = linesOf('p')[0].id;
    store().updateItem(line, 'quantity', 8);
    store().updateItem('p', 'quantity', 20);
    expect(byId(line).quantity).toBe(8);
    expect(byId('p').total).toBeCloseTo(420, 6);

    store().updateItem(line, 'quantity', 20);
    linesOf('p').filter((l) => l.percentageBase).forEach((l) => store().updateItem(l.id, 'quantity', 20));
    store().addRegel('p');
    store().updateItem('p', 'quantity', 30);
    expect(byId(line).quantity).toBe(20);
  });

  it('a quantity given to the line in the same change wins', async () => {
    estimate({ code: 'E03' });
    await indirect(5);
    const line = linesOf('p')[0].id;
    store().updateItems([{ id: 'p', field: 'quantity', value: 20 }, { id: line, field: 'quantity', value: 5 }]);
    expect(byId(line).quantity).toBe(5);
    expect(byId('p').total).toBeCloseTo(262.5, 6);
  });

  it('an imported BC3 estimate keeps the quantities of its lines, also with another percentage', async () => {
    const { items, schedule } = importBc3(String.raw`~V|SOFT|FIEBDC-3/2016|Prueba||ANSI|
~K|-9\2\3\3\2\2\2\2\EUR\|2\13\6\\21|\2\\\3\\2\2\2\-9\2\3\EUR\||
~C|OBRA##||Obra|0||0|
~C|CAP#||Capitulo|0||0|
~D|OBRA##|CAP#\1\1\|
~C|TIERRA|m3|Tierra vegetal|15.69||0|
~D|CAP#|TIERRA\1\100\|
`);
    store().setSchedule(schedule);
    store().setItems(items);
    const post = store().items.find((i) => i.code === 'TIERRA')!;
    expect(linesOf(post.id).map((l) => l.code)).toEqual(['TIERRA.CD', '%CI']);
    await indirect(3);
    store().updateItem(post.id, 'quantity', 200);
    expect(linesOf(post.id).map((l) => l.quantity)).toEqual([100, 100]);
  });
});
