import { describe, expect, it } from 'vitest';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { withCountryDefaults } from '@/services/project/newEstimateCountry';
import { recalculateItems } from '@/services/calculation/calculator';
import { applyIndirectCosts, indirectCostsInfo, isIndirectCostLine } from '@/services/calculation/indirectCosts';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { importBc3 } from '@/services/importers/bc3Importer';
import type { CostItem, RowType } from '@/types/costModel';

// #161: one indirect-costs percentage for the whole estimate, as a line in every item.

function row(rowType: RowType, parentId: string | null, fields: Partial<CostItem> = {}): CostItem {
  return {
    id: crypto.randomUUID(), parentId, sortOrder: 0,
    code: '', description: '', unit: 'st', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0,
    isCollapsed: false, depth: 0, notes: '', ifcGuid: '',
    rowType, staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null,
    verrekenbaar: null, tariefGroep: null,
    ...fields,
  };
}

/** A Spanish estimate (GG 13 %, BI 6 % on the PEM): an item with two lines, 10 m³ of 24,30, and an item with its own price. */
function estimate() {
  const { items: tail } = withCountryDefaults(createDefaultSchedule(), createDefaultItems(), 'ES', 'es');
  const chapter = row('chapter', null, { code: '01', description: 'Movimiento de tierras' });
  const exc = row('begrotingspost', chapter.id, { code: 'E02', description: 'Excavación', unit: 'm³', quantity: 10 });
  const peon = row('regel', exc.id, { description: 'Peón', unit: 'uur', quantity: 10, normUnitPrice: 8.1, resourceType: 'arbeid' });
  const retro = row('regel', exc.id, { description: 'Retro', unit: 'uur', quantity: 10, normUnitPrice: 16.2, resourceType: 'materieel' });
  const bare = row('begrotingspost', chapter.id, { code: 'E03', description: 'Relleno', unit: 'm³', quantity: 4, normUnitPrice: 25 });
  const items = recalculateItems([chapter, exc, peon, retro, bare, ...tail.filter((i) => i.rowType.startsWith('staart_'))]);
  return { items, exc, bare };
}

const byId = (items: CostItem[], id: string) => items.find((i) => i.id === id)!;
const linesOf = (items: CostItem[], id: string) => items.filter((i) => i.parentId === id);
const ciLines = (items: CostItem[]) => items.filter(isIndirectCostLine);
const tail = (items: CostItem[], description: string) => items.find((i) => i.description === description)!.total;

describe('indirect costs for the whole estimate (#161)', () => {
  it('adds a line to every item; the markups count it as part of the PEM', () => {
    const { items, exc, bare } = estimate();
    const out = recalculateItems(applyIndirectCosts(items, 5));

    // 24,30 + 5 % = 25,515 per m³.
    expect(byId(out, exc.id).unitPrice).toBeCloseTo(25.515, 6);
    expect(byId(out, exc.id).total).toBeCloseTo(255.15, 6);
    // The item with its own price got that price as a line first.
    const bareLines = linesOf(out, bare.id);
    expect(bareLines.map((l) => [l.code, l.total])).toEqual([['E03.CD', 100], ['%CI', 5]]);
    expect(byId(out, bare.id).total).toBeCloseTo(105, 6);
    // CI is the last line, with the Spanish name.
    expect(linesOf(out, exc.id).slice(-1)[0].description).toBe('5 % Costes indirectos');

    // Direct costs 343, indirect 17,15, PEM 360,15; GG and BI on the PEM.
    const info = indirectCostsInfo(out);
    expect(info).toMatchObject({ pct: 5, withLine: 2, differ: 0 });
    expect(info.amount).toBeCloseTo(17.15, 6);
    expect(tail(out, 'Gastos generales:')).toBeCloseTo(360.15 * 0.13, 6);
    expect(tail(out, 'Beneficio industrial:')).toBeCloseTo(360.15 * 0.06, 6);
    expect(estimateTotals(out).excl).toBeCloseTo(360.15 * 1.19, 6);
  });

  it('a new percentage changes the line; 0 removes it', () => {
    const { items, exc } = estimate();
    const five = recalculateItems(applyIndirectCosts(items, 5));
    const four = recalculateItems(applyIndirectCosts(five, 4));
    expect(ciLines(four)).toHaveLength(2);
    expect(ciLines(four).map((l) => l.id).sort()).toEqual(ciLines(five).map((l) => l.id).sort());
    expect(byId(four, exc.id).unitPrice).toBeCloseTo(24.3 * 1.04, 6);

    const none = recalculateItems(applyIndirectCosts(four, 0));
    expect(ciLines(none)).toEqual([]);
    expect(indirectCostsInfo(none)).toMatchObject({ pct: 0, amount: 0, withLine: 0, differ: 0 });
    // The own price stays a line, at the same price.
    expect(estimateTotals(none).excl).toBeCloseTo(343 * 1.19, 6);
  });

  it('a new item, or a line added below the indirect costs, is found and set right', () => {
    const { items, exc } = estimate();
    const five = recalculateItems(applyIndirectCosts(items, 5));
    const extra = row('regel', exc.id, { description: 'Camión', unit: 'uur', quantity: 10, normUnitPrice: 10, resourceType: 'materieel' });
    const chapterId = byId(five, exc.id).parentId;
    const newPost = row('begrotingspost', chapterId, { description: 'Nueva', unit: 'm²', quantity: 2, normUnitPrice: 50 });
    const changed = recalculateItems([...five, extra, newPost]);
    expect(indirectCostsInfo(changed)).toMatchObject({ pct: 5, differ: 2 });

    const fixed = recalculateItems(applyIndirectCosts(changed, 5));
    expect(indirectCostsInfo(fixed)).toMatchObject({ pct: 5, withLine: 3, differ: 0 });
    expect(linesOf(fixed, exc.id).map((l) => l.description)).toEqual(['Peón', 'Retro', 'Camión', '5 % Costes indirectos']);
    expect(byId(fixed, exc.id).unitPrice).toBeCloseTo(34.3 * 1.05, 6);
  });

  it('reads the indirect costs of a BC3 import and changes them without a second line', () => {
    const bc3 = String.raw`~V|SOFT|FIEBDC-3/2016|Prueba||ANSI|
~K|-9\2\3\3\2\2\2\2\EUR\|2\13\6\\21|\2\\\3\\2\2\2\-9\2\3\EUR\||
~C|OBRA##||Obra|0||0|
~C|CAP#||Capitulo|0||0|
~D|OBRA##|CAP#\1\1\|
~C|EXC|m3|Excavacion|2.53||0|
~C|PEON|h|Peon|18||1|
~D|EXC|PEON\1\0.1\|
~D|CAP#|EXC\1\100\|
`;
    const r = importBc3(bc3);
    const items = recalculateItems(r.items, undefined, r.schedule.priceRounding);
    expect(indirectCostsInfo(items)).toMatchObject({ pct: 2, withLine: 1, differ: 0 });

    const three = recalculateItems(applyIndirectCosts(items, 3), undefined, r.schedule.priceRounding);
    expect(ciLines(three)).toHaveLength(1);
    expect(indirectCostsInfo(three).pct).toBe(3);
    // 1,80 direct + 3 % = 1,85 (rounded as the import does).
    expect(three.find((i) => i.code === 'EXC' && i.rowType === 'begrotingspost')!.unitPrice).toBeCloseTo(1.85, 6);
  });
});
