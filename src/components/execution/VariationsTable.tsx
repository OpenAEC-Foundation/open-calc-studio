import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumberForEdit, getNumberLocale, parseLocaleNumber } from '@/utils/formatting';
import { parseLocalIsoDate } from '@/utils/localDate';
import type { ExecutionRow, ExecutionStatement } from '@/services/execution/executionStatement';
import { agreeOrder, chaptersInside, contractDeviations, nextVariationNumber, orderAmount, type ContractLevel } from '@/services/execution/variations';
import type { ContractBaseline, ExecutionData, VariationOrder } from '@/types/costModel';
import { isSaveKey } from './entryKeys';
import { Field } from './Field';

/**
 * Meer- en minderwerk (issue #46): the variation orders on top of the
 * contract. An order holds a chapter of the estimate, whose work is booked
 * there, or a bare amount. Only an order with the day the client agreed
 * counts: it adds to the sum after changes, and until then the work of its
 * chapter stays out of the value of the work. That day the amount of an order
 * with a chapter is fixed, proposed from the chapter; it can be changed to the
 * price agreed.
 *
 * Below the table: whether the contract estimate is kept yet (that happens
 * with the first lock), and the posts that differ from it without an order.
 */

/** The chapters with contract work in them: a post below them was in the contract estimate. */
function contractChapters(rows: readonly ExecutionRow[], baseline: ContractBaseline | undefined): Set<string> {
  const found = new Set<string>();
  if (!baseline) return found;
  const above: ExecutionRow[] = [];
  for (const row of rows) {
    while (above.length > 0 && above[above.length - 1].depth >= row.depth) above.pop();
    if (row.kind === 'chapter') above.push(row);
    else if (baseline.posts[row.id]) for (const chapter of above) found.add(chapter.id);
  }
  return found;
}

/** A date in a cell: stored when you leave it or press Enter. */
const DateCell: React.FC<{ value: string | undefined; label: string; onCommit: (value: string) => void }> = ({ value, label, onCommit }) => {
  const [text, setText] = useState(value ?? '');
  useEffect(() => { setText(value ?? ''); }, [value]);
  const commit = () => { if (text !== (value ?? '')) onCommit(text); };
  return (
    <input className="oa-field oa-field--compact exec-variation-date" type="date" aria-label={label} value={text} max="9999-12-31"
      onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter' || isSaveKey(e)) commit(); }} />
  );
};

/** Shown in a list of deviations, so a long list stays short. */
const DEVIATIONS_SHOWN = 12;

export const VariationsTable: React.FC<{
  execution: ExecutionData;
  /** The statement of the estimate of today: the chapters and their amounts as they stand now. */
  statement: ExecutionStatement;
  /** The same at contract level, every agreed order counted. */
  level: ContractLevel;
  /** The level with another list of orders (see `contractLevel`). */
  levelFor: (orders: VariationOrder[]) => ContractLevel;
  money: (value: number) => string;
  onVariations: (orders: VariationOrder[]) => void;
}> = ({ execution, statement, level, levelFor, money, onVariations }) => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const orders = execution.variations ?? [];
  const baseline = execution.baseline;
  const deviations = contractDeviations(execution, statement);
  const chapters = useMemo(() => statement.rows.filter(row => row.kind === 'chapter'), [statement.rows]);

  const tableRef = useRef<HTMLTableElement>(null);
  /** Set by the button that adds an order: its description gets the focus. */
  const focusNew = useRef(false);
  useEffect(() => {
    if (!focusNew.current) return;
    focusNew.current = false;
    const fields = tableRef.current?.querySelectorAll<HTMLInputElement>('.exec-variation-description');
    fields?.[fields.length - 1]?.focus();
  }, [orders.length]);

  const change = (id: string, patch: Partial<VariationOrder>) => onVariations(orders.map(order => (order.id === id ? { ...order, ...patch } : order)));
  /** A chapter, or none: then the order is a bare amount. */
  const inContract = useMemo(() => contractChapters(statement.rows, baseline), [statement.rows, baseline]);
  const link = (id: string, chapterId: string) => {
    // A chapter of the contract as an order comes on top of the contract sum: ask first.
    const chapter = chapters.find(candidate => candidate.id === chapterId);
    if (chapter && inContract.has(chapterId)
      && !window.confirm(t('execution.variationContractConfirm', { chapter: [chapter.code, chapter.description].filter(Boolean).join(' ') }))) return;
    linkTo(id, chapterId);
  };
  const linkTo = (id: string, chapterId: string) => {
    const next = orders.map((order): VariationOrder => {
      if (order.id !== id) return order;
      const { chapterId: _chapter, amount: _amount, ...rest } = order;
      return chapterId ? { ...rest, chapterId } : rest;
    });
    // An agreed order gets the amount of its new chapter, at the factor once that chapter is no contract work.
    const factor = levelFor(next).factor;
    onVariations(next.map(order => (order.id === id && order.chapterId && order.approvedOn ? agreeOrder(order, order.approvedOn, statement.rows, factor, next) : order)));
  };
  const agree = (id: string, date: string) => onVariations(orders.map(order => (order.id === id ? agreeOrder(order, date, statement.rows, level.factor, orders) : order)));
  /** An agreed order goes only when you say so. */
  const remove = (order: VariationOrder, name: string) => {
    if (order.approvedOn && !window.confirm(t('execution.variationRemoveConfirm', { name }))) return;
    onVariations(orders.filter(other => other.id !== order.id));
  };
  const add = () => {
    focusNew.current = true;
    onVariations([...orders, { id: crypto.randomUUID(), number: nextVariationNumber(orders, t('execution.variationPrefix')), description: '' }]);
  };

  const dateFormat = new Intl.DateTimeFormat(getNumberLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  const baselineDay = parseLocalIsoDate(baseline?.date);
  // The chapters of an order, with those above and below them: work belongs to one order.
  const taken = useMemo(() => {
    const inside = new Map(chapters.map(chapter => [chapter.id, chaptersInside(statement.rows, chapter.id)]));
    return new Map(orders.filter(order => order.chapterId).map(order => [order.id, new Set(chapters.map(chapter => chapter.id)
      .filter(id => id === order.chapterId || inside.get(id)!.has(order.chapterId!) || inside.get(order.chapterId!)?.has(id)))]));
  }, [orders, chapters, statement.rows]);
  const option = (candidate: ExecutionRow, order: VariationOrder) => (
    <option key={candidate.id} value={candidate.id} disabled={candidate.id !== order.chapterId && orders.some(other => other.id !== order.id && taken.get(other.id)?.has(candidate.id))}>
      {[candidate.code, candidate.description].filter(Boolean).join(' ')}
    </option>
  );
  // Once the contract estimate is kept, the chapters that came after it come first: that is where extra work is.
  const fresh = chapters.filter(candidate => !inContract.has(candidate.id));
  const contract = chapters.filter(candidate => inContract.has(candidate.id));

  return (
    <div className="exec-table-wrap">
      <table ref={tableRef} className="oa-table exec-table exec-milestones exec-variations">
        <thead>
          <tr>
            <th scope="col">{t('execution.variationNumber')}</th>
            <th scope="col">{tr('columns.description')}</th>
            <th scope="col">{t('execution.variationChapter')}</th>
            <th scope="col" className="oa-number">{tr('columns.amount')}</th>
            <th scope="col">{t('execution.variationApprovedOn')}</th>
            <td />
          </tr>
        </thead>
        <tbody>
          {orders.map((order, index) => {
            const name = [order.number, order.description.trim()].filter(Boolean).join(' ') || `${t('execution.variations')} ${index + 1}`;
            const chapter = chapters.find(candidate => candidate.id === order.chapterId);
            return (
              <tr key={order.id} className={order.approvedOn ? undefined : 'exec-variation-open'}>
                <td className="exec-input exec-input--text exec-variation-number">
                  <Field className="exec-quantity exec-milestone-name" value={order.number} label={`${t('execution.variationNumber')}: ${name}`}
                    onCommit={(text) => { change(order.id, { number: text.trim() }); return true; }} />
                </td>
                <td className="exec-input exec-input--text">
                  <Field className="exec-quantity exec-milestone-name exec-variation-description" value={order.description} label={`${tr('columns.description')}: ${name}`}
                    placeholder={tr('columns.description')} onCommit={(text) => { change(order.id, { description: text.trim() }); return true; }} />
                </td>
                <td className="exec-milestone-chapter">
                  <select className="oa-field oa-field--compact exec-filter" aria-label={`${t('execution.variationChapter')}: ${name}`} value={chapter?.id ?? ''}
                    onChange={(e) => link(order.id, e.target.value)}>
                    <option value="">{t('execution.variationNoChapter')}</option>
                    {contract.length > 0 && fresh.length > 0 ? (
                      <>
                        <optgroup label={t('execution.variationNewChapters')}>{fresh.map(candidate => option(candidate, order))}</optgroup>
                        <optgroup label={t('execution.variationContractChapters')}>{contract.map(candidate => option(candidate, order))}</optgroup>
                      </>
                    ) : chapters.map(candidate => option(candidate, order))}
                  </select>
                </td>
                {order.chapterId && !order.approvedOn ? <td className="oa-number">{money(orderAmount(order, statement.rows, level.factor, orders))}</td> : (
                  <td className="exec-input">
                    <Field value={order.amount === undefined ? '' : formatNumberForEdit(order.amount)} label={`${tr('columns.amount')}: ${name}`} placeholder="0"
                      onCommit={(text) => {
                        // Emptied: a bare amount is gone, the amount of a chapter is proposed from it again.
                        if (!text.trim()) {
                          change(order.id, { amount: order.chapterId ? agreeOrder({ ...order, amount: undefined }, order.approvedOn!, statement.rows, level.factor, orders).amount : undefined });
                          return true;
                        }
                        const amount = parseLocaleNumber(text);
                        if (amount === null) return false;
                        change(order.id, { amount });
                        return true;
                      }} />
                  </td>
                )}
                <td className="exec-milestone-term">
                  <DateCell value={order.approvedOn} label={`${t('execution.variationApprovedOn')}: ${name}`} onCommit={(date) => agree(order.id, date)} />
                </td>
                <td className="exec-milestone-remove">
                  <button type="button" className="oa-button oa-button--quiet oa-button--compact" aria-label={`${t('execution.variationRemove')}: ${name}`}
                    title={t('execution.variationRemove')} onClick={() => remove(order, name)}>×</button>
                </td>
              </tr>
            );
          })}
          <tr className="exec-milestone-add">
            <td colSpan={6}>
              <button type="button" className="oa-button oa-button--quiet oa-button--compact" onClick={add}>{t('execution.variationAdd')}</button>
            </td>
          </tr>
        </tbody>
        {orders.length > 0 && (
          <tfoot>
            <tr className="exec-total">
              <td colSpan={3}>{t('execution.variationsTotal')}</td>
              <td className="oa-number">{money(level.variations)}</td>
              <td colSpan={2} />
            </tr>
            <tr className="exec-total exec-total--contract">
              <td colSpan={3}>{t('execution.contractSumAfter')}</td>
              <td className="oa-number">{money(level.sumAfter)}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        )}
      </table>
      <div className="exec-milestones-foot exec-variations-foot">
        {orders.length === 0 && <p>{t('execution.variationsIntro')}</p>}
        {(orders.length > 0 || baseline) && (
          <p role="status">
            {baseline && baselineDay
              ? t('execution.baselineSet', { date: dateFormat.format(baselineDay), amount: money(baseline.contractSum) })
              : t('execution.baselineNone')}
          </p>
        )}
      </div>
      {deviations.length > 0 && (
        <details className="exec-deviations">
          <summary>{t('execution.deviations', { count: deviations.length })}</summary>
          <ul>
            {deviations.slice(0, DEVIATIONS_SHOWN).map(deviation => (
              <li key={deviation.id}>
                {[deviation.code, deviation.description].filter(Boolean).join(' ')}
                {' · '}
                {deviation.before === null
                  ? t('execution.deviationNew')
                  : [
                    deviation.before !== deviation.after ? `${formatNumberForEdit(deviation.before)} → ${formatNumberForEdit(deviation.after)} ${deviation.unit}`.trim() : '',
                    deviation.priceChanged ? t('execution.deviationPrice') : '',
                  ].filter(Boolean).join(' · ')}
              </li>
            ))}
            {deviations.length > DEVIATIONS_SHOWN && <li>{t('execution.deviationsMore', { count: deviations.length - DEVIATIONS_SHOWN })}</li>}
          </ul>
        </details>
      )}
    </div>
  );
};
