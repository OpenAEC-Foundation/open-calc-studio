// #385: in a new estimate the overheads in the cost price are on the direct costs, not on each other.
// An estimate that exists keeps its base, and its amounts.
import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { changeLanguage } from '@/i18n/config';
import { recalculateItems } from '@/services/calculation/calculator';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { makeCostItem } from '@/services/importers/core';
import { planCountryMarkups } from '@/services/project/countryMarkups';
import { generateIfcCostFile } from '@/services/ifc/ifcCostGenerator';
import { parseIfcCostFile } from '@/services/ifc/ifcCostParser';
import { serializeIfcx } from '@/services/ifcx/writeProject';
import { importIfcx } from '@/services/importers/ifcxImporter';
import { importedTail } from '@/services/project/importedTail';
import type { CostItem } from '@/types/costModel';

const OVERHEADS = ['staart_abk', 'staart_garanties', 'staart_wvpm'];
const post = () => makeCostItem({ rowType: 'begrotingspost', description: 'Concrete', quantity: 1, materialPrice: 1000, unitPrice: 1000, total: 1000 });
/** The tail as the app wrote it before #385. */
const stacked = () => createDefaultItems().map((item): CostItem => { const { staartBasis: _base, ...rest } = item; return rest; });
const baseOf = (items: CostItem[], rowType: string) => items.find(i => i.rowType === rowType)!.staartItemBreakdown!.bedrag;

beforeEach(async () => { await changeLanguage('en'); });

describe('base of the markups in a new estimate (#385)', () => {
  it('overheads on the direct costs, risk on the cost price', () => {
    const items = recalculateItems([post(), ...createDefaultItems()]);
    for (const type of OVERHEADS) expect(baseOf(items, type), type).toBeCloseTo(1000);
    // 1000 + 6 % + 2 % + 2 %.
    expect(baseOf(items, 'staart_risico')).toBeCloseTo(1100);
    expect(baseOf(items, 'staart_winst')).toBeCloseTo(1100 * 1.03);
    expect(estimateTotals(items).excl).toBeCloseTo(1100 * 1.03 * 1.05 * 1.005);
  });

  it('an import without markups gets the same base, at 0 %', () => {
    const tail = importedTail(null);
    expect(tail.filter(i => i.staartBasis === 'kostprijs').map(i => i.rowType)).toEqual(OVERHEADS);
    expect(estimateTotals(recalculateItems([post(), ...tail])).excl).toBeCloseTo(1000);
  });
});

describe('the base goes along in files (#385)', () => {
  it.each([['new', createDefaultItems], ['old', stacked]] as const)('%s estimate, through .ifcCalc, .ifcx and .ifc', (_name, tail) => {
    const items = recalculateItems([
      post(),
      makeCostItem({ rowType: 'begrotingspost', description: 'Painter', resourceType: 'onderaannemer', quantity: 1, materialPrice: 500, unitPrice: 500, total: 500 }),
      ...tail(),
    ]);
    const before = estimateTotals(items).excl;
    const schedule = createDefaultSchedule();
    const project = deserializeProject(serializeProject(schedule, items));
    const reopened = [project.items, importIfcx(serializeIfcx(project)).items, parseIfcCostFile(generateIfcCostFile(schedule, items)).items];
    for (const opened of reopened) {
      expect(opened.map(i => i.staartBasis ?? null)).toEqual(items.map(i => i.staartBasis ?? null));
      expect(estimateTotals(recalculateItems(opened)).excl).toBeCloseTo(before, 2);
    }
  });
});

describe('an estimate from before (#385)', () => {
  it('keeps its base and its amounts when it is opened', () => {
    const items = recalculateItems([post(), ...stacked()]);
    const before = estimateTotals(items).excl;
    expect(before).toBeCloseTo(1000 * 1.06 * 1.02 * 1.02 * 1.03 * 1.05 * 1.005);
    const opened = deserializeProject(serializeProject(createDefaultSchedule(), items)).items;
    expect(opened.filter(i => i.staartBasis === 'kostprijs')).toEqual([]);
    expect(estimateTotals(recalculateItems(opened)).excl).toBeCloseTo(before);
  });

  it('is still the standard set: stays for the Netherlands, changes along with another country', () => {
    for (const items of [stacked(), createDefaultItems()]) {
      expect(planCountryMarkups(items, 'NL')).toBeNull();
      expect(planCountryMarkups(items, 'ES')!.items.filter(i => i.staartPercentage === 13)).toHaveLength(1);
    }
  });

  it('one base changed by hand makes the markups the person\'s own', () => {
    const own = createDefaultItems().map(i => (i.rowType === 'staart_garanties' ? { ...i, staartBasis: null } : i));
    expect(planCountryMarkups(own, 'ES')).toBeNull();
  });
});
