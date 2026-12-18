import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { makeCostItem } from '@/services/importers/core';

const initial = useAppStore.getState();
const state = () => useAppStore.getState();
const regel = () => state().items.find(i => i.id === 'r')!;

beforeEach(() => {
  useAppStore.setState(initial, true);
  state().setItems([
    makeCostItem({ id: 'h', rowType: 'chapter' }),
    makeCostItem({ id: 'p', rowType: 'begrotingspost', parentId: 'h', depth: 1, quantity: 1 }),
    makeCostItem({ id: 'r', rowType: 'regel', parentId: 'p', depth: 2, quantity: 8, resourceType: 'arbeid' }),
  ]);
});

describe('knownbug 266: eenheid van uur af draait het automatisch ingevulde terug', () => {
  it('uur op een arbeidsregel vult groep A en norm 1; een andere eenheid haalt ze weer weg', () => {
    state().updateItem('r', 'unit', 'uur');
    expect(regel().tariefGroep).toBe('A');
    expect(regel().normQuantity).toBe(1);
    expect(regel().total).toBeGreaterThan(0);

    state().updateItem('r', 'unit', 'st');
    expect(regel().tariefGroep).toBeNull();
    expect(regel().normQuantity).toBeNull();
    expect(regel().laborPrice).toBeNull();
    expect(regel().total).toBe(0);
    // De soort koos de gebruiker zelf: die blijft.
    expect(regel().resourceType).toBe('arbeid');
  });

  it('een zelf gekozen groep of norm blijft staan', () => {
    state().updateItem('r', 'unit', 'uur');
    state().updateItem('r', 'tariefGroep', 'B');
    state().updateItem('r', 'unit', 'st');
    expect(regel().tariefGroep).toBe('B');
    expect(regel().normQuantity).toBe(1);

    state().updateItem('r', 'unit', 'uur');
    state().updateItem('r', 'tariefGroep', 'A');
    state().updateItem('r', 'normQuantity', 0.5);
    state().updateItem('r', 'unit', 'st');
    expect(regel().tariefGroep).toBe('A');
    expect(regel().normQuantity).toBe(0.5);
  });

  it('een eigen uurloon of een prijs op de regel blijft staan', () => {
    state().updateItem('r', 'unit', 'uur');
    state().updateItem('r', 'normUnitPrice', 12);
    state().updateItem('r', 'unit', 'st');
    expect(regel().tariefGroep).toBe('A');
    expect(regel().normQuantity).toBe(1);
  });

  it('een regel die geen arbeid is, verandert niet', () => {
    state().updateItem('r', 'resourceType', 'materieel');
    state().updateItem('r', 'unit', 'uur');
    state().updateItem('r', 'tariefGroep', 'A');
    state().updateItem('r', 'normQuantity', 1);
    state().updateItem('r', 'unit', 'dgn');
    expect(regel().tariefGroep).toBe('A');
    expect(regel().normQuantity).toBe(1);
  });
});
