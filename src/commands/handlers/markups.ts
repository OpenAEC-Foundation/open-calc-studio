import type { CostItem } from '@/types/costModel';
import { isStagartRowType } from '@/types/costModel';
import { computeBtwLaagDirect } from '@/services/calculation/calculator';
import { applyIndirectCosts, indirectCostsInfo } from '@/services/calculation/indirectCosts';
import { isMarkupRow, markupBlocks } from '@/services/calculation/markupBlocks';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { reducedRateUnavailable } from '@/services/project/countryPlan';
import { ROW_KIND } from '../rowFields';
import { byId, fail, filled, store, type Handlers } from './common';

type Base = 'runningTotal' | 'directCosts';

/** The rows that count: with variants only those of the one on the screen, as in the grid and the reports. */
export const countedRows = (): CostItem[] => variantCalculatedItems(store().items, store().schedule);

/** Names print with a colon in reports ("Profit:"); it is no part of the name. */
const plainName = (text: string) => text.replace(/[\s:]+$/, '');
const withColon = (name: string) => `${plainName(name.trim())}:`;

/** Overheads on subcontracting leave the markups above them out unless the person chose otherwise; the others count them. */
const baseOf = (item: CostItem): Base => (item.rowType === 'staart_ak_oa' ? item.staartBasis !== 'cumulatief' : item.staartBasis === 'kostprijs') ? 'directCosts' : 'runningTotal';
const storedBase = (item: CostItem, base: Base) => item.rowType === 'staart_ak_oa'
  ? (base === 'directCosts' ? null : 'cumulatief') : (base === 'directCosts' ? 'kostprijs' : null);

function output(item: CostItem, inCostPrice: boolean) {
  const common = { id: item.id, kind: ROW_KIND[item.rowType], description: plainName(item.description) };
  if (item.rowType === 'staart_afronding') {
    const own = item.staartVastBedrag != null || item.staartDoelbedrag != null;
    return { ...common, ...filled({ step: own ? null : item.staartAfrondingStap ?? 0, fixedAmount: item.staartVastBedrag, targetAmount: item.staartVastBedrag != null ? null : item.staartDoelbedrag }), amount: item.total };
  }
  return {
    ...common, percentage: item.staartPercentage ?? 0,
    ...(isMarkupRow(item) ? { base: baseOf(item), inCostPrice } : {}),
    ...(item.rowType === 'staart_btw_laag' ? filled({ vatBase: item.staartBtwBasis }) : {}),
    baseAmount: item.staartItemBreakdown?.bedrag ?? 0, amount: item.total,
  };
}

export function markupList() {
  const items = countedRows();
  const { inCostPrice } = markupBlocks(items);
  return items.filter(item => isStagartRowType(item.rowType)).map(item => output(item, inCostPrice(item)));
}

/** The indirect costs in the items, if there are any: the percentage most items have. The amount is part of the direct costs. */
export function indirectCosts() {
  const { pct, amount, withLine } = indirectCostsInfo(countedRows());
  return withLine ? { indirectCosts: { percentage: pct, amount } } : {};
}

const oneMarkup = (id: string) => markupList().find(markup => markup.id === id);

const tailRow = (id: string) => byId(store().items.filter(item => isStagartRowType(item.rowType)), id, 'markup', 'markup.list');
function markup(id: string): CostItem {
  const item = tailRow(id);
  return isMarkupRow(item) ? item : fail(`${plainName(item.description)} is no markup; VAT and rounding keep their place.`);
}

export const total = () => estimateTotals(countedRows()).excl;

/** Fields of a row, with the rules of the store and one calculation; what already has the value is left out. */
function patch(item: CostItem, values: Partial<CostItem>) {
  const patches = Object.entries(values)
    .filter(([field, value]) => (item[field as keyof CostItem] ?? null) !== (value ?? null))
    .map(([field, value]) => ({ id: item.id, field, value: value as string | number | null }));
  store().updateItems(patches);
}

export const markupHandlers: Handlers = {
  'markup.list': () => ({ markups: markupList(), ...indirectCosts(), totalWithoutVat: total() }),

  'markup.add': ({ description, percentage = 0, inCostPrice = false }: { description: string; percentage?: number; inCostPrice?: boolean }) => {
    if (inCostPrice && markupBlocks(store().items).costPriceRows === 0) {
      fail('this estimate has no overheads that make a cost price, so a markup cannot be part of it; leave inCostPrice out.');
    }
    const id = store().addMarkup(withColon(description), inCostPrice);
    patch(tailRow(id), { quantity: percentage, staartPercentage: percentage });
    return oneMarkup(id);
  },

  'markup.set': ({ id, values }: { id: string; values: { description?: string; percentage?: number; base?: Base; vatBase?: number | null } }) => {
    const item = tailRow(id);
    if (item.rowType === 'staart_afronding') fail('this is the rounding; use markup.setRounding.');
    if (values.base !== undefined && !isMarkupRow(item)) fail('base is for markups; VAT is over the total.');
    if (item.rowType === 'staart_btw_laag') {
      const none = reducedRateUnavailable(store().schedule, store().items, 'en');
      if (none && (values.percentage !== undefined || values.vatBase !== undefined)) fail(`${none.country} has no low VAT rate for construction; set the other VAT row.`);
    }
    if (values.vatBase !== undefined) {
      if (item.rowType !== 'staart_btw_laag') fail('vatBase is for the low VAT row; the other VAT is over the rest.');
      if (computeBtwLaagDirect(countedRows()) > 0) fail('the base of the low VAT follows from the rows with vatRate low; change those with row.set.');
    }
    patch(item, {
      ...(values.description !== undefined ? { description: /:\s*$/.test(item.description) ? withColon(values.description) : plainName(values.description.trim()) } : {}),
      ...(values.percentage !== undefined ? { quantity: values.percentage, staartPercentage: values.percentage } : {}),
      ...(values.base !== undefined && values.base !== baseOf(item) ? { staartBasis: storedBase(item, values.base) } : {}),
      ...(values.vatBase !== undefined ? { staartBtwBasis: values.vatBase } : {}),
    });
    return oneMarkup(id);
  },

  'markup.setRounding': ({ step, fixedAmount, targetAmount }: { step?: number; fixedAmount?: number; targetAmount?: number }) => {
    if ([step, fixedAmount, targetAmount].filter(value => value !== undefined).length !== 1) fail('give one of step, fixedAmount and targetAmount.');
    const item = store().items.find(row => row.rowType === 'staart_afronding') ?? fail('this estimate has no rounding row.');
    patch(item, { staartVastBedrag: fixedAmount ?? null, staartDoelbedrag: targetAmount ?? null, ...(step !== undefined ? { staartAfrondingStap: step } : {}) });
    return { ...oneMarkup(item.id), totalWithoutVat: total() };
  },

  'markup.remove': ({ id }: { id: string }) => {
    store().deleteItem(markup(id).id);
    return { removedIds: [id], totalWithoutVat: total() };
  },

  'markup.setIndirectCosts': ({ percentage }: { percentage: number }) => {
    store().setItems(applyIndirectCosts(store().items, percentage));
    if (percentage && !indirectCostsInfo(store().items).withLine) fail('there is no item with costs yet to calculate them on.');
    return { indirectCosts: { percentage: 0, amount: 0 }, ...indirectCosts(), totalWithoutVat: total() };
  },

  'markup.move': ({ id, targetId, position }: { id: string; targetId: string; position: 'before' | 'after' }) => {
    const moving = markup(id), target = markup(targetId);
    if (id === targetId) fail('id and targetId are the same markup.');
    const blocks = markupBlocks(store().items);
    if (!blocks.mixed && blocks.inCostPrice(moving) !== blocks.inCostPrice(target)) {
      fail('a markup in the cost price stays there, and the others stay after it (inCostPrice in markup.list).');
    }
    store().moveMarkup(id, targetId, position);
    return { markups: markupList(), totalWithoutVat: total() };
  },
};
