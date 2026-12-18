import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'st', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'regel', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

/** Bevriest een stand tot in de diepte: elke wijziging ter plekke gooit dan een fout. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as object)) deepFreeze(child);
  }
  return value;
}

const initial = useAppStore.getState();
beforeEach(() => { useAppStore.setState(initial, true); });

function seed(): void {
  useAppStore.getState().setItems([
    mkItem({ id: 'h1', rowType: 'chapter', description: 'Hoofdstuk 1' }),
    mkItem({ id: 'p1', rowType: 'begrotingspost', parentId: 'h1', depth: 1, quantity: 10, unit: 'm²', description: 'Post 1' }),
    mkItem({ id: 'r1', parentId: 'p1', depth: 2, quantity: 10, normUnitPrice: 4, description: 'Regel 1' }),
    mkItem({ id: 'r2', parentId: 'p1', depth: 2, quantity: 10, normUnitPrice: 2.5, description: 'Regel 2' }),
    mkItem({ id: 'h2', rowType: 'chapter', description: 'Hoofdstuk 2', sortOrder: 1 }),
    mkItem({ id: 'p2', rowType: 'begrotingspost', parentId: 'h2', depth: 1, quantity: 3, materialPrice: 7, description: 'Post 2' }),
  ]);
}

/** Eén bewerking als ongedaan-stap, zoals het grid dat doet: eerst de stand vastleggen, dan wijzigen. */
function step(description: string, edit: () => void): void {
  const state = useAppStore.getState();
  state.pushHistory(state.items, description);
  edit();
}

describe('knownbug 223: undo-snapshots zonder diepe kopie', () => {
  it('bewaart de stand zelf in plaats van een kopie', () => {
    seed();
    const before = useAppStore.getState().items;
    useAppStore.getState().pushHistory(before, 'stap');
    expect(useAppStore.getState().undoStack[0].items).toBe(before);
    useAppStore.getState().updateItem('r1', 'normUnitPrice', 9);
    const after = useAppStore.getState().items;
    expect(useAppStore.getState().undo()).toBe(before);
    expect(useAppStore.getState().redoStack[0].items).toBe(after);
  });

  it('undo en redo geven na een reeks bewerkingen exact dezelfde items terug', () => {
    seed();
    const store = () => useAppStore.getState();
    const edits: Array<[string, () => void]> = [
      ['prijs', () => store().updateItem('r1', 'normUnitPrice', 9)],
      ['aantal', () => store().updateItem('p1', 'quantity', 12)],
      ['meetregels', () => store().setMeasurementLines('p2', [{ id: 'm1', description: 'vak', count: 2, length: 3, width: null, height: null }] as any)],
      ['omschrijving', () => store().updateItem('r2', 'description', 'Gewijzigd')],
      ['verwijderen', () => store().deleteItem('r2')],
      ['verplaatsen', () => store().moveItems(['p2'], 'p1', 'after')],
      ['tariefgroep', () => store().updateItem('r1', 'tariefGroep', 'A')],
    ];
    // Elke stand bevroren: een bewerking die een oude stand ter plekke wijzigt, valt hier door de mand.
    const states: CostItem[][] = [deepFreeze(store().items)];
    for (const [description, edit] of edits) {
      step(description, edit);
      states.push(deepFreeze(store().items));
    }
    const copies = states.map(items => structuredClone(items));

    for (let i = edits.length - 1; i >= 0; i--) {
      const restored = store().undo();
      expect(restored).not.toBeNull();
      store().setItems(restored!);
      expect(store().items).toEqual(copies[i]);
    }
    expect(store().canUndo()).toBe(false);
    for (let i = 1; i <= edits.length; i++) {
      const restored = store().redo();
      expect(restored).not.toBeNull();
      store().setItems(restored!);
      expect(store().items).toEqual(copies[i]);
    }
    expect(store().canRedo()).toBe(false);
    // De bewaarde standen zelf zijn onderweg niet veranderd.
    states.forEach((items, i) => expect(items).toEqual(copies[i]));
  });

  it('een extensie die posten ter plekke wijzigt, houdt een werkende ongedaan-stap', async () => {
    seed();
    const { createExtensionApi } = await import('@/extensions/extensionApi');
    const api = createExtensionApi('test-extensie', []);
    const before = structuredClone(useAppStore.getState().items);
    api.data.pushHistory('Extensie');
    const live = api.data.getItems();
    live.find((item: CostItem) => item.id === 'r1')!.normUnitPrice = 99;
    api.data.recalculate();
    expect(useAppStore.getState().items.find(item => item.id === 'r1')!.normUnitPrice).toBe(99);
    useAppStore.getState().setItems(useAppStore.getState().undo()!);
    expect(useAppStore.getState().items).toEqual(before);
  });
});
