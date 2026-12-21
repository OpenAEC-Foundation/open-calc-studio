// #198: een toeslagregel, zoals zaagverlies: een percentage van de gewone
// regels erboven. Bewaard als gewone regel (aantal = factor, lengte = som),
// zodat BC3 en oudere versies hem kunnen lezen.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applySurcharges,
  measurementSum,
  newMeasurementLine,
  setSurcharge,
  surchargeBase,
} from '@/services/measurement/measurementLines';
import { resolveMeasurementReferences, wouldCreateCycle } from '@/services/measurement/measurementRefs';
import { applyShape, MEASUREMENT_SHAPES } from '@/services/measurement/measurementShapes';
import { exportMeasurementLines, importMeasurementLines } from '@/services/measurement/measurementLinesExchange';
import { buildMeasurementSheet } from '@/services/measurement/measurementSheet';
import { buildBc3 } from '@/services/export/bc3Exporter';
import { useAppStore } from '@/state/appStore';
import type { CostItem, MeasurementLine } from '@/types/costModel';

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'm', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'begrotingspost', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

/** Balklaag: 10 × 4 m, 2 × 3 m, een trapgat eraf (−2 m), een opmerking en 10 % zaagverlies. */
function joists(): MeasurementLine[] {
  return [
    newMeasurementLine({ id: 'a', description: 'Balken', count: 10, length: 4 }),
    newMeasurementLine({ id: 'b', description: 'Raveelbalken', count: 2, length: 3 }),
    newMeasurementLine({ id: 'o', description: 'Trapgat', count: -1, length: 2 }),
    newMeasurementLine({ id: 'c', description: 'Opmerking' }),
    newMeasurementLine({ id: 'w', description: 'Zaagverlies', surcharge: 10 }),
  ];
}

describe('een toeslagregel rekenen', () => {
  it('telt het percentage van de gewone regels erboven, aftrek inbegrepen', () => {
    const lines = applySurcharges(joists());
    const w = lines[4];
    expect(w.count).toBe(0.1);
    expect(w.length).toBe(44);
    expect(measurementSum(lines)).toBeCloseTo(48.4, 6);
  });

  it('telt tussentotalen en andere toeslagregels niet mee, en regels eronder ook niet', () => {
    const lines = applySurcharges([
      ...joists(),
      newMeasurementLine({ id: 'x', description: 'Overlap', surcharge: 5 }),
      newMeasurementLine({ id: 't', subtotal: 'cumulative' }),
      newMeasurementLine({ id: 'z', description: 'Later', count: 1, length: 100 }),
    ]);
    expect(lines[4].length).toBe(44);
    expect(lines[5].length).toBe(44);
    expect(lines[5].count).toBe(0.05);
    expect(surchargeBase(lines, 5)).toBe(44);
  });

  it('als eerste regel, of met leeg percentage: 0, geen fout', () => {
    const lines = applySurcharges([newMeasurementLine({ id: 'w', surcharge: 10 }), ...joists().slice(0, 2)]);
    expect(lines[0].length).toBe(0);
    expect(measurementSum(lines)).toBe(46);
    expect(applySurcharges([...joists().slice(0, 1), newMeasurementLine({ id: 'w', surcharge: 0 })])[1].count).toBe(0);
  });

  it('een negatief percentage is een korting', () => {
    const lines = applySurcharges([...joists().slice(0, 1), newMeasurementLine({ id: 'w', surcharge: -5 })]);
    expect(measurementSum(lines)).toBeCloseTo(38, 6);
  });

  it('haalt breedte, hoogte, eigen kolommen en formules weg', () => {
    const odd = { ...newMeasurementLine({ id: 'w', surcharge: 10, width: 3, height: 2, expression: 'a*b/2' }), extra: { e: 2 }, formulas: { length: '=5' } };
    const [, w] = applySurcharges([joists()[0], odd]);
    expect(w).toMatchObject({ count: 0.1, length: 40, width: null, height: null });
    expect(w.extra).toBeUndefined();
    expect(w.formulas).toBeUndefined();
    expect(w.expression).toBeUndefined();
  });

  it('niets veranderd: dezelfde lijst', () => {
    const lines = applySurcharges(joists());
    expect(applySurcharges(lines)).toBe(lines);
  });

  it('een vorm kiezen of terug naar standaard maakt er een gewone regel van, met dezelfde getallen', () => {
    const w = applySurcharges(joists())[4];
    expect(applyShape(w, undefined)).toMatchObject({ count: 0.1, length: 44 });
    expect(applyShape(w, undefined).surcharge).toBeUndefined();
    expect(applyShape(w, MEASUREMENT_SHAPES[0]).surcharge).toBeUndefined();
    expect(setSurcharge(w, undefined).surcharge).toBeUndefined();
  });
});

describe('met verwijzingen', () => {
  const budget = (lines: MeasurementLine[]): CostItem[] => [
    mkItem({ id: 'other', nr: '01', quantity: 7 }),
    mkItem({ id: 'floor', nr: '02', quantity: 0, measurementLines: lines }),
  ];
  const floor = (items: CostItem[]) => resolveMeasurementReferences(items).find((i) => i.id === 'floor')!;

  it('volgt een regel erboven die naar een andere post verwijst', () => {
    const lines = joists();
    lines[1] = { ...lines[1], count: 0, formulas: { count: '={p:other}' } };
    // 40 + 7 × 3 − 2 = 59, plus 10 %
    expect(floor(budget(lines)).quantity).toBeCloseTo(64.9, 6);
  });

  it('[R5] naar de toeslagregel kan van eronder; van erboven is een kring', () => {
    const lines = [...joists(), newMeasurementLine({ id: 'z', count: 1, length: 0, formulas: { length: '={r:w:result}' } })];
    expect(floor(budget(lines)).measurementLines!.find((l) => l.id === 'z')!.length).toBeCloseTo(4.4, 6);
    const loop = lines.map((l) => (l.id === 'a' ? { ...l, formulas: { length: '={r:w:result}' } } : l));
    expect(wouldCreateCycle(budget(lines), 'floor', loop, 'a', 'length')).toBe(true);
  });
});

describe('naar buiten', () => {
  it('uitwisseling houdt het percentage, en de getallen', () => {
    const out = exportMeasurementLines(applySurcharges(joists()));
    expect(out[4]).toMatchObject({ surcharge: 10, count: 0.1, length: 44 });
    const back = importMeasurementLines(out)!;
    expect(back[4].surcharge).toBe(10);
    expect(measurementSum(applySurcharges(back))).toBeCloseTo(48.4, 6);
  });

  it('de afmetingenstaat noemt het percentage', () => {
    const sheet = buildMeasurementSheet([mkItem({ id: 'p', measurementLines: applySurcharges(joists()), quantity: 48.4 })], 3, ',');
    const post = sheet[0] as Extract<typeof sheet[number], { kind: 'post' }>;
    expect(post.lines[4]).toMatchObject({ description: 'Zaagverlies (10 %)', count: 0.1, length: 44, value: 4.4 });
    expect(post.sum).toBeCloseTo(48.4, 6);
  });

  describe('door de app heen', () => {
    const s = () => useAppStore.getState();
    const initial = useAppStore.getState();
    const post = () => s().items.find((i) => i.id === 'floor')!;

    beforeEach(() => {
      useAppStore.setState(initial, true);
      s().setItems([mkItem({ id: 'h', rowType: 'chapter', nr: '22' }), mkItem({ id: 'floor', parentId: 'h', depth: 1, nr: '22.01', quantity: 0 })]);
      s().setMeasurementLines('floor', joists());
    });

    it('de hoeveelheid van de post telt de toeslag mee en volgt een wijziging', () => {
      expect(post().quantity).toBeCloseTo(48.4, 6);
      s().setMeasurementLines('floor', post().measurementLines!.map((l) => (l.id === 'a' ? { ...l, count: 12 } : l)));
      expect(post().quantity).toBeCloseTo((48 + 6 - 2) * 1.1, 6);
    });

    it('BC3 krijgt een gewone regel met aantal en lengte', () => {
      const bc3 = buildBc3(s().schedule, s().items);
      expect(bc3).toContain('\\Zaagverlies\\0.1\\44\\');
    });
  });
});
