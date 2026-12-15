/**
 * What a payment certificate counts with besides the statement of the work
 * (issue #142): the contract sum, the retention and the advance from the
 * contract data, and the VAT as the estimate has it.
 */
import type { CostItem, PaymentTerms } from '@/types/costModel';
import { getStaartBreakdown } from '@/services/calculation/calculator';
import { readContractInfo } from '@/services/contract/contractInfo';
import { estimateTotals } from '@/services/grid/estimateTotals';

/** `items` are the rows of the chosen variant with their totals (see `variantCalculatedItems`). */
export function paymentTermsOf(contract: unknown, items: CostItem[]): PaymentTerms {
  const info = readContractInfo(contract);
  const totals = estimateTotals(items);
  const terms: PaymentTerms = {
    // The agreed sum, or the total excl. VAT the header of the estimate shows.
    contractSum: info.contractSum ?? totals.excl,
    retentionPercent: info.retentionPercent,
    advancePayment: info.advancePayment,
    // The estimate may have two rates; the certificate takes them in the same mix.
    vatShare: totals.excl !== 0 && totals.vat > 0 ? totals.vat / totals.excl : 0,
  };
  // One rate over the whole sum: then the certificate names it and counts with it. With a part
  // at another rate or without VAT, it takes the mix and names no rate.
  const { btwAmount, btwPercentage, btwLaagAmount } = getStaartBreakdown(items);
  const whole = (sum: number) => Math.abs(btwAmount - sum * btwPercentage / 100) < 0.02;
  if (btwPercentage > 0 && Math.abs(btwAmount) > 0.005 && Math.abs(btwLaagAmount) < 0.005 && (whole(totals.excl) || whole(totals.excl - totals.rounding))) {
    terms.vatPercent = btwPercentage;
    terms.vatShare = btwPercentage / 100;
  }
  if (info.contractSum === null) terms.estimated = true;
  return terms;
}
