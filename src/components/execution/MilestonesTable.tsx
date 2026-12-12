import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDecimals, formatNumberForEdit, parseLocaleNumber } from '@/utils/formatting';
import { isFrozen, milestoneShare, milestoneTerm, milestonesTotal, parsePercent } from '@/services/execution/executionStatement';
import type { ExecutionData, ExecutionTerm, PaymentMilestone } from '@/types/costModel';
import { historyKey, isSaveKey, stepHistory } from './entryKeys';

/**
 * Milestone payment schedule (issue #142): the steps the contract sum falls
 * due in, and the term each one was reached in. With a schedule the payment
 * certificate of a term counts with its milestones instead of the measured work.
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

export const MilestonesTable: React.FC<{
  execution: ExecutionData;
  numbers: readonly number[];
  /** The contract sum of today, which the amounts are taken of. */
  contractSum: number;
  money: (value: number) => string;
  termTitle: (term: ExecutionTerm, number: number) => string;
  onMilestones: (milestones: PaymentMilestone[]) => void;
  onReach: (milestoneId: string, termId: string | null) => void;
}> = ({ execution, numbers, contractSum, money, termTitle, onMilestones, onReach }) => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const milestones = execution.milestones ?? [];
  const total = milestonesTotal(milestones);
  const latest = execution.terms[execution.terms.length - 1];
  const reached = latest ? milestoneShare(milestones, execution, latest.id) * 100 : 0;
  const change = (id: string, patch: Partial<PaymentMilestone>) => onMilestones(milestones.map(milestone => (milestone.id === id ? { ...milestone, ...patch } : milestone)));
  const add = () => onMilestones([...milestones, { id: crypto.randomUUID(), description: '', percent: Math.max(0, Math.round((100 - total) * 100) / 100) }]);

  return (
    <div className="exec-table-wrap">
      {milestones.length === 0 ? (
        <div className="oa-empty exec-empty">
          <p>{t('execution.milestonesIntro')}</p>
          <button type="button" className="oa-button oa-button--primary" onClick={add}>{t('execution.milestoneAdd')}</button>
        </div>
      ) : (
        <>
          <table className="oa-table exec-table exec-milestones">
            <thead>
              <tr>
                <th scope="col">{t('execution.milestone')}</th>
                <th scope="col" className="oa-number">%</th>
                <th scope="col" className="oa-number">{tr('columns.amount')}</th>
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
                    <td className="exec-milestone-term">
                      <select className="oa-field oa-field--compact exec-filter" aria-label={`${t('execution.milestoneReachedIn')}: ${name}`} value={at ?? ''} disabled={settled}
                        onChange={(e) => onReach(milestone.id, e.target.value || null)}>
                        <option value="">{t('execution.milestoneNotYet')}</option>
                        {execution.terms.map((term, termIndex) => (
                          <option key={term.id} value={term.id} disabled={term.id !== at && isFrozen(execution, term.id)} title={termTitle(term, numbers[termIndex])}>
                            {[t('execution.term', { number: numbers[termIndex] }), term.locked && t('execution.lockedTab')].filter(Boolean).join(' · ')}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="exec-milestone-remove">
                      <button type="button" className="oa-button oa-button--quiet oa-button--compact" disabled={settled} aria-label={`${t('execution.milestoneRemove')}: ${name}`}
                        title={t('execution.milestoneRemove')} onClick={() => onMilestones(milestones.filter(other => other.id !== milestone.id))}>×</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="exec-total">
                <td>{`${tr('columns.total')} · ${t('contractSumExclVat')}`}</td>
                <td className={`oa-number${total === 100 ? '' : ' exec-over'}`}>{percentText(total)}</td>
                <td className="oa-number">{money(contractSum * total / 100)}</td>
                <td>{t('execution.milestonesReached', { percent: percentText(reached) })}</td>
                <td />
              </tr>
            </tfoot>
          </table>
          <div className="exec-milestones-foot">
            <button type="button" className="oa-button oa-button--quiet oa-button--compact" onClick={add}>{t('execution.milestoneAdd')}</button>
            <p role="status">{total === 100 ? t('execution.milestonesBasis') : t('execution.milestonesNotWhole', { percent: percentText(total) })}</p>
          </div>
        </>
      )}
    </div>
  );
};
