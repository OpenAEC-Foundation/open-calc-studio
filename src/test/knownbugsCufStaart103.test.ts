import { describe, expect, it } from 'vitest';
import { importCuf } from '@/services/importers/cufImporter';
import { exportCuf } from '@/services/exporters/cufExporter';
import { recalculateItems } from '@/services/calculation/calculator';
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
