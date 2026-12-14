import { describe, expect, it } from 'vitest';
import { isDirectHourLine, isNormHourLine, regelHours } from '@/services/calculation/labourHours';
import { getPostHours } from '@/services/grid/postHours';
import { prorateUrenAll, prorateUrenForChapter, totalUrenAll } from '@/services/calculation/urenProrate';
import type { CostItem } from '@/types/costModel';

const regel = (o: Partial<CostItem>) => ({ rowType: 'regel', quantity: 0, normQuantity: null, normFactor: 1, unit: 'st', resourceType: null, tariefGroep: null, ...o }) as CostItem;

// Wat telt als uren: UI-2 (norm + tariefgroep), de Voorbeeldbegroting (arbeid
// in uur zonder norm) en een BC3-begroting (norm = verbruik per eenheid).
describe('arbeidsuren per regel', () => {
  it('UI-2: norm met tariefgroep is uren, ook als de soort materiaal is (WP-Calc-import)', () => {
    expect(regelHours(regel({ quantity: 10, normQuantity: 0.5, tariefGroep: 'A', resourceType: 'materiaal' }))).toBe(5);
    expect(regelHours(regel({ quantity: 10, normQuantity: 0.5, normFactor: 2 }))).toBe(2.5);
  });

  it('Voorbeeldbegroting: Grondwerker 14 uur zonder norm telt als 14 uur; de graafmachine niet', () => {
    const grondwerker = regel({ quantity: 14, unit: 'uur', resourceType: 'arbeid', tariefGroep: 'B', laborPrice: 60 });
    const graafmachine = regel({ quantity: 18, unit: 'uur', resourceType: 'materieel', normUnitPrice: 80 });
    expect(isDirectHourLine(grondwerker)).toBe(true);
    expect(regelHours(grondwerker)).toBe(14);
    expect(regelHours(graafmachine)).toBe(0);
  });

  it('BC3: arbeid met norm is uren; beton, staal en een %-regel niet', () => {
    expect(regelHours(regel({ quantity: 10, normQuantity: 0.5, resourceType: 'arbeid' }))).toBe(5);
    expect(regelHours(regel({ quantity: 10, normQuantity: 1.05, unit: 'm³', resourceType: 'materiaal' }))).toBe(0);
    expect(regelHours(regel({ quantity: 10, normQuantity: 0.02, unit: '%', resourceType: 'overig', percentageBase: 'running' }))).toBe(0);
    expect(isNormHourLine(regel({ quantity: 10, normQuantity: 2, resourceType: 'materieel', unit: 'uur' }))).toBe(false);
  });
});

describe('uren op post en hoofdstuk', () => {
  const items = [
    { id: 'h', rowType: 'chapter' },
    { id: 'p', parentId: 'h', rowType: 'begrotingspost', quantity: 10 },
    regel({ id: 'beton', parentId: 'p', quantity: 10, normQuantity: 1.05, resourceType: 'materiaal' }),
    regel({ id: 'opperman', parentId: 'p', quantity: 10, normQuantity: 0.5, resourceType: 'arbeid' }),
    regel({ id: 'vakman', parentId: 'p', quantity: 10, normQuantity: 0.3, resourceType: 'arbeid' }),
    regel({ id: 'grondwerker', parentId: 'p', quantity: 14, unit: 'uur', resourceType: 'arbeid' }),
  ] as unknown as CostItem[];

  it('telt alleen arbeid op, ook op het hoofdstuk', () => {
    expect(getPostHours(items).get('p')).toBeCloseTo(5 + 3 + 14);
    expect(getPostHours(items).get('h')).toBeCloseTo(22);
  });

  it('uren verdelen schaalt alleen normuren; beton en direct ingevulde uren blijven staan', () => {
    expect(totalUrenAll(items)).toBeCloseTo(8);
    // 30 uur = 14 direct ingevuld (vast) + 16 uit de normen (was 8).
    const scaled = prorateUrenAll(items, 30);
    const by = (id: string) => scaled.find((i) => i.id === id)!;
    expect(by('beton').normQuantity).toBe(1.05);
    expect(by('opperman').normQuantity).toBeCloseTo(1);
    expect(by('vakman').normQuantity).toBeCloseTo(0.6);
    expect(by('grondwerker').quantity).toBe(14);
  });

  it('hoofdstuktotaal typen: de direct ingevulde uren gaan van het doel af', () => {
    // 30 uur getypt op het hoofdstuk = 14 vast + 16 uit de normen.
    const scaled = prorateUrenForChapter(items, 'h', 30);
    expect(getPostHours(scaled).get('h')).toBeCloseTo(30);
    expect(scaled.find((i) => i.id === 'beton')!.normQuantity).toBe(1.05);
  });
});

// Review 12-14: randgevallen van de regel en van uren verdelen.
describe('randgevallen', () => {
  it('norm 0 is 0 uur, geen "zonder norm": na 0 uur verdelen springt de regel niet terug naar zijn aantal', () => {
    const items = [
      { id: 'h', rowType: 'chapter' },
      regel({ id: 'r', parentId: 'h', quantity: 14, unit: 'uur', normQuantity: 1, resourceType: 'arbeid', tariefGroep: 'A' }),
    ] as unknown as CostItem[];
    const zero = prorateUrenForChapter(items, 'h', 0);
    expect(zero.find((i) => i.id === 'r')!.normQuantity).toBe(0);
    expect(getPostHours(zero).get('h') ?? 0).toBe(0);
    const back = prorateUrenForChapter(zero, 'h', 20);
    expect(getPostHours(back).get('h')).toBeCloseTo(20);
  });

  it('WP-Calc-import: "Huur steiger 40 uur" (materiaal, groep A, zonder norm) is geen arbeid', () => {
    expect(regelHours(regel({ quantity: 40, unit: 'uur', resourceType: 'materiaal', tariefGroep: 'A' }))).toBe(0);
    expect(regelHours(regel({ quantity: 40, unit: 'uur', resourceType: null, tariefGroep: 'A' }))).toBe(40);
  });

  it('een doel onder de direct ingevulde uren doet niets', () => {
    const items = [
      { id: 'h', rowType: 'chapter' },
      regel({ id: 'd', parentId: 'h', quantity: 14, unit: 'uur', resourceType: 'arbeid' }),
      regel({ id: 'n', parentId: 'h', quantity: 10, normQuantity: 0.8, resourceType: 'arbeid' }),
    ] as unknown as CostItem[];
    expect(prorateUrenForChapter(items, 'h', 10)).toBe(items);
  });

  it('een leeg hoofdstuk verdeelt alleen over arbeid, niet over een materiaalregel zonder soort', () => {
    const items = [
      { id: 'h', rowType: 'chapter' },
      regel({ id: 'mat', parentId: 'h', quantity: 5, unit: 'm²' }),
      regel({ id: 'arb', parentId: 'h', quantity: 10, unit: 'm²', tariefGroep: 'B', normQuantity: 0 }),
    ] as unknown as CostItem[];
    const out = prorateUrenForChapter(items, 'h', 40);
    expect(out.find((i) => i.id === 'mat')!.normQuantity).toBeNull();
    expect(out.find((i) => i.id === 'arb')!.normQuantity).toBeCloseTo(4);
  });

  it('met varianten raakt uren verdelen alleen de zichtbare regels', () => {
    const items = [
      { id: 'h', rowType: 'chapter' },
      regel({ id: 'a', parentId: 'h', quantity: 10, normQuantity: 1, tariefGroep: 'A' }),
      regel({ id: 'b', parentId: 'h', quantity: 10, normQuantity: 1, tariefGroep: 'A' }),
    ] as unknown as CostItem[];
    const out = prorateUrenForChapter(items, 'h', 20, new Set(['h', 'a']));
    expect(out.find((i) => i.id === 'a')!.normQuantity).toBeCloseTo(2);
    expect(out.find((i) => i.id === 'b')!.normQuantity).toBe(1);
  });
});
