import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { variantItems } from '@/services/grid/variantScope';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { makeCostItem } from '@/services/importers/core';

const initial = useAppStore.getState();
const state = () => useAppStore.getState();
const item = (id: string) => state().items.find(i => i.id === id);
const rowIds = () => state().getGridRows().map(r => r.id);

beforeEach(() => {
  useAppStore.setState(initial, true);
  state().setSchedule({ branchesEnabled: true, activeBranchId: undefined, branches: [
    { id: 'main', name: 'main', parentId: null },
    { id: 'alt', name: 'Alt', parentId: 'main' },
    { id: 'sub', name: 'Sub', parentId: 'alt' },
    { id: 'other', name: 'Other', parentId: 'main' },
  ] });
  state().setItems([
    makeCostItem({ id: 'h1', rowType: 'chapter', sortOrder: 0 }),
    makeCostItem({ id: 'p1', rowType: 'begrotingspost', parentId: 'h1', depth: 1, quantity: 1, normUnitPrice: 100 }),
    makeCostItem({ id: 'h2', rowType: 'chapter', sortOrder: 1, branchId: 'alt' }),
    makeCostItem({ id: 'p2', rowType: 'begrotingspost', parentId: 'h2', depth: 1, quantity: 1, normUnitPrice: 50, branchId: 'alt' }),
  ]);
  useAppStore.setState({ gridView: 'st', undoStack: [], redoStack: [] });
});

describe('knownbug 161: de variantkolom is geen invoerkolom', () => {
  it('de kolom Variant is niet bewerkbaar, zodat een commit nooit naar een veld "branch" schrijft', () => {
    for (const view of ['st', 'wpcalc', 'simple'] as const) {
      expect(getColumnsForView(view, true).find(c => c.key === 'branch')?.editable).toBe(false);
    }
  });
});

describe('knownbug 162: een variant verwijderen laat geen verborgen regels achter', () => {
  it('de regels gaan naar de bovenliggende variant en tellen daar zichtbaar mee', () => {
    state().assignItemsToBranch(['p2'], 'sub');
    state().removeBranch('sub');
    expect(item('p2')?.branchId).toBe('alt');
    expect(item('h2')?.branchId).toBe('alt');
  });

  it('sub-varianten gaan mee: alles komt in de ouder van de verwijderde variant', () => {
    state().assignItemsToBranch(['p2'], 'sub');
    state().removeBranch('alt');
    expect(state().schedule.branches?.map(b => b.id)).toEqual(['main', 'other']);
    expect(item('h2')?.branchId).toBe('main');
    expect(item('p2')?.branchId).toBe('main');
    // Geen regel wijst nog naar een variant die niet meer bestaat.
    const known = new Set(state().schedule.branches?.map(b => b.id));
    expect(state().items.every(i => known.has(i.branchId ?? 'main'))).toBe(true);
    // Grid en totaal zijn het eens, ook met een andere variant actief.
    state().setActiveBranch('other');
    expect(rowIds()).toEqual(['h1', 'p1', 'h2', 'p2']);
    expect(variantCalculatedItems(state().items, state().schedule).find(i => i.id === 'h2')?.total).toBe(50);
  });

  it('regels van andere varianten blijven waar ze zijn', () => {
    state().assignItemsToBranch(['p1'], 'other');
    state().removeBranch('alt');
    expect(item('p1')?.branchId).toBe('other');
  });
});

describe('knownbug 163: het variantfilter werkt per deelboom en nieuwe regels erven de variant', () => {
  it('een regel zonder eigen variant onder een verborgen ouder is ook verborgen', () => {
    const items = [...state().items, makeCostItem({ id: 'px', rowType: 'begrotingspost', parentId: 'h2', depth: 1, quantity: 1, normUnitPrice: 7 })];
    const scoped = variantItems(items, { ...state().schedule, activeBranchId: 'other' });
    expect(scoped.map(i => i.id)).toEqual(['h1', 'p1']);
  });

  it('werkt ook op een deellijst zonder de ouders (ouder niet in de lijst = niet verborgen)', () => {
    const only = state().items.filter(i => i.id === 'p1');
    expect(variantItems(only, { ...state().schedule, activeBranchId: 'other' }).map(i => i.id)).toEqual(['p1']);
  });

  it('een nieuwe post, regel, tekstregel, witregel en hoofdstuk nemen de variant van hun ouder over', () => {
    const post = state().addItem('h2');
    const regel = state().addRegel('p2');
    const bwk = state().addBewakingspost('h2');
    const tekst = state().addTekstregel('p2');
    const wit = state().addWitregel('p2');
    const sub = state().addChapter('h2');
    for (const id of [post, regel, bwk, tekst, wit, sub]) expect(item(id)?.branchId).toBe('alt');
  });

  it('onder een ouder zonder variant blijft een nieuwe regel zonder variant', () => {
    const regel = state().addRegel('p1');
    expect(item(regel)?.branchId).toBeUndefined();
    expect(item(state().addChapter(null))?.branchId).toBeUndefined();
  });

  it('een post onder een verborgen hoofdstuk verschijnt niet in het blok van het vorige hoofdstuk', () => {
    const post = state().addItem('h2');
    state().setActiveBranch('other');
    expect(rowIds()).toEqual(['h1', 'p1']);
    expect(rowIds()).not.toContain(post);
  });
});

describe('knownbug 164: inspringen kiest de ouder uit de zichtbare variant', () => {
  beforeEach(() => {
    state().setItems([
      makeCostItem({ id: 'h1', rowType: 'chapter', sortOrder: 0 }),
      makeCostItem({ id: 'a', rowType: 'begrotingspost', parentId: 'h1', depth: 1, sortOrder: 0 }),
      makeCostItem({ id: 'b', rowType: 'begrotingspost', parentId: 'h1', depth: 1, sortOrder: 1, branchId: 'alt' }),
      makeCostItem({ id: 'c', rowType: 'regel', parentId: 'h1', depth: 1, sortOrder: 2 }),
    ]);
  });

  it('slaat een broer uit een verborgen variant over', () => {
    state().setActiveBranch('other');
    state().indentItem('c');
    expect(item('c')?.parentId).toBe('a');
  });

  it('zonder actieve variant blijft de vorige broer de ouder', () => {
    state().indentItem('c');
    expect(item('c')?.parentId).toBe('b');
  });

  it('is er geen zichtbare broer ervoor, dan gebeurt er niets', () => {
    state().setItems(state().items.filter(i => i.id !== 'a'));
    state().setActiveBranch('other');
    state().indentItem('c');
    expect(item('c')?.parentId).toBe('h1');
  });
});
