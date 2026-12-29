// Pasted rows are calculated with the rates of this estimate and come in a variant where they can be seen.
import { beforeEach, describe, expect, it } from 'vitest';
import '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import { makeCostItem } from '@/services/importers/core';

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
const byId = (id: string) => s().items.find((i) => i.id === id)!;

/** The active row on an item, as a click in the grid does. */
function select(id: string) {
  const index = s().getGridRows().findIndex((row) => row.id === id);
  expect(index).toBeGreaterThanOrEqual(0);
  s().setActiveCell(index, 1);
  expect(s().activeItemId).toBe(id);
}

/** Item "Copied" (id p) with a labour line of 10 × 1 hour in group A. */
const source = (branchId?: string) => [
  makeCostItem({ id: 'h', rowType: 'chapter', description: 'Chapter' }),
  makeCostItem({ id: 'q', rowType: 'begrotingspost', parentId: 'h', depth: 1, description: 'Shared', quantity: 1, normUnitPrice: 5 }),
  makeCostItem({ id: 'p', rowType: 'begrotingspost', parentId: 'h', depth: 1, description: 'Copied', quantity: 1, branchId }),
  makeCostItem({ id: 'r', rowType: 'regel', parentId: 'p', depth: 2, description: 'Labour', unit: 'uur', resourceType: 'arbeid', quantity: 10, normQuantity: 1, tariefGroep: 'A', branchId }),
];
const target = () => [
  makeCostItem({ id: 'h2', rowType: 'chapter', description: 'Target chapter' }),
  makeCostItem({ id: 'q2', rowType: 'begrotingspost', parentId: 'h2', depth: 1, description: 'Target item', quantity: 1, normUnitPrice: 5 }),
];

beforeEach(() => {
  useAppStore.setState(initial, true);
  s().addDocument();
  s().setItems([]);
  s().setGridView('st');
});

describe('pasting: rates and variants', () => {
  it('labour pasted into an estimate with another rate is calculated with that rate at once', () => {
    s().updateTarieven({ A: 64, B: 43, C: 82 });
    s().setItems(source());
    expect(byId('r').total).toBeCloseTo(640, 6);
    s().copyItems([byId('p')]);

    s().addDocument();
    s().updateTarieven({ A: 100, B: 43, C: 82 });
    s().setItems(target());
    select('q2');
    s().pasteItems();

    const pasted = s().items.find((i) => i.description === 'Labour')!;
    expect(pasted.total).toBeCloseTo(1000, 6);
    expect(byId('h2').total).toBeCloseTo(1005, 6);
  });

  it('a row copied from one variant and pasted in another is visible there', () => {
    s().setSchedule({ branchesEnabled: true, activeBranchId: 'x', branches: [
      { id: 'main', name: 'main', parentId: null },
      { id: 'x', name: 'X', parentId: 'main' },
      { id: 'y', name: 'Y', parentId: 'main' },
    ] });
    s().setItems(source('x'));
    s().copyItems([byId('p')]);
    s().setActiveBranch('y');
    select('q');
    const count = s().items.length;
    s().pasteItems();

    expect(s().items).toHaveLength(count + 2);
    const visible = s().getGridRows().map((row) => row.description);
    expect(visible).toContain('Copied');
    expect(visible).toContain('Labour');
  });

  it('a pasted row does not keep a variant that estimate does not have', () => {
    s().setSchedule({ branchesEnabled: true, activeBranchId: 'x', branches: [
      { id: 'main', name: 'main', parentId: null },
      { id: 'x', name: 'X', parentId: 'main' },
    ] });
    s().setItems(source('x'));
    s().copyItems([byId('p')]);

    s().addDocument();
    s().setSchedule({ branchesEnabled: true, activeBranchId: 'other', branches: [
      { id: 'main', name: 'main', parentId: null },
      { id: 'other', name: 'Other', parentId: 'main' },
    ] });
    s().setItems(target());
    select('q2');
    s().pasteItems();

    expect(s().items.some((i) => i.description === 'Copied')).toBe(true);
    const visible = s().getGridRows().map((row) => row.description);
    expect(visible).toContain('Copied');
    expect(visible).toContain('Labour');
  });

  /** Variants X and Y on top of main, with the item "Copied" in X on the screen. */
  function variants() {
    s().setSchedule({ branchesEnabled: true, activeBranchId: 'x', branches: [
      { id: 'main', name: 'main', parentId: null },
      { id: 'x', name: 'X', parentId: 'main' },
      { id: 'y', name: 'Y', parentId: 'main' },
    ] });
    s().setItems(source('x'));
  }
  const named = (description: string) => s().items.filter((i) => i.description === description);
  const shown = (description: string) => s().getGridRows().filter((i) => i.description === description).length;

  it('a copy inside a variant, in a shared chapter, does not come in the other variants', () => {
    variants();
    s().copyItems([byId('p')]);
    select('q');
    s().pasteItems();
    expect(named('Copied').map((i) => i.branchId)).toEqual(['x', 'x']);
    expect(named('Labour').map((i) => i.branchId)).toEqual(['x', 'x']);
    s().setActiveBranch('y');
    expect(shown('Copied')).toBe(0);
  });

  it('cut rows move to the variant on the screen, and not to all variants', () => {
    variants();
    s().cutItems([byId('p')]);
    s().setActiveBranch('y');
    select('q');
    s().pasteItems();
    expect(named('Copied').map((i) => [i.id, i.branchId])).toEqual([['p', 'y']]);
    expect(byId('r').branchId).toBe('y');
    expect(shown('Copied')).toBe(1);
    s().setActiveBranch('x');
    expect(shown('Copied')).toBe(0);
  });

  it('is visible too when the active row is still one of the other variant', () => {
    variants();
    select('p');
    s().copyItems([byId('p')]);
    s().setActiveBranch('y');
    s().pasteItems();
    expect(shown('Copied')).toBe(1);
  });

  it('takes the variant of its new parent when its own cannot be seen there', () => {
    variants();
    s().setActiveBranch(undefined);
    s().setItems([...s().items,
      makeCostItem({ id: 'hy', rowType: 'chapter', description: 'Only in Y', branchId: 'y' }),
      makeCostItem({ id: 'qy', rowType: 'begrotingspost', parentId: 'hy', depth: 1, description: 'In Y', quantity: 1, normUnitPrice: 5, branchId: 'y' }),
    ]);
    s().copyItems([byId('p')]);
    select('qy');
    s().pasteItems();
    const copy = named('Copied').find((i) => i.id !== 'p')!;
    expect(copy).toMatchObject({ parentId: 'hy', branchId: 'y' });
    expect(named('Labour').find((i) => i.parentId === copy.id)!.branchId).toBe('y');
  });

  it('an unknown variant goes when all variants are shown together', () => {
    s().setItems(source('gone'));
    s().copyItems([byId('p')]);
    s().addDocument();
    s().setItems(target());
    select('q2');
    s().pasteItems();
    expect(named('Copied')[0].branchId).toBeUndefined();
    expect(named('Labour')[0].branchId).toBeUndefined();
  });

  it('a copied shared chapter keeps the alternatives in it', () => {
    variants();
    s().setItems([...s().items, makeCostItem({ id: 'a', rowType: 'begrotingspost', parentId: 'h', depth: 1, description: 'Alternative', quantity: 1, normUnitPrice: 5, branchId: 'y' })]);
    s().copyItems([byId('h')]);
    select('h');
    s().pasteItems();
    expect(named('Copied').map((i) => i.branchId)).toEqual(['x', 'x']);
    expect(named('Alternative').map((i) => i.branchId)).toEqual(['y', 'y']);
    expect(shown('Alternative')).toBe(0);
  });
});
