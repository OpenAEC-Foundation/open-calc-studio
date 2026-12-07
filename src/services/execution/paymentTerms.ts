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
  const { btwAmount, btwPercentage, btwLaagAmount } = getStaartBreakdown(items);
  if (Math.abs(btwAmount) > 0.005 && Math.abs(btwLaagAmount) < 0.005 && btwPercentage > 0) terms.vatPercent = btwPercentage;
  return terms;
}
