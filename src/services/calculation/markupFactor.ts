import type { CostItem } from '@/types/costModel';
import { getStaartBreakdown, recalculateItems } from './calculator';

function factorOf(items: CostItem[]): number | null {
  const { kostprijs, aanneemsom, afronding } = getStaartBreakdown(items);
  const net = aanneemsom + afronding;
  if (kostprijs <= 0) return null;
  return Math.abs(net - kostprijs) > 0.005 ? net / kostprijs : 1;
}

/**
 * Total excluding tax divided by the direct costs: what a unit price is
 * multiplied by to hold its share of the markups and the rounding.
 */
export function markupFactor(items: CostItem[]): number {
  const factor = factorOf(items);
  if (factor !== null) return factor;
  // A price list without quantities (a French BPU) has no direct costs. Percentages work
  // out the same for any quantity; a fixed amount does not, and cannot be spread then.
  // priceRounding: n.v.t. — only the ratio of the totals is used, never an amount.
  const withQuantity = (quantity: number) => factorOf(recalculateItems(items.map((item) => (item.rowType === 'begrotingspost' && !item.quantity ? { ...item, quantity } : item))));
  const small = withQuantity(100), large = withQuantity(10_000);
  return small !== null && large !== null && Math.abs(small - large) < 1e-6 ? large : 1;
}
