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
import { readContractInfo } from '@/services/contract/contractInfo';
import { localIsoDate } from '@/utils/localDate';
import { currencyDigits } from '@/utils/formatting';
import { progressReportTermId } from './progressReportRequest';

export const PAYMENT_CERTIFICATE_VIEW = 'termijnstaat';

/**
 * `items` are the rows of the chosen variant with their totals (see
 * `variantCalculatedItems`). Without `options` the term of the report screen
 * counts. Null for another report, and when there is no term yet.
 *
 * The contract data add what goes on the paper around the figures: the
 * contract reference and, when asked for, who signs where. A locked term is
 * dated the day it was locked, an open one `today`.
 */
export function paymentCertificateFor(
  reportView: string,
  items: CostItem[],
  schedule: Pick<CostSchedule, 'execution' | 'contract' | 'currency'> & Partial<Pick<CostSchedule, 'client'>>,
  options: { termId?: string | null; today?: string } = {},
): PaymentCertificate | null {
  if (reportView !== PAYMENT_CERTIFICATE_VIEW) return null;
  const termId = progressReportTermId(schedule, options.termId !== undefined ? options.termId : useAppStore.getState().reportTermId);
  if (!termId) return null;
  const certificate = buildPaymentCertificate(items, readExecution(schedule.execution), termId, paymentTermsOf(schedule.contract, items), currencyDigits(schedule.currency));
  if (!certificate) return null;
  const contract = readContractInfo(schedule.contract);
  const names = (...parts: (string | undefined)[]) => parts.map(part => (part ?? '').trim()).filter(Boolean).join(', ');
  return {
    ...certificate,
    contractNumber: contract.contractNumber.trim(),
    signing: contract.signBoxes ? {
      place: (contract.signPlace ?? '').trim(),
      date: certificate.lockedDate ?? options.today ?? localIsoDate(),
      contractor: names(contract.contractor, contract.signContractor),
      client: names(schedule.client, contract.signClient),
    } : null,
  };
}
