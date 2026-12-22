import React, { useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { SidePanelContext } from '@/components/layout/sidePanelSlot';
import { localStore } from '@/utils/browserStorage';
import { formatDecimals, formatNumberForEdit, getNumberLocale, parseLocaleNumber } from '@/utils/formatting';
import { isFrozen, milestonesTotal, milestoneTerm, parsePercent, termMilestones, type ChapterProgress } from '@/services/execution/executionStatement';
import type { PaymentCertificate } from '@/services/execution/paymentCertificate';
import { paymentCertificateLines } from '@/services/print/paymentCertificateHtml';
import type { ExecutionData, ExecutionTerm, PaymentMilestone } from '@/types/costModel';
import { Field } from './Field';
import { parseAmount } from './parseAmount';

/**
 * What the client pays for one term (issue #46), next to its table: how the
 * client pays, the milestones reached in the term, and under them the same
 * lines as on the payment certificate.
 *
 * The client pays by the state of the work, or in fixed parts of the contract
 * sum: milestones (issue #142). A milestone is ticked in the term it was
 * reached in. It may belong to a chapter of the estimate; the panel then says
 * how far that chapter is, and ticking stays with the user.
 *
 * It stands where Properties is in the other views, folds to the same bar and
 * stays the way you left it.
 */

const PANEL_KEY = 'ocs-term-panel-open';
const WIDTH_KEY = 'ocs-term-panel-width';
/** Below this width of the window the table needs the room, so the panel starts folded until you choose. */
const AUTO_OPEN_MIN_WIDTH = 1500;
const clampWidth = (width: number) => Math.round(Math.max(290, Math.min(540, width)));

function startsOpen(): boolean {
  const saved = localStore.getItem(PANEL_KEY);
  return saved === '1' || saved === '0' ? saved === '1' : Math.min(window.innerWidth, window.screen?.availWidth || Infinity) >= AUTO_OPEN_MIN_WIDTH;
}

/** Orders that change nothing in this term yet, with what they come to. */
export interface WaitingOrders { names: string; amount: number }

const percentText = (percent: number) => `${formatDecimals(percent, 0, 2) || '0'}%`;
const shareText = (share: number | null) => `${formatDecimals((share ?? 0) * 100, 0, 1) || '0'}%`;
/** Two decimals at most: a share that comes from an amount is stored in full. */
const percentField = (percent: number) => (percent === 0 ? '' : formatNumberForEdit(Math.round(percent * 100) / 100));

const chapterName = (chapter: ChapterProgress) => [chapter.code, chapter.description].filter(Boolean).join(' ');

/** The double arrow of the side panels of the app. */
const CollapseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M5.22 4.22a.75.75 0 011.06 0l2.78 2.78a.75.75 0 010 1.06l-2.78 2.78a.75.75 0 11-1.06-1.06L7.94 8 5.22 5.28a.75.75 0 010-1.06z" />
    <path d="M9.22 4.22a.75.75 0 011.06 0l2.78 2.78a.75.75 0 010 1.06l-2.78 2.78a.75.75 0 11-1.06-1.06L11.94 8 9.22 5.28a.75.75 0 010-1.06z" />
  </svg>
);
const MoreIcon = () => <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" /></svg>;

export const TermPanel: React.FC<{
  execution: ExecutionData;
  term: ExecutionTerm;
  /** "Termijn 2", and its period and name. */
  title: string;
  subtitle: string;
  numbers: readonly number[];
  certificate: PaymentCertificate;
  chapters: readonly ChapterProgress[];
  /** The contract sum of this term, which the milestones are parts of. */
  contractSum: number;
  /** No sum was agreed in the project data: the contract sum is the total of the estimate. */
  estimated: boolean;
  pending: WaitingOrders;
  later: WaitingOrders;
  /** Next to milestones: the extra work that is paid by what the table says, by name; empty without any. */
  paidByTable: string;
  /** Why the term cannot be locked or opened again now; empty when it can. */
  blocked: string;
  money: (value: number) => string;
  onMilestones: (milestones: PaymentMilestone[]) => void;
  onReach: (milestoneId: string, reached: boolean) => void;
  onPayBy: (by: 'work' | 'milestones') => void;
  onOpenCertificate: () => void;
  onLock: () => void;
  onUnlock: () => void;
}> = ({ execution, term, title, subtitle, numbers, certificate, chapters, contractSum, estimated, pending, later, paidByTable, blocked, money, onMilestones, onReach, onPayBy, onOpenCertificate, onLock, onUnlock }) => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const frozen = isFrozen(execution, term.id);
  const byMilestones = !!termMilestones(execution, term.id);
  // A locked term shows the schedule it kept.
  const milestones = (term.locked ? term.locked.milestones : execution.milestones) ?? [];
  const at = execution.terms.indexOf(term);

  const listRef = useRef<HTMLUListElement>(null);
  /** Set by what adds a milestone: its name gets the focus. */
  const focusNew = useRef(false);
  useEffect(() => {
    if (!focusNew.current) return;
    focusNew.current = false;
    const names = listRef.current?.querySelectorAll<HTMLInputElement>('.exec-milestone-name');
    names?.[names.length - 1]?.focus();
  }, [milestones.length]);
  const slot = useContext(SidePanelContext);
  const [open, setOpen] = useState(startsOpen);
  const [width, setWidth] = useState(() => clampWidth(Number(localStore.getItem(WIDTH_KEY)) || 340));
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
  const addRef = useRef<HTMLButtonElement>(null);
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
  /** The milestone whose details are folded out: the chapter it belongs to, and removing it. */
  const [openId, setOpenId] = useState<string | null>(null);

  const change = (id: string, patch: Partial<PaymentMilestone>) => onMilestones(milestones.map(milestone => (milestone.id === id ? { ...milestone, ...patch } : milestone)));
  const link = (id: string, chapterId: string) => onMilestones(milestones.map(milestone => {
    if (milestone.id !== id) return milestone;
    const { chapterId: _before, ...rest } = milestone;
    return chapterId ? { ...rest, chapterId } : rest;
  }));
  const add = () => {
    focusNew.current = true;
    onMilestones([...milestones, { id: crypto.randomUUID(), description: '', percent: 0 }]);
  };
  const payBy = (by: 'work' | 'milestones') => {
    // Without parts there is nothing to pay in: the choice then starts the first one.
    if (by === 'milestones' && milestones.length === 0) focusNew.current = true;
    onPayBy(by);
  };

  const left = 100 - milestonesTotal(milestones);
  const leftAmount = contractSum * left / 100;
  const isWhole = contractSum !== 0 ? Math.abs(leftAmount) < 0.005 : left === 0;
  // The last line, to pay, stands in the foot of the panel: it stays in view however long the list gets, with the notes under it.
  const lines = paymentCertificateLines(certificate, { t: tr, intlLocale: getNumberLocale() });
  const payable = lines[lines.length - 1];
  const noneReached = byMilestones && !frozen && milestonesTotal(milestones) > 0 && !milestones.some(milestone => milestoneTerm(execution, milestone.id) === term.id);
  const waiting = (label: string, orders: WaitingOrders) => orders.names && (
    <div><dt>{`${label}: ${orders.names}`}</dt><dd>{money(orders.amount)}</dd></div>
  );

  const name = tr('views.termijnstaat');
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
        <p className="exec-panel-term"><strong>{title}</strong>{subtitle && <span title={subtitle}>{subtitle}</span>}</p>
        <label className="exec-pay">
          <span>{t('execution.howPaid')}</span>
          <select className="oa-field oa-field--compact" value={byMilestones ? 'milestones' : 'work'} disabled={frozen} title={t('execution.payInPartsHint')}
            onChange={(e) => payBy(e.target.value === 'milestones' ? 'milestones' : 'work')}>
            <option value="work">{t('execution.payByWork')}</option>
            <option value="milestones">{t('execution.payInParts')}</option>
          </select>
        </label>

        {byMilestones && (
          <div className="exec-milestones">
            <div className="exec-milestones-head" aria-hidden="true"><span>{t('execution.milestone')}</span><span>%</span><span>{tr('columns.amount')}</span></div>
            <ul ref={listRef}>
              {milestones.map((milestone, index) => {
                const reachedAt = execution.terms.findIndex(candidate => candidate.id === milestoneTerm(execution, milestone.id));
                // Settled on a term that can no longer change: it stays there, and so does its share.
                const settled = frozen || (reachedAt >= 0 && isFrozen(execution, execution.terms[reachedAt].id));
                const elsewhere = reachedAt >= 0 && reachedAt !== at;
                const name = milestone.description.trim() || `${t('execution.milestone')} ${index + 1}`;
                const chapter = chapters.find(candidate => candidate.id === milestone.chapterId);
                const expanded = !settled && openId === milestone.id;
                const done = chapter ? t('execution.shareDone', { percent: shareText(chapter.share) }) : '';
                const choosesChapter = expanded && chapters.length > 0 && !elsewhere;
                // Folded out, the details say it.
                const about = elsewhere ? t('execution.term', { number: numbers[reachedAt] })
                  : chapter && !settled && !expanded ? `${chapterName(chapter)}, ${done}` : '';
                const tickLabel = elsewhere ? `${name}: ${about}` : t('execution.milestoneReached', { milestone: name });
                return (
                  <li key={milestone.id} className={expanded ? 'is-open' : undefined}>
                    <input type="checkbox" aria-label={tickLabel} title={tickLabel}
                      checked={reachedAt >= 0 && reachedAt <= at} disabled={settled || elsewhere} onChange={(e) => onReach(milestone.id, e.target.checked)} />
                    <Field className="exec-quantity exec-milestone-name" value={milestone.description} label={`${t('execution.milestone')} ${index + 1}`} placeholder={t('execution.milestone')} disabled={settled}
                      onCommit={(text) => { change(milestone.id, { description: text.trim() }); return true; }} />
                    <Field className="exec-quantity" value={percentField(milestone.percent)} label={`%: ${name}`} placeholder="%" disabled={settled}
                      onCommit={(text) => {
                        const percent = text.trim() ? parsePercent(text, parseLocaleNumber) : 0;
                        if (percent === null || percent < 0 || percent > 100) return false;
                        change(milestone.id, { percent });
                        return true;
                      }} />
                    <Field className="exec-quantity" value={milestone.percent === 0 ? '' : formatDecimals(contractSum * milestone.percent / 100, 2, 2)} label={`${tr('columns.amount')}: ${name}`}
                      placeholder={tr('columns.amount')} disabled={settled || contractSum <= 0}
                      onCommit={(text) => {
                        const amount = text.trim() ? parseAmount(text) : 0;
                        if (amount === null || amount < 0 || amount > contractSum) return false;
                        change(milestone.id, { percent: amount / contractSum * 100 });
                        return true;
                      }} />
                    {!settled && (
                      <button type="button" className={`exec-milestone-more${expanded ? ' is-open' : ''}`} aria-expanded={expanded} aria-label={`${t('details')}: ${name}`} title={t('details')}
                        onClick={() => setOpenId(expanded ? null : milestone.id)}><MoreIcon /></button>
                    )}
                    {about && <p title={about}>{about}</p>}
                    {expanded && (
                      <div className="exec-milestone-details">
                        {choosesChapter && (
                          <>
                            <span aria-hidden="true">{t('execution.milestoneChapter')}</span>
                            <select className="oa-field oa-field--compact" aria-describedby={`${milestone.id}-chapter`} aria-label={`${t('execution.milestoneChapter')}: ${name}`} value={chapter?.id ?? ''} onChange={(e) => link(milestone.id, e.target.value)}>
                              <option value="">{t('execution.milestoneNoChapter')}</option>
                              {chapters.map(candidate => <option key={candidate.id} value={candidate.id}>{chapterName(candidate)}</option>)}
                            </select>
                            <p id={`${milestone.id}-chapter`}>{done || t('execution.milestoneChapterHint')}</p>
                          </>
                        )}
                        <button type="button" className="oa-button oa-button--quiet oa-button--compact exec-milestone-remove" onClick={() => { onMilestones(milestones.filter(other => other.id !== milestone.id)); addRef.current?.focus(); }}>{t('execution.milestoneRemove')}</button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className={`exec-milestones-sum${left < 0 && !isWhole ? ' exec-over' : ''}`} role="status">
              <span>{isWhole ? tr('columns.total') : t(left < 0 ? 'execution.dividedOver' : 'execution.dividedLeft')}</span>
              <span>{percentText(isWhole ? 100 : Math.abs(left))}</span>
              <span>{money(isWhole ? contractSum : Math.abs(leftAmount))}</span>
            </p>
            {!frozen && <button ref={addRef} type="button" className="oa-button oa-button--quiet oa-button--compact exec-add" onClick={add}>{t('execution.milestoneAdd')}</button>}
            {noneReached && <p className="exec-panel-note">{t('execution.milestoneTick')}</p>}
          </div>
        )}

        <dl className="exec-panel-lines">
          {lines.slice(0, -1).map(line => (
            <div key={line.label} className={line.strong ? 'exec-panel-strong' : undefined}><dt>{line.label}</dt><dd>{money(line.amount)}</dd></div>
          ))}
        </dl>
        <div className="exec-panel-foot">
          <p className="exec-panel-pay"><span>{payable.label}</span><strong>{money(payable.amount)}</strong></p>
          <div className="exec-panel-actions">
            <button type="button" className="oa-button oa-button--compact" onClick={onOpenCertificate}>{t('execution.openCertificate')}</button>
            <button type="button" className="oa-button oa-button--compact" disabled={!!blocked} title={blocked || (term.locked ? undefined : t('execution.lockHelp'))} onClick={term.locked ? onUnlock : onLock}>
              {t(term.locked ? 'execution.unlock' : 'execution.lock')}
            </button>
          </div>
        </div>
        {(estimated || byMilestones || pending.names || later.names) && (
          <div className="exec-panel-notes">
            {estimated && !term.locked && <p className="exec-panel-note">{t('execution.noAgreedSum')}</p>}
            {(pending.names || later.names) && (
              <dl className="exec-panel-lines exec-panel-waiting">
                {waiting(t('execution.ordersNotAgreed'), pending)}
                {waiting(t('execution.ordersLater'), later)}
              </dl>
            )}
            {byMilestones && <p className="exec-panel-note">{paidByTable ? t('execution.tableShowsWorkExtra', { names: paidByTable }) : t('execution.tableShowsWork')}</p>}
          </div>
        )}
      </div>
    </aside>,
  );
};
