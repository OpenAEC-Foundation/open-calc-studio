import type { CostItem } from '@/types/costModel';
import { getStaartBreakdown } from './calculator';

/**
 * Total excluding tax divided by the direct costs: what a unit price is
 * multiplied by to hold its share of the markups and the rounding.
 */
export function markupFactor(items: CostItem[]): number {
  const { kostprijs, aanneemsom, afronding } = getStaartBreakdown(items);
  const net = aanneemsom + afronding;
  return kostprijs > 0 && Math.abs(net - kostprijs) > 0.005 ? net / kostprijs : 1;
}
