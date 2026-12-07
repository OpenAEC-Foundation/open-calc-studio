import type { CostItem } from '@/types/costModel';
import { getStaartBreakdown } from '@/services/calculation/calculator';

/** Read the calculator result, including legacy markups and closing rounding. */
export function estimateTotals(items: CostItem[]) {
  const breakdown = getStaartBreakdown(items);
  return {
    direct: breakdown.kostprijs,
    markups: breakdown.aanneemsom - breakdown.kostprijs,
    rounding: breakdown.afronding,
    excl: breakdown.aanneemsom + breakdown.afronding,
    vat: breakdown.btwAmount + breakdown.btwLaagAmount,
    incl: breakdown.aanneemsomAfgerond,
    hasVat: items.some(item => (item.rowType === 'staart_btw' || item.rowType === 'staart_btw_laag') && Math.abs(item.total) > 0.005),
  };
}
