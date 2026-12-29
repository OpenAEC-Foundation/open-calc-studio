import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { parseCsv } from '@/services/importers';
import { applyQuantityUpdate, proposeQuantityUpdate, quantityRows, type QuantityUpdateStatus } from '@/services/quantity/quantityUpdate';
import type { CostItem } from '@/types/costModel';

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
let order = 0;
const post = (code: string, quantity: number | null, materialPrice: number | null, unit: CostItem['unit'] = 'st', extra: Partial<CostItem> = {}) =>
  makeCostItem({ id: extra.id ?? code, code, description: `Item ${code}`, rowType: 'begrotingspost', sortOrder: order++, quantity, materialPrice, unit, ...extra });
const line = (id: string, parentId: string, quantity: number, normUnitPrice: number, extra: Partial<CostItem> = {}) =>
  makeCostItem({ id, rowType: 'regel', parentId, depth: 1, sortOrder: order++, quantity, normUnitPrice, resourceType: 'materiaal', description: id, ...extra });
const open = (...items: CostItem[]) => {
  s().addDocument({ id: 'pv', items: [] });
  useAppStore.setState({ items: recalculateItems(items) });
};
const statuses = (rows: { code: string; status: QuantityUpdateStatus }[]) => Object.fromEntries(rows.map((row) => [row.code, row.status]));
const quantity = (id: string) => s().items.find((item) => item.id === id)!.quantity;

beforeEach(() => { useAppStore.setState(initial, true); order = 0; });

describe('new quantities by code (#355)', () => {
  const file = (inverters: string) => {
    const table = parseCsv(['Code;Désignation;Quantité;Unité', 'NEW;Coffret;1;u', `INV;Onduleur;${inverters};u`, 'MOD;Module;12;u'].join('\n'), 'v2');
    return quantityRows(table, ['code', 'description', 'quantity', 'unit']);
  };

  it('changes only the matched items, whatever the order of the rows', () => {
    open(post('MOD', 10, 100), post('INV', 2, 500), post('CABLE', 80, 2, 'm'));
    const { rows, headers } = file('0');
    const plan = proposeQuantityUpdate(rows, headers);
    expect(statuses(plan.rows)).toEqual({ MOD: 'changed', INV: 'changed', CABLE: 'notInList', NEW: 'notInEstimate' });
    expect([plan.beforeTotal, plan.afterTotal]).toEqual([2160, 1360]);
    expect(quantity('MOD')).toBe(10);

    expect(applyQuantityUpdate(plan.proposalId, ['MOD', 'INV'])).toBe(2);
    expect([quantity('MOD'), quantity('INV'), quantity('CABLE')]).toEqual([12, 0, 80]);
    expect(s().items.find((item) => item.id === 'MOD')).toMatchObject({ materialPrice: 100, total: 1200 });
    expect(s().items).toHaveLength(3);
    s().setItems(s().undo()!);
    expect([quantity('MOD'), quantity('INV'), quantity('CABLE')]).toEqual([10, 2, 80]);
  });

  it('asks for a look when the quantity is empty or no number, instead of clearing it', () => {
    open(post('MOD', 10, 100), post('INV', 2, 500));
    for (const text of ['', 'à définir']) {
      const { rows, headers } = file(text);
      const plan = proposeQuantityUpdate(rows, headers);
      expect(statuses(plan.rows).INV).toBe('noQuantity');
      expect(() => applyQuantityUpdate(plan.proposalId, ['INV'])).toThrow('status changed');
    }
    expect(quantity('INV')).toBe(2);
  });

  it('reports a code that is there twice, on either side', () => {
    open(post('A', 1, 10), post('B', 1, 10, 'st', { id: 'b1' }), post('B', 3, 10, 'st', { id: 'b2' }));
    const plan = proposeQuantityUpdate([{ code: 'A', quantity: 2 }, { code: 'a ', quantity: 5 }, { code: 'B', quantity: 4 }]);
    expect(plan.rows.map((row) => row.status)).toEqual(['duplicate', 'duplicate', 'duplicate']);
    expect(plan.afterTotal).toBe(plan.beforeTotal);
  });

  it('reports another unit, and reads the same unit in another spelling', () => {
    open(post('C1', 80, 2, 'm'), post('C2', 80, 2, 'm'), post('H', 5, 40, 'uur'), post('E', 1, 5, 'kWc' as CostItem['unit']));
    const plan = proposeQuantityUpdate([{ code: 'C1', quantity: 90, unit: 'ml' }, { code: 'C2', quantity: 90, unit: 'kg' }, { code: 'H', quantity: 6, unit: 'u' }, { code: 'E', quantity: 2, unit: 'KWC' }], ['Désignation', 'Unité']);
    expect(statuses(plan.rows)).toEqual({ C1: 'changed', C2: 'otherUnit', H: 'otherUnit', E: 'changed' });
    expect(plan.rows[1].listUnit).toBe('kg');
  });

  it('leaves a quantity with a source of its own, and items without a code', () => {
    open(post('Q', 4, 10, 'st', { measurementLines: [{ id: 'm', description: '', count: 4 } as never] }), post('', 7, 10, 'st', { id: 'nocode' }));
    const plan = proposeQuantityUpdate([{ code: 'Q', quantity: 9 }]);
    expect(statuses(plan.rows)).toEqual({ Q: 'linked' });
    expect(plan.withoutCode).toBe(1);
  });

  it('takes resources along that have the quantity of the item, and names items with a line that does not', () => {
    open(post('MOD', 10, null), line('panel', 'MOD', 10, 100), post('INV', 2, null), line('inverter', 'INV', 2, 500), line('crane', 'INV', 1, 300));
    const plan = proposeQuantityUpdate([{ code: 'MOD', quantity: 12 }, { code: 'INV', quantity: 4 }]);
    expect(plan.rows.map((row) => row.ownLineQuantities ?? false)).toEqual([false, true]);
    applyQuantityUpdate(plan.proposalId, ['MOD', 'INV']);
    expect([quantity('panel'), quantity('inverter'), quantity('crane')]).toEqual([12, 4, 1]);
    expect(s().items.find((item) => item.id === 'MOD')!.total).toBe(1200);
    expect(s().items.find((item) => item.id === 'INV')!.total).toBe(2300);
  });

  it('skips headings of the list and refuses an outdated preview', () => {
    open(makeCostItem({ id: 'h', code: '1', rowType: 'chapter', description: 'Lot 1' }), post('1.1', 1, 10, 'st', { parentId: 'h', depth: 1 }));
    const plan = proposeQuantityUpdate([{ code: '1', quantity: null }, { code: '2', quantity: null }, { code: '1.1', quantity: 3 }]);
    expect(plan.rows).toHaveLength(1);
    s().updateItem('1.1', 'quantity', 5);
    expect(() => applyQuantityUpdate(plan.proposalId, ['1.1'])).toThrow('changed');
    expect(quantity('1.1')).toBe(5);
  });
});

describe('what the check of #355 found', () => {
  it('does not read a formula that was never calculated as 0', () => {
    const { rows } = quantityRows({ headers: ['Code', 'Quantité'], rows: [['A', '0'], ['B', '0']], sourceName: '', cellIssues: [{ row: 0, col: 1, address: 'B2', kind: 'uncalculated' }] } as never, ['code', 'quantity']);
    expect(rows.map((row) => row.quantity)).toEqual([null, 0]);
  });
});
