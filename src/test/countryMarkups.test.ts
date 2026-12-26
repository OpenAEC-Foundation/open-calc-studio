import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { changeLanguage } from '@/i18n/config';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { setCountryDetector, withCountryDefaults } from '@/services/project/newEstimateCountry';
import { makeCostItem } from '@/services/importers/xmlHelpers';
import { completeTail } from '@/services/project/importedTail';
import { openImportResult } from '@/services/file/openProject';
import { chooseProjectCountry } from '@/services/project/projectCountry';
import { computeStaartItemBreakdowns } from '@/services/calculation/calculator';
import type { CostItem } from '@/types/costModel';

// #161, #330: every country has its markups, for a new estimate and, while nobody changed them, for one that exists.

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

  it('the Netherlands, and an estimate without a country, keep the standard markups', () => {
    const base = markups(createDefaultItems());
    for (const country of ['NL', null]) {
      const { items, schedule } = withCountryDefaults(createDefaultSchedule(), createDefaultItems(), country, 'nl');
      expect(markups(items)).toEqual(base);
      expect([schedule.uitvoeringskosten, schedule.algemeneKosten, schedule.winstRisico]).toEqual([6, 9, 5]);
    }
  });

  it.each([
    ['DE', ['Baustellengemeinkosten:', 'Allgemeine Geschäftskosten:', 'Wagnis und Gewinn:']],
    ['AT', ['Geschäftsgemeinkosten:', 'Finanzierungskosten:', 'Wagnis und Gewinn:']],
    ['FR', ['Frais de chantier :', 'Frais généraux :', 'Bénéfice et aléas :']],
    ['GB', ['Preliminaries:', 'Overheads and profit:', 'Risk allowance:']],
    ['IE', ['Preliminaries:', 'Overheads and profit:', 'Risk allowance:']],
    ...['PL', 'CH', 'BE', 'PT', 'US', 'GR', 'IN'].map(code => [code, ['Site costs:', 'General overheads:', 'Risk:', 'Profit:']] as const),
  ] as const)('%s: its own names, all at 0 %%, each on the running total', (country, names) => {
    const { items, schedule } = withCountryDefaults(createDefaultSchedule(), createDefaultItems(), country, 'en');
    expect(markups(items)).toEqual(names.map(name => [name, 0, null]));
    expect([schedule.uitvoeringskosten, schedule.algemeneKosten, schedule.winstRisico]).toEqual([0, 0, 0]);
    // Two rows of the same kind each count, one on top of the other, subcontracting included.
    const filled = items.map(item => (item.staartPercentage === 0 && !item.rowType.startsWith('staart_btw') ? { ...item, staartPercentage: 10 } : item));
    const total = computeStaartItemBreakdowns([line('arbeid', 600), line('onderaannemer', 400), ...filled])
      .filter(i => names.includes(i.description as never)).reduce((sum, i) => sum + (i.staartItemBreakdown?.subtotaal ?? 0), 1000);
    expect(total).toBeCloseTo(1000 * 1.1 ** names.length, 6);
  });

  it('Italy: spese generali 15 % on the direct costs, utile 10 % on both', () => {
    const { items, schedule } = withCountryDefaults(createDefaultSchedule(), createDefaultItems(), 'IT', 'it');
    expect(markups(items)).toEqual([['Spese generali:', 15, 'kostprijs'], ["Utile d'impresa:", 10, null]]);
    expect([schedule.uitvoeringskosten, schedule.winstRisico]).toEqual([15, 10]);
    const result = computeStaartItemBreakdowns([line('arbeid', 1000), ...items]);
    expect(subtotalOf(result, 'staart_ak')).toBeCloseTo(150, 6);
    expect(subtotalOf(result, 'staart_wr')).toBeCloseTo(115, 6);
  });

  it('the neutral names follow the UI language', async () => {
    await changeLanguage('nl');
    expect(markups(withCountryDefaults(createDefaultSchedule(), createDefaultItems(), 'BE', 'nl').items).map(([name]) => name))
      .toEqual(['Bouwplaatskosten:', 'Algemene bedrijfskosten:', 'Risico:', 'Winst:']);
  });

  it('a new document in Spain gets them', () => {
    setCountryDetector(() => 'ES');
    store().addDocument({ items: createDefaultItems() });
    expect(markups(store().items).map(([d]) => d)).toEqual(['Gastos generales:', 'Beneficio industrial:']);
  });
});

describe('changing the country of an estimate that exists', () => {
  const never = () => { throw Error('no question expected'); };
  const names = () => markups(store().items).map(([name]) => name);
  const mirror = () => [store().schedule.uitvoeringskosten, store().schedule.algemeneKosten, store().schedule.winstRisico];
  const open = (items: CostItem[] = []) => {
    setCountryDetector(() => null);
    store().addDocument({ items: [...items, ...createDefaultItems()] });
  };
  /** Something else happens: the next choice is an undo step of its own. */
  const between = () => store().setItems([...store().items]);
  const priced = () => makeCostItem({ rowType: 'begrotingspost', description: 'Beton', quantity: 1, materialPrice: 1000, unitPrice: 1000, total: 1000 });
  const GERMAN = ['Baustellengemeinkosten:', 'Allgemeine Geschäftskosten:', 'Wagnis und Gewinn:'];

  it('replaces markups nobody changed, without a question, and undoes all of it in one step', () => {
    open();
    const before = { markups: markups(store().items), mirror: mirror() };
    chooseProjectCountry('ES', never);
    expect(names()).toEqual(['Gastos generales:', 'Beneficio industrial:']);
    expect(mirror()).toEqual([13, 0, 6]);
    expect(store().items.map(i => i.rowType).slice(-3)).toEqual(['staart_btw_laag', 'staart_btw', 'staart_afronding']);

    store().setItems(store().undo()!);
    expect({ markups: markups(store().items), mirror: mirror() }).toEqual(before);
    expect(store().schedule.country).toBeUndefined();
    store().setItems(store().redo()!);
    expect(names()).toEqual(['Gastos generales:', 'Beneficio industrial:']);
    expect(mirror()).toEqual([13, 0, 6]);
  });

  it('from one set to another and back to the Netherlands', () => {
    open();
    for (const [country, first] of [['DE', 'Baustellengemeinkosten:'], ['BE', 'Site costs:'], ['PL', 'Site costs:'], ['MX', 'Indirectos de oficina central:']]) {
      chooseProjectCountry(country, never);
      between();
      expect(names()[0]).toBe(first);
    }
    chooseProjectCountry('NL', never);
    expect(markups(store().items)).toEqual(markups(createDefaultItems()));
    expect(mirror()).toEqual([6, 9, 5]);
  });

  it.each<[string, (row: CostItem) => Partial<CostItem>]>([
    ['a percentage', () => ({ staartPercentage: 7, quantity: 7 })],
    ['a name', () => ({ description: 'Algemene kosten kantoor' })],
    ['a base', () => ({ staartBasis: 'kostprijs' })],
    ['a note', () => ({ notes: 'afgesproken' })],
  ])('keeps all markups once %s was changed', (_what, change) => {
    open();
    const row = store().items.find(i => i.rowType === 'staart_winst')!;
    store().setItems(store().items.map(i => (i.id === row.id ? { ...i, ...change(i) } : i)));
    const before = store().items.filter(i => i.rowType === 'staart_abk' || i.rowType === 'staart_winst');
    chooseProjectCountry('DE', never);
    expect(store().schedule.country).toBe('DE');
    expect(store().items.filter(i => i.rowType === 'staart_abk' || i.rowType === 'staart_winst').map(i => i.id)).toEqual(before.map(i => i.id));
    expect(mirror()).toEqual([6, 9, 5]);
  });

  it('keeps them once a row was removed, added or moved', () => {
    open();
    const removed = store().items.filter(i => i.rowType !== 'staart_garanties');
    const moved = [store().items[1], store().items[0], ...store().items.slice(2)];
    const added = [{ ...store().items[0], id: 'own', rowType: 'staart_wr' as const, description: 'Regie:' }, ...store().items];
    for (const items of [removed, moved, added]) {
      store().setItems(items);
      const before = names();
      chooseProjectCountry('DE', never);
      expect(names()).toEqual(before);
      chooseProjectCountry('NL', never);
    }
  });

  it('markups at 0 % of an import stay at 0 % once there are amounts; without amounts the usual percentages come', () => {
    const imported = completeTail({ schedule: { currency: 'EUR', country: 'DE' }, items: [priced()], warnings: [] } as never, null, 'en');
    openImportResult(imported, 'ausschreibung');
    expect(names()).toEqual(GERMAN);
    chooseProjectCountry('IT', never);
    expect(markups(store().items)).toEqual([['Spese generali:', 0, 'kostprijs'], ["Utile d'impresa:", 0, null]]);
    expect(mirror()).toEqual([0, 0, 0]);

    openImportResult(completeTail({ schedule: { currency: 'EUR', country: 'DE' }, items: [line('arbeid', 0)], warnings: [] } as never, null, 'en'), 'leer');
    chooseProjectCountry('IT', never);
    expect(markups(store().items).map(([, pct]) => pct)).toEqual([15, 10]);
  });

  it('arrowing past a country with 0 % does not lose the percentages', () => {
    open([priced()]);
    const before = markups(store().items);
    const steps = store().undoStack.length;
    chooseProjectCountry('DE', never);
    chooseProjectCountry('IT', never);
    expect(markups(store().items).map(([, pct]) => pct)).toEqual([15, 10]);
    chooseProjectCountry('NL', never);
    expect(markups(store().items)).toEqual(before);
    expect(mirror()).toEqual([6, 9, 5]);
    expect(store().undoStack.length).toBe(steps + 1);
    store().setItems(store().undo()!);
    expect(markups(store().items)).toEqual(before);
    expect(mirror()).toEqual([6, 9, 5]);
  });

  it('the same country twice changes nothing', () => {
    open();
    chooseProjectCountry('ES', never);
    chooseProjectCountry('ES', never);
    expect(names()).toEqual(['Gastos generales:', 'Beneficio industrial:']);
    expect(mirror()).toEqual([13, 0, 6]);
  });

  it('a base chosen on the overheads on subcontracting counts as a change', () => {
    open();
    store().setItems(store().items.map(i => (i.rowType === 'staart_ak_oa' ? { ...i, staartBasis: 'cumulatief' as const } : i)));
    chooseProjectCountry('DE', never);
    expect(names()[0]).toBe('Overheads on subcontracting:');
  });

  it('no to the question about own rates keeps the markups too', () => {
    open();
    store().setSchedule({ currency: 'GBP' });
    chooseProjectCountry('DE', () => false);
    expect(store().schedule.country).toBe('DE');
    expect(names()[0]).toBe('Overheads on subcontracting:');
  });

  it('clearing the country changes no markups', () => {
    setCountryDetector(() => 'DE');
    store().addDocument({ items: createDefaultItems() });
    chooseProjectCountry('', never);
    expect(names()).toEqual(GERMAN);
  });
});
