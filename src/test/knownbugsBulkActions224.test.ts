import { beforeEach, describe, expect, it, vi } from 'vitest';

// Telt de herberekeningen; de berekening zelf blijft de echte.
const recalcs = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/services/calculation/calculator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/calculation/calculator')>();
  return {
    ...actual,
    recalculateItems: (...args: Parameters<typeof actual.recalculateItems>) => {
      recalcs.count++;
      return actual.recalculateItems(...args);
    },
  };
});

import { useAppStore } from '@/state/appStore';
import { makeCostItem } from '@/services/importers/core';
import type { CostItem } from '@/types/costModel';

const initial = useAppStore.getState();
const state = () => useAppStore.getState();

/** Tien posten met elk een materiaalregel en een arbeidsregel met tariefgroep. */
function fill() {
  const items: CostItem[] = [makeCostItem({ id: 'h', rowType: 'chapter', description: 'Hoofdstuk' })];
  for (let i = 0; i < 10; i++) {
    items.push(makeCostItem({
      id: `p${i}`, rowType: 'begrotingspost', parentId: 'h', depth: 1, quantity: 2 + i, unit: 'm²',
      description: `Post oud ${i}`, normUnitPrice: 5, materialPrice: 3, laborPrice: 2,
    }));
    items.push(makeCostItem({
      id: `m${i}`, rowType: 'regel', parentId: `p${i}`, depth: 2, quantity: 1 + i, unit: 'st',
      description: `Materiaal oud ${i}`, normUnitPrice: 12.5, resourceType: 'materiaal',
    }));
    items.push(makeCostItem({
      id: `a${i}`, rowType: 'regel', parentId: `p${i}`, depth: 2, quantity: 3, unit: 'm²',
      description: `Arbeid oud ${i}`, normQuantity: 0.5, tariefGroep: 'A', resourceType: 'arbeid',
    }));
  }
  useAppStore.setState(initial, true);
  state().setItems(items);
}

/** De posten zonder tijdstip in de historie en zonder IFC-id: die verschillen per aanroep. */
const comparable = () => JSON.parse(JSON.stringify(state().items, (key, value) => (key === 'timestamp' || key === 'at' || key === 'ifcGuid' ? undefined : value)));

type Patch = Parameters<ReturnType<typeof state>['updateItems']>[0][number];

/** Zelfde wijzigingen, één keer los per stuk en één keer in één keer. */
function bothWays(patches: Patch[]) {
  fill();
  for (const p of patches) state().updateItem(p.id, p.field, p.value);
  const sequential = comparable();
  fill();
  recalcs.count = 0;
  state().updateItems(patches);
  return { sequential, batched: comparable(), recalculations: recalcs.count };
}

beforeEach(fill);

describe('knownbug 224: bulkacties herberekenen één keer', () => {
  it('cellen leegmaken op veel rijen geeft hetzelfde resultaat met één herberekening', () => {
    const patches: Patch[] = [];
    for (let i = 0; i < 10; i++) patches.push({ id: `m${i}`, field: 'normUnitPrice', value: null });
    const r = bothWays(patches);
    expect(r.batched).toEqual(r.sequential);
    expect(r.recalculations).toBe(1);
    expect(state().items.find((i) => i.id === 'm3')!.total).toBe(0);
  });

  it('de prijs van posten wissen neemt materiaal en loon mee, net als los', () => {
    const patches: Patch[] = [];
    for (let i = 0; i < 10; i++) {
      patches.push({ id: `p${i}`, field: 'materialPrice', value: null });
      patches.push({ id: `p${i}`, field: 'laborPrice', value: null });
      patches.push({ id: `p${i}`, field: 'normUnitPrice', value: null });
    }
    const r = bothWays(patches);
    expect(r.batched).toEqual(r.sequential);
    expect(r.recalculations).toBe(1);
  });

  it('norm en tariefgroep wissen volgt dezelfde regels (het loon vervalt)', () => {
    const patches: Patch[] = [];
    for (let i = 0; i < 10; i++) {
      patches.push(i % 2 ? { id: `a${i}`, field: 'normQuantity', value: null } : { id: `a${i}`, field: 'tariefGroep', value: null });
    }
    const r = bothWays(patches);
    expect(r.batched).toEqual(r.sequential);
    expect(r.recalculations).toBe(1);
    expect(state().items.find((i) => i.id === 'a1')!.laborPrice).toBeNull();
  });

  it('eenheid en soort op dezelfde regel na elkaar: arbeid in uren krijgt groep A en norm 1', () => {
    const patches: Patch[] = [];
    for (let i = 0; i < 10; i++) {
      patches.push({ id: `m${i}`, field: 'normUnitPrice', value: null });
      patches.push({ id: `m${i}`, field: 'resourceType', value: 'arbeid' });
      patches.push({ id: `m${i}`, field: 'unit', value: 'uur' });
    }
    const r = bothWays(patches);
    expect(r.batched).toEqual(r.sequential);
    expect(r.recalculations).toBe(1);
    expect(state().items.find((i) => i.id === 'm0')!.tariefGroep).toBe('A');
  });

  it('zoeken en vervangen, opmaak en btw-tarief in één keer', () => {
    const patches: Patch[] = [];
    for (let i = 0; i < 10; i++) {
      patches.push({ id: `p${i}`, field: 'description', value: `Post nieuw ${i}` });
      patches.push({ id: `m${i}`, field: 'textBold', value: true });
      patches.push({ id: `a${i}`, field: 'btwTarief', value: 'laag' });
    }
    patches.push({ id: 'p0', field: 'verrekenbaar', value: 'V' }); // alleen op hoofdstukken: genegeerd
    patches.push({ id: 'h', field: 'verrekenbaar', value: 'V' });
    const r = bothWays(patches);
    expect(r.batched).toEqual(r.sequential);
    expect(r.recalculations).toBe(1);
    expect(state().items.find((i) => i.id === 'p0')!.verrekenbaar ?? null).toBeNull();
    expect(state().items.find((i) => i.id === 'h')!.verrekenbaar).toBe('V');
  });

  it('een lege lijst of onbekende rijen veranderen niets en rekenen niet', () => {
    const before = state().items;
    recalcs.count = 0;
    state().updateItems([]);
    state().updateItems([{ id: 'bestaat-niet', field: 'quantity', value: 5 }]);
    state().deleteItems([]);
    expect(state().items).toBe(before);
    expect(recalcs.count).toBe(0);
  });

  it('veel rijen verwijderen geeft hetzelfde resultaat met één herberekening', () => {
    const ids = ['m0', 'p3', 'a5', 'p7', 'm7'];
    for (const id of [...ids].reverse()) state().deleteItem(id);
    const sequential = comparable();
    fill();
    recalcs.count = 0;
    state().deleteItems(ids);
    expect(comparable()).toEqual(sequential);
    expect(recalcs.count).toBe(1);
    // Een post verwijderen neemt zijn regels mee.
    expect(state().items.some((i) => i.id === 'm3' || i.id === 'a3')).toBe(false);
  });

  it('undo zet een bulkwijziging in één stap terug', () => {
    const before = comparable();
    state().pushHistory(state().items, 'Bulk');
    state().updateItems(Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, field: 'quantity', value: 99 })));
    expect(state().items.find((i) => i.id === 'm4')!.quantity).toBe(99);
    // undo() geeft de vorige stand terug; de aanroeper zet hem.
    state().setItems(state().undo()!);
    expect(comparable()).toEqual(before);
  });
});
