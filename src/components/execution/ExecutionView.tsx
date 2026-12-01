import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { useMoney } from '@/hooks/useMoney';
import { useVariantItems } from '@/hooks/useVariantItems';
import { currencyDigits, currencySymbol, formatDecimals, formatNumberForEdit, parseLocaleNumber } from '@/utils/formatting';
import { getStaartBreakdown } from '@/services/calculation/calculator';
import { effectiveContractSum } from '@/services/contract/contractInfo';
import {
  addTerm, buildExecutionStatement, parseExecutedInput, progressOf, readExecution, removeTerm, setTermQuantity, updateTerm, valueOfWork,
  type ExecutionAmounts, type ExecutionPostRow,
} from '@/services/execution/executionStatement';
import type { ExecutionData } from '@/types/costModel';
import { uiText } from '@/i18n/uiText';
import './execution.css';

/**
 * Execution statement (issue #46, step 2): per term the quantities carried
 * out, per post, next to the estimate. The estimate itself does not change.
 */

/** Stores the terms as one undoable step and marks the document modified. */
function commitExecution(next: ExecutionData) {
  const state = useAppStore.getState();
  state.pushHistory(state.items, uiText('shell.execution', 'Execution'), undefined, { execution: state.schedule.execution ?? null });
  state.setSchedule({ execution: next.terms.length > 0 ? next : undefined });
  state.updateDocument(state.activeDocumentId, { isModified: true });
}

const storedExecution = () => readExecution(useAppStore.getState().schedule.execution);

function today(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

const quantityText = (value: number) => formatDecimals(value, 2, 3);
const percentText = (share: number | null) => (share === null || share === 0 ? '' : `${formatDecimals(share * 100, 0, 1) || '0'}%`);
/** Floating-point noise ("0,30000000000000004") must not end up in a field or the file. */
const tidy = (value: number) => Math.round(value * 1e6) / 1e6;

type QuantityColumn = 'term' | 'toDate';

/**
 * Entry field for a quantity or an amount: commits on blur or Enter; Enter and
 * the arrow keys move to the row below or above. `budget` is what a typed
 * percentage is taken of.
 */
const EntryField: React.FC<{
  value: number;
  budget: number;
  column: QuantityColumn | 'amount';
  label: string;
  placeholder?: string;
  disabled?: boolean;
  onCommit: (value: number) => void;
}> = ({ value, budget, column, label, placeholder, disabled, onCommit }) => {
  const [text, setText] = useState(() => formatNumberForEdit(value));
  // Follow changes from elsewhere: the other column, undo, another term.
  useEffect(() => { setText(formatNumberForEdit(value)); }, [value]);
  const commit = () => {
    if (!text.trim()) { if (value !== 0) onCommit(0); return; }
    const typed = parseExecutedInput(text, budget, parseLocaleNumber);
    if (typed === null) { setText(formatNumberForEdit(value)); return; }
    const quantity = tidy(typed);
    setText(formatNumberForEdit(quantity));
    if (quantity !== value) onCommit(quantity);
  };
  const move = (from: HTMLInputElement, step: 1 | -1) => {
    const fields = [...(from.closest('table')?.querySelectorAll<HTMLInputElement>(`input[data-column="${column}"]`) ?? [])];
    const target = fields[fields.indexOf(from) + step];
    if (!target) return;
    target.focus();
    target.select();
  };
  return (
    <input
      className="oa-field oa-field--compact oa-number exec-quantity"
      inputMode="decimal"
      data-column={column}
      aria-label={label}
      placeholder={placeholder}
      disabled={disabled}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); commit(); move(e.currentTarget, 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); commit(); move(e.currentTarget, -1); }
        else if (e.key === 'Escape') setText(formatNumberForEdit(value));
      }}
    />
  );
};

interface RowLabels { thisTerm: string; toDate: string; amount: string; overrun: string; symbol: string; digits: number }

const PostRow = React.memo(function PostRow({ row, money, labels, onQuantity }: {
  row: ExecutionPostRow;
  money: (value: number) => string;
  labels: RowLabels;
  onQuantity: (itemId: string, column: QuantityColumn, quantity: number) => void;
}) {
  const share = progressOf(row);
  // More than budgeted (or anything at all on a post without a budgeted quantity).
  const over = row.budgetQuantity !== 0 ? row.toDate / row.budgetQuantity > 1 + 1e-9 : row.toDate !== 0;
  // The amount of this term as you would type it: rounded to the currency.
  const scale = 10 ** labels.digits;
  const termAmount = Math.round(row.termAmount * scale) / scale;
  return (
    <tr>
      <td className="exec-code">{row.code}</td>
      <td className="exec-description" style={{ paddingInlineStart: 8 + row.depth * 12 }}>{row.description}</td>
      <td className="oa-number">{quantityText(row.budgetQuantity)}</td>
      <td className="exec-unit">{row.unit}</td>
      <td className="oa-number">{money(row.unitPrice)}</td>
      <td className="oa-number exec-group-end">{money(row.budgetAmount)}</td>
      <td className="oa-number">{quantityText(row.previous)}</td>
      <td className="exec-input">
        <EntryField value={row.term} budget={row.budgetQuantity} column="term" placeholder={row.unit} label={`${labels.thisTerm}: ${row.description}`} onCommit={(q) => onQuantity(row.id, 'term', q)} />
      </td>
      <td className="exec-input exec-group-end">
        <EntryField value={tidy(row.toDate)} budget={row.budgetQuantity} column="toDate" placeholder={row.unit} label={`${labels.toDate}: ${row.description}`} onCommit={(q) => onQuantity(row.id, 'toDate', q)} />
      </td>
      <td className="exec-input">
        {/* An amount is stored as the quantity it buys; without a price there is nothing to convert. */}
        <EntryField value={termAmount} budget={row.budgetAmount} column="amount" placeholder={labels.symbol} disabled={row.unitPrice === 0}
          label={`${labels.amount}: ${row.description}`} onCommit={(amount) => onQuantity(row.id, 'term', amount / row.unitPrice)} />
      </td>
      <td className="oa-number">{money(row.toDateAmount)}</td>
      <td className={`oa-number${over ? ' exec-over' : ''}`} title={over ? labels.overrun : undefined}>{percentText(share)}</td>
    </tr>
  );
// The statement is rebuilt after every entry; only the rows whose figures changed redraw.
}, (a, b) => a.money === b.money && a.labels === b.labels && a.onQuantity === b.onQuantity
  && (Object.keys(a.row) as (keyof ExecutionPostRow)[]).every(key => a.row[key] === b.row[key]));

/** Chapter or grand total: amounts only, since quantities of different posts do not add up. */
const SumRow: React.FC<{ row: ExecutionAmounts & { code?: string; description: string; depth?: number }; money: (value: number) => string; className: string }> = ({ row, money, className }) => (
  <tr className={className}>
    <td className="exec-code">{row.code}</td>
    <td className="exec-description" style={{ paddingInlineStart: 8 + (row.depth ?? 0) * 12 }} colSpan={4}>{row.description}</td>
    <td className="oa-number exec-group-end">{money(row.budgetAmount)}</td>
    <td colSpan={3} className="exec-group-end" />
    <td className="oa-number exec-sum-term">{money(row.termAmount)}</td>
    <td className="oa-number">{money(row.toDateAmount)}</td>
    <td className="oa-number">{percentText(row.budgetAmount !== 0 ? row.toDateAmount / row.budgetAmount : null)}</td>
  </tr>
);

export const ExecutionView: React.FC = () => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const schedule = useAppStore(s => s.schedule);
  const items = useVariantItems();
  const money = useMoney();
  const moneyKeepZero = useMoney({ keepZero: true });
  const execution = useMemo(() => readExecution(schedule.execution), [schedule.execution]);

  // The term on screen; the latest one unless the user picked another.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const term = execution.terms.find(candidate => candidate.id === pickedId) ?? execution.terms[execution.terms.length - 1] ?? null;
  const termId = term?.id ?? null;
  const termNumber = term ? execution.terms.indexOf(term) + 1 : 0;

  const statement = useMemo(() => buildExecutionStatement(items, execution, termId), [items, execution, termId]);
  const contractSum = effectiveContractSum(schedule.contract, getStaartBreakdown(items).aanneemsomExcl);

  const termIdRef = useRef(termId);
  termIdRef.current = termId;
  const onQuantity = useCallback((itemId: string, column: QuantityColumn, quantity: number) => {
    const currentTermId = termIdRef.current;
    if (!currentTermId) return;
    const data = storedExecution();
    const index = data.terms.findIndex(candidate => candidate.id === currentTermId);
    if (index < 0) return;
    // A total up to this term is stored as what this term adds to the earlier ones.
    const previous = data.terms.slice(0, index).reduce((sum, earlier) => sum + (earlier.quantities[itemId] ?? 0), 0);
    const next = tidy(column === 'toDate' ? quantity - previous : quantity);
    // Enter commits and then moves focus, which commits once more: one step, not two.
    if (next === (data.terms[index].quantities[itemId] ?? 0)) return;
    commitExecution(setTermQuantity(data, currentTermId, itemId, next));
  }, []);

  const newTerm = () => {
    const id = crypto.randomUUID();
    commitExecution(addTerm(storedExecution(), id, today()));
    setPickedId(id);
  };
  const deleteTerm = () => {
    if (!term || !window.confirm(t('execution.removeTermConfirm', { number: termNumber }))) return;
    commitExecution(removeTerm(storedExecution(), term.id));
    setPickedId(null);
  };

  // The description is stored when you leave the field, so typing is one undo step.
  const [description, setDescription] = useState(term?.description ?? '');
  useEffect(() => { setDescription(term?.description ?? ''); }, [term?.id, term?.description]);
  const commitDescription = () => {
    if (term && description !== term.description) commitExecution(updateTerm(storedExecution(), term.id, { description }));
  };

  // Two groups of columns, so a quantity (in the unit of the post) is never mistaken for an amount.
  const quantityGroup = `${t('execution.executed')} · ${tr('columns.quantity')}`;
  const amountGroup = `${t('execution.executed')} · ${tr('columns.amount')}`;
  const labels = useMemo<RowLabels>(
    () => ({
      thisTerm: `${quantityGroup}, ${t('execution.thisTerm')}`, toDate: `${quantityGroup}, ${t('execution.toDate')}`,
      amount: `${amountGroup}, ${t('execution.thisTerm')}`, overrun: t('execution.overrun'),
      symbol: currencySymbol(schedule.currency), digits: currencyDigits(schedule.currency),
    }),
    [t, quantityGroup, amountGroup, schedule.currency],
  );
  const termLabel = (number: number, text: string) => `${t('execution.term', { number })}${text.trim() ? ` · ${text.trim()}` : ''}`;
  const posts = statement.rows.some(row => row.kind === 'post');

  if (!term) {
    return (
      <div className="exec-view">
        <div className="exec-empty">
          <p>{t('execution.intro')}</p>
          <button className="oa-button oa-button--primary" onClick={newTerm}>{t('execution.addTerm')}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="exec-view">
      <div className="exec-toolbar">
        <select className="oa-field exec-term-select" aria-label={t('execution.term', { number: termNumber })} value={term.id} onChange={(e) => setPickedId(e.target.value)}>
          {execution.terms.map((candidate, index) => <option key={candidate.id} value={candidate.id}>{termLabel(index + 1, candidate.description)}</option>)}
        </select>
        <label className="exec-toolbar-field exec-toolbar-description">
          <span>{tr('columns.description')}</span>
          <input className="oa-field" value={description} onChange={(e) => setDescription(e.target.value)} onBlur={commitDescription}
            onKeyDown={(e) => { if (e.key === 'Enter') commitDescription(); }} />
        </label>
        <label className="exec-toolbar-field">
          <span>{t('execution.surveyDate')}</span>
          <input className="oa-field" type="date" value={term.date ?? ''} onChange={(e) => commitExecution(updateTerm(storedExecution(), term.id, { date: e.target.value }))} />
        </label>
        <span className="exec-toolbar-spacer" />
        <button className="oa-button oa-button--quiet" onClick={deleteTerm}>{t('execution.removeTerm')}</button>
        <button className="oa-button" onClick={newTerm}>{t('execution.addTerm')}</button>
      </div>

      <div className="exec-summary">
        <div className="exec-figure"><span>{t('execution.budgeted')}</span><strong>{moneyKeepZero(statement.totals.budgetAmount)}</strong></div>
        <div className="exec-figure"><span>{t('execution.thisTerm')}</span><strong>{moneyKeepZero(statement.totals.termAmount)}</strong></div>
        <div className="exec-figure"><span>{t('execution.toDate')}</span><strong>{moneyKeepZero(statement.totals.toDateAmount)}</strong></div>
        <div className="exec-figure"><span>{t('execution.progress')}</span><strong>{percentText(progressOf(statement.totals)) || '0%'}</strong></div>
        <div className="exec-figure" title={t('execution.valueOfWorkHelp', { amount: moneyKeepZero(contractSum) })}>
          <span>{t('execution.valueOfWork')}</span><strong>{moneyKeepZero(valueOfWork(statement.totals, contractSum))}</strong>
        </div>
      </div>

      {!posts ? <p className="exec-note">{t('execution.noPosts')}</p> : (
        <div className="exec-table-wrap">
          <table className="oa-table exec-table">
            <thead>
              <tr className="exec-groups">
                <th colSpan={2} />
                <th colSpan={4} className="exec-group-end">{t('execution.budgeted')}</th>
                <th colSpan={3} className="exec-group-end">{quantityGroup}</th>
                <th colSpan={3}>{amountGroup}</th>
              </tr>
              <tr>
                <th>{tr('columns.code')}</th>
                <th>{tr('columns.description')}</th>
                <th className="oa-number">{tr('columns.quantity')}</th>
                <th>{tr('columns.unit')}</th>
                <th className="oa-number">{tr('columns.unitPrice')}</th>
                <th className="oa-number exec-group-end">{tr('columns.amount')}</th>
                <th className="oa-number">{t('execution.previous')}</th>
                <th className="oa-number">{t('execution.thisTerm')}</th>
                <th className="oa-number exec-group-end">{t('execution.toDate')}</th>
                <th className="oa-number">{t('execution.thisTerm')}</th>
                <th className="oa-number">{t('execution.toDate')}</th>
                <th className="oa-number">{t('execution.progress')}</th>
              </tr>
            </thead>
            <tbody>
              {statement.rows.map(row => row.kind === 'chapter'
                ? <SumRow key={row.id} row={row} money={money} className="exec-chapter" />
                : <PostRow key={row.id} row={row} money={money} labels={labels} onQuantity={onQuantity} />)}
            </tbody>
            <tfoot>
              <SumRow row={{ ...statement.totals, description: tr('columns.total') }} money={moneyKeepZero} className="exec-total" />
            </tfoot>
          </table>
        </div>
      )}
      <p className="exec-note">{t('execution.hint')}</p>
    </div>
  );
};
