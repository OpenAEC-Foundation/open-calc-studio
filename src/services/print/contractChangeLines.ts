import type { ReportContext } from '@/i18n/reportI18n';
import type { ContractChanges } from '@/services/execution/contractChanges';

/** "Meerwerk VO-01 Extra wand": the client reads what it is before its number. */
export function orderLabel(t: ReportContext['t'], amount: number, ...name: string[]): string {
  return [t(amount < 0 ? 'certificate.omittedWork' : 'certificate.extraWork'), ...name.map(part => part.trim())].filter(Boolean).join(' ');
}

/** The lines under the total of a report about the estimate (issue #46): every agreed order, and the sum after them. The PDF has the same in `contract_change_lines`. */
export function contractChangeLines(changes: ContractChanges | null, t: ReportContext['t']): { label: string; amount: number; strong: boolean }[] {
  if (!changes) return [];
  return [
    ...(changes.contractSum !== null ? [{ label: t('totals.contractSumExclVat'), amount: changes.contractSum, strong: false }] : []),
    ...changes.orders.map(({ label, amount }) => ({ label: orderLabel(t, amount, label), amount, strong: false })),
    { label: t('totals.contractSumAfterExclVat'), amount: changes.after, strong: true },
  ];
}
