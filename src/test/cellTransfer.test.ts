// #278: de waarde van een cel overnemen in een andere volgt de regels van
// typen in de cel. Waar typen eerst iets vraagt, blijft de cel zoals hij is.
import { describe, expect, it } from 'vitest';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { readCell, writeCells, type TransferContext } from '@/services/grid/cellTransfer';
import type { GridView } from '@/state/slices/uiSlice';
import type { CostItem, CostSchedule } from '@/types/costModel';

const line = (partial: Partial<CostItem> = {}) => ({
  id: 'r', rowType: 'regel', parentId: 'p', depth: 1, code: '', description: '', unit: 'm²', quantity: null,
  normQuantity: null, normFactor: null, normUnitPrice: null, materialPrice: null, laborPrice: null, unitPrice: 0, total: 0,
  resourceType: null, tariefGroep: null, verrekenbaar: null, nr: '', ...partial,
}) as CostItem;
const ctx = (gridView: GridView): TransferContext => ({ gridView, schedule: { tarieven: { A: 64, B: 43, C: 82 } } as unknown as CostSchedule });
/** Kolom `key` van `from` naar `to` (kolom `toKey`). */
function transfer(view: GridView, key: string, from: CostItem, to: CostItem, toKey = key) {
  const column = (k: string) => getColumnsForView(view, false).find((c) => c.key === k)!;
  return writeCells(to, [{ column: column(toKey), value: readCell(from, column(key), ctx(view)) }], ctx(view)).patches.map((p) => [p.field, p.value]);
}

describe('taking over a cell value', () => {
  it('a number, an empty cell and a calculated amount', () => {
    expect(transfer('st', 'quantity', line({ quantity: 1.23456 }), line({ quantity: 2 }))).toEqual([['quantity', 1.23456]]);
    expect(transfer('st', 'quantity', line(), line({ quantity: 2 }))).toEqual([['quantity', null]]);
    expect(transfer('st', 'unitPrice', line({ unitPrice: 12.345 }), line(), 'normUnitPrice')).toEqual([['normUnitPrice', 12.35]]);
  });

  it('a value only goes where it fits', () => {
    expect(transfer('st', 'description', line({ description: 'x' }), line(), 'quantity')).toEqual([]);
    expect(transfer('st', 'unit', line({ unit: 'm³' }), line(), 'description')).toEqual([]);
    expect(transfer('st', 'quantity', line({ quantity: 2 }), line({ rowType: 'chapter' }))).toEqual([]);
    expect(transfer('st', 'total', line({ rowType: 'begrotingspost', total: 5 }), line(), 'total')).toEqual([]);
  });

  it('the price of an item replaces its imported price', () => {
    expect(transfer('st', 'normUnitPrice', line({ normUnitPrice: 8 }), line({ rowType: 'begrotingspost', materialPrice: 5, laborPrice: 1 })))
      .toEqual([['materialPrice', null], ['laborPrice', null], ['normUnitPrice', 8]]);
  });

  it('hourly wage: a group or an own amount, not on a line that uses its norm as consumption', () => {
    const labour = { resourceType: 'arbeid', normQuantity: 0.5 } as const;
    expect(transfer('wpcalc', 'tarief', line({ ...labour, tariefGroep: 'B' }), line({ ...labour, labourRate: 70 }))).toEqual([['labourRate', null], ['tariefGroep', 'B']]);
    expect(transfer('wpcalc', 'tarief', line({ ...labour, labourRate: 70 }), line({ ...labour, tariefGroep: 'A' }))).toEqual([['labourRate', 70], ['tariefGroep', null]]);
    expect(transfer('wpcalc', 'tarief', line({ ...labour, tariefGroep: 'B' }), line({ resourceType: 'materiaal', normQuantity: 2 }))).toEqual([]);
  });

  it('UI-2: per unit is norm ÷ divisor, and a line with a divisor keeps it', () => {
    expect(transfer('wpcalc', 'productienorm', line({ normQuantity: 1, normFactor: 10 }), line())).toEqual([['normQuantity', 0.1]]);
    expect(transfer('wpcalc', 'productienorm', line({ normQuantity: 3 }), line({ normQuantity: 1, normFactor: 10 }))).toEqual([]);
  });

  it('UI-2: a labour line whose price would go away keeps its unit', () => {
    const wage = { resourceType: 'arbeid', tariefGroep: 'A' } as const;
    expect(transfer('wpcalc', 'unit', line({ unit: 'uur' }), line({ ...wage, normUnitPrice: 50 }))).toEqual([]);
    expect(transfer('wpcalc', 'unit', line({ unit: 'uur' }), line(wage))).toEqual([['unit', 'uur']]);
  });
});
