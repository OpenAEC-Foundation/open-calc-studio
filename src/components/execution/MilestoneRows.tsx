import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { localStore } from '@/utils/browserStorage';
import { formatDecimals, formatNumberForEdit, parseLocaleNumber } from '@/utils/formatting';
import { isFrozen, milestonesTotal, milestoneTerm, parsePercent, termMilestones } from '@/services/execution/executionStatement';
import type { ExecutionData, ExecutionTerm, PaymentMilestone } from '@/types/costModel';
import { Field } from './Field';
import { parseAmount } from './parseAmount';

/**
 * Milestones (issue #142): the fixed parts of the contract sum the client pays
 * in, as rows of the table of the term, above its posts. One row each: the
 * share or the amount in the columns of the estimate, a tick in the columns of
 * this term for the term it was reached in, and what is reached and what is
 * left in the columns after it.
 *
 * There is no choice to make for it: the heading is always there, and a first
 * milestone is what starts paying in parts; the line under the rows goes back.
 * Ticking stays with the user, whatever the posts say: a milestone is reached
 * when the client accepts that it is.
 */

const OPEN_KEY = 'ocs-exec-milestones-open';

const Chevron: React.FC = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="2,3 5,7 8,3" /></svg>
);

/** Two decimals at most: a share that comes from an amount is stored in full. */
const percentField = (percent: number) => (percent === 0 ? '' : formatNumberForEdit(Math.round(percent * 100) / 100));

export const MilestoneRows: React.FC<{
  execution: ExecutionData;
  /** The term on screen. */
  term: ExecutionTerm;
  numbers: readonly number[];
  /** The contract sum of this term, which the milestones are parts of. */
  contractSum: number;
  /** The table has a column for the terms before this one. */
  showPrevious: boolean;
  /** The extra work that is paid by what the table says, by name; empty without any. */
  paidByTable: string;
  /** A term is locked: the client goes on paying the way they did, so the milestones cannot be stopped. */
  payByFixed: boolean;
  money: (value: number) => string;
  onMilestones: (milestones: PaymentMilestone[]) => void;
  onReach: (milestoneId: string, reached: boolean) => void;
  onPayBy: (by: 'work' | 'milestones') => void;
}> = ({ execution, term, numbers, contractSum, showPrevious, paidByTable, payByFixed, money, onMilestones, onReach, onPayBy }) => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const frozen = isFrozen(execution, term.id);
  const byMilestones = !!termMilestones(execution, term.id);
  // A locked term shows the schedule it kept.
  const milestones = (term.locked ? term.locked.milestones : execution.milestones) ?? [];
  const at = execution.terms.indexOf(term);

  const headRef = useRef<HTMLTableSectionElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  /** The rows fold under their heading, and stay the way you left them. */
  const [open, setOpen] = useState(() => localStore.getItem(OPEN_KEY) !== '0');
  const fold = (next: boolean) => { localStore.setItem(OPEN_KEY, next ? '1' : '0'); setOpen(next); };
  /** Set by what adds a milestone: its name gets the focus. */
  const focusNew = useRef(false);
  // Started from the row that adds orders: the rows show, and the first milestone waits for its name.
  const wasUsed = useRef(byMilestones);
  useEffect(() => {
    if (byMilestones && !wasUsed.current) {
      focusNew.current = milestones.length === 1 && !milestones[0].description;
      if (!open) fold(true);
    }
    wasUsed.current = byMilestones;
  }, [byMilestones]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!focusNew.current) return;
    const names = headRef.current?.closest('table')?.querySelectorAll<HTMLInputElement>('tbody.exec-milestone .exec-item-name');
    const name = names?.[names.length - 1];
    if (!name) return;
    focusNew.current = false;
    name.focus();
  }, [milestones.length, byMilestones, open]);
  const change = (id: string, patch: Partial<PaymentMilestone>) => onMilestones(milestones.map(milestone => (milestone.id === id ? { ...milestone, ...patch } : milestone)));
  const add = () => {
    focusNew.current = true;
    onMilestones([...milestones, { id: crypto.randomUUID(), description: '', percent: 0 }]);
  };
  const payBy = (by: 'work' | 'milestones') => {
    // Without parts there is nothing to pay in: the first one comes along.
    if (by === 'milestones') { focusNew.current = milestones.length === 0; fold(true); }
    onPayBy(by);
  };

  const wide = showPrevious ? 3 : 2;
  const heading = t('execution.milestones');

  // Not in use: nothing here. The button that starts them stands with the ones that add an order.
  if (!byMilestones) return null;

  /** The place of the term each milestone was reached in; -1 when it is still to come. */
  const reachedAt = (milestone: PaymentMilestone) => execution.terms.findIndex(candidate => candidate.id === milestoneTerm(execution, milestone.id));
  const amountOf = (list: readonly PaymentMilestone[]) => contractSum * milestonesTotal(list) / 100;
  const total = amountOf(milestones);
  const reachedNow = amountOf(milestones.filter(milestone => reachedAt(milestone) === at));
  const toDate = amountOf(milestones.filter(milestone => { const reached = reachedAt(milestone); return reached >= 0 && reached <= at; }));

  const left = 100 - milestonesTotal(milestones);
  const leftAmount = contractSum * left / 100;
  const isWhole = contractSum !== 0 ? Math.abs(leftAmount) < 0.005 : left === 0;
  const over = left < 0 && !isWhole;

  return (
    <>
      <tbody ref={headRef} className="exec-milestones-head" data-section="milestones" data-help-topic="execution-milestones">
        <tr className="exec-chapter exec-orders-band">
          <td className="exec-code" />
          {/* With milestones the table still decides about extra work with a chapter of its own: the heading says which. */}
          <td className="exec-description" style={{ paddingInlineStart: 4 }} title={paidByTable ? t('execution.tableShowsWorkExtra', { names: paidByTable }) : undefined}>
            <button type="button" className={`grid-collapse-btn${open ? '' : ' is-collapsed'}`} aria-expanded={open} aria-label={heading} onClick={() => fold(!open)}><Chevron /></button>
            {heading}
            {/* Back to paying by the work: with the heading, where the button to start stood. */}
            {!frozen && !payByFixed && (
              <button type="button" className="exec-milestones-stop" aria-label={t('execution.milestonesStop')} title={`${t('execution.milestonesStop')}. ${t('execution.howPaid')} ${t('execution.payByWork')}`} onClick={() => payBy('work')}>
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" /></svg>
              </button>
            )}
          </td>
          {/* Once for the whole block: the figures below are parts of the contract sum, not how far the work is. */}
          <td className="exec-milestones-share" colSpan={3}>{open ? t('execution.milestoneShare') : ''}</td>
          <td className="oa-number">{money(total)}</td>
          {showPrevious && <td />}
          <td />
          <td className="oa-number">{money(reachedNow)}</td>
          <td />
          <td />
          <td className="oa-number">{money(toDate)}</td>
          <td className="oa-number">{money(total - toDate)}</td>
        </tr>
      </tbody>
      {open && milestones.map((milestone, index) => {
        const reached = reachedAt(milestone);
        // Settled on a term that can no longer change: it stays there, and so does its share.
        const settled = frozen || (reached >= 0 && isFrozen(execution, execution.terms[reached].id));
        const elsewhere = reached >= 0 && reached !== at;
        const here = reached === at;
        const done = reached >= 0 && reached <= at;
        const name = milestone.description.trim() || `${t('execution.milestone')} ${index + 1}`;
        const reachedTerm = reached >= 0 ? t('execution.term', { number: numbers[reached] }) : '';
        const tickLabel = elsewhere ? `${name}: ${reachedTerm}` : t('execution.milestoneReached', { milestone: name });
        const amount = contractSum * milestone.percent / 100;
        const amountText = milestone.percent === 0 ? '' : money(amount);
        return (
          <tbody key={milestone.id} className="exec-milestone" data-help-topic="execution-milestones">
            <tr>
              <td className="exec-code" />
              <td className="exec-description exec-order-name">
                <div>
                  <span className="exec-order-space" />
                  <Field className="exec-quantity exec-item-name" value={milestone.description} label={`${t('execution.milestone')} ${index + 1}`} placeholder={t('execution.milestone')} disabled={settled}
                    onCommit={(text) => { change(milestone.id, { description: text.trim() }); return true; }} />
                  {/* Away with one click: the cross at the end of the name. */}
                  {!settled && !(payByFixed && milestones.length === 1) && (
                    <button type="button" className="exec-row-remove exec-item-remove" aria-label={`${t('execution.milestoneRemove')}: ${name}`} title={t('execution.milestoneRemove')} onClick={() => { onMilestones(milestones.filter(other => other.id !== milestone.id)); addRef.current?.focus(); }}>
                      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" /></svg>
                    </button>
                  )}
                </div>
              </td>
              <td className="exec-input exec-input--share">
                <Field value={percentField(milestone.percent)} label={`%: ${name}`} disabled={settled}
                  onCommit={(text) => {
                    const percent = text.trim() ? parsePercent(text, parseLocaleNumber) : 0;
                    if (percent === null || percent < 0 || percent > 100) return false;
                    change(milestone.id, { percent });
                    return true;
                  }} />
              </td>
              <td className="exec-unit">%</td>
              <td />
              <td className="exec-input">
                <Field value={milestone.percent === 0 ? '' : formatDecimals(amount, 2, 2)} display={milestone.percent === 0 ? undefined : money(amount)} label={`${tr('columns.amount')}: ${name}`}
                  disabled={settled || contractSum <= 0}
                  onCommit={(text) => {
                    const typed = text.trim() ? parseAmount(text) : 0;
                    if (typed === null || typed < 0 || typed > contractSum) return false;
                    change(milestone.id, { percent: typed / contractSum * 100 });
                    return true;
                  }} />
              </td>
              {showPrevious && <td className="oa-number">{reached >= 0 && reached < at ? '100%' : ''}</td>}
              {/* The tick with its word, in the columns of this term; reached in another term, that term stands here. */}
              <td className="exec-milestone-reached" colSpan={2}>
                <div>
                  {elsewhere ? <span className="exec-item-term" title={tickLabel}>{reachedTerm}</span> : (
                    <label title={tickLabel}>
                      <input type="checkbox" aria-label={tickLabel} checked={here} disabled={settled} onChange={(e) => onReach(milestone.id, e.target.checked)} />
                      <span>{t('execution.reachedIn')}</span>
                    </label>
                  )}
                  {here && <span className="oa-number">{amountText}</span>}
                </div>
              </td>
              <td className="oa-number">{done ? '100%' : ''}</td>
              <td />
              <td className="oa-number">{done ? amountText : ''}</td>
              <td className="oa-number">{done ? '' : amountText}</td>
            </tr>
          </tbody>
        );
      })}
      {open && (
        <tbody className="exec-milestones-foot" data-help-topic="execution-milestones">
          {/* One row: adding a milestone, and what is still to divide over them, or their total once it is the whole sum. */}
          <tr className={`exec-item-sum exec-milestones-sum${over ? ' exec-over' : isWhole ? '' : ' exec-item-sum--waiting'}`}>
            <td />
            <td className="exec-description">
              <div className="exec-foot-line">
                {!frozen && <button ref={addRef} type="button" className="oa-button oa-button--quiet oa-button--compact exec-add" onClick={add}>{t('execution.milestoneAdd')}</button>}
                <span role="status">{isWhole ? tr('columns.total') : t(left < 0 ? 'execution.dividedOver' : 'execution.dividedLeft')}</span>
              </div>
            </td>
            <td className="oa-number">{formatDecimals(isWhole ? 100 : Math.abs(left), 0, 2) || '0'}</td>
            <td className="exec-unit">%</td>
            <td />
            <td className="oa-number">{money(isWhole ? contractSum : Math.abs(leftAmount))}</td>
            <td colSpan={wide + 4} />
          </tr>
        </tbody>
      )}
    </>
  );
};
