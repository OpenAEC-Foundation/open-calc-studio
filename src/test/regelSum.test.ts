/**
 * #173 stap 1: de som onder het grid zegt welke som een regel gebruikt.
 * De bedragen komen uit de calculator; hier alleen de woorden eromheen.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import i18next from '@/i18n/config';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { regelSum } from '@/services/grid/regelSum';
import type { CostItem } from '@/types/costModel';

const rates = { A: 60, B: 52, C: 45 };
const regel = (f: Partial<CostItem>) => makeCostItem({ id: 'r', rowType: 'regel', parentId: null, description: 'r', ...f });
const calc = (f: Partial<CostItem>) => recalculateItems([regel(f)], rates)[0];
const text = (item: CostItem) => regelSum(item, rates, 'EUR', i18next.t.bind(i18next)).map((p) => p.text).join(' ').replace(/ /g, ' ');

beforeAll(async () => { await i18next.changeLanguage('nl'); });

describe('som onder het grid (#173 stap 1)', () => {
  it('verbruik: aantal × norm × prijs', () => {
    const s = text(calc({ quantity: 40, unit: 'm²', normQuantity: 2, normUnitPrice: 1.4, resourceType: 'materiaal' }));
    expect(s).toContain('× 2 = 80 × € 1,40 =');
    expect(s).toContain('€ 112,00');
  });

  it('arbeid met groep: uren per eenheid, dan uren × uurloon', () => {
    const s = text(calc({ quantity: 40, unit: 'm²', normQuantity: 0.5, tariefGroep: 'A', resourceType: 'arbeid' }));
    expect(s).toContain('× 0,5 u/');
    expect(s).toContain('= 20 u × € 60,00 =');
    expect(s).toContain('€ 1.200,00');
  });

  it('aantal al in uren met norm 1: geen tussenstap', () => {
    const s = text(calc({ quantity: 20, unit: 'uur', normQuantity: 1, tariefGroep: 'B', resourceType: 'arbeid' }));
    expect(s).not.toContain('u/');
    expect(s).toContain('× € 52,00 =');
    expect(s).toContain('€ 1.040,00');
  });

  it('prijs én uurloon op één regel: beide stukken en de optelling', () => {
    const s = text(calc({ quantity: 20, unit: 'uur', normQuantity: 1, normUnitPrice: 5, labourRate: 5, resourceType: 'arbeid' }));
    expect(s).toContain('Loon');
    expect(s).toContain('Prijs');
    expect(s).toContain('€ 100,00 + Prijs');
    expect(s).toContain('= € 200,00');
  });

  it('uurloon zonder norm: zegt dat het niet meetelt', () => {
    const s = text(calc({ quantity: 20, unit: 'uur', normUnitPrice: 5, tariefGroep: 'A', resourceType: 'arbeid' }));
    expect(s).toContain('× € 5,00 =');
    expect(s).toContain('€ 100,00');
    expect(s).toContain('uurloon telt niet mee');
  });

  it('hoofdstuk: geen som', () => {
    expect(regelSum(makeCostItem({ id: 'h', rowType: 'chapter', parentId: null, description: 'h' }), rates, 'EUR', i18next.t.bind(i18next))).toEqual([]);
  });
});
