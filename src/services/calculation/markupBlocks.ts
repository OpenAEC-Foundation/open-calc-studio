// The markups of an estimate as the "Hours & markups" view lists them (#189):
// first the markups that belong to the cost price, then the markups on top of
// it. Rounding and tax are not markups; they stay fixed below.
import { isStagartRowType, type CostItem, type RowType } from '@/types/costModel';

/** Overheads on the cost columns: with the direct costs they make the cost price. */
const OVERHEAD_TYPES = ['staart_ak_oa', 'staart_abk', 'staart_garanties', 'staart_wvpm'];
const FIXED_TAIL_TYPES = ['staart_btw', 'staart_btw_laag', 'staart_afronding'];

/** A tail row that is a markup: not tax, not rounding. */
export const isMarkupRow = (item: CostItem) =>
  isStagartRowType(item.rowType) && !FIXED_TAIL_TYPES.includes(item.rowType);

/** An overhead on the cost columns: a markup that makes the cost price. */
export const isOverheadRow = (item: CostItem) => OVERHEAD_TYPES.includes(item.rowType);

/** The row type of a markup the person adds: inside the cost price, or on top of it. */
export const ownMarkupType = (inCostPrice: boolean): RowType => (inCostPrice ? 'staart_ukk' : 'staart_wr');

export interface MarkupBlocks {
  /** The markups in the order they are calculated in. */
  markups: CostItem[];
  /** True for a markup that belongs to the cost price. */
  inCostPrice: (item: CostItem) => boolean;
  /**
   * How many markups, from the top, make the cost price. 0 when the estimate
   * has no overheads, or when `mixed`.
   */
  costPriceRows: number;
  /**
   * An overhead stands below another kind of markup (an import can bring that):
   * a "cost price" subtotal in between would not add up, so there is none.
   */
  mixed: boolean;
}

export function markupBlocks(items: CostItem[]): MarkupBlocks {
  const markups = items.filter(isMarkupRow);
  const hasOverheads = markups.some(isOverheadRow);
  // The cost price block is the run from the top of overheads and, between or right
  // below them, the person's own markups (staart_ukk). A staart_ukk row further down,
  // or in an estimate without overheads (an old BasCalc or WpCalc file), is a markup
  // like the others.
  let first = 0;
  if (hasOverheads) {
    while (first < markups.length && (isOverheadRow(markups[first]) || markups[first].rowType === 'staart_ukk')) first++;
  }
  const mixed = markups.slice(first).some(isOverheadRow);
  const block = new Set(mixed ? markups.filter(isOverheadRow).map((i) => i.id) : markups.slice(0, first).map((i) => i.id));
  return { markups, inCostPrice: (item) => block.has(item.id), costPriceRows: mixed ? 0 : first, mixed };
}

/**
 * The items without tail rows that change nothing in the total excluding tax: markups at 0 %,
 * tax, and rounding that is off. An import gets those rows (completeTail); a file with direct
 * costs only has no place for them, and does not miss them.
 */
export function withoutNeutralTail(items: CostItem[]): CostItem[] {
  return items.filter(item => {
    if (!isStagartRowType(item.rowType)) return true;
    if (isMarkupRow(item)) return !!item.staartPercentage;
    return item.rowType === 'staart_afronding' && !!(item.staartVastBedrag || item.staartDoelbedrag != null || item.staartAfrondingStap);
  });
}
