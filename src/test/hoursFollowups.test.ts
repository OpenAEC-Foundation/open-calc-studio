import { describe, expect, it } from 'vitest';
import { fixedUrenForChapter } from '@/services/calculation/urenProrate';
import { regelKostenEd } from '@/services/grid/cellValue';
import { reportRequestItems } from '@/services/print/reportRequest';
import { effectiveTarieven, recalculateItems } from '@/services/calculation/calculator';
import { followsPostQuantity, measurementSum } from '@/services/measurement/measurementLines';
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

// #168: in de voorbeeldbegrotingen staat geen verborgen eigen uurloon.
// De arbeid rekent met het uurloon van tariefgroep A (60), dat op één plek staat:
// een urenregel (14 uur) en een normregel (0,75 uur per m²) die de post volgt.
describe('voorbeeldbegrotingen (#168)', () => {
  for (const lang of ['nl', 'en', 'pt']) {
    const load = async (): Promise<{ items: CostItem[]; schedule: { tarieven?: Record<string, number>; measurementDecimals?: number } }> => {
      const { loadSampleBudgetText } = await import('@/services/file/sampleBudget');
      const doc = JSON.parse(await loadSampleBudgetText(lang));
      return { items: doc.costItems ?? doc.items, schedule: doc.schedule };
    };

    it(`${lang}: arbeid rekent met tariefgroep A, zonder eigen uurloon, en de bedragen kloppen`, async () => {
      const { items, schedule } = await load();
      const regels = items.filter((i) => i.rowType === 'regel');
      expect(regels.filter((i) => i.laborPrice && i.normQuantity == null)).toEqual([]);
      const arbeid = regels.filter((i) => i.resourceType === 'arbeid');
      expect(arbeid.map((i) => [i.quantity, i.unit, i.normQuantity, i.tariefGroep ?? null, i.labourRate ?? null, i.normUnitPrice]))
        .toEqual([[14, 'uur', 1, 'A', null, null], [86, 'm²', 0.75, 'A', null, null]]);
      expect(schedule.tarieven?.A).toBe(60);
      expect(arbeid.map((i) => i.total)).toEqual([840, 3870]);
      const herrekend = recalculateItems(items, effectiveTarieven(schedule), undefined, schedule.measurementDecimals);
      for (const r of arbeid) expect(herrekend.find((i) => i.id === r.id)?.total).toBe(r.total);
      // De post van de wanden: materiaal 3.268 + arbeid 3.870.
      expect(herrekend.find((i) => i.code === '23.01')?.total).toBe(7138);
    });

    it(`${lang}: de meetregels tellen op tot de hoeveelheid van de post, en de regels eronder volgen`, async () => {
      const { items } = await load();
      const gemeten = items.filter((i) => i.measurementLines?.length);
      expect(gemeten.map((i) => [i.code, i.quantity, i.measurementLines!.length])).toEqual([['01.01', 92, 2], ['23.01', 86, 5]]);
      for (const post of gemeten) {
        expect(measurementSum(post.measurementLines)).toBe(post.quantity);
        expect(post.measurementLines!.every((line) => line.description.trim() !== '')).toBe(true);
      }
      // Onder de wanden volgen het hout en de timmerman de 86 m² van de post.
      const wanden = gemeten[1];
      const volgers = items.filter((i) => i.parentId === wanden.id && followsPostQuantity(i, wanden));
      expect(volgers.length).toBe(2);
    });
  }
});
