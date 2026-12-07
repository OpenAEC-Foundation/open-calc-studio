/**
 * The payment certificate of a term (issue #142, "termijnstaat") for a print
 * or PDF request: only for that report, the others get null. The term is the
 * one chosen on the report screen, kept in the store.
 */
import type { CostItem, CostSchedule } from '@/types/costModel';
import { useAppStore } from '@/state/appStore';
import { readExecution } from '@/services/execution/executionStatement';
import { buildPaymentCertificate, type PaymentCertificate } from '@/services/execution/paymentCertificate';
import { paymentTermsOf } from '@/services/execution/paymentTerms';
import { currencyDigits } from '@/utils/formatting';
import { progressReportTermId } from './progressReportRequest';

export const PAYMENT_CERTIFICATE_VIEW = 'termijnstaat';

/**
 * `items` are the rows of the chosen variant with their totals (see
 * `variantCalculatedItems`). Without `options` the term of the report screen
 * counts. Null for another report, and when there is no term yet.
 */
export function paymentCertificateFor(
  reportView: string,
  items: CostItem[],
  schedule: Pick<CostSchedule, 'execution' | 'contract' | 'currency'>,
  options: { termId?: string | null } = {},
): PaymentCertificate | null {
  if (reportView !== PAYMENT_CERTIFICATE_VIEW) return null;
  const termId = progressReportTermId(schedule, options.termId !== undefined ? options.termId : useAppStore.getState().reportTermId);
  if (!termId) return null;
  return buildPaymentCertificate(items, readExecution(schedule.execution), termId, paymentTermsOf(schedule.contract, items), currencyDigits(schedule.currency));
}
