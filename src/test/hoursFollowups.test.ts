import { describe, expect, it } from 'vitest';
import { fixedUrenForChapter } from '@/services/calculation/urenProrate';
import { regelKostenEd } from '@/services/grid/cellValue';
import { reportRequestItems } from '@/services/print/reportRequest';
import { recalculateItems } from '@/services/calculation/calculator';
import { useAppStore } from '@/state/appStore';
import { applyActies } from '@/services/assistant/assistantActions';
import type { CostItem } from '@/types/costModel';

// Vervolg op #165/#166: de kleine punten die na de urenregel overbleven.
function mk(id: string, rowType: CostItem['rowType'], parentId: string | null, extra: Partial<CostItem> = {}): CostItem {
  return {
    id, parentId, sortOrder: 0, code: '', description: id, unit: 'st',
    quantity: null, materialPrice: null, laborPrice: null, unitPrice: 0, total: 0,
    isCollapsed: false, depth: 0, notes: '', ifcGuid: id, rowType,
    staartPercentage: null, nr: '', normQuantity: null, normFactor: null,
    normDivisor: null, normUnitPrice: null, resourceType: null,
    resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...extra,
  } as CostItem;
}

describe('PDF krijgt de uren van de app mee', () => {
  it('stuurt per rekenregel de arbeidsuren: arbeid direct in uren ja, beton met norm niet', () => {
    const out = reportRequestItems([
      mk('p', 'begrotingspost', null, { quantity: 10 }),
      mk('grond', 'regel', 'p', { quantity: 14, unit: 'uur', resourceType: 'arbeid', laborPrice: 60 }),
      mk('beton', 'regel', 'p', { quantity: 10, unit: 'm³', normQuantity: 1.05, resourceType: 'materiaal', normUnitPrice: 100 }),
    ]) as Array<{ id: string; hours: number | null }>;
    expect(out.find((i) => i.id === 'grond')!.hours).toBe(14);
    expect(out.find((i) => i.id === 'beton')!.hours).toBe(0);
    expect(out.find((i) => i.id === 'p')!.hours).toBeNull();
  });
});

describe('uren typen onder de vaste uren', () => {
  it('kent de vaste uren van een hoofdstuk, binnen de actieve variant', () => {
    const items = [
      mk('h', 'chapter', null),
      mk('p', 'begrotingspost', 'h'),
      mk('grond', 'regel', 'p', { quantity: 14, unit: 'uur', resourceType: 'arbeid' }),
      mk('extra', 'regel', 'p', { quantity: 6, unit: 'uur', resourceType: 'arbeid' }),
      mk('norm', 'regel', 'p', { quantity: 10, normQuantity: 1, tariefGroep: 'A' }),
    ];
    expect(fixedUrenForChapter(items, 'h')).toBe(20);
    expect(fixedUrenForChapter(items, 'h', new Set(['h', 'p', 'grond', 'norm']))).toBe(14);
  });
});

describe('Kosten e/d volgt het rekenmodel', () => {
  it('met loon of zonder norm: prijs + loon; met norm en zonder loon: norm ÷ capaciteit × prijs', () => {
    expect(regelKostenEd(mk('a', 'regel', null, { normUnitPrice: 30, laborPrice: 51.2, normQuantity: 0.8 }))).toBeCloseTo(81.2);
    expect(regelKostenEd(mk('b', 'regel', null, { normUnitPrice: 38 }))).toBe(38);
    expect(regelKostenEd(mk('c', 'regel', null, { normUnitPrice: 0.5, normQuantity: 25, normFactor: 2 }))).toBeCloseTo(6.25);
  });

  it('aantal × Kosten e/d is het bedrag van de regel', () => {
    const [r] = recalculateItems([mk('c', 'regel', null, { quantity: 10, normUnitPrice: 0.5, normQuantity: 25, normFactor: 2 })]);
    expect(10 * regelKostenEd(r)).toBeCloseTo(r.total);
  });
});

describe('assistent: norm zonder soort', () => {
  it('wordt arbeid, zodat de uren meetellen; met tariefgroep blijft de soort leeg', () => {
    const s = useAppStore.getState();
    s.setItems([
      mk('ch', 'chapter', null, { code: '21', description: 'Betonwerk' }),
      mk('post', 'begrotingspost', 'ch', { description: 'Drijflichaam' }),
    ]);
    s.recalculate();
    applyActies([
      { type: 'add_regel', onderNr: '21.01', omschrijving: 'Bekisten', aantal: 20, eenheid: 'm²', norm: 0.6 },
      { type: 'add_regel', onderNr: '21.01', omschrijving: 'Storten', aantal: 20, eenheid: 'm³', norm: 0.4, tariefgroep: 'A' },
    ]);
    const by = (d: string) => useAppStore.getState().items.find((i) => i.description === d)!;
    expect(by('Bekisten').resourceType).toBe('arbeid');
    expect(by('Storten').resourceType).toBeNull();
  });
});

// #168: in de voorbeeldbegrotingen staat geen verborgen eigen uurloon meer.
// Het uurloon staat bij Prijs, zodat niemand het een tweede keer invult.
describe('voorbeeldbegrotingen (#168)', () => {
  for (const lang of ['nl', 'en', 'pt']) {
    it(`${lang}: geen eigen uurloon naast een tariefgroep zonder norm, en de bedragen blijven gelijk`, async () => {
      const { loadSampleBudgetText } = await import('@/services/file/sampleBudget');
      const doc = JSON.parse(await loadSampleBudgetText(lang));
      const items: CostItem[] = doc.costItems ?? doc.items;
      const regels = items.filter((i) => i.rowType === 'regel');
      expect(regels.filter((i) => i.laborPrice && i.normQuantity == null)).toEqual([]);
      const uurloon = regels.filter((i) => i.resourceType === 'arbeid' && i.unit === 'uur' && i.normQuantity == null);
      expect(uurloon.map((i) => [i.quantity, i.normUnitPrice, i.tariefGroep ?? null])).toEqual([[14, 60, null], [82, 60, null]]);
      const herrekend = recalculateItems(items);
      for (const r of uurloon) expect(herrekend.find((i) => i.id === r.id)?.total).toBe(r.total);
    });
  }
});
