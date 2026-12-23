import { beforeEach, describe, expect, it } from 'vitest';
import type { CostItem } from '@/types/costModel';
import { computeKostprijsBreakdown, recalculateItems } from '@/services/calculation/calculator';
import { applyIndirectCosts } from '@/services/calculation/indirectCosts';
import { keepChangedQuantities } from '@/services/calculation/perUnitQuantity';
import { generateIfcCostFile } from '@/services/ifc/ifcCostGenerator';
import { parseIfcCostFile } from '@/services/ifc/ifcCostParser';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import { getQuantityOrigin } from '@/services/quantity/quantityOrigin';
import { evaluateRecipe, recipeEstimateItems, recipeFromPost, validateRecipe } from '@/services/recipes';
import { createDefaultItem } from '@/state/slices/costItemsSlice';
import { useAppStore } from '@/state/appStore';
import { freshEstimate, run } from './commandsHelper';

const TARIEVEN = { A: 60, B: 43, C: 82 };
const row = (id: string, parentId: string | null, rowType: CostItem['rowType'], fields: Partial<CostItem> = {}): CostItem =>
  ({ ...createDefaultItem(parentId, 0, 0, rowType), id, description: id, ...fields });

/** De funderingsbalk uit de melding, bij 25 m, met een eenmalige aanvoer. */
const beam = (): CostItem[] => recalculateItems([
  row('h', null, 'chapter'),
  row('balk', 'h', 'begrotingspost', { quantity: 25, unit: 'm' }),
  row('bekisting', 'balk', 'regel', { quantity: 15, unit: 'm²', normUnitPrice: 12.5, resourceType: 'materiaal' }),
  row('wapening', 'balk', 'regel', { quantity: 25, unit: 'kg', normQuantity: 14.4, normUnitPrice: 1.4, resourceType: 'materiaal' }),
  row('beton', 'balk', 'regel', { quantity: 6, unit: 'm³', normUnitPrice: 145, resourceType: 'materiaal' }),
  row('storten', 'balk', 'regel', { quantity: 6, unit: 'm³', normQuantity: 1, tariefGroep: 'A', resourceType: 'arbeid' }),
  row('ontkisten', 'balk', 'regel', { quantity: 25, unit: 'm', normQuantity: 0.2, labourRate: 48, resourceType: 'arbeid' }),
  row('aanvoer', 'balk', 'regel', { quantity: 1, unit: 'st', normUnitPrice: 350, resourceType: 'materieel' }),
], TARIEVEN);
const options = { id: 'eigen-balk', quantityLabel: 'Aantal', fixedIds: new Set(['aanvoer']) };
const made = (items = beam(), o = options) => {
  const result = recipeFromPost(items, 'balk', o);
  if ('problem' in result) throw new Error(result.problem);
  return result;
};
const totalOf = (items: CostItem[], id: string) => items.find((i) => i.id === id)!.total;

describe('een post als recept (#233)', () => {
  it('is een geldig recept met hetzelfde bedrag als de post', () => {
    const { recipe } = made();
    expect(validateRecipe(recipe)).toEqual([]);
    const at25 = evaluateRecipe(recipe, { aantal: 25 }, { tarieven: TARIEVEN });
    expect(at25.valid).toBe(true);
    expect(at25.total).toBeCloseTo(totalOf(beam(), 'balk'), 8);
    expect(at25.labourHours).toBeCloseTo(11, 8);
  });

  it('rekent met de verhouding; een vaste regel schaalt niet mee', () => {
    const e = evaluateRecipe(made().recipe, { aantal: 50 }, { tarieven: TARIEVEN });
    expect(e.lines.map((l) => [l.description, l.quantity, l.unit])).toEqual([
      ['bekisting', 30, 'm²'], ['wapening', 720, 'kg'], ['beton', 12, 'm³'], ['storten', 12, 'uur'], ['ontkisten', 10, 'uur'], ['aanvoer', 1, 'st'],
    ]);
    expect(e.lines.some((l) => l.indicative)).toBe(false);
  });

  it('minregels, opslagregels, bewakingsposten en tekstregels', () => {
    const items = recalculateItems([
      row('balk', null, 'begrotingspost', { quantity: 10, unit: 'm1' as CostItem['unit'] }),
      row('hout', 'balk', 'regel', { quantity: 20, unit: 'm', normUnitPrice: 5, resourceType: 'materiaal' }),
      row('opslag', 'balk', 'regel', { quantity: 10, unit: '%', normQuantity: 0.02, percentageBase: 'running' }),
      row('aftrek', 'balk', 'regel', { quantity: -2, unit: 'm', normUnitPrice: 5, resourceType: 'materiaal' }),
      row('tekst', 'balk', 'tekstregel'),
      row('deel', 'balk', 'bewakingspost', { quantity: 1 }),
      row('lijm', 'deel', 'regel', { quantity: 3, unit: 'kg', normUnitPrice: 7, resourceType: 'materiaal' }),
    ], TARIEVEN);
    const { recipe, frozenPercentages } = made(items);
    expect(frozenPercentages).toEqual(['opslag']);
    expect(recipe.unit).toBe('m');
    expect(recipe.components.map((c) => c.description)).toEqual(['hout', 'opslag', 'aftrek', 'lijm']);
    const e = evaluateRecipe(recipe, { aantal: 10 });
    expect(e.issues).toEqual([]);
    expect(e.total).toBeCloseTo(totalOf(items, 'balk'), 8);
  });

  it('een post met alleen een eigen prijs, en een regel met prijs en loon', () => {
    const own = recalculateItems([row('balk', null, 'begrotingspost', { quantity: 4, unit: 'm', materialPrice: 10, laborPrice: 5 })], TARIEVEN);
    expect(evaluateRecipe(made(own).recipe, { aantal: 4 }).total).toBeCloseTo(60, 8);
    const both = recalculateItems([
      row('balk', null, 'begrotingspost', { quantity: 4, unit: 'm' }),
      row('a', 'balk', 'regel', { quantity: 4, unit: 'm', normQuantity: 0.5, tariefGroep: 'A', normUnitPrice: 8, resourceType: 'materiaal' }),
      row('b', 'balk', 'regel', { quantity: 4, unit: 'm', laborPrice: 3, normUnitPrice: 2, resourceType: 'materiaal' }),
    ], TARIEVEN);
    expect(evaluateRecipe(made(both).recipe, { aantal: 4 }, { tarieven: TARIEVEN }).total).toBeCloseTo(totalOf(both, 'balk'), 8);
  });

  it('de kostensoorten blijven gelijk, ook zonder kostensoort en bij onderaanneming', () => {
    const items = recalculateItems([
      row('balk', null, 'begrotingspost', { quantity: 10, unit: 'm' }),
      row('leeg', 'balk', 'regel', { quantity: 10, unit: 'm', normUnitPrice: 5, resourceType: null }),
      row('leegloon', 'balk', 'regel', { quantity: 10, unit: 'm', normQuantity: 0.5, tariefGroep: 'A', resourceType: null }),
      row('oa', 'balk', 'regel', { quantity: 10, unit: 'm', normQuantity: 0.5, labourRate: 50, normUnitPrice: 7, resourceType: 'onderaannemer' }),
      row('oa2', 'balk', 'regel', { quantity: 10, unit: 'm', laborPrice: 4, normUnitPrice: 6, resourceType: 'onderaannemer' }),
      row('arbeid', 'balk', 'regel', { quantity: 10, unit: 'm', normQuantity: 0.5, labourRate: 50, normUnitPrice: 3, resourceType: 'arbeid' }),
      row('huur', 'balk', 'regel', { quantity: 10, unit: 'm', laborPrice: 4, normUnitPrice: 6, resourceType: 'materieel' }),
    ], TARIEVEN);
    const back = computeKostprijsBreakdown(evaluateRecipe(made(items).recipe, { aantal: 10 }, { tarieven: TARIEVEN }).items);
    for (const [key, value] of Object.entries(computeKostprijsBreakdown(items))) expect([key, back[key as keyof typeof back]]).toEqual([key, expect.closeTo(value, 8)]);
  });

  it('regels die samen 0 zijn: de eigen prijs van de post telt', () => {
    const items = recalculateItems([
      row('balk', null, 'begrotingspost', { quantity: 4, unit: 'm', normUnitPrice: 25 }),
      row('plus', 'balk', 'regel', { quantity: 1, unit: 'st', normUnitPrice: 10 }),
      row('min', 'balk', 'regel', { quantity: -1, unit: 'st', normUnitPrice: 10 }),
    ], TARIEVEN);
    expect(totalOf(items, 'balk')).toBe(100);
    expect(evaluateRecipe(made(items).recipe, { aantal: 4 }).total).toBeCloseTo(100, 8);
  });

  it('invoegen bij aantal 0 bewaart de verhouding; een vaste regel krijgt er geen', () => {
    const placed = evaluateRecipe(made().recipe, { aantal: 0 }, { tarieven: TARIEVEN }).items;
    const later = recalculateItems(placed.map((i) => (i.rowType === 'begrotingspost' ? { ...i, quantity: 50 } : i)), TARIEVEN);
    expect(later.find((i) => i.description === 'bekisting')!.quantity).toBe(30);
    expect(later.find((i) => i.description === 'aanvoer')).toMatchObject({ quantity: 1 });
    expect(later.find((i) => i.description === 'aanvoer')!.quantityPerParent).toBeUndefined();
  });

  it('zegt waarom het niet kan', () => {
    const items = beam();
    expect(recipeFromPost(items, 'h', options)).toEqual({ problem: 'notAnItem' });
    expect(recipeFromPost(items.map((i) => (i.id === 'balk' ? { ...i, quantity: null } : i)), 'balk', options)).toEqual({ problem: 'noQuantity' });
    expect(recipeFromPost(items.filter((i) => i.rowType !== 'regel').map((i) => ({ ...i, total: 0 })), 'balk', options)).toEqual({ problem: 'noLines' });
    expect(recipeFromPost(items.map((i) => (i.id === 'beton' ? { ...i, unit: 'zak' as CostItem['unit'] } : i)), 'balk', options)).toEqual({ problem: 'unknownUnit', units: ['zak'] });
  });
});

describe('regels volgen het aantal van hun post (#233)', () => {
  const store = () => useAppStore.getState();
  const find = (description: string) => store().items.find((i) => i.description === description)!;
  const post = () => store().items.find((i) => i.rowType === 'begrotingspost')!;
  let next = 0;

  beforeEach(() => {
    next = 0;
    const e = evaluateRecipe(made().recipe, { aantal: 25 }, { tarieven: TARIEVEN });
    store().setItems(recipeEstimateItems(e, { parentId: null, depth: 0 }, { id: () => `n${next++}` }));
  });

  it('typen op de post schaalt de regels en het bedrag; de vaste regel blijft staan', () => {
    const before = post().total;
    store().updateItem(post().id, 'quantity', 50);
    expect([find('bekisting').quantity, find('wapening').quantity, find('storten').quantity, find('aanvoer').quantity]).toEqual([30, 720, 12, 1]);
    expect(post().total).toBeCloseTo((before - 350) * 2 + 350, 8);
  });

  it.each([null, 0])('de post op %s en terug bewaart de verhouding', (empty) => {
    store().updateItem(post().id, 'quantity', empty);
    expect(find('bekisting').quantity).toBe(0);
    store().updateItem(post().id, 'quantity', 25);
    expect(find('bekisting').quantity).toBe(15);
  });

  it('meetregels op de post tellen ook, en laten een vaste regel met hetzelfde aantal met rust', () => {
    store().updateItem(post().id, 'quantity', 1);
    expect(find('aanvoer').quantity).toBe(1);
    store().setMeasurementLines(post().id, [{ ...newMeasurementLine(), length: 40 }]);
    expect([post().quantity, find('bekisting').quantity, find('aanvoer').quantity]).toEqual([40, 24, 1]);
  });

  it('een eigen aantal typen stopt het volgen, alleen voor die regel', () => {
    store().updateItem(find('bekisting').id, 'quantity', 17);
    store().updateItem(post().id, 'quantity', 50);
    expect([find('bekisting').quantity, find('beton').quantity]).toEqual([17, 12]);
    expect(find('bekisting').quantityPerParent).toBeUndefined();
  });

  it('hetzelfde aantal opnieuw bevestigen stopt het volgen niet', () => {
    store().updateItem(find('bekisting').id, 'quantity', 15);
    store().updateItem(post().id, 'quantity', 50);
    expect(find('bekisting').quantity).toBe(30);
  });

  it('de hele post kopiëren houdt de verhouding; een losse regel onder een andere post houdt zijn aantal', () => {
    const line = find('bekisting');
    store().setItems([row('ander', null, 'begrotingspost', { quantity: 3, unit: 'm' }), ...store().items]);
    store().copyItems([line]);
    useAppStore.setState({ activeItemId: 'ander' });
    store().pasteItems();
    const loose = store().items.find((i) => i.parentId === 'ander')!;
    expect([loose.quantity, loose.quantityPerParent]).toEqual([15, undefined]);

    const original = store().items.find((i) => i.rowType === 'begrotingspost' && i.id !== 'ander')!;
    store().copyItems([original]);
    useAppStore.setState({ activeItemId: original.id });
    store().pasteItems();
    const copy = store().items.find((i) => i.rowType === 'begrotingspost' && i.id !== 'ander' && i.id !== original.id)!;
    store().updateItem(copy.id, 'quantity', 100);
    const under = (id: string) => store().items.find((i) => i.parentId === id && i.description === 'bekisting')!.quantity;
    expect([under(copy.id), under(original.id)]).toEqual([60, 15]);
  });

  it('verslepen naar een andere post houdt het aantal', () => {
    store().setItems([row('ander', null, 'begrotingspost', { quantity: 3 }), ...store().items]);
    store().moveItems([find('bekisting').id], 'ander', 'inside');
    expect([find('bekisting').parentId, find('bekisting').quantity, find('bekisting').quantityPerParent]).toEqual(['ander', 15, undefined]);
  });

  it('de herkomst zegt dat de regel de post volgt, zonder eenheidsmelding', () => {
    const origin = getQuantityOrigin(find('bekisting'), { schedule: store().schedule, items: store().items } as never);
    expect(origin).toMatchObject({ source: 'post', value: 15, unit: 'm²', unitMismatch: false });
    expect(getQuantityOrigin(find('aanvoer'), { schedule: store().schedule, items: store().items } as never).source).toBe('manual');
  });

  it('indirecte kosten blijven het percentage van de meegeschaalde regels', () => {
    const before = post().total;
    store().setItems(applyIndirectCosts(store().items, 5));
    expect(post().total).toBeCloseTo(before * 1.05, 8);
    store().updateItem(post().id, 'quantity', 50);
    expect(find('bekisting').quantity).toBe(30);
    expect(post().total).toBeCloseTo(((before - 350) * 2 + 350) * 1.05, 8);
  });

  it('ook via de opdrachten van #236: de regels volgen, en een regel onder een andere post houdt zijn aantal', async () => {
    const items = store().items;
    freshEstimate();
    store().setItems([row('ander', null, 'begrotingspost', { quantity: 3, unit: 'm' }), ...items]);
    const id = items.find((i) => i.rowType === 'begrotingspost')!.id;
    await run('row.set', { id, values: { quantity: 50 } });
    expect([find('bekisting').quantity, find('aanvoer').quantity]).toEqual([30, 1]);
    expect((await run('row.get', { id: find('bekisting').id })).quantitySource).toBe('item');
    await run('row.move', { ids: [find('bekisting').id], targetId: 'ander', position: 'last' });
    expect([find('bekisting').parentId, find('bekisting').quantity, find('bekisting').quantityPerParent]).toEqual(['ander', 30, undefined]);
  });

  it('een koppeling wint van de verhouding', () => {
    const linked = store().items.map((i) => (i.description === 'bekisting' ? { ...i, quantity: 99, quantityLink: { source: 'pdf' as const, measurementId: 'x', kind: 'area' as const } } : i));
    expect(recalculateItems(linked, TARIEVEN).find((i) => i.description === 'bekisting')!.quantity).toBe(99);
  });

  it('een aantal dat een extensie rechtstreeks zet blijft staan; meegeschaalde regels blijven volgen', () => {
    const before = store().items;
    const own = keepChangedQuantities(before.map((i) => (i.description === 'bekisting' ? { ...i, quantity: 99 } : i)), before);
    expect(recalculateItems(own, TARIEVEN).find((i) => i.description === 'bekisting')!.quantity).toBe(99);
    const scaled = keepChangedQuantities(before.map((i) => (i.rowType === 'begrotingspost' ? { ...i, quantity: 50 } : i.description === 'bekisting' ? { ...i, quantity: 30 } : i)), before);
    expect(scaled.find((i) => i.description === 'bekisting')!.quantityPerParent).toBe(0.6);
  });

  it('een IFC-bestand bewaart de verhouding', () => {
    const back = parseIfcCostFile(generateIfcCostFile({ ...store().schedule, name: 'Test', description: '' }, store().items)).items;
    expect(back.find((i) => i.description === 'bekisting')!.quantityPerParent).toBe(0.6);
    expect(back.find((i) => i.description === 'aanvoer')!.quantityPerParent).toBeUndefined();
  });
});
