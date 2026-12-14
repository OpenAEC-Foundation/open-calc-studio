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
