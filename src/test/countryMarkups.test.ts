import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { changeLanguage } from '@/i18n/config';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { setCountryDetector, withCountryDefaults } from '@/services/project/newEstimateCountry';
import { chooseProjectCountry } from '@/services/project/projectCountry';
import { computeStaartItemBreakdowns } from '@/services/calculation/calculator';
import type { CostItem } from '@/types/costModel';

// #161: a new estimate in Spain or Mexico starts with that country's markups.

const initial = useAppStore.getState();
const store = () => useAppStore.getState();

beforeEach(async () => {
  await changeLanguage('en');
  useAppStore.setState(initial, true);
});
afterEach(() => setCountryDetector(() => null));

function line(resourceType: string, total: number): CostItem {
  return {
    id: crypto.randomUUID(), parentId: null, sortOrder: 0,
    code: '', description: '', unit: 'st', quantity: 1,
    materialPrice: null, laborPrice: null, unitPrice: total, total,
    isCollapsed: false, depth: 2, notes: '', ifcGuid: '',
    rowType: 'regel', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: resourceType as CostItem['resourceType'], resourceLibraryId: null,
    verrekenbaar: null, tariefGroep: null,
  };
}

const markups = (items: CostItem[]) => items
  .filter(i => i.rowType.startsWith('staart_') && !i.rowType.startsWith('staart_btw') && i.rowType !== 'staart_afronding')
  .map(i => [i.description, i.staartPercentage, i.staartBasis ?? null]);

const subtotalOf = (items: CostItem[], rowType: string) =>
  items.find(i => i.rowType === rowType)?.staartItemBreakdown?.subtotaal ?? NaN;

describe('country markups for new estimates (#161)', () => {
  it('Spain: gastos generales 13 % and beneficio industrial 6 %, both on all direct costs', () => {
    const { items, schedule } = withCountryDefaults(createDefaultSchedule(), createDefaultItems(), 'ES', 'es');
    expect(markups(items)).toEqual([
      ['Gastos generales:', 13, 'kostprijs'],
      ['Beneficio industrial:', 6, 'kostprijs'],
    ]);
    expect(schedule.uitvoeringskosten).toBe(13);
    expect(schedule.winstRisico).toBe(6);
    expect(schedule.algemeneKosten).toBe(0);
    // IVA stays from the country data (#115).
    expect(items.find(i => i.rowType === 'staart_btw')?.staartPercentage).toBe(21);

    // Provisional sums and subcontracting count too (PEM = all direct costs).
    const direct = [line('arbeid', 600), line('materiaal', 200), line('overig', 100), line('onderaannemer', 100)];
    const result = computeStaartItemBreakdowns([...direct, ...items]);
    expect(subtotalOf(result, 'staart_ak')).toBeCloseTo(130, 6);
    expect(subtotalOf(result, 'staart_wr')).toBeCloseTo(60, 6); // 6 % of 1000, not of 1130
  });

  it('Mexico: office overheads, financing, profit and additional charges, each on the running total', () => {
    const { items } = withCountryDefaults(createDefaultSchedule(), createDefaultItems(), 'MX', 'es');
    expect(markups(items)).toEqual([
      ['Indirectos de oficina central:', 6, null],
      ['Financiamiento:', 1, null],
      ['Utilidad:', 10, null],
      ['Cargos adicionales:', 0.7, null],
    ]);
    const result = computeStaartItemBreakdowns([line('arbeid', 600), line('onderaannemer', 400), ...items]);
    expect(subtotalOf(result, 'staart_ak')).toBeCloseTo(60, 6); // subcontracting included
    expect(subtotalOf(result, 'staart_risico')).toBeCloseTo(10.6, 6);
    expect(subtotalOf(result, 'staart_winst')).toBeCloseTo(107.06, 6);
    expect(subtotalOf(result, 'staart_verzekering')).toBeCloseTo(1177.66 * 0.007, 6);
    // Mexico presets the general IVA rate; 8 % (border region) and 0 % are the user's own choice.
    expect(items.find(i => i.rowType === 'staart_btw')?.staartPercentage).toBe(16);
  });

  it('puts the preset where the markups were: before tax and rounding', () => {
    const { items } = withCountryDefaults(createDefaultSchedule(), createDefaultItems(), 'ES', 'es');
    expect(items.map(i => i.rowType)).toEqual(['staart_ak', 'staart_wr', 'staart_btw_laag', 'staart_btw', 'staart_afronding']);
    expect(new Set(items.map(i => i.id)).size).toBe(items.length);
  });

  it('other countries keep the standard markups', () => {
    const base = markups(createDefaultItems());
    expect(markups(withCountryDefaults(createDefaultSchedule(), createDefaultItems(), 'NL', 'nl').items)).toEqual(base);
    expect(markups(withCountryDefaults(createDefaultSchedule(), createDefaultItems(), 'US', 'en').items)).toEqual(base);
  });

  it('a new document in Spain gets them; choosing Spain later does not touch existing markups', () => {
    setCountryDetector(() => 'ES');
    store().addDocument({ items: createDefaultItems() });
    expect(markups(store().items).map(([d]) => d)).toEqual(['Gastos generales:', 'Beneficio industrial:']);

    setCountryDetector(() => null);
    store().addDocument({ items: createDefaultItems() });
    const before = markups(store().items);
    chooseProjectCountry('ES', () => true);
    expect(markups(store().items)).toEqual(before);
  });
});
