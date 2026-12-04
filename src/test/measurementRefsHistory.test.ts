// #139, restpunt uit #137: een post die via een verwijzing meeverandert.
// Eén keer Ctrl+Z zet de bron en alle meeveranderde posten samen terug
// (en Ctrl+Y weer vooruit), en de meeveranderde post krijgt een regel in zijn
// wijzigingshistorie, zodat hij kleurt bij "Wijzigingen bijhouden".
import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import { withReferenceHistory } from '@/services/measurement/measurementRefs';
import { isItemChangedSince } from '@/services/history/itemHistory';
import type { CostItem } from '@/types/costModel';

const s = () => useAppStore.getState();
const initial = useAppStore.getState();
const byId = (id: string) => s().items.find((i) => i.id === id)!;

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'm²', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'begrotingspost', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

/** Stucwerk (met meetregels), verfwerk verwijst naar stucwerk, plafond verwijst naar verfwerk (een keten). */
function setup() {
  useAppStore.setState(initial, true);
  s().setItems([
    mkItem({ id: 'h', rowType: 'chapter', code: '21' }),
    mkItem({ id: 'plaster', parentId: 'h', depth: 1, quantity: 1 }),
    mkItem({ id: 'paint', parentId: 'h', depth: 1, quantity: 1 }),
    mkItem({ id: 'paint-labour', parentId: 'paint', depth: 2, rowType: 'regel', quantity: 1, normUnitPrice: 5 }),
    mkItem({ id: 'ceiling', parentId: 'h', depth: 1, quantity: 1 }),
  ]);
  s().setMeasurementLines('plaster', [newMeasurementLine({ id: 'b', count: 2, length: 10 })]);
  s().setMeasurementLines('paint', [newMeasurementLine({ id: 'a', count: 1, formulas: { count: '={p:plaster}' } })]);
  s().setMeasurementLines('ceiling', [newMeasurementLine({ id: 'c', count: 1, length: 1, formulas: { length: '={p:paint}/2' } })]);
}

const state = () => ['plaster', 'paint', 'paint-labour', 'ceiling'].map((id) => byId(id).quantity);

describe('meeveranderende posten en ongedaan maken', () => {
  beforeEach(setup);

  it('uitgangspunt: de keten volgt de bron', () => {
    expect(state()).toEqual([20, 20, 20, 10]);
  });

  it('bron via de meetregels: één Ctrl+Z zet alles terug, Ctrl+Y alles vooruit', () => {
    s().pushHistory(s().items, 'meetregels');
    s().setMeasurementLines('plaster', [newMeasurementLine({ id: 'b', count: 3, length: 10 })]);
    expect(state()).toEqual([30, 30, 30, 15]);
    s().setItems(s().undo()!);
    expect(state()).toEqual([20, 20, 20, 10]);
    expect(byId('ceiling').measurementLines![0].length).toBe(10);
    s().setItems(s().redo()!);
    expect(state()).toEqual([30, 30, 30, 15]);
    expect(s().undoStack).toHaveLength(1);
  });

  it('bron via de hoeveelheid in de grid: hetzelfde', () => {
    s().setMeasurementLines('plaster', undefined as never);
    s().pushHistory(s().items, 'hoeveelheid');
    s().updateItem('plaster', 'quantity', 8);
    expect(state()).toEqual([8, 8, 8, 4]);
    s().setItems(s().undo()!);
    expect(state()).toEqual([20, 20, 20, 10]);
  });

  it('meeveranderde posten krijgen een regel in hun wijzigingshistorie', () => {
    const since = new Date(Date.now() - 1).toISOString();
    s().setMeasurementLines('plaster', [newMeasurementLine({ id: 'b', count: 3, length: 10 })]);
    // Binnen 2 minuten voegt de historie wijzigingen van hetzelfde veld samen (oude waarde = de eerste).
    expect(byId('paint').history!.slice(-1)[0]).toMatchObject({ field: 'quantity', newValue: 30 });
    expect(byId('ceiling').history!.slice(-1)[0]).toMatchObject({ field: 'quantity', newValue: 15 });
    expect(isItemChangedSince(byId('paint'), since)).toBe(true);
    // De bewerkte post zelf: één regel, niet twee
    expect(byId('plaster').history!.filter((h) => h.newValue === 30)).toHaveLength(1);
  });

  it('een bewerking zonder gevolg voor de hoeveelheid geeft geen historie', () => {
    const before = byId('paint').history?.length ?? 0;
    s().updateItem('plaster', 'description', 'Stucwerk');
    expect(byId('paint').history?.length ?? 0).toBe(before);
  });

  it('withReferenceHistory: zonder meeveranderde post dezelfde lijst', () => {
    const items = s().items;
    expect(withReferenceHistory(items, items, 'plaster', 'u', Date.now())).toBe(items);
  });
});
