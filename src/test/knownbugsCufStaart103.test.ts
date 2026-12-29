import { describe, expect, it } from 'vitest';
import { importCuf } from '@/services/importers/cufImporter';
import { exportCuf } from '@/services/exporters/cufExporter';
import { getGrandTotal, recalculateItems } from '@/services/calculation/calculator';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { makeCostItem } from '@/services/importers/core';
import type { CostItem, CostSchedule } from '@/types/costModel';

const schedule = { name: 'Staart' } as CostSchedule;

function budget(): CostItem[] {
  const h1 = makeCostItem({ id: 'h1', rowType: 'chapter', code: '01', description: 'Ruwbouw' });
  const p1 = makeCostItem({ id: 'p1', parentId: 'h1', rowType: 'begrotingspost', code: '01.01', description: 'Heipalen', unit: 'st', quantity: 10 });
  const regel = (id: string, resourceType: CostItem['resourceType']) => makeCostItem({
    id, parentId: 'p1', rowType: 'regel', code: id, description: id, unit: 'st', quantity: 2, normUnitPrice: 50, resourceType,
  });
  return recalculateItems([
    h1, p1, regel('r1', 'materiaal'), regel('r2', 'arbeid'), regel('r3', 'materieel'), regel('r4', 'onderaannemer'), regel('r5', 'overig'),
    makeStaartItem('staart_abk', 'Algemene bedrijfskosten:', 7.5, 9000),
    makeStaartItem('staart_winst', 'Winst:', 4, 9001),
    makeStaartItem('staart_btw', 'Btw hoog:', 21, 9002),
    makeStaartItem('staart_afronding', 'Afronding', null, 9003),
  ]);
}

describe('CUF: soort middel en staart overleven export → import (knownbug 103)', () => {
  const back = importCuf(exportCuf({ schedule, items: budget() }).xml).items;

  it('houdt het soort middel van elke regel', () => {
    const types = Object.fromEntries(back.filter((i) => i.rowType === 'regel').map((i) => [i.code, i.resourceType]));
    expect(types).toEqual({ r1: 'materiaal', r2: 'arbeid', r3: 'materieel', r4: 'onderaannemer', r5: 'overig' });
  });

  it('leest de staart terug met dezelfde soorten en percentages', () => {
    const staart = back.filter((i) => i.rowType.startsWith('staart_'));
    expect(staart.map((i) => [i.rowType, i.description, i.staartPercentage])).toEqual([
      ['staart_abk', 'Algemene bedrijfskosten:', 7.5],
      ['staart_winst', 'Winst:', 4],
      ['staart_btw', 'Btw hoog:', 21],
      ['staart_afronding', 'Afronding', null],
    ]);
    expect(staart.every((i) => i.parentId === null)).toBe(true);
    // De staart staat na de hoofdstukken.
    const lastChapterSort = Math.max(...back.filter((i) => !i.parentId && i.rowType === 'chapter').map((i) => i.sortOrder));
    expect(Math.min(...staart.map((i) => i.sortOrder))).toBeGreaterThan(lastChapterSort);
  });

  it('houdt de grondslag, de afronding en het eindbedrag', () => {
    const base = budget().filter((i) => !i.rowType.startsWith('staart_'));
    const markups = (rounding: Partial<CostItem>) => [
      makeStaartItem('staart_abk', 'Kantoor:', 6, 9000),
      { ...makeStaartItem('staart_ak_oa', 'Onderaanneming:', 8, 9001), staartBasis: 'cumulatief' as const },
      { ...makeStaartItem('staart_winst', 'Winst:', 4, 9002), staartBasis: 'kostprijs' as const },
      { ...makeStaartItem('staart_btw_laag', 'Btw laag:', 9, 9003), staartBtwBasis: 123.45 },
      makeStaartItem('staart_btw', 'Btw hoog:', 21, 9004),
      { ...makeStaartItem('staart_afronding', 'Afronding', null, 9005), ...rounding },
    ];
    for (const rounding of [{ staartVastBedrag: -7.5 }, { staartDoelbedrag: 1000 }, { staartAfrondingStap: 10 }, {}]) {
      const before = recalculateItems([...base, ...markups(rounding)]);
      const { items, warnings } = importCuf(exportCuf({ schedule, items: before }).xml);
      const after = recalculateItems(items);
      const tail = (list: CostItem[]) => list.filter((i) => i.rowType.startsWith('staart_')).map((i) => [
        i.rowType, i.staartBasis ?? null, i.staartBtwBasis ?? null, i.staartVastBedrag ?? null, i.staartDoelbedrag ?? null, i.staartAfrondingStap ?? null,
      ]);
      expect(tail(after)).toEqual(tail(before));
      expect(getGrandTotal(after)).toBeCloseTo(getGrandTotal(before), 4);
      expect(warnings).toEqual([]);
    }
  });

  it('geeft de grondslag voor lage btw mee als die uit gemarkeerde rijen komt', () => {
    const before = recalculateItems([
      ...budget().filter((i) => !i.rowType.startsWith('staart_')).map((i) => (i.id === 'h1' ? { ...i, btwTarief: 'laag' as const } : i)),
      makeStaartItem('staart_btw_laag', 'Btw laag:', 9, 9000), makeStaartItem('staart_btw', 'Btw hoog:', 21, 9001),
    ]);
    const after = recalculateItems(importCuf(exportCuf({ schedule, items: before }).xml).items);
    expect(getGrandTotal(before)).toBeGreaterThan(0);
    expect(getGrandTotal(after)).toBeCloseTo(getGrandTotal(before), 4);
  });

  it('slaat een onbekende opslagsoort over met een melding', () => {
    const xml = `<?xml version="1.0"?><Calculatie version="4.003"><Naam>T</Naam>
      <Hoofdstuk code="1" omschrijving="H"><Post code="1.1" omschrijving="P"><Hoeveelheid>1</Hoeveelheid><Eenheid>st</Eenheid><Prijs>10,00</Prijs></Post></Hoofdstuk>
      <Staart><Opslag type="onbekend" code=""><Omschrijving>Iets</Omschrijving><Percentage>3</Percentage></Opslag>
      <Opslag type="ak" code=""><Omschrijving>Algemene kosten:</Omschrijving><Percentage>8,5</Percentage></Opslag></Staart></Calculatie>`;
    const result = importCuf(xml);
    const staart = result.items.filter((i) => i.rowType.startsWith('staart_'));
    expect(staart.map((i) => [i.rowType, i.staartPercentage])).toEqual([['staart_ak', 8.5]]);
    expect(result.warnings.some((w) => w.includes('Iets'))).toBe(true);
  });
});
