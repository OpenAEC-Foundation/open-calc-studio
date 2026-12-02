import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { useMoney } from '@/hooks/useMoney';
import { useVariantItems } from '@/hooks/useVariantItems';
import { currencyDigits, currencySymbol, decimalSeparator, formatDecimals, formatNumberForEdit, parseLocaleNumber } from '@/utils/formatting';
import { getStaartBreakdown } from '@/services/calculation/calculator';
import { effectiveContractSum } from '@/services/contract/contractInfo';
import {
  addTerm, buildExecutionStatement, nextPeriod, parseExecutedInput, periodOverlapsEarlier, periodReversed, postsUnder, progressOf, readExecution,
  removeTerm, setTermQuantities, updateTerm, valueOfTerm, valueOfWork,
  type ExecutionAmounts, type ExecutionPostRow, type ExecutionStatement,
} from '@/services/execution/executionStatement';
import { localIsoDate } from '@/utils/localDate';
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

const quantityText = (value: number) => formatDecimals(value, 2, 3);
const percentText = (share: number | null) => (share === null || share === 0 ? '' : `${formatDecimals(share * 100, 0, 1) || '0'}%`);
/**
 * Floating-point noise ("0,30000000000000004") must not end up in a field or
 * the file. Twelve digits leave a typed amount exact, also on a post of
 * millions with a quantity of one.
 */
const tidy = (value: number) => Number(value.toPrecision(12));

/**
 * The global shortcuts leave Ctrl+Z and Ctrl+Y to text fields, and here the
 * focus is always in one. A field with nothing half-typed hands them to the app.
 */
function historyKey(e: React.KeyboardEvent): 'undo' | 'redo' | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === 'z') return e.shiftKey ? 'redo' : 'undo';
  return key === 'y' && !e.shiftKey ? 'redo' : null;
}
function stepHistory(step: 'undo' | 'redo') {
  const state = useAppStore.getState();
  const restored = step === 'undo' ? state.undo() : state.redo();
  if (restored) state.setItems(restored);
}
/** Ctrl+S saves what is stored, so a field stores its text first. */
const isSaveKey = (e: React.KeyboardEvent) => (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's';

type QuantityColumn = 'term' | 'toDate';

/** Focus on the field above or below in the same column; fields that are switched off are passed over. */
function moveInColumn(from: HTMLInputElement, step: 1 | -1) {
  const fields = [...(from.closest('table')?.querySelectorAll<HTMLInputElement>(`input[data-column="${from.dataset.column}"]:not(:disabled)`) ?? [])];
  const target = fields[fields.indexOf(from) + step] ?? from;
  target.focus();
  target.select();
}

/**
 * Entry field for a quantity or an amount: commits on blur or Enter; Enter and
 * the arrow keys move to the row below or above. `budget` is what a typed
 * percentage is taken of. Text that cannot be read stays in the field, marked.
 */
const EntryField: React.FC<{
  value: number;
  budget: number;
  column: QuantityColumn | 'amount';
  label: string;
  placeholder?: string;
  disabled?: boolean;
  onCommit: (value: number) => void;
  /** For an emptied field; without it an empty field commits zero. */
  onClear?: () => void;
}> = ({ value, budget, column, label, placeholder, disabled, onCommit, onClear }) => {
  const shown = formatNumberForEdit(value);
  const [text, setText] = useState(shown);
  const [invalid, setInvalid] = useState(false);
  // After a commit the field shows what is stored, which may be nothing new or
  // not exactly what was typed. Also follows the other column, undo, another term.
  const [commits, setCommits] = useState(0);
  useEffect(() => { setText(formatNumberForEdit(value)); setInvalid(false); }, [value, commits]);

  /** False when the text cannot be read. */
  const commit = (): boolean => {
    if (text === shown) return true;
    if (!text.trim()) {
      if (onClear) onClear(); else onCommit(0);
    } else {
      const typed = parseExecutedInput(text, budget, parseLocaleNumber);
      if (typed === null) { setInvalid(true); return false; }
      onCommit(tidy(typed));
    }
    setCommits(count => count + 1);
    return true;
  };
  return (
    <input
      className="oa-field oa-field--compact oa-number exec-quantity"
      data-column={column}
      aria-label={label}
      aria-invalid={invalid || undefined}
      placeholder={placeholder}
      disabled={disabled}
      value={text}
      onChange={(e) => { setText(e.target.value); setInvalid(false); }}
      onFocus={(e) => e.target.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        const history = historyKey(e);
        if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); if (commit()) moveInColumn(e.currentTarget, 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (commit()) moveInColumn(e.currentTarget, -1); }
        else if (e.key === 'Escape') { setText(shown); setInvalid(false); }
        else if (isSaveKey(e)) commit();
        else if (history && text === shown) { e.preventDefault(); stepHistory(history); }
      }}
    />
  );
};

/**
 * On a chapter or the total: one percentage for every post below it, as the
 * share complete up to this term. It is a command, so the field empties again;
 * the result shows in the rows.
 */
const ShareField: React.FC<{ label: string; onCommit: (share: number) => void }> = ({ label, onCommit }) => {
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);
  const commit = (): boolean => {
    const typed = text.trim().replace(/%$/, '');
    if (!typed) return true;
    const percent = parseLocaleNumber(typed);
    if (percent === null) { setInvalid(true); return false; }
    onCommit(percent / 100);
    setText('');
    return true;
  };
  return (
    <input
      className="oa-field oa-field--compact oa-number exec-quantity"
      data-column="share"
      aria-label={label}
      title={label}
      aria-invalid={invalid || undefined}
      placeholder="%"
      value={text}
      onChange={(e) => { setText(e.target.value); setInvalid(false); }}
      onBlur={commit}
      onKeyDown={(e) => {
        const history = historyKey(e);
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (commit()) moveInColumn(e.currentTarget, e.key === 'ArrowDown' ? 1 : -1); }
        else if (e.key === 'Escape') { setText(''); setInvalid(false); }
        else if (isSaveKey(e)) commit();
        else if (history && !text) { e.preventDefault(); stepHistory(history); }
      }}
    />
  );
};

/** A date of the period: stored when you leave the field, so typing a date is one undo step. */
const DateField: React.FC<{ label: string; value: string | undefined; min?: string; max?: string; invalid: boolean; onCommit: (value: string) => void }> = ({ label, value, min, max, invalid, onCommit }) => {
  const [text, setText] = useState(value ?? '');
  useEffect(() => { setText(value ?? ''); }, [value]);
  const commit = () => { if (text !== (value ?? '')) onCommit(text); };
  return (
    <label className="exec-toolbar-field">
      <span>{label}</span>
      {/* Without an upper limit a fifth digit in the year makes a date nothing can read. */}
      <input className="oa-field" type="date" value={text} min={min} max={max ?? '9999-12-31'} aria-invalid={invalid || undefined}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter' || isSaveKey(e)) commit(); }} />
    </label>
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
  // More than budgeted (or anything at all on a post without a budget).
  const over = row.budgetQuantity !== 0 ? row.toDate / row.budgetQuantity > 1 + 1e-9 : row.toDate !== 0;
  // The amount of this term as you would type it: rounded to the currency.
  const scale = 10 ** labels.digits;
  const termAmount = Math.round(row.termAmount * scale) / scale;
  // Two posts may share a description; the code tells them apart for a screen reader.
  const name = [row.code, row.description].filter(Boolean).join(' ');
  return (
    <tr>
      <td className="exec-code">{row.code}</td>
      <td className="exec-description" style={{ paddingInlineStart: 8 + row.depth * 12 }} title={row.description}>{row.description}</td>
      <td className="oa-number">{quantityText(row.budgetQuantity)}</td>
      <td className="exec-unit">{row.unit}</td>
      <td className="oa-number">{money(row.unitPrice)}</td>
      <td className="oa-number exec-group-end">{money(row.budgetAmount)}</td>
      <td className="oa-number">{quantityText(row.previous)}</td>
      <td className="exec-input">
        <EntryField value={row.term} budget={row.budgetQuantity} column="term" placeholder={row.unit} label={`${labels.thisTerm}: ${name}`} onCommit={(q) => onQuantity(row.id, 'term', q)} />
      </td>
      <td className="exec-input exec-group-end">
        {/* Emptied means nothing in this term; a zero would book back everything from the earlier terms. */}
        <EntryField value={tidy(row.toDate)} budget={row.budgetQuantity} column="toDate" placeholder={row.unit} label={`${labels.toDate}: ${name}`}
          onCommit={(q) => onQuantity(row.id, 'toDate', q)} onClear={() => onQuantity(row.id, 'term', 0)} />
      </td>
      <td className="exec-input">
        {/* An amount is stored as the quantity it buys; without a price there is nothing to convert. */}
        <EntryField value={termAmount} budget={row.budgetAmount} column="amount" placeholder={labels.symbol} disabled={row.unitPrice === 0}
          label={`${labels.amount}: ${name}`} onCommit={(amount) => onQuantity(row.id, 'term', amount / row.unitPrice)} />
      </td>
      <td className="oa-number">{money(row.toDateAmount)}</td>
      <td className={`oa-number${over ? ' exec-over' : ''}`} title={over ? labels.overrun : undefined}>{percentText(share) || (over ? '–' : '')}</td>
    </tr>
  );
// The statement is rebuilt after every entry; only the rows whose figures changed redraw.
}, (a, b) => a.money === b.money && a.labels === b.labels && a.onQuantity === b.onQuantity
  && (Object.keys(a.row) as (keyof ExecutionPostRow)[]).every(key => a.row[key] === b.row[key]));

/** Chapter or grand total: amounts only, since quantities of different posts do not add up. */
const SumRow: React.FC<{
  row: ExecutionAmounts & { code?: string; description: string; depth?: number };
  money: (value: number) => string;
  className: string;
  shareLabel: string;
  onShare: (share: number) => void;
}> = ({ row, money, className, shareLabel, onShare }) => (
  <tr className={className}>
    <td className="exec-code">{row.code}</td>
    <td className="exec-description" style={{ paddingInlineStart: 8 + (row.depth ?? 0) * 12 }} colSpan={4} title={row.description}>{row.description}</td>
    <td className="oa-number exec-group-end">{money(row.budgetAmount)}</td>
    <td colSpan={2} />
    <td className="exec-input exec-group-end"><ShareField label={`${shareLabel}: ${[row.code, row.description].filter(Boolean).join(' ')}`} onCommit={onShare} /></td>
    <td className="oa-number exec-sum-term">{money(row.termAmount)}</td>
    <td className="oa-number">{money(row.toDateAmount)}</td>
    <td className="oa-number">{percentText(row.budgetAmount !== 0 ? row.toDateAmount / row.budgetAmount : null)}</td>
  </tr>
);

const Figure: React.FC<{ label: string; value: string; basis: string; title?: string }> = ({ label, value, basis, title }) => (
  <div className="exec-figure" title={title}><span>{label}</span><strong>{value}</strong><small>{basis}</small></div>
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

  // The entry handlers keep one identity (rows redraw only when their figures change), so they read the latest through refs.
  const termIdRef = useRef(termId);
  termIdRef.current = termId;
  const statementRef = useRef<ExecutionStatement>(statement);
  statementRef.current = statement;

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
    commitExecution(setTermQuantities(data, currentTermId, { [itemId]: next }));
  }, []);

  /** Every post below a chapter (or all posts) to one share complete, as one step. */
  const onShare = useCallback((chapterId: string | null, share: number) => {
    const currentTermId = termIdRef.current;
    const data = storedExecution();
    const current = data.terms.find(candidate => candidate.id === currentTermId);
    if (!currentTermId || !current) return;
    const rows = statementRef.current.rows;
    const posts = chapterId ? postsUnder(rows, chapterId) : rows.filter((row): row is ExecutionPostRow => row.kind === 'post');
    const entries: Record<string, number> = {};
    for (const post of posts) {
      // A share needs a budgeted quantity to be taken of.
      if (post.budgetQuantity === 0) continue;
      const next = tidy(post.budgetQuantity * share - post.previous);
      if (next !== (current.quantities[post.id] ?? 0)) entries[post.id] = next;
    }
    if (Object.keys(entries).length > 0) commitExecution(setTermQuantities(data, currentTermId, entries));
  }, []);

  const newTerm = () => {
    const id = crypto.randomUUID();
    const data = storedExecution();
    commitExecution(addTerm(data, id, nextPeriod(data, localIsoDate())));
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

  const reversed = periodReversed(term);
  const overlaps = !reversed && periodOverlapsEarlier(execution, term.id);
  const earlier = termNumber < execution.terms.length;
  const directCosts = t('workspace.proposal.direct');
  const contractBasis = `${t('contractSumExclVat')} ${moneyKeepZero(contractSum)}`;
  const contractHelp = t('execution.valueOfWorkHelp', { amount: moneyKeepZero(contractSum) });
  const shareLabel = t('execution.shareBelow');

  return (
    <div className="exec-view">
      <div className="exec-toolbar">
        <select className="oa-field exec-term-select" aria-label={t('execution.thisTerm')} value={term.id} onChange={(e) => setPickedId(e.target.value)}>
          {execution.terms.map((candidate, index) => <option key={candidate.id} value={candidate.id}>{termLabel(index + 1, candidate.description)}</option>)}
        </select>
        <label className="exec-toolbar-field exec-toolbar-description">
          <span>{tr('columns.description')}</span>
          <input className="oa-field" value={description} onChange={(e) => setDescription(e.target.value)} onBlur={commitDescription}
            onKeyDown={(e) => { if (e.key === 'Enter' || isSaveKey(e)) commitDescription(); }} />
        </label>
        {/* The period the term covers; its last day is the day the work was surveyed. */}
        <DateField key={`${term.id}-from`} label={t('execution.periodFrom')} value={term.periodStart} max={term.periodEnd} invalid={reversed || overlaps}
          onCommit={(value) => commitExecution(updateTerm(storedExecution(), term.id, { periodStart: value }))} />
        <DateField key={`${term.id}-to`} label={t('execution.periodTo')} value={term.periodEnd} min={term.periodStart} invalid={reversed}
          onCommit={(value) => commitExecution(updateTerm(storedExecution(), term.id, { periodEnd: value }))} />
        <span className="exec-toolbar-spacer" />
        <button className="oa-button oa-button--quiet" onClick={deleteTerm}>{t('execution.removeTerm')}</button>
        <button className="oa-button" onClick={newTerm}>{t('execution.addTerm')}</button>
      </div>

      {(reversed || overlaps || statement.missing > 0) && (
        <div className="exec-warnings" role="status">
          {reversed && <p>{t('execution.periodReversed')}</p>}
          {overlaps && <p>{t('execution.periodOverlap')}</p>}
          {statement.missing > 0 && <p>{t('execution.missingPosts', { number: statement.missing })}</p>}
        </div>
      )}

      <div className="exec-summary">
        <Figure label={t('execution.budgeted')} value={moneyKeepZero(statement.totals.budgetAmount)} basis={directCosts} />
        <Figure label={t('execution.thisTerm')} value={moneyKeepZero(statement.totals.termAmount)} basis={directCosts} />
        <Figure label={t('execution.toDate')} value={moneyKeepZero(statement.totals.toDateAmount)} basis={directCosts} />
        <Figure label={t('execution.progress')} value={percentText(progressOf(statement.totals)) || '0%'} basis={directCosts} />
        <Figure label={t('execution.valueOfWork')} value={moneyKeepZero(valueOfWork(statement.totals, contractSum))} basis={contractBasis} title={contractHelp} />
        <Figure label={t('execution.valueOfTerm')} value={moneyKeepZero(valueOfTerm(statement.totals, contractSum))} basis={contractBasis} title={contractHelp} />
      </div>

      <p className="exec-note">{t('execution.hint')}{earlier ? ` ${t('execution.earlierTerm')}` : ''}</p>

      {!posts ? <p className="exec-note">{t('execution.noPosts')}</p> : (
        <div className="exec-table-wrap">
          <table className="oa-table exec-table">
            <thead>
              <tr className="exec-groups">
                <td colSpan={2} />
                <th colSpan={4} scope="colgroup" className="exec-group-end">{t('execution.budgeted')}</th>
                <th colSpan={3} scope="colgroup" className="exec-group-end">{quantityGroup}</th>
                <th colSpan={3} scope="colgroup">{amountGroup}</th>
              </tr>
              <tr>
                <th scope="col">{tr('columns.code')}</th>
                <th scope="col">{tr('columns.description')}</th>
                <th scope="col" className="oa-number" title={tr('columns.quantity')}>{tr('columns.quantityShort')}</th>
                <th scope="col" title={tr('columns.unit')}>{tr('columns.unitShort')}</th>
                <th scope="col" className="oa-number" title={tr('columns.unitPrice')}>{tr('columns.unitPriceShort')}</th>
                <th scope="col" className="oa-number exec-group-end">{tr('columns.amount')}</th>
                <th scope="col" className="oa-number">{t('execution.previous')}</th>
                <th scope="col" className="oa-number">{t('execution.thisTerm')}</th>
                <th scope="col" className="oa-number exec-group-end">{t('execution.toDate')}</th>
                <th scope="col" className="oa-number">{t('execution.thisTerm')}</th>
                <th scope="col" className="oa-number">{t('execution.toDate')}</th>
                <th scope="col" className="oa-number">{t('execution.progress')}</th>
              </tr>
            </thead>
            {/* A fresh body per term and per number notation: no field keeps text typed for another one. */}
            <tbody key={`${term.id}${decimalSeparator()}`}>
              {statement.rows.map(row => row.kind === 'chapter'
                ? <SumRow key={row.id} row={row} money={money} className="exec-chapter" shareLabel={shareLabel} onShare={(share) => onShare(row.id, share)} />
                : <PostRow key={row.id} row={row} money={money} labels={labels} onQuantity={onQuantity} />)}
            </tbody>
            <tfoot>
              <SumRow row={{ ...statement.totals, description: tr('columns.total') }} money={moneyKeepZero} className="exec-total" shareLabel={shareLabel} onShare={(share) => onShare(null, share)} />
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
};
