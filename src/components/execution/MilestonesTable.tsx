import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDecimals, formatNumberForEdit, parseLocaleNumber } from '@/utils/formatting';
import { isFrozen, milestoneShare, milestoneTerm, milestonesTotal, parsePercent, type ChapterProgress } from '@/services/execution/executionStatement';
import type { ExecutionData, ExecutionTerm, PaymentMilestone } from '@/types/costModel';
import { Field } from './Field';

/**
 * Milestone payment schedule (issue #142): the steps the contract sum falls
 * due in, and the term each one was reached in. With a schedule the payment
 * certificate of a term counts with its milestones instead of the measured work.
 *
 * A milestone may belong to a chapter of the estimate. The table then shows
 * how far that chapter is, and once all of it is done it offers the term to
 * settle the milestone in; the choice stays with the user.
 */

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

  // Milestones can be chosen once they cover the whole sum; a choice made stays until changed.
  const settleBy = execution.settleBy ?? 'work';
  const canChoose = settleBy === 'milestones' || total === 100;
  return (
    <div className="exec-table-wrap">
      {/* The choice comes first: without it the schedule changes nothing. */}
      <div className="exec-settle-by" role="radiogroup" aria-label={t('execution.settleBy')}>
        <span>{t('execution.settleBy')}</span>
        <label>
          <input type="radio" name="exec-settle-by" value="work" checked={settleBy === 'work'} onChange={() => onSettleBy('work')} />
          {t('execution.settleByWork')}
        </label>
        <label title={canChoose ? undefined : t('execution.milestonesNotWhole', { percent: percentText(total) })}>
          <input type="radio" name="exec-settle-by" value="milestones" checked={settleBy === 'milestones'} disabled={!canChoose} onChange={() => onSettleBy('milestones')} />
          {t('execution.settleByMilestones')}
        </label>
      </div>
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
                  <Field value={formatNumberForEdit(milestone.percent)} label={`%: ${name}`} placeholder="%" disabled={settled}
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
        {milestones.length === 0
          ? <p role="status">{t('execution.milestonesIntro')}</p>
          : total !== 100 && <p role="status">{t('execution.milestonesNotWhole', { percent: percentText(total) })}</p>}
      </div>
    </div>
  );
};
