/**
 * Table rows of the payment certificate (issue #142, "termijnstaat") for the
 * HTML print in the browser: one line per step from the value of the work to
 * the amount to pay. The figures come ready from `buildPaymentCertificate`.
 */
import type { ReportContext } from '@/i18n/reportI18n';
import type { PaymentCertificate } from '@/services/execution/paymentCertificate';
import { orderLabel } from './contractChangeLines';
import { progressTermLine } from './progressReportHtml';

/** Columns of the certificate, in order. No column is called "total": the markup rows of the estimate do not belong under it. */
export const PAYMENT_CERTIFICATE_COLUMNS = [
  { key: 'description', labelKey: 'columns.description', cssClass: 'desc' },
  { key: 'share', labelKey: 'progress.share', cssClass: 'number' },
  { key: 'amount', labelKey: 'columns.amount', cssClass: 'number' },
] as const;

const COLS = PAYMENT_CERTIFICATE_COLUMNS.length;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export interface PaymentCertificateLine {
  label: string;
  /** Share complete, as text; only on the line of the value of the work. */
  share: string;
  amount: number;
  /** The lines the eye looks for: this term and what is to pay. */
  strong: boolean;
}

/** A date in the notation of the report language. */
function dateText(iso: string, intlLocale: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(intlLocale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(year, month - 1, day));
}

/**
 * The lines of the certificate with their texts. A deduction is a positive
 * amount on a line that says "less". Retention, advance and VAT only show
 * when they apply. Shared by the HTML print and its tests.
 */
export function paymentCertificateLines(certificate: PaymentCertificate, ctx: Pick<ReportContext, 't' | 'intlLocale'>): PaymentCertificateLine[] {
  const { t } = ctx;
  const percent = new Intl.NumberFormat(ctx.intlLocale, { maximumFractionDigits: 2 });
  const share = new Intl.NumberFormat(ctx.intlLocale, { maximumFractionDigits: 1 });
  const line = (label: string, amount: number, strong = false, shareText = ''): PaymentCertificateLine => ({ label, share: shareText, amount, strong });
  const lines = [line(t('totals.contractSumExclVat'), certificate.contractSum)];
  // Agreed variation orders change the sum the work is measured against.
  if (certificate.variations || certificate.orders.length > 0) {
    // Each order by its name, so the client can lay them next to what was agreed.
    if (certificate.orders.length > 0) lines.push(...certificate.orders.map(order => line(orderLabel(t, order.amount, order.number, order.description), order.amount, false, order.share === null ? '' : `${share.format(order.share * 100)}%`)));
    else lines.push(line(t('certificate.variations'), certificate.variations));
    lines.push(line(t('certificate.contractSumAfter'), certificate.contractSumAfter));
  }
  lines.push(
    // Next to milestones the orders are a line of their own, so the percentage fits the amount it is printed with.
    line(t(certificate.basis === 'milestones' ? 'certificate.milestonesToDate' : 'certificate.valueToDate'), certificate.valueToDate - certificate.variationWork, false,
      certificate.share === null ? '' : `${share.format(certificate.share * 100)}%`),
    ...(certificate.variationWork !== 0 ? [line(t('certificate.variationsToDate'), certificate.variationWork)] : []),
    line(t('certificate.lessPrevious'), certificate.previous),
    line(t('progress.thisTerm'), certificate.thisTerm, true),
  );
  if (certificate.retentionPercent > 0) lines.push(line(t('certificate.lessRetention', { percent: percent.format(certificate.retentionPercent) }), certificate.retention));
  if (certificate.advance !== 0) lines.push(line(t('certificate.lessAdvance'), certificate.advance));
  lines.push(line(t('certificate.payableExcl'), certificate.payableExclVat, true));
  if (certificate.vat !== 0) {
    lines.push(line(certificate.vatPercent === null ? t('certificate.vat') : t('totals.vatPct', { pct: percent.format(certificate.vatPercent) }), certificate.vat));
    lines.push(line(t('certificate.payableIncl'), certificate.payableInclVat, true));
  }
  return lines;
}

/** Of an open term, that the amounts may still change; null for a locked one: locking means nothing to the client, no note is final. */
export function paymentCertificateNote(certificate: PaymentCertificate, ctx: ReportContext): string | null {
  return certificate.lockedDate ? null : ctx.t('certificate.provisional');
}

/** With a milestone schedule: every milestone, with the term it was reached in or that it is still to come; none when the term follows the measured work. */
export function paymentCertificateMilestones(certificate: PaymentCertificate, ctx: ReportContext): (PaymentCertificateLine & { reached: boolean })[] {
  if (certificate.basis !== 'milestones') return [];
  const share = new Intl.NumberFormat(ctx.intlLocale, { maximumFractionDigits: 1 });
  return certificate.milestones.map(({ description, percent, amount, term }) => ({
    label: [description.trim(), term === null ? ctx.t('certificate.milestoneOpen') : ctx.t('progress.term', { number: term })].filter(Boolean).join(' · '),
    share: `${share.format(percent)}%`, amount, reached: term !== null,
    // The ones of this term are what the client pays now.
    strong: term === certificate.termNumber,
  }));
}

/** "Contract 2026-014 · Termijn 2 · t/m 30 november 2026": the term, with the contract reference in front when there is one. */
export function paymentCertificateTermLine(certificate: PaymentCertificate, ctx: ReportContext): string {
  const term = progressTermLine(certificate, ctx);
  return certificate.contractNumber ? `${ctx.t('certificate.contractNumber', { number: certificate.contractNumber })} · ${term}` : term;
}

/** Place and date, and a line to sign on for each party; empty when the contract data do not ask for it. */
export function paymentCertificateSigningHtml(certificate: PaymentCertificate | null, ctx: ReportContext): string {
  const signing = certificate?.signing;
  if (!signing) return '';
  const placeDate = [signing.place, dateText(signing.date, ctx.intlLocale)].filter(Boolean).join(', ');
  const party = (label: string, name: string) => `<div class="certificate-sign"><strong>${escapeHtml(label)}</strong><span>${escapeHtml(name)}</span></div>`;
  return `<div class="certificate-signing"><p>${escapeHtml(placeDate)}</p><div class="certificate-signs">`
    + party(ctx.t('certificate.signContractor'), signing.contractor) + party(ctx.t('certificate.signClient'), signing.client) + '</div></div>';
}

export function paymentCertificateRowsHtml(certificate: PaymentCertificate | null, ctx: ReportContext): string {
  if (!certificate) return `<tr><td colspan="${COLS}" class="desc progress-empty">${escapeHtml(ctx.t('progress.none'))}</td></tr>`;
  const amount = new Intl.NumberFormat(ctx.intlLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  let html = `<tr class="progress-term"><td colspan="${COLS}" class="desc">${escapeHtml(paymentCertificateTermLine(certificate, ctx))}</td></tr>`;
  for (const line of paymentCertificateLines(certificate, ctx)) {
    html += `<tr${line.strong ? ' class="certificate-strong"' : ''}><td class="desc">${escapeHtml(line.label)}</td>`
      + `<td class="number">${escapeHtml(line.share)}</td><td class="number">${amount.format(line.amount)}</td></tr>`;
  }
  const note = paymentCertificateNote(certificate, ctx);
  if (note) html += `<tr class="progress-note"><td colspan="${COLS}" class="desc">${escapeHtml(note)}</td></tr>`;
  if (certificate.missing > 0) {
    html += `<tr class="progress-note"><td colspan="${COLS}" class="desc">${escapeHtml(ctx.t('progress.missing', { number: certificate.missing }))}</td></tr>`;
  }
  const milestones = paymentCertificateMilestones(certificate, ctx);
  if (milestones.length > 0) html += `<tr class="certificate-milestones"><td colspan="${COLS}" class="desc">${escapeHtml(ctx.t('certificate.milestones'))}</td></tr>`;
  for (const line of milestones) {
    html += `<tr class="certificate-milestone${line.strong ? ' is-now' : ''}${line.reached ? '' : ' is-open'}"><td class="desc">${escapeHtml(line.label)}</td>`
      + `<td class="number">${escapeHtml(line.share)}</td><td class="number">${amount.format(line.amount)}</td></tr>`;
  }
  return html;
}

/** Extra styling for the certificate in the HTML print, on top of that of the state of the work. */
export const PAYMENT_CERTIFICATE_CSS = `
.certificate-strong td { font-weight: 700; border-top: 1.4px solid #1a1a1a; }
.certificate-milestones td { padding-top: 7mm; font-weight: 700; border-bottom: 1px solid #1a1a1a; }
.certificate-milestone.is-now td { font-weight: 700; }
.certificate-milestone.is-open td { color: #6b6b6b; }
.certificate-signing { margin-top: 9mm; break-inside: avoid; }
.certificate-signing p { margin: 0; }
.certificate-signs { display: grid; grid-template-columns: 1fr 1fr; gap: 12mm; margin-top: 18mm; }
.certificate-sign { border-top: 1px solid #1a1a1a; padding-top: 1.2mm; }
.certificate-sign strong, .certificate-sign span { display: block; }
`;
