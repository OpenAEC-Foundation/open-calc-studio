import type { ReportContext } from '@/i18n/reportI18n';
import type { ContractChanges } from '@/services/execution/contractChanges';
import type { ProjectDocument, ProjectDocumentRowKind, ProjectDocumentView } from '@/services/report/projectDocuments';

/** "Meerwerk VO-01 Extra wand": the client reads what it is before its number. */
export function orderLabel(t: ReportContext['t'], amount: number, ...name: string[]): string {
  return [t(amount < 0 ? 'certificate.omittedWork' : 'certificate.extraWork'), ...name.map(part => part.trim())].filter(Boolean).join(' ');
}

/** The lines under the total of a report about the estimate (issue #46): every agreed order, and the sum after them. The PDF has the same in `contract_change_lines`. */
export function contractChangeLines(changes: ContractChanges | null, t: ReportContext['t']): { label: string; amount: number; strong: boolean }[] {
  if (!changes) return [];
  // The estimate above says "contract sum" too, of another amount: this one is of the contract.
  const agreed = `${t('totals.contractSumExclVat')} · ${t('certificate.contractNumber', { number: changes.contractNumber }).trim()}`;
  return [
    ...(changes.contractSum !== null ? [{ label: agreed, amount: changes.contractSum, strong: false }] : []),
    ...changes.orders.map(({ label, amount }) => ({ label: orderLabel(t, amount, label), amount, strong: false })),
    { label: t('totals.contractSumAfterExclVat'), amount: changes.after, strong: true },
  ];
}

/** The Spanish project documents (#161) that end in a sum of the estimate. */
const DOCUMENTS_WITH_SUM = new Set<ProjectDocumentView>(['presupuestoMediciones', 'presupuesto', 'resumen']);

/** A Spanish project document with the same lines after its total. That total is the direct costs, or has VAT in it, so the contract sum always comes first. */
export function projectDocumentWithChanges(document: ProjectDocument, changes: ContractChanges | null, { t, intlLocale }: Pick<ReportContext, 't' | 'intlLocale'>): ProjectDocument {
  if (!changes || document.empty || !DOCUMENTS_WITH_SUM.has(document.view)) return document;
  const money = new Intl.NumberFormat(intlLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const row = (kind: ProjectDocumentRowKind, label = '', amount = '') =>
    ({ kind, depth: 0, cells: document.columns.map(({ key }) => (key === 'description' ? label : key === 'amount' ? amount : '')) });
  const lines = contractChangeLines(changes, t);
  if (changes.contractSum === null) lines.unshift({ label: t('totals.contractSumExclVat'), amount: changes.after - changes.orders.reduce((sum, order) => sum + order.amount, 0), strong: false });
  return { ...document, rows: [...document.rows, row('spacer'), ...lines.map(line => row(line.strong ? 'chapterTotal' : 'line', line.label, money.format(line.amount)))] };
}
