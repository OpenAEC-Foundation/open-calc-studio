import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDecimals, formatNumberForEdit, parseLocaleNumber } from '@/utils/formatting';
import { isFrozen, milestoneShare, milestoneTerm, milestonesTotal, parsePercent, type ChapterProgress } from '@/services/execution/executionStatement';
import type { ExecutionData, ExecutionTerm, PaymentMilestone } from '@/types/costModel';
import { historyKey, isSaveKey, stepHistory } from './entryKeys';

/**
 * Milestone payment schedule (issue #142): the steps the contract sum falls
 * due in, and the term each one was reached in. With a schedule the payment
 * certificate of a term counts with its milestones instead of the measured work.
 *
 * A milestone may belong to a chapter of the estimate. The table then shows
 * how far that chapter is, and once all of it is done it offers the term to
 * settle the milestone in; the choice stays with the user.
 */

/** A field that stores its text when you leave it or press Enter; Escape puts back what was there. */
const Field: React.FC<{
  value: string;
  label: string;
  placeholder?: string;
  /** False when the text cannot be read: the field then keeps it and shows it as wrong. */
  onCommit: (text: string) => boolean;
  className?: string;
}> = ({ value, label, placeholder, onCommit, className }) => {
  const [text, setText] = useState(value);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setText(value); setInvalid(false); }, [value]);
  const commit = () => { if (text !== value) setInvalid(!onCommit(text)); };
  return (
    <input
      className={className ?? 'exec-quantity'}
      aria-label={label}
      aria-invalid={invalid || undefined}
      placeholder={placeholder}
      value={text}
      onChange={(e) => { setText(e.target.value); setInvalid(false); }}
      onBlur={commit}
      onKeyDown={(e) => {
        const history = historyKey(e);
        if (e.key === 'Enter' || isSaveKey(e)) commit();
        else if (e.key === 'Escape') { setText(value); setInvalid(false); }
        else if (history && text === value) { e.preventDefault(); stepHistory(history); }
      }}
    />
  );
};

const percentText = (percent: number) => formatDecimals(percent, 0, 2) || '0';
const shareText = (share: number | null) => `${formatDecimals((share ?? 0) * 100, 0, 1) || '0'}%`;

export const MilestonesTable: React.FC<{
  execution: ExecutionData;
  numbers: readonly number[];
  /** The chapters a milestone can belong to, with how far each one is. */
  chapters: readonly ChapterProgress[];
  /** The contract sum of today, which the amounts are taken of. */
  contractSum: number;
  money: (value: number) => string;
  termTitle: (term: ExecutionTerm, number: number) => string;
  onMilestones: (milestones: PaymentMilestone[]) => void;
  onReach: (milestoneId: string, termId: string | null) => void;
  /** The certificate of the open terms counts the measured work or these milestones. */
  onSettleBy: (by: 'work' | 'milestones') => void;
}> = ({ execution, numbers, chapters, contractSum, money, termTitle, onMilestones, onReach, onSettleBy }) => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const milestones = execution.milestones ?? [];
  const total = milestonesTotal(milestones);
  const latest = execution.terms[execution.terms.length - 1];
  const reached = latest ? milestoneShare(milestones, execution, latest.id) * 100 : 0;
  const termName = (term: ExecutionTerm) => t('execution.term', { number: numbers[execution.terms.indexOf(term)] });

  const tableRef = useRef<HTMLTableElement>(null);
  /** Set by the button that adds a milestone: its name gets the focus. */
  const focusNew = useRef(false);
  useEffect(() => {
    if (!focusNew.current) return;
    focusNew.current = false;
    const names = tableRef.current?.querySelectorAll<HTMLInputElement>('.exec-milestone-name');
    names?.[names.length - 1]?.focus();
  }, [milestones.length]);

  const change = (id: string, patch: Partial<PaymentMilestone>) => onMilestones(milestones.map(milestone => (milestone.id === id ? { ...milestone, ...patch } : milestone)));
  /** The chapter a milestone belongs to; none takes the link away. */
  const link = (id: string, chapterId: string) => onMilestones(milestones.map(milestone => {
    if (milestone.id !== id) return milestone;
    const { chapterId: _before, ...rest } = milestone;
    return chapterId ? { ...rest, chapterId } : rest;
  }));
  const add = () => {
    focusNew.current = true;
    onMilestones([...milestones, { id: crypto.randomUUID(), description: '', percent: Math.max(0, Math.round((100 - total) * 100) / 100) }]);
  };

  return (
    <div className="exec-table-wrap">
      <table ref={tableRef} className="oa-table exec-table exec-milestones">
        <thead>
          <tr>
            <th scope="col">{t('execution.milestone')}</th>
            <th scope="col" className="oa-number">%</th>
            <th scope="col" className="oa-number">{tr('columns.amount')}</th>
            <th scope="col">{t('execution.milestoneChapter')}</th>
            <th scope="col" className="oa-number">{t('execution.filterDone')}</th>
            <th scope="col">{t('execution.milestoneReachedIn')}</th>
            <td />
          </tr>
        </thead>
        <tbody>
          {milestones.map((milestone, index) => {
            const at = milestoneTerm(execution, milestone.id);
            // Settled on a term that can no longer change: it stays there, and in the schedule.
            const settled = !!at && isFrozen(execution, at);
            const name = milestone.description.trim() || `${t('execution.milestone')} ${index + 1}`;
            const chapter = chapters.find(candidate => candidate.id === milestone.chapterId);
            // Its chapter is done and the milestone is still to come: the term the chapter was finished in, or the first one after it that can still change.
            const doneIn = !at && chapter?.completeIn ? execution.terms.findIndex(term => term.id === chapter.completeIn) : -1;
            const proposed = doneIn >= 0 ? execution.terms.slice(doneIn).find(term => !isFrozen(execution, term.id)) : undefined;
            return (
              <tr key={milestone.id}>
                <td className="exec-input exec-input--text">
                  <Field className="exec-quantity exec-milestone-name" value={milestone.description} label={`${t('execution.milestone')} ${index + 1}`} placeholder={t('execution.milestone')}
                    onCommit={(text) => { change(milestone.id, { description: text.trim() }); return true; }} />
                </td>
                <td className="exec-input exec-input--share">
                  <Field value={formatNumberForEdit(milestone.percent)} label={`%: ${name}`} placeholder="%"
                    onCommit={(text) => {
                      const percent = text.trim() ? parsePercent(text, parseLocaleNumber) : 0;
                      if (percent === null || percent < 0 || percent > 100) return false;
                      change(milestone.id, { percent });
                      return true;
                    }} />
                </td>
                <td className="oa-number">{money(contractSum * milestone.percent / 100)}</td>
                <td className="exec-milestone-chapter">
                  <select className="oa-field oa-field--compact exec-filter" aria-label={`${t('execution.milestoneChapter')}: ${name}`} value={chapter?.id ?? ''}
                    onChange={(e) => link(milestone.id, e.target.value)}>
                    <option value="">{t('execution.milestoneNoChapter')}</option>
                    {chapters.map(candidate => <option key={candidate.id} value={candidate.id}>{[candidate.code, candidate.description].filter(Boolean).join(' ')}</option>)}
                  </select>
                </td>
                <td className="oa-number">{chapter && shareText(chapter.share)}</td>
                <td className="exec-milestone-term">
                  <select className="oa-field oa-field--compact exec-filter" aria-label={`${t('execution.milestoneReachedIn')}: ${name}`} value={at ?? ''} disabled={settled}
                    onChange={(e) => onReach(milestone.id, e.target.value || null)}>
                    <option value="">{t('execution.milestoneNotYet')}</option>
                    {execution.terms.map((term, termIndex) => (
                      <option key={term.id} value={term.id} disabled={term.id !== at && isFrozen(execution, term.id)} title={termTitle(term, numbers[termIndex])}>
                        {[termName(term), term.locked && t('execution.lockedTab')].filter(Boolean).join(' · ')}
                      </option>
                    ))}
                  </select>
                  {proposed && (
                    <button type="button" className="oa-button oa-button--quiet oa-button--compact exec-milestone-pick" onClick={() => onReach(milestone.id, proposed.id)}>
                      {t('execution.milestonePick', { term: termName(proposed) })}
                    </button>
                  )}
                </td>
                <td className="exec-milestone-remove">
                  <button type="button" className="oa-button oa-button--quiet oa-button--compact" disabled={settled} aria-label={`${t('execution.milestoneRemove')}: ${name}`}
                    title={t('execution.milestoneRemove')} onClick={() => onMilestones(milestones.filter(other => other.id !== milestone.id))}>×</button>
                </td>
              </tr>
            );
          })}
          {/* The schedule grows where its rows are; an empty schedule is this row alone. */}
          <tr className="exec-milestone-add">
            <td colSpan={7}>
              <button type="button" className="oa-button oa-button--quiet oa-button--compact" onClick={add}>{t('execution.milestoneAdd')}</button>
            </td>
          </tr>
        </tbody>
        {milestones.length > 0 && (
          <tfoot>
            <tr className="exec-total">
              <td>{`${tr('columns.total')} · ${t('contractSumExclVat')}`}</td>
              <td className={`oa-number${total === 100 ? '' : ' exec-over'}`}>{percentText(total)}</td>
              <td className="oa-number">{money(contractSum * total / 100)}</td>
              <td />
              <td />
              <td>{t('execution.milestonesReached', { percent: percentText(reached) })}</td>
              <td />
            </tr>
          </tfoot>
        )}
      </table>
      <div className="exec-milestones-foot">
        {milestones.length === 0 ? <p role="status">{t('execution.milestonesIntro')}</p> : (
          <>
            {/* A schedule alone changes nothing: the certificate counts milestones only when chosen here. */}
            <label className="exec-settle-by">
              {t('execution.settleBy')}
              <select className="oa-field oa-field--compact" value={execution.settleBy ?? 'work'} onChange={(e) => onSettleBy(e.target.value === 'milestones' ? 'milestones' : 'work')}>
                <option value="work">{t('execution.settleByWork')}</option>
                <option value="milestones">{t('execution.settleByMilestones')}</option>
              </select>
            </label>
            {total !== 100 && <p role="status">{t('execution.milestonesNotWhole', { percent: percentText(total) })}</p>}
          </>
        )}
      </div>
    </div>
  );
};
