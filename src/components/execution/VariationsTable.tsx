import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDecimals, getNumberLocale } from '@/utils/formatting';
import { parseLocalIsoDate } from '@/utils/localDate';
import { progressOf, type ExecutionRow, type ExecutionStatement } from '@/services/execution/executionStatement';
import { agreeOrder, contractDeviations, countsFrom, isLessWork, nextVariationNumber, orderAmount, type ContractDeviation, type ContractLevel } from '@/services/execution/variations';
import type { ContractBaseline, ExecutionData, VariationOrder } from '@/types/costModel';
import { historyKey, isSaveKey, stepHistory } from './entryKeys';
import { Field } from './Field';
import { parseAmount } from './parseAmount';

/**
 * Meer- en minderwerk (issue #46): the variation orders on top of the
 * contract. Extra work can point at the chapter of the estimate that holds
 * it, less work at the chapter or post that is dropped; both can also be a
 * bare amount. Only an order with the day the client agreed counts, and each
 * row says itself whether it does, and from which term.
 *
 * The amount can be typed at any time. Left empty it follows the work the
 * order points at, until the client agrees: that day it is fixed.
 *
 * Below the table, or below the start when there is no order yet: the posts
 * that differ from the contract without an order.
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

/** A date in a cell: picked in the calendar it is stored at once, typed when you leave it or press Enter. */
const DateCell: React.FC<{ value: string | undefined; label: string; onCommit: (value: string) => void }> = ({ value, label, onCommit }) => {
  const [text, setText] = useState(value ?? '');
  const typing = useRef(false);
  useEffect(() => { setText(value ?? ''); }, [value]);
  const commit = (next = text) => { if (next !== (value ?? '')) onCommit(next); };
  /** A date that is not whole reads as no date: put back what was there, so an agreed order does not come undone by it. */
  const leave = (input: HTMLInputElement) => {
    if (!input.validity.badInput) { commit(); return; }
    input.value = value ?? '';
    setText(value ?? '');
  };
  return (
    <input className="oa-field oa-field--compact exec-variation-date" type="date" aria-label={label} value={text} max="9999-12-31"
      onChange={(e) => { setText(e.target.value); if (!typing.current) commit(e.target.value); }}
      onPointerDown={() => { typing.current = false; }}
      onBlur={(e) => { typing.current = false; leave(e.currentTarget); }}
      onKeyDown={(e) => {
        const step = historyKey(e);
        if (step && text === (value ?? '') && !e.currentTarget.validity.badInput) { e.preventDefault(); stepHistory(step); return; }
        typing.current = true;
        if (e.key === 'Enter' || isSaveKey(e)) leave(e.currentTarget);
      }} />
  );
};

/** Shown in a list of deviations, so a long list stays short. */
const DEVIATIONS_SHOWN = 12;

export const VariationsTable: React.FC<{
  execution: ExecutionData;
  numbers: readonly number[];
  /** The statement of the estimate of today: the chapters and their amounts as they stand now. */
  statement: ExecutionStatement;
  /** The same at contract level, every agreed order counted. */
  level: ContractLevel;
  /** The level with another list of orders (see `contractLevel`). */
  levelFor: (orders: VariationOrder[]) => ContractLevel;
  money: (value: number) => string;
  onVariations: (orders: VariationOrder[]) => void;
}> = ({ execution, numbers, statement, level, levelFor, money, onVariations }) => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const orders = execution.variations ?? [];
  const baseline = execution.baseline;
  const deviations = contractDeviations(execution, statement);
  const chapters = useMemo(() => statement.rows.filter(row => row.kind === 'chapter'), [statement.rows]);

  const rootRef = useRef<HTMLDivElement>(null);
  /** Where the focus goes once the list has changed: the description of a new order, or the place an order was removed from. */
  const focusNext = useRef<'new' | number | null>(null);
  useEffect(() => {
    const next = focusNext.current;
    focusNext.current = null;
    if (next === null || !rootRef.current) return;
    const find = (selector: string) => [...rootRef.current!.querySelectorAll<HTMLElement>(selector)];
    if (next === 'new') { find('.exec-variation-description').pop()?.focus(); return; }
    const buttons = find('.exec-line-remove button');
    (buttons[next] ?? buttons[next - 1] ?? find('.exec-add')[0])?.focus();
  }, [orders.length]);
  // Without orders the deviations are what there is to see; adding one from the list does not fold it.
  const [deviationsOpen, setDeviationsOpen] = useState(orders.length === 0);

  const change = (id: string, patch: Partial<VariationOrder>) => onVariations(orders.map(order => (order.id === id ? { ...order, ...patch } : order)));
  const inContract = useMemo(() => contractChapters(statement.rows, baseline), [statement.rows, baseline]);
  const rowName = (row: ExecutionRow) => [row.code, row.description].filter(Boolean).join(' ');
  /** The work an order points at, or none: then it is a bare amount. A price that was typed stays. */
  const link = (order: VariationOrder, rowId: string) => {
    const less = isLessWork(order);
    const row = statement.rows.find(candidate => candidate.id === rowId);
    const present = statement.rows.some(candidate => candidate.id === (order.chapterId ?? order.droppedId));
    const next = orders.map((candidate): VariationOrder => {
      if (candidate.id !== order.id) return candidate;
      // What the work before was worth goes with it: an agreed order keeps that of the new work.
      const { chapterId: _chapter, droppedId: _dropped, worth: _worth, amount, ...rest } = candidate;
      // The amount that came from the work before goes with it; into a bare amount it stays, so nothing is lost. Work that is gone has no amount to give.
      const own = agreeOrder(candidate, '', statement.rows, level.factor, orders).amount;
      const keep = rowId ? own : amount ?? (present ? Math.round(orderAmount(candidate, statement.rows, level.factor, orders) * 100) / 100 : undefined);
      return { ...rest, ...(less ? { less: true as const } : {}), ...(rowId ? (less ? { droppedId: rowId } : { chapterId: rowId }) : {}), ...(keep !== undefined ? { amount: keep } : {}) };
    });
    // An agreed order gets the amount of its new work, at the factor once that chapter is no contract work.
    const factor = levelFor(next).factor;
    // Contract work that becomes extra work comes on top of the contract sum: ask first, with the amount it gets.
    // Before the first lock nobody knows yet which it is.
    if (row && !less && (!baseline || inContract.has(rowId))) {
      const amount = orderAmount(next.find(candidate => candidate.id === order.id)!, statement.rows, factor, next);
      if (!window.confirm(t('execution.variationMoveConfirm', { chapter: rowName(row), amount: money(amount) }))) return;
    }
    onVariations(next.map(candidate => (candidate.id === order.id && candidate.approvedOn ? agreeOrder(candidate, candidate.approvedOn, statement.rows, factor, next) : candidate)));
  };
  /** Extra work or less: the amount changes sign, and what it pointed at was the other kind of work. */
  const setKind = (order: VariationOrder, less: boolean) => {
    const { chapterId: _chapter, droppedId: _dropped, worth: _worth, less: _less, amount, ...rest } = order;
    onVariations(orders.map(other => (other.id === order.id
      ? { ...rest, ...(less ? { less: true as const } : {}), ...(amount !== undefined ? { amount: less ? -Math.abs(amount) || 0 : Math.abs(amount) } : {}) } : other)));
  };
  const setAmount = (order: VariationOrder, text: string): boolean => {
    if (!text.trim()) {
      // Emptied: a bare amount is gone, the amount of work in the estimate is proposed again.
      const { amount: _amount, ...open } = order;
      onVariations(orders.map(other => (other.id !== order.id ? other : open.approvedOn ? agreeOrder(open, open.approvedOn, statement.rows, level.factor, orders) : open)));
      return true;
    }
    const amount = parseAmount(text);
    if (amount === null) return false;
    // Less work takes off, whether you type the minus or not; a minus on extra work without a chapter makes it less work.
    if (isLessWork(order)) change(order.id, { less: true, amount: -Math.abs(amount) || 0 });
    else change(order.id, { amount, ...(amount < 0 && !order.chapterId ? { less: true as const } : {}) });
    return true;
  };
  const agree = (id: string, date: string) => onVariations(orders.map(order => (order.id === id ? agreeOrder(order, date, statement.rows, level.factor, orders) : order)));
  /** An agreed order goes only when you say so. */
  const remove = (order: VariationOrder, name: string) => {
    if (order.approvedOn && !window.confirm(t('execution.variationRemoveConfirm', { name }))) return;
    focusNext.current = orders.indexOf(order);
    onVariations(orders.filter(other => other.id !== order.id));
  };
  const add = (less: boolean) => {
    focusNext.current = 'new';
    onVariations([...orders, { id: crypto.randomUUID(), number: nextVariationNumber(orders, t('execution.variationPrefix')), description: '', ...(less ? { less: true as const } : {}) }]);
  };
  const addButton = (less: boolean, quiet: boolean) => (
    <button type="button" className={`oa-button oa-button--compact exec-add${quiet ? ' oa-button--quiet' : ''}`} onClick={() => add(less)}>{t(less ? 'execution.lessWork' : 'execution.moreWork')}</button>
  );

  /** Whether an order counts, and from when; or why not. */
  const counts = (order: VariationOrder, row: ExecutionRow | undefined): string => {
    if (!order.approvedOn) return t('execution.countsNotAgreed');
    if (order.amount === undefined && !row) return t('execution.countsNoAmount');
    const at = countsFrom(execution, order);
    if (at === null) return t(execution.terms.length > 0 ? 'execution.countsNext' : 'execution.countsFirst');
    const term = t('execution.term', { number: numbers[at] });
    // A chapter without prices has no progress to bill by: its order counts at once, as a bare amount does.
    return order.chapterId && row && (row.budgetAmount !== 0 || !order.amount)
      ? t('execution.countsFrom', { term, percent: `${formatDecimals((progressOf(row) ?? 0) * 100, 0, 1) || '0'}%` })
      : t('execution.countsIn', { term });
  };
  // What is not agreed yet, together.
  const open = orders.filter(order => !order.approvedOn).reduce((sum, order) => sum + orderAmount(order, statement.rows, level.factor, orders), 0);

  const dateFormat = new Intl.DateTimeFormat(getNumberLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  const baselineDay = parseLocalIsoDate(baseline?.date);
  // The rows of an order, with those above and below them: work belongs to one order.
  const taken = useMemo(() => {
    const parents = new Map<string, string[]>();
    const above: ExecutionRow[] = [];
    for (const row of statement.rows) {
      while (above.length > 0 && above[above.length - 1].depth >= row.depth) above.pop();
      parents.set(row.id, above.map(chapter => chapter.id));
      if (row.kind === 'chapter') above.push(row);
    }
    return new Map(orders.filter(order => order.chapterId ?? order.droppedId).map(order => {
      const own = (order.chapterId ?? order.droppedId)!;
      return [order.id, new Set([own, ...(parents.get(own) ?? []), ...statement.rows.filter(row => parents.get(row.id)?.includes(own)).map(row => row.id)])];
    }));
  }, [orders, statement.rows]);
  const option = (candidate: ExecutionRow, order: VariationOrder) => {
    const own = order.chapterId ?? order.droppedId;
    const other = candidate.id === own ? undefined : orders.find(entry => entry.id !== order.id && taken.get(entry.id)?.has(candidate.id));
    return (
      <option key={candidate.id} value={candidate.id} disabled={!!other}>
        {['\u2003'.repeat(isLessWork(order) ? candidate.depth : 0) + rowName(candidate), other?.number.trim()].filter(Boolean).join(' · ')}
      </option>
    );
  };
  // Once the contract estimate is kept, the chapters that came after it come first: that is where extra work is.
  const fresh = chapters.filter(candidate => !inContract.has(candidate.id));
  const contract = chapters.filter(candidate => inContract.has(candidate.id));

  /** How a post differs from the contract. */
  const difference = (deviation: ContractDeviation): string => {
    if (deviation.gone) return t('execution.variationGone');
    if (deviation.before === null) return t('execution.deviationNew');
    const [before, after] = [deviation.before, deviation.after].map(quantity => formatDecimals(quantity, 0, 6) || '0');
    return [before !== after ? `${before} → ${after} ${deviation.unit}`.trim() : '', deviation.priceChanged ? t('execution.deviationPrice') : ''].filter(Boolean).join(' · ');
  };
  const deviationList = deviations.length > 0 && (
    <details className="exec-deviations" open={deviationsOpen} onToggle={(e) => setDeviationsOpen(e.currentTarget.open)}>
      <summary>{t('execution.deviations', { count: deviations.length })}</summary>
      {baseline && baselineDay && <p>{t('execution.baselineSet', { date: dateFormat.format(baselineDay), amount: money(baseline.contractSum) })}</p>}
      <ul>
        {deviations.slice(0, DEVIATIONS_SHOWN).map(deviation => (
          <li key={deviation.id}>{[[deviation.code, deviation.description].filter(Boolean).join(' '), difference(deviation)].filter(Boolean).join(' · ')}</li>
        ))}
        {deviations.length > DEVIATIONS_SHOWN && <li>{t('execution.deviationsMore', { count: deviations.length - DEVIATIONS_SHOWN })}</li>}
      </ul>
      <p>{t('execution.deviationsHelp')}</p>
    </details>
  );

  if (orders.length === 0) {
    return (
      <div className="exec-table-wrap" ref={rootRef}>
        <div className="exec-start">
          <dl>
            <dt>{addButton(false, false)}</dt><dd>{t('execution.moreWorkHint')}</dd>
            <dt>{addButton(true, false)}</dt><dd>{t('execution.lessWorkHint')}</dd>
          </dl>
          <p>{t('execution.variationsRule')}</p>
        </div>
        {deviationList}
      </div>
    );
  }

  return (
    <div className="exec-table-wrap" ref={rootRef}>
      <table className="oa-table exec-table exec-variations">
        <thead>
          <tr>
            <th scope="col">{t('execution.variationNumber')}</th>
            <th scope="col">{t('execution.variationKind')}</th>
            <th scope="col">{tr('columns.description')}</th>
            <th scope="col">{t('execution.variationWork')}</th>
            <th scope="col" className="oa-number">{tr('columns.amount')}</th>
            <th scope="col">{t('execution.variationApprovedOn')}</th>
            <th scope="col">{t('execution.counts')}</th>
            <td />
          </tr>
        </thead>
        <tbody>
          {orders.map((order, index) => {
            const name = [order.number, order.description.trim()].filter(Boolean).join(' ') || `${t('execution.variations')} ${index + 1}`;
            const less = isLessWork(order);
            const own = order.chapterId ?? order.droppedId;
            const row = statement.rows.find(candidate => candidate.id === own);
            return (
              <tr key={order.id} className={order.approvedOn ? undefined : 'exec-variation-open'}>
                <td className="exec-input exec-input--text exec-variation-number">
                  <Field className="exec-quantity exec-line-text" value={order.number} label={`${t('execution.variationNumber')}: ${name}`}
                    onCommit={(text) => { change(order.id, { number: text.trim() }); return true; }} />
                </td>
                <td className="exec-pick">
                  <select className="oa-field oa-field--compact exec-filter" aria-label={`${t('execution.variationKind')}: ${name}`} value={less ? 'less' : 'more'}
                    onChange={(e) => setKind(order, e.target.value === 'less')}>
                    <option value="more">{t('execution.moreWork')}</option>
                    <option value="less">{t('execution.lessWork')}</option>
                  </select>
                </td>
                <td className="exec-input exec-input--text">
                  <Field className="exec-quantity exec-line-text exec-variation-description" value={order.description} label={`${tr('columns.description')}: ${name}`}
                    placeholder={tr('columns.description')} onCommit={(text) => { change(order.id, { description: text.trim() }); return true; }} />
                </td>
                <td className="exec-pick exec-variation-work">
                  <select className="oa-field oa-field--compact exec-filter" aria-label={`${t('execution.variationWork')}: ${name}`} value={own ?? ''} onChange={(e) => link(order, e.target.value)}>
                    <option value="">{t('execution.variationAtOnce')}</option>
                    {own && !row && <option value={own}>{t('execution.variationGone')}</option>}
                    {less ? statement.rows.map(candidate => option(candidate, order)) : contract.length > 0 && fresh.length > 0 ? (
                      <>
                        <optgroup label={t('execution.variationNewChapters')}>{fresh.map(candidate => option(candidate, order))}</optgroup>
                        <optgroup label={t('execution.variationContractChapters')}>{contract.map(candidate => option(candidate, order))}</optgroup>
                      </>
                    ) : chapters.map(candidate => option(candidate, order))}
                  </select>
                </td>
                <td className="exec-input">
                  {/* Nothing typed: what the work comes to, as the grey text of the empty field. */}
                  <Field value={order.amount === undefined ? '' : formatDecimals(order.amount, 2) || '0'} label={`${tr('columns.amount')}: ${name}`}
                    placeholder={row ? formatDecimals(orderAmount(order, statement.rows, level.factor, orders), 2) || '0' : '0'} onCommit={(text) => setAmount(order, text)} />
                </td>
                <td className="exec-pick">
                  <DateCell value={order.approvedOn} label={`${t('execution.variationApprovedOn')}: ${name}`} onCommit={(date) => agree(order.id, date)} />
                </td>
                <td className="exec-counts">{counts(order, row)}</td>
                <td className="exec-line-remove">
                  <button type="button" className="oa-button oa-button--quiet oa-button--compact" aria-label={`${t('execution.variationRemove')}: ${name}`}
                    title={t('execution.variationRemove')} onClick={() => remove(order, name)}>×</button>
                </td>
              </tr>
            );
          })}
          <tr className="exec-add-row">
            <td colSpan={8}>{addButton(false, true)}{addButton(true, true)}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr className="exec-total exec-total--contract">
            <td colSpan={4}>{t('contractSumExclVat')}</td>
            <td className="oa-number">{money(level.contractSum)}</td>
            <td colSpan={3} />
          </tr>
          <tr className="exec-total exec-total--contract">
            <td colSpan={4}>{t('execution.variationsTotal')}</td>
            <td className="oa-number">{money(level.variations)}</td>
            <td colSpan={3} />
          </tr>
          <tr className="exec-total">
            <td colSpan={4}>{t('execution.contractSumAfter')}</td>
            <td className="oa-number">{money(level.sumAfter)}</td>
            <td colSpan={3} />
          </tr>
          {orders.some(order => !order.approvedOn) && (
            <tr className="exec-total exec-total--contract exec-total--open">
              <td colSpan={4}>{t('execution.ordersNotAgreed')}</td>
              <td className="oa-number">{money(open)}</td>
              <td colSpan={3} />
            </tr>
          )}
        </tfoot>
      </table>
      {orders.some(order => isLessWork(order) && !order.droppedId) && <p className="exec-foot-note">{t('execution.lessWorkPoint')}</p>}
      {orders.some(order => !isLessWork(order) && !order.chapterId) && <p className="exec-foot-note">{t('execution.moreWorkPoint')}</p>}
      {deviationList}
    </div>
  );
};
