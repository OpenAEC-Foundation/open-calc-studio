import React, { useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import Modal from '@/components/common/Modal';
import { SidePanelContext } from '@/components/layout/sidePanelSlot';
import { ContractSettings } from '@/components/report/ContractSettings';
import { localStore } from '@/utils/browserStorage';
import { formatDecimals, getNumberLocale } from '@/utils/formatting';
import { parseLocalIsoDate } from '@/utils/localDate';
import { termMilestones } from '@/services/execution/executionStatement';
import type { PaymentCertificate } from '@/services/execution/paymentCertificate';
import { paymentCertificateLines, type PaymentCertificateLine } from '@/services/print/paymentCertificateHtml';
import type { ExecutionData, ExecutionTerm } from '@/types/costModel';

/**
 * What the client pays for one term (issue #46), next to its table: the term
 * and whether its amounts still move, the amount to pay with what it is made
 * of, and where the contract stands after it. Every amount stands here once;
 * the whole calculation is on the payment certificate, one click away. Nothing
 * in it folds. The buttons close it off; in a low window the rest scrolls above
 * them. The milestones and the variation orders are rows of the table.
 *
 * The panel stands where Properties is in the other views, folds to the same
 * bar, and stays the way you left it.
 */

const PANEL_KEY = 'ocs-term-panel-open';
const WIDTH_KEY = 'ocs-term-panel-width';
/** What the longest line of the certificate needs to stand on one line with an amount in the millions, and no more: the table keeps the rest. */
const DEFAULT_WIDTH = 380;
/** Below this width of the window the table needs the room, so the panel starts folded until you choose. */
const AUTO_OPEN_MIN_WIDTH = 1500;
const clampWidth = (width: number) => Math.round(Math.max(350, Math.min(640, width)));

function startsOpen(): boolean {
  const saved = localStore.getItem(PANEL_KEY);
  return saved === '1' || saved === '0' ? saved === '1' : Math.min(window.innerWidth, window.screen?.availWidth || Infinity) >= AUTO_OPEN_MIN_WIDTH;
}

const shareText = (share: number | null) => `${formatDecimals((share ?? 0) * 100, 0, 1) || '0'}%`;

/** The double arrow of the side panels of the app. */
const CollapseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M5.22 4.22a.75.75 0 011.06 0l2.78 2.78a.75.75 0 010 1.06l-2.78 2.78a.75.75 0 11-1.06-1.06L7.94 8 5.22 5.28a.75.75 0 010-1.06z" />
    <path d="M9.22 4.22a.75.75 0 011.06 0l2.78 2.78a.75.75 0 010 1.06l-2.78 2.78a.75.75 0 11-1.06-1.06L11.94 8 9.22 5.28a.75.75 0 010-1.06z" />
  </svg>
);

export const TermPanel: React.FC<{
  execution: ExecutionData;
  term: ExecutionTerm;
  /** "Termijn 2", and its period and name. */
  title: string;
  subtitle: string;
  certificate: PaymentCertificate;
  /** How far the work is up to this term, 1 = all of it; null when nothing is budgeted. */
  workShare: number | null;
  /** No sum was agreed in the project data: the contract sum is the total of the estimate. */
  estimated: boolean;
  /** Why the term cannot be locked or opened again now; empty when it can. */
  blocked: string;
  money: (value: number) => string;
  onOpenCertificate: () => void;
  onLock: () => void;
  onUnlock: () => void;
}> = ({ execution, term, title, subtitle, certificate, workShare, estimated, blocked, money, onOpenCertificate, onLock, onUnlock }) => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const byMilestones = !!termMilestones(execution, term.id);
  const slot = useContext(SidePanelContext);
  const [open, setOpen] = useState(startsOpen);
  const [contractOpen, setContractOpen] = useState(false);
  const [width, setWidth] = useState(() => clampWidth(Number(localStore.getItem(WIDTH_KEY)) || DEFAULT_WIDTH));
  const onWidth = slot?.onWidth;
  useEffect(() => { onWidth?.(open ? width : 0); return () => onWidth?.(0); }, [onWidth, open, width]);
  /** Folding swaps the button for the bar and back: the focus goes along. */
  const toggleRef = useRef<HTMLButtonElement>(null);
  const focusToggle = useRef(false);
  useEffect(() => {
    if (!focusToggle.current) return;
    focusToggle.current = false;
    toggleRef.current?.focus();
  }, [open]);
  const headingId = useId();
  const contractId = useId();
  const startResize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const box = e.currentTarget.parentElement!.getBoundingClientRect();
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    let next = width;
    const move = (ev: MouseEvent) => { next = clampWidth(rtl ? ev.clientX - box.left : box.right - ev.clientX); setWidth(next); };
    const stop = () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', stop);
      localStore.setItem(WIDTH_KEY, String(next));
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', stop);
  };
  // The lines of the certificate, so the panel and the paper say the same.
  const lines = paymentCertificateLines(certificate, { t: tr, intlLocale: getNumberLocale() });
  const payable = lines[lines.length - 1];
  const termAt = lines.findIndex(line => line.strong);
  // What the amount to pay is made of: this term, and what is held back, settled or added.
  const madeOf = [lines[termAt], ...lines.slice(termAt + 1).filter(line => !line.strong)];
  const sumAfterAt = lines.findIndex(line => line.label === tr('certificate.contractSumAfter'));
  const orders = sumAfterAt >= 0;
  // What is reached up to this term; the line of the earlier terms, right before this term, is on the certificate.
  const toDate = lines.slice(orders ? sumAfterAt + 1 : 1, termAt - 1);
  const row = (line: PaymentCertificateLine, at: number, hint?: string) => (
    <div key={at} title={hint}><dt>{line.label}{line.share && <span>{line.share}</span>}</dt><dd>{money(line.amount)}</dd></div>
  );
  // What the contract still holds after this term; more work than the contract has nothing left.
  const leftToBill = certificate.contractSumAfter - certificate.valueToDate;
  const overSum = leftToBill < -0.005;
  const contractLines: PaymentCertificateLine[] = [
    { label: orders ? t('execution.contractSumAfter') : lines[0].label, share: '', amount: certificate.contractSumAfter, strong: false },
    // By milestones the client pays for something else than the work that is done: both are here then.
    ...(byMilestones ? toDate : toDate.map(line => ({ ...line, label: t('execution.workDone') }))),
  ];
  const name = tr('views.termijnstaat');
  // Whether the amounts still move, or the day the term was locked. On paper an open term says it in full (`certificate.provisional`).
  const lockedDay = parseLocalIsoDate(term.locked?.date);
  const status = !term.locked ? t('execution.notLocked')
    : lockedDay ? t('execution.lockedOn', { date: new Intl.DateTimeFormat(getNumberLocale(), { day: 'numeric', month: 'short', year: 'numeric' }).format(lockedDay) })
      : t('execution.lockedTab');
  const openPanel = (next: boolean) => { localStore.setItem(PANEL_KEY, next ? '1' : '0'); focusToggle.current = true; setOpen(next); };
  const place = (panel: React.ReactElement) => (!slot ? panel : slot.element && createPortal(panel, slot.element));
  if (!open) {
    return place(
      <button ref={toggleRef} type="button" className="right-panel-collapsed-tab exec-panel-tab" aria-expanded={false} title={name} onClick={() => openPanel(true)}>
        <span>{name}</span>
      </button>,
    );
  }

  return place(
    <aside className="right-panel exec-panel" style={{ width }} aria-label={name} data-help-topic={byMilestones ? 'execution-milestones' : 'execution-certificate'}>
      <div className="right-panel-resize" onMouseDown={startResize} />
      <div className="right-panel-toolbar">
        <span className="right-panel-title">{name}</span>
        <button ref={toggleRef} type="button" className="right-panel-close-btn" aria-expanded aria-label={t('collapse')} title={t('collapse')} onClick={() => openPanel(false)}><CollapseIcon /></button>
      </div>
      <div className="right-panel-body exec-panel-body">
        <section className="exec-answer" data-section="payment" aria-labelledby={headingId}>
          <p className="exec-panel-term"><strong id={headingId}>{title}</strong>{!term.locked && <span className="exec-panel-status">{status}</span>}</p>
          {subtitle && <p className="exec-panel-period">{subtitle}</p>}
          {/* The day it was locked is a sentence, so it has a line of its own. */}
          {term.locked && <p className="exec-panel-status">{status}</p>}
          <p className="exec-panel-pay"><span>{payable.label}</span><strong>{money(payable.amount)}</strong></p>
          {/* One line would only say the same amount again. */}
          {madeOf.length > 1 && <dl className="exec-panel-lines">{madeOf.map((line, at) => row(line, at))}</dl>}
        </section>
        <section className="exec-panel-contract" data-section="contract" aria-labelledby={contractId}>
          <h3 id={contractId} className="exec-panel-heading">{t('contract.title')}</h3>
          <dl className="exec-panel-lines">
            {contractLines.map((line, at) => row(line, at, at === 0 && estimated && !term.locked ? t('execution.noAgreedSum') : undefined))}
            {byMilestones && workShare !== null && <div><dt>{t('execution.workDone')}</dt><dd>{shareText(workShare)}</dd></div>}
            {certificate.contractSumAfter > 0 && (overSum
              ? <div className="exec-over" role="status"><dt>{t('execution.overSum')}</dt><dd>{money(-leftToBill)}</dd></div>
              : <div><dt>{t('execution.leftToBill')}</dt><dd>{money(Math.max(0, leftToBill))}</dd></div>)}
          </dl>
        </section>
        {/* Who signs is part of the contract data; the way there stands where it is needed. */}
        <button type="button" className="exec-panel-signing" onClick={() => setContractOpen(true)}>
          {t('contract.signing')}
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="3,2 7,5 3,8" /></svg>
        </button>
        <Modal open={contractOpen} onClose={() => setContractOpen(false)} title={t('contract.title')} className="project-data-dialog" helpTopic="execution-certificate">
          <ContractSettings atSigning />
        </Modal>
      </div>
      <div className="exec-panel-actions">
        {/* Why the button is off stands above it, and on the button itself when you hover it. */}
        {blocked && <p className="exec-panel-blocked">{blocked}</p>}
        <button type="button" className="oa-button oa-button--compact" onClick={onOpenCertificate}>{t('execution.openCertificate')}</button>
        <button type="button" className="oa-button oa-button--compact" disabled={!!blocked} title={blocked || (term.locked ? undefined : t('execution.lockHelp'))} onClick={term.locked ? onUnlock : onLock}>
          {t(term.locked ? 'execution.unlock' : 'execution.lock')}
        </button>
      </div>
    </aside>,
  );
};
