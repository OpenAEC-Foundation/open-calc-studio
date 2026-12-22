import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { useMoney } from '@/hooks/useMoney';
import { useVariantItems } from '@/hooks/useVariantItems';
import { currencyDigits, currencySymbol, decimalSeparator, formatDecimals, formatNumberForEdit, getNumberLocale, parseLocaleNumber } from '@/utils/formatting';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { effectiveContractSum, readContractInfo } from '@/services/contract/contractInfo';
import { paymentTermsOf } from '@/services/execution/paymentTerms';
import { buildPaymentCertificate, type PaymentCertificate } from '@/services/execution/paymentCertificate';
import { PAYMENT_CERTIFICATE_VIEW } from '@/services/print/paymentCertificateRequest';
import {
  addTerm, buildExecutionStatement, buildTermsOverview, canUnlock, filterCounts, isFrozen, lockTerm, milestonesTotal, nextPeriod, openBefore, parsePercent, periodOverlapsEarlier,
  periodReversed, postsUnder, previousShareOf, progressOf, reachMilestone, readExecution, removeTerm, setMilestones, setSettleBy, setTermLines, setOrderShare, setTermQuantities, shareEntries, termMilestones, termNumbers, unlockTerm,
  updateTerm, visibleRows,
  type ExecutionAmounts, type ExecutionChapterRow, type ExecutionPostRow, type ExecutionRow, type ExecutionStatement, type PostFilter, type TermsOverview,
} from '@/services/execution/executionStatement';
import { contractDeviations, contractLevel, postsInChapters, rowsOfOrders, setVariations, withoutDropped, type ContractLevel } from '@/services/execution/variations';
import { localIsoDate, parseLocalIsoDate } from '@/utils/localDate';
import { measurementDecimalsOf } from '@/services/measurement/measurementLines';
import type { ExecutionData, ExecutionTerm, MeasurementLine, VariationOrder } from '@/types/costModel';
import { uiText } from '@/i18n/uiText';
import { historyKey, isSaveKey, moveInColumn, onChoiceKeys, stepHistory } from './entryKeys';
import { MilestoneRows } from './MilestoneRows';
import { TermPanel } from './TermPanel';
import { RowMenu } from './RowMenu';
import { VariationsList, contractChapters, type OrderRequest } from './VariationsList';
import { TermLinesRow } from './TermLinesRow';
import './execution.css';

/**
 * Execution statement (issue #46, step 2): per term how far each post is,
 * next to the estimate. The estimate itself does not change.
 *
 * Per post you say where it stands up to this term, as a percentage or as a
 * quantity; what the term adds follows from that. The amount of the term can
 * be typed too, for work that is settled by amount.
 */

/** Stores the terms as one undoable step and marks the document modified. */
function commitExecution(next: ExecutionData) {
  const state = useAppStore.getState();
  state.pushHistory(state.items, uiText('shell.execution', 'Execution'), undefined, { execution: state.schedule.execution ?? null });
  // Without terms the orders and the contract laid down stay too.
  state.setSchedule({ execution: next.terms.length > 0 || next.milestones?.length || next.variations?.length || next.baseline ? next : undefined });
  state.updateDocument(state.activeDocumentId, { isModified: true });
}

const storedExecution = () => readExecution(useAppStore.getState().schedule.execution);

const quantityText = (value: number) => formatDecimals(value, 2, 3);
const percentText = (share: number | null) => (share === null || share === 0 ? '' : `${formatDecimals(share * 100, 0, 1) || '0'}%`);
/** A share as the number of percents you would type: two decimals at most. */
const percentValue = (share: number | null) => (share === null ? 0 : Number((share * 100).toFixed(2)));
/**
 * Floating-point noise ("0,30000000000000004") must not end up in a field or
 * the file. Twelve digits leave a typed amount exact, also on a post of
 * millions with a quantity of one.
 */
const tidy = (value: number) => Number(value.toPrecision(12));

/** How a quantity reaches the store: as what this term adds, or as the stand up to this term. */
type QuantityKind = 'term' | 'toDate';
/** The entry columns. Chapters have their own, so Enter in a post never lands on a field that sets a whole chapter. */
type Column = 'share' | 'toDate' | 'term' | 'amount' | 'chapterShare';

/**
 * Entry field for a percentage, a quantity or an amount: commits on blur or
 * Enter; Enter and the arrow keys move to the row below or above. Text that
 * cannot be read stays in the field, marked.
 */
const EntryField: React.FC<{
  value: number;
  column: Column;
  label: string;
  title?: string;
  placeholder?: string;
  disabled?: boolean;
  onCommit: (value: number) => void;
  /** For an emptied field; without it an empty field commits zero. */
  onClear?: () => void;
}> = ({ value, column, label, title, placeholder, disabled, onCommit, onClear }) => {
  const shown = formatNumberForEdit(value);
  const [text, setText] = useState(shown);
  const [invalid, setInvalid] = useState(false);
  // After a commit the field shows what is stored, which may be nothing new or
  // not exactly what was typed. Also follows the other columns, undo, another term.
  const [commits, setCommits] = useState(0);
  useEffect(() => { setText(formatNumberForEdit(value)); setInvalid(false); }, [value, commits]);
  const percent = column === 'share' || column === 'chapterShare';

  /** False when the text cannot be read. */
  const commit = (): boolean => {
    if (text === shown) return true;
    if (!text.trim()) {
      if (onClear) onClear(); else onCommit(0);
    } else {
      const typed = percent ? parsePercent(text, parseLocaleNumber) : parseLocaleNumber(text.trim());
      if (typed === null) { setInvalid(true); return false; }
      onCommit(tidy(typed));
    }
    setCommits(count => count + 1);
    return true;
  };
  return (
    <input
      className="exec-quantity"
      data-column={column}
      aria-label={label}
      title={title}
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

/** A date of the period: stored when you leave the field, so typing a date is one undo step. */
const DateField: React.FC<{ label: string; value: string | undefined; min?: string; max?: string; invalid: boolean; disabled?: boolean; onCommit: (value: string) => void }> = ({ label, value, min, max, invalid, disabled, onCommit }) => {
  const [text, setText] = useState(value ?? '');
  useEffect(() => { setText(value ?? ''); }, [value]);
  const commit = () => { if (text !== (value ?? '')) onCommit(text); };
  return (
    <label className="exec-popover-field">
      <span>{label}</span>
      {/* Without an upper limit a fifth digit in the year makes a date nothing can read. */}
      <input className="oa-field oa-field--compact" type="date" value={text} min={min} max={max ?? '9999-12-31'} aria-invalid={invalid || undefined} disabled={disabled}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter' || isSaveKey(e)) commit(); }} />
    </label>
  );
};

interface RowLabels {
  share: string; quantity: string; termQuantity: string; amount: string; overrun: string; symbol: string; digits: number;
  /** "Measurement lines": the button that folds them out under a post. */
  lines: string;
  /** Why a post with measurement lines cannot be typed in: it is the sum of that many lines. */
  linesSum: (count: number) => string;
  /** "of 10 m²": the quantity in the estimate of a post that is dropped in part. */
  of: (quantity: string) => string;
}
type Money = (value: number) => string;

/** What is left of the budget; below zero is work beyond the budget. */
const Remaining: React.FC<{ row: ExecutionAmounts & { gone?: true }; money: Money; overrun: string }> = ({ row, money, overrun }) => {
  // Dropped whole: nothing is left to do.
  const left = row.gone ? 0 : row.budgetAmount - row.toDateAmount;
  // Half a cent of rounding is no overrun.
  const over = left < -0.005;
  return <td className={`oa-number${over ? ' exec-over' : ''}`} title={over ? overrun : undefined}>{money(Math.abs(left) < 0.005 ? 0 : left)}</td>;
};

const PostRow = React.memo(function PostRow({ row, money, moneyKeepZero, labels, showPrevious, locked, progressOnly, lines, linesOpen, open, note, onQuantity, onToggleLines }: {
  row: ExecutionPostRow;
  note?: string;
  /** In the chapter of a variation order that is not agreed yet: its work does not count. 'gone' is work that was dropped. */
  open?: boolean | 'gone';
  /** The number of measurement lines the post has in this term; with lines the post is their sum. */
  lines: number;
  linesOpen: boolean;
  onToggleLines: (itemId: string) => void;
  /** False in the first term: nothing came before it. */
  showPrevious: boolean;
  /** A locked term is to read. */
  locked: boolean;
  /** Paid in milestones: what is filled in here shows how far the work is, and pays nothing. */
  progressOnly: boolean;
  money: Money;
  moneyKeepZero: Money;
  labels: RowLabels;
  onQuantity: (itemId: string, kind: QuantityKind, quantity: number) => void;
}) {
  // The amount of this term as you would type it: rounded to the currency.
  const scale = 10 ** labels.digits;
  const termAmount = Math.round(row.termAmount * scale) / scale;
  // Two posts may share a description; the code tells them apart for a screen reader.
  const name = [row.code, row.description].filter(Boolean).join(' ');
  const previous = previousShareOf(row);
  const previousQuantity = row.previous !== 0 ? `${quantityText(row.previous)} ${row.unit}`.trim() : undefined;
  // Emptied means nothing in this term; a zero would book back everything from the earlier terms.
  const clear = () => onQuantity(row.id, 'term', 0);
  // With measurement lines the post is their sum: figures to read, and the quantity leads to the lines, where you type.
  const derived = lines > 0;
  const derivedTitle = derived ? labels.linesSum(lines) : undefined;
  const calculated = derived && !locked;
  const rowRef = useRef<HTMLTableRowElement>(null);
  const focusLines = useRef(false);
  /** The first line stands two rows down, under the head of the lines. */
  const focusFirstLine = () => rowRef.current?.nextElementSibling?.nextElementSibling?.querySelector<HTMLInputElement>('input[data-column^="line-count"]')?.focus();
  useEffect(() => {
    if (!linesOpen || !focusLines.current) return;
    focusLines.current = false;
    focusFirstLine();
  }, [linesOpen]);
  const toLines = () => {
    if (linesOpen) { focusFirstLine(); return; }
    focusLines.current = true;
    onToggleLines(row.id);
  };
  return (
    <tr ref={rowRef} data-row={row.id} className={[open && 'exec-variation-open', open === 'gone' && 'exec-row-gone', progressOnly && 'exec-progress-only'].filter(Boolean).join(' ') || undefined}>
      <PostName row={row} note={note} lines={{ open: linesOpen, count: lines, label: `${labels.lines}: ${name}`, title: labels.lines, onToggle: () => onToggleLines(row.id) }} />
      <td className="oa-number" title={row.ofQuantity !== undefined ? `${formatDecimals(row.budgetQuantity, 0, 6) || '0'} ${labels.of(`${formatDecimals(row.ofQuantity, 0, 6)} ${row.unit}`.trim())}` : undefined}>{quantityText(row.budgetQuantity)}</td>
      <td className="exec-unit">{row.unit}</td>
      <td className="oa-number">{money(row.unitPrice)}</td>
      <td className="oa-number">{money(row.budgetAmount)}</td>
      {/* Without a budgeted quantity there is no share; then the quantity itself tells where the post stood. */}
      {showPrevious && <td className="oa-number" title={previousQuantity}>{previous === null ? previousQuantity : percentText(previous)}</td>}
      {calculated ? (
        <>
          <td className="oa-number exec-result">
            <button type="button" className="exec-to-lines" aria-label={`${labels.termQuantity}: ${name}, ${quantityText(row.term) || '0'} ${row.unit}. ${derivedTitle}`} title={derivedTitle} onClick={toLines}>{quantityText(row.term) || '0'}</button>
          </td>
          <td className="oa-number exec-result" title={derivedTitle}>{money(row.termAmount)}</td>
          <td className="oa-number exec-result exec-result--share" title={derivedTitle}>{percentText(progressOf(row))}</td>
          <td className="oa-number exec-result" title={derivedTitle}>{quantityText(row.toDate)}</td>
        </>
      ) : (<>
      <td className="exec-input" title={derivedTitle}>
        <EntryField value={tidy(row.term)} column="term" placeholder={row.unit} disabled={locked || derived} label={`${labels.termQuantity}: ${name}`}
          onCommit={(quantity) => onQuantity(row.id, 'term', quantity)} onClear={clear} />
      </td>
      <td className="exec-input" title={derivedTitle}>
        {/* An amount is stored as the quantity it buys; without a price there is nothing to convert. */}
        <EntryField value={termAmount} column="amount" placeholder={labels.symbol} disabled={locked || derived || row.unitPrice === 0}
          label={`${labels.amount}: ${name}`} onCommit={(amount) => onQuantity(row.id, 'term', amount / row.unitPrice)} />
      </td>
      <td className="exec-input exec-input--share" title={derivedTitle}>
        <EntryField value={percentValue(progressOf(row))} column="share" placeholder="%" disabled={locked || derived || row.budgetQuantity === 0} label={`${labels.share}: ${name}`}
          onCommit={(percent) => onQuantity(row.id, 'toDate', row.budgetQuantity * percent / 100)} onClear={clear} />
      </td>
      <td className="exec-input" title={derivedTitle}>
        <EntryField value={tidy(row.toDate)} column="toDate" placeholder={row.unit} disabled={locked || derived} label={`${labels.quantity}: ${name}`}
          onCommit={(quantity) => onQuantity(row.id, 'toDate', quantity)} onClear={clear} />
      </td>
      </>)}
      <td className="oa-number">{money(row.toDateAmount)}</td>
      <Remaining row={row} money={moneyKeepZero} overrun={labels.overrun} />
    </tr>
  );
// The statement is rebuilt after every entry; only the rows whose figures changed redraw.
}, (a, b) => a.money === b.money && a.moneyKeepZero === b.moneyKeepZero && a.labels === b.labels && a.showPrevious === b.showPrevious && a.locked === b.locked && a.progressOnly === b.progressOnly && a.onQuantity === b.onQuantity
  && a.lines === b.lines && a.linesOpen === b.linesOpen && a.open === b.open && a.note === b.note && a.onToggleLines === b.onToggleLines
  && (Object.keys(a.row) as (keyof ExecutionPostRow)[]).every(key => a.row[key] === b.row[key]));

/** A small padlock: on the tab of a locked term. */
const Padlock: React.FC = () => (
  <svg width="10" height="11" viewBox="0 0 10 11" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="1.5" y="5" width="7" height="5" rx="1" />
    <path d="M3 5V3.4a2 2 0 0 1 4 0V5" />
  </svg>
);

/** The chevron of the grid: one arrow that turns when the chapter is folded. */
const Chevron: React.FC = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="2,3 5,7 8,3" />
  </svg>
);

/**
 * Code and description of a post. Where a term is filled in, an arrow folds
 * out the measurement lines of the post in that term, darker when it has any,
 * and their number stands after the name, so a folded post tells it too;
 * elsewhere an empty slot keeps the text in line with the chapter above it.
 */
const PostName: React.FC<{
  row: ExecutionPostRow;
  /** The variation order that drops the post. */
  note?: string;
  lines?: { open: boolean; count: number; label: string; title: string; onToggle: () => void };
}> = ({ row, note, lines }) => (
  <>
    <td className="exec-code">{row.code}</td>
    <td className="exec-description" style={{ paddingInlineStart: 4 + row.depth * 16 }} title={row.description}>
      {lines ? (
        <button type="button" className={`grid-collapse-btn exec-lines-toggle${lines.open ? '' : ' is-collapsed'}${lines.count > 0 ? ' has-lines' : ''}`} aria-expanded={lines.open}
          aria-label={lines.label} title={lines.title} onClick={lines.onToggle}>
          <Chevron />
        </button>
      ) : <span className="grid-collapse-spacer" aria-hidden="true" />}
      {row.description}
      {lines && lines.count > 0 && <span className="exec-chapter-note">{`${lines.title}: ${lines.count}`}</span>}
      {note && <span className="exec-chapter-note">{note}</span>}
    </td>
  </>
);

/** Code and description of a chapter, with the button that folds its posts away. */
const ChapterName: React.FC<{ row: ExecutionChapterRow; colSpan?: number; collapsed: boolean; note?: string; onToggle: (id: string) => void }> = ({ row, colSpan, collapsed, note, onToggle }) => (
  <>
    <td className="exec-code">{row.code}</td>
    <td className="exec-description" style={{ paddingInlineStart: 4 + row.depth * 16 }} colSpan={colSpan} title={row.description}>
      <button type="button" className={`grid-collapse-btn${collapsed ? ' is-collapsed' : ''}`} aria-expanded={!collapsed}
        aria-label={[row.code, row.description].filter(Boolean).join(' ')} onClick={() => onToggle(row.id)}>
        <Chevron />
      </button>
      {row.description}
      {note && <span className="exec-chapter-note">{note}</span>}
    </td>
  </>
);

/**
 * The variation orders in a term: the note after the name of a row, the rows
 * that count for nothing (grey), and the dropped work with nothing left to
 * bill, where nothing is to be filled in.
 */
interface OrderMarks { notes: Map<string, string>; open: Set<string>; gone: Set<string>; dropped: Set<string> }
/** How a row reads that counts for nothing: grey, and struck through when its work was dropped. */
const openMark = (marks: OrderMarks, id: string): boolean | 'gone' => (marks.gone.has(id) ? 'gone' : marks.open.has(id));
type OrderNote = 'pending' | 'later' | 'agreed' | 'dropped' | 'droppedPart' | 'droppedQuantity' | 'dropPending';
const NOTE_KEYS: Record<OrderNote, string> = {
  pending: 'execution.orderPending', later: 'execution.orderLater', agreed: 'execution.orderAgreed', dropped: 'execution.orderDropped', droppedPart: 'execution.orderDroppedPart', droppedQuantity: 'execution.orderDroppedQuantity', dropPending: 'execution.orderDropPending',
};
const NO_MARKS: OrderMarks = { notes: new Map(), open: new Set(), gone: new Set(), dropped: new Set() };
function orderMarks(orders: readonly VariationOrder[], level: ContractLevel, rows: readonly ExecutionRow[], note: (key: OrderNote, name: string, quantity?: string) => string): OrderMarks {
  if (orders.length === 0) return NO_MARKS;
  const out = new Set(level.excluded);
  const agreed = new Set(level.approved);
  const counted = new Set(level.counted);
  // Dropped in part, or partly done before it was: the rest is work like any other.
  const kept = new Map(level.orderValues.map(order => [order.id, order.keptQuantity]));
  const partly = new Set(level.orderValues.filter(order => (order.keptQuantity ?? order.rest ?? 0) > 0).map(order => order.id));
  const gone = new Set<string>();
  const notes = new Map<string, string>();
  for (const order of orders) {
    const name = order.number.trim() || order.description.trim();
    // Agreed, but after this term: that is another reason than no agreement.
    const waits = (none: OrderNote): OrderNote => (order.approvedOn ? 'later' : none);
    if (order.droppedId) {
      const left = partly.has(order.id);
      if (counted.has(order.id) && !left) gone.add(order.droppedId);
      const row = rows.find(candidate => candidate.id === order.droppedId);
      if (left && kept.get(order.id) !== undefined && row?.kind === 'post') {
        // How much of it goes; of an order that drops nothing, only that it is agreed.
        const quantity = tidy((order.droppedOf ?? row.budgetQuantity) - kept.get(order.id)!);
        notes.set(order.droppedId, quantity > 0 ? note('droppedQuantity', name, `${formatDecimals(quantity, 0, 6)} ${row.unit}`.trim()) : note('agreed', name));
      } else notes.set(order.droppedId, note(counted.has(order.id) ? (left ? 'droppedPart' : 'dropped') : waits('dropPending'), name));
    } else if (order.chapterId && out.has(order.chapterId)) notes.set(order.chapterId, note(waits('pending'), name));
    else if (order.chapterId && agreed.has(order.chapterId)) notes.set(order.chapterId, note('agreed', name));
  }
  const below = (ids: ReadonlySet<string>) => [...ids, ...postsInChapters(rows, ids)];
  // Also in an open term before the agreement: the price agreed leaves nothing to bill there either.
  return { notes, open: new Set([...below(out), ...below(gone)]), gone: new Set(below(gone)), dropped: new Set(below(new Set([...gone, ...level.finished]))) };
}

/** Chapter: amounts only, since quantities of different posts do not add up; one percentage sets every post below it. */
const ChapterRow: React.FC<{
  row: ExecutionChapterRow;
  money: Money;
  moneyKeepZero: Money;
  collapsed: boolean;
  showPrevious: boolean;
  locked: boolean;
  progressOnly: boolean;
  shareLabel: string;
  overrun: string;
  /** The variation order the chapter belongs to, and whether it counts yet. */
  note?: string;
  open?: boolean | 'gone';
  onToggle: (id: string) => void;
  onShare: (chapterId: string, share: number) => void;
}> = ({ row, money, moneyKeepZero, collapsed, showPrevious, locked, progressOnly, shareLabel, overrun, note, open, onToggle, onShare }) => {
  const label = `${shareLabel}: ${[row.code, row.description].filter(Boolean).join(' ')}`;
  return (
    <tr data-row={row.id} className={`exec-chapter${open ? ' exec-variation-open' : ''}${open === 'gone' ? ' exec-row-gone' : ''}${progressOnly ? ' exec-progress-only' : ''}`}>
      <ChapterName row={row} colSpan={4} collapsed={collapsed} note={note} onToggle={onToggle} />
      <td className="oa-number">{money(row.budgetAmount)}</td>
      {showPrevious && <td className="oa-number">{percentText(previousShareOf(row))}</td>}
      <td />
      <td className="oa-number">{money(row.termAmount)}</td>
      <td className="exec-input exec-input--share">
        <EntryField value={percentValue(progressOf(row))} column="chapterShare" placeholder="%" disabled={locked || row.budgetAmount === 0} label={label} title={shareLabel}
          onCommit={(percent) => onShare(row.id, percent / 100)} onClear={() => undefined} />
      </td>
      <td />
      <td className="oa-number">{money(row.toDateAmount)}</td>
      <Remaining row={row} money={moneyKeepZero} overrun={overrun} />
    </tr>
  );
};

/** Every term next to the others, to read: who did what when, and where a figure came from. */
const TermsTable: React.FC<{
  overview: TermsOverview;
  /** The certificates of the terms, when the client pays in milestones; else null and the value of the work counts. */
  billed: readonly PaymentCertificate[] | null;
  terms: readonly ExecutionTerm[];
  numbers: readonly number[];
  collapsed: ReadonlySet<string>;
  money: Money;
  moneyKeepZero: Money;
  termTitle: (term: ExecutionTerm, number: number) => string;
  /** The button in the header that folds every chapter. */
  collapseAll: React.ReactNode;
  marks: OrderMarks;
  onToggle: (id: string) => void;
  onPick: (termId: string) => void;
}> = ({ overview, billed, terms, numbers, collapsed, money, moneyKeepZero, termTitle, collapseAll, marks, onToggle, onPick }) => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const rows = useMemo(() => visibleRows(overview.rows, 'all', collapsed), [overview.rows, collapsed]);
  const { level } = overview;
  // What each term bills, and all of them together.
  const termValues = billed ? billed.map(certificate => certificate.thisTerm) : overview.termValues;
  const toDate = billed ? billed[billed.length - 1].valueToDate : level.toDate;
  const overrun = t('execution.overrun');
  const amounts = (id: string) => terms.map((term, index) => <td key={term.id} className="oa-number">{money(overview.termAmounts.get(id)?.[index] ?? 0)}</td>);
  const tail = (row: ExecutionAmounts) => (
    <>
      <td className="oa-number">{money(row.toDateAmount)}</td>
      <td className="oa-number">{percentText(progressOf(row))}</td>
      <Remaining row={row} money={moneyKeepZero} overrun={overrun} />
    </>
  );
  return (
    <div className="exec-table-wrap">
      <table className="oa-table exec-table exec-terms">
        <thead>
          <tr>
            <th scope="col">{tr('columns.code')}</th>
            <th scope="col" className="exec-description-head">{collapseAll}{tr('columns.description')}</th>
            <th scope="col" className="oa-number">{t('execution.budgeted')}</th>
            {terms.map((term, index) => (
              <th key={term.id} scope="col" className="oa-number">
                <button type="button" className="exec-term-link" title={termTitle(term, numbers[index])} onClick={() => onPick(term.id)}>{t('execution.term', { number: numbers[index] })}</button>
              </th>
            ))}
            <th scope="col" className="oa-number">{t('execution.doneToDate')}</th>
            <th scope="col" className="oa-number">%</th>
            <th scope="col" className="oa-number">{t('execution.remaining')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.id} className={[row.kind === 'chapter' && 'exec-chapter', marks.open.has(row.id) && 'exec-variation-open', marks.gone.has(row.id) && 'exec-row-gone'].filter(Boolean).join(' ') || undefined}>
              {row.kind === 'chapter'
                ? <ChapterName row={row} collapsed={collapsed.has(row.id)} note={marks.notes.get(row.id)} onToggle={onToggle} />
                : <PostName row={row} note={marks.notes.get(row.id)} />}
              <td className="oa-number">{money(row.budgetAmount)}</td>
              {amounts(row.id)}
              {tail(row)}
            </tr>
          ))}
        </tbody>
        <tfoot className={level.variations ? 'exec-foot--split' : undefined}>
          <tr className={`exec-total${billed ? ' exec-total--progress' : ''}`}>
            <td />
            <td title={t('execution.tableBasis')}>{`${tr('columns.total')} · ${t('workspace.proposal.direct')}`}</td>
            <td className="oa-number">{moneyKeepZero(overview.totals.budgetAmount)}</td>
            {terms.map((term, index) => <td key={term.id} className="oa-number">{moneyKeepZero(overview.termTotals[index])}</td>)}
            {tail(overview.totals)}
          </tr>
          {/* With agreed variations the sum is spelled out as on the payment certificate. */}
          {level.variations !== 0 && (
            <>
              <tr className="exec-total exec-total--contract exec-total--base">
                <td />
                <td>{t('contractSumExclVat')}</td>
                <td className="oa-number">{moneyKeepZero(level.contractSum)}</td>
                <td colSpan={terms.length + 3} />
              </tr>
              <tr className="exec-total exec-total--contract exec-total--variations">
                <td />
                <td>{t('execution.variationsTotal')}</td>
                <td className="oa-number">{moneyKeepZero(level.variations)}</td>
                <td colSpan={terms.length + 3} />
              </tr>
            </>
          )}
          {/* The same line at the level the client pays at. */}
          <tr className="exec-total exec-total--contract">
            <td />
            <td>{t(level.variations ? 'execution.contractSumAfter' : 'contractSumExclVat')}</td>
            <td className="oa-number">{moneyKeepZero(level.sumAfter)}</td>
            {terms.map((term, index) => <td key={term.id} className="oa-number">{moneyKeepZero(termValues[index])}</td>)}
            <td className="oa-number">{moneyKeepZero(toDate)}</td>
            <td className="oa-number">{percentText(levelShare(level, toDate))}</td>
            <td className="oa-number">{moneyKeepZero(level.sumAfter - toDate)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
};

/** Share of the sum after changes that is done; null without a sum. */
const levelShare = (level: ContractLevel, value = level.toDate): number | null => (level.sumAfter !== 0 ? value / level.sumAfter : null);

const FILTERS: readonly PostFilter[] = ['all', 'notStarted', 'busy', 'done', 'over', 'thisTerm'];
const FILTER_KEYS: Record<PostFilter, string> = {
  all: 'execution.filterAll', notStarted: 'execution.filterNotStarted', busy: 'execution.filterBusy',
  done: 'execution.filterDone', over: 'execution.filterOver', thisTerm: 'execution.filterThisTerm',
};
const NO_IDS: ReadonlySet<string> = new Set();
const NO_LINES: readonly MeasurementLine[] = [];
/** The choice in the term picker that puts all terms next to each other. */
const ALL_TERMS = '*';

export const ExecutionView: React.FC = () => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const schedule = useAppStore(s => s.schedule);
  const items = useVariantItems();
  const money = useMoney();
  const moneyKeepZero = useMoney({ keepZero: true });
  const execution = useMemo(() => readExecution(schedule.execution), [schedule.execution]);
  const numbers = useMemo(() => termNumbers(execution), [execution]);

  // The term on screen; the latest one unless the user picked another.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const latest = execution.terms[execution.terms.length - 1] ?? null;
  const term = execution.terms.find(candidate => candidate.id === pickedId) ?? latest;
  const termId = term?.id ?? null;
  const termNumber = term ? numbers[execution.terms.indexOf(term)] : 0;
  // The report "Stand van het werk" opens on the term picked here; without a pick it follows the latest.
  useEffect(() => { useAppStore.getState().setReportTermId(pickedId); }, [pickedId]);
  // The first term has nothing before it, so its table leaves that column out.
  const showPrevious = !!term && execution.terms.indexOf(term) > 0;

  /** One term to fill in, or all terms next to each other to read. */
  const [mode, setMode] = useState<'entry' | 'terms'>('entry');
  /** Goes up when the variation orders are asked for: the panel then brings them into view. */
  const [showOrders, setShowOrders] = useState(0);
  /** Starts paying in milestones; set where the term is known. */
  const startByMilestones = useRef<() => void>(() => undefined);
  // The menu of a row (right click): drop it, or make it extra work. In a field the menu of the field itself comes.
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; rowId: string } | null>(null);
  const [orderRequest, setOrderRequest] = useState<OrderRequest | null>(null);
  const onRowMenu = useCallback((event: React.MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    const rowId = target.closest<HTMLElement>('tr[data-row]')?.dataset.row;
    if (!rowId || target.closest('input, select, textarea')) return;
    event.preventDefault();
    setRowMenu({ x: event.clientX, y: event.clientY, rowId });
  }, []);
  const closeRowMenu = useCallback(() => setRowMenu(null), []);
  const rowMenuOf = (menu: { x: number; y: number; rowId: string }) => {
    const row = statement.rows.find(candidate => candidate.id === menu.rowId);
    if (!row) return null;
    // Work belongs to one order: a row that is in one already has nothing to choose.
    const inOrder = rowsOfOrders(statement.rows, execution.variations ?? []).has(row.id);
    // Extra work is a chapter that came after the contract: one that was in the contract is not offered as such.
    const ofContract = contractChapters(statement.rows, execution.baseline).has(row.id);
    const ask = (kind: OrderRequest['kind']) => setOrderRequest(before => ({ id: (before?.id ?? 0) + 1, kind, rowId: row.id }));
    return (
      <RowMenu x={menu.x} y={menu.y} label={[row.code, row.description].filter(Boolean).join(' ')} onClose={closeRowMenu} items={[
        { label: t('execution.dropRow'), disabled: inOrder, onClick: () => ask('drop') },
        ...(row.kind === 'chapter' && !ofContract ? [{ label: t('execution.rowAsExtra'), disabled: inOrder, onClick: () => ask('extra') }] : []),
        { label: t('execution.addMoreWork'), onClick: () => ask('add') },
      ]} />
    );
  };
  // Name and period of a term are set once; they sit in a small panel under the tab of the term.
  const [editing, setEditing] = useState(false);
  const viewRef = useRef<HTMLDivElement>(null);
  const activeTabRef = useRef<HTMLButtonElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  /** Set when the panel is opened by hand: then the name field gets the focus. */
  const focusName = useRef(false);
  const openDetails = () => { focusName.current = true; setEditing(true); };
  /** A field you were typing in stores its text before the panel goes. */
  const closeDetails = useCallback(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest('.exec-popover')) active.blur();
    setEditing(false);
  }, []);
  useEffect(() => {
    if (!editing) return undefined;
    const outside = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target?.closest?.('.exec-popover') && !activeTabRef.current?.contains(target)) closeDetails();
    };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [editing, closeDetails]);
  // The chosen tab stays in view when the row of tabs is longer than the pane; the panel hangs under it.
  const [panelPlace, setPanelPlace] = useState({ top: 0, start: 0 });
  useLayoutEffect(() => {
    const tab = activeTabRef.current;
    const view = viewRef.current;
    if (!tab || !view) return;
    tab.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (!editing) return;
    const tabBox = tab.getBoundingClientRect();
    const viewBox = view.getBoundingClientRect();
    const rtl = getComputedStyle(view).direction === 'rtl';
    const start = Math.round(rtl ? viewBox.right - tabBox.right : tabBox.left - viewBox.left);
    // Not past the far edge of the pane: the panel is about 340px wide at most.
    setPanelPlace({ top: Math.round(tabBox.bottom - viewBox.top), start: Math.max(0, Math.min(start, Math.round(viewBox.width) - 340)) });
  }, [editing, termId, mode]);
  const [filter, setFilter] = useState<PostFilter>('all');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(NO_IDS);
  // Posts filled in under the current filter stay on screen, also when they no longer pass it.
  const [kept, setKept] = useState<ReadonlySet<string>>(NO_IDS);
  useEffect(() => { setKept(NO_IDS); }, [filter, termId]);
  // The posts whose measurement lines of this term are folded out.
  const [openLines, setOpenLines] = useState<ReadonlySet<string>>(NO_IDS);
  useEffect(() => { setOpenLines(NO_IDS); }, [termId]);

  const statement = useMemo(() => buildExecutionStatement(items, execution, termId), [items, execution, termId]);
  // Without an agreed sum: the total excl. VAT the header of the estimate shows, rounding and all markups included.
  const todaySum = effectiveContractSum(schedule.contract, estimateTotals(items).excl);
  // That total holds the chapters of the variation orders too; an agreed sum does not.
  const estimated = readContractInfo(schedule.contract).contractSum === null;
  const overview = useMemo(() => (mode === 'terms' ? buildTermsOverview(items, execution, todaySum, estimated) : null), [mode, items, execution, todaySum, estimated]);
  // A locked term counts with what it kept; an open one with the contract laid down, or the sum of today.
  const level = useMemo(() => contractLevel(execution, termId, statement, todaySum, estimated), [execution, termId, statement, todaySum, estimated]);
  // What the terms before this one came to; the rest of the value is of this term, as on its certificate.
  const previousLevel = useMemo(() => {
    const index = execution.terms.findIndex(candidate => candidate.id === termId);
    if (index < 1) return null;
    const previous = execution.terms[index - 1].id;
    return contractLevel(execution, previous, buildExecutionStatement(items, execution, previous), todaySum, estimated);
  }, [items, execution, termId, todaySum, estimated]);
  const before = previousLevel?.toDate ?? 0;
  const certificate = useMemo(() => (mode === 'entry' && termId ? buildPaymentCertificate(items, execution, termId, paymentTermsOf(schedule.contract, items), currencyDigits(schedule.currency)) : null),
    [mode, items, execution, termId, schedule.contract, schedule.currency]);
  // Paid in milestones the terms come to what their certificates say, not to the state of the work.
  const billedTerms = useMemo(() => (mode === 'terms' && execution.terms.some(candidate => termMilestones(execution, candidate.id))
    ? execution.terms.map(candidate => buildPaymentCertificate(items, execution, candidate.id, paymentTermsOf(schedule.contract, items), currencyDigits(schedule.currency))!) : null),
  [mode, items, execution, schedule.contract, schedule.currency]);
  // Extra work with a chapter of its own is paid by what is filled in there, also next to milestones.
  const paidChapters = useMemo(() => {
    const own = new Set((execution.variations ?? []).filter(order => order.chapterId && level.counted.includes(order.id)).map(order => order.chapterId!));
    const found = new Set<string>();
    let inside: number | null = null;
    for (const row of statement.rows) {
      if (inside !== null && row.depth <= inside) inside = null;
      if (inside === null && own.has(row.id)) inside = row.depth;
      if (inside !== null) found.add(row.id);
    }
    return found;
  }, [execution.variations, level.counted, statement.rows]);
  const markNote = useCallback((key: OrderNote, name: string, quantity?: string) => t(NOTE_KEYS[key], { number: name, quantity }), [t]);
  const marks = useMemo(() => orderMarks(execution.variations ?? [], level, statement.rows, markNote), [execution.variations, level, statement.rows, markNote]);
  const overviewMarks = useMemo(() => (overview ? orderMarks(execution.variations ?? [], overview.level, overview.rows, markNote) : NO_MARKS), [execution.variations, overview, markNote]);
  // The orders stand as they are now: on the estimate of today, every agreed order counted, also when the latest term is locked.
  const now = useMemo(() => {
    if (mode !== 'entry' || !termId || isFrozen(execution, termId)) return null;
    const live = buildExecutionStatement(items, execution, null);
    return { statement: live, level: contractLevel(execution, null, live, todaySum, estimated) };
  }, [mode, termId, items, execution, todaySum, estimated]);
  /** The level with another list of orders: a chapter that becomes an order leaves the contract work, and the factor moves. */
  const levelFor = useCallback((orders: VariationOrder[]) => (now ? contractLevel({ ...execution, variations: orders }, null, now.statement, todaySum, estimated) : level),
    [now, execution, todaySum, estimated, level]);
  const locked = term?.locked;
  // Locked, or below a locked term: to read.
  const frozen = isFrozen(execution, termId);
  // What there is to do in this term: the work that agreed orders dropped is out of it.
  const todo = useMemo(() => withoutDropped(statement, level), [statement, level]);
  const rows = useMemo(() => visibleRows(todo.rows, filter, collapsed, kept), [todo.rows, filter, collapsed, kept]);
  const counts = useMemo(() => filterCounts(todo.rows), [todo.rows]);
  const chapterIds = useMemo(() => statement.rows.filter(row => row.kind === 'chapter').map(row => row.id), [statement.rows]);
  const allCollapsed = chapterIds.length > 0 && chapterIds.every(id => collapsed.has(id));

  // The entry handlers keep one identity (rows redraw only when their figures change), so they read the latest through refs.
  const termIdRef = useRef(termId);
  termIdRef.current = termId;
  const statementRef = useRef<ExecutionStatement>(todo);
  statementRef.current = todo;
  const droppedRef = useRef(marks.dropped);
  droppedRef.current = marks.dropped;
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const keep = useCallback((ids: string[]) => {
    if (filterRef.current !== 'all') setKept(before => new Set([...before, ...ids]));
  }, []);

  const onQuantity = useCallback((itemId: string, kind: QuantityKind, quantity: number) => {
    const currentTermId = termIdRef.current;
    if (!currentTermId) return;
    const data = storedExecution();
    const index = data.terms.findIndex(candidate => candidate.id === currentTermId);
    if (index < 0 || isFrozen(data, currentTermId)) return;
    // A stand up to this term is stored as what this term adds to the earlier ones.
    const previous = data.terms.slice(0, index).reduce((sum, earlier) => sum + (earlier.quantities[itemId] ?? 0), 0);
    const next = tidy(kind === 'toDate' ? quantity - previous : quantity);
    // Enter commits and then moves focus, which commits once more: one step, not two.
    if (next === (data.terms[index].quantities[itemId] ?? 0)) return;
    keep([itemId]);
    commitExecution(setTermQuantities(data, currentTermId, { [itemId]: next }));
  }, [keep]);

  /** Every post below a chapter to one share complete, as one step. */
  const onShare = useCallback((chapterId: string, share: number) => {
    const currentTermId = termIdRef.current;
    const data = storedExecution();
    const current = data.terms.find(candidate => candidate.id === currentTermId);
    if (!currentTermId || !current || isFrozen(data, currentTermId)) return;
    const entries = shareEntries(postsUnder(statementRef.current.rows, chapterId), share, current.quantities, tidy);
    // A post with measurement lines follows its lines; on dropped work nothing is filled in.
    for (const id of Object.keys(entries)) if (current.lines?.[id] || droppedRef.current.has(id)) delete entries[id];
    if (Object.keys(entries).length === 0) return;
    keep(Object.keys(entries));
    commitExecution(setTermQuantities(data, currentTermId, entries));
  }, [keep]);

  const onToggle = useCallback((id: string) => {
    setCollapsed(before => { const next = new Set(before); if (!next.delete(id)) next.add(id); return next; });
  }, []);

  const onToggleLines = useCallback((id: string) => {
    setOpenLines(before => { const next = new Set(before); if (!next.delete(id)) next.add(id); return next; });
  }, []);
  /** The measurement lines of a post in this term, as one step; their sum is what the term books on the post. */
  const onLines = useCallback((itemId: string, lines: MeasurementLine[]) => {
    const currentTermId = termIdRef.current;
    const data = storedExecution();
    if (!currentTermId || isFrozen(data, currentTermId)) return;
    keep([itemId]);
    commitExecution(setTermLines(data, currentTermId, itemId, lines, measurementDecimalsOf(useAppStore.getState().schedule)));
  }, [keep]);

  const newTerm = () => {
    const id = crypto.randomUUID();
    const data = storedExecution();
    commitExecution(addTerm(data, id, nextPeriod(data, localIsoDate())));
    setPickedId(id);
    setMode('entry');
    // A new term starts with its name and period.
    openDetails();
  };
  const deleteTerm = () => {
    if (!term || !window.confirm(t('execution.removeTermConfirm', { number: termNumber }))) return;
    commitExecution(removeTerm(storedExecution(), term.id));
    setPickedId(null);
    setEditing(false);
  };
  /** Locks the term with the estimate of this moment; earlier terms that are still open go with it, after a question. */
  const lock = () => {
    if (!term) return;
    const data = storedExecution();
    if (openBefore(data, term.id) > 0 && !window.confirm(t('execution.lockEarlierConfirm'))) return;
    // Milestones that do not add up to the contract sum bill too little or too much in the end.
    const divided = milestonesTotal(termMilestones(data, term.id) ?? undefined);
    if (termMilestones(data, term.id) && Math.abs(divided - 100) >= 0.005 && !window.confirm(t('execution.milestonesNotWhole', { percent: formatDecimals(divided, 0, 2) || '0' }))) return;
    commitExecution(lockTerm(data, term.id, items, paymentTermsOf(schedule.contract, items), localIsoDate()));
  };
  /** Opening a term again drops the prices kept with it, so it asks first. */
  const unlock = () => {
    if (!term || !window.confirm(t('execution.unlockConfirm', { number: termNumber }))) return;
    commitExecution(unlockTerm(storedExecution(), term.id));
  };
  useEffect(() => {
    if (!editing || !focusName.current) return;
    focusName.current = false;
    nameRef.current?.focus();
  }, [editing, termId]);

  // The name is stored when you leave the field, so typing is one undo step.
  const [description, setDescription] = useState(term?.description ?? '');
  useEffect(() => { setDescription(term?.description ?? ''); }, [term?.id, term?.description]);
  const commitDescription = () => {
    if (term && description !== term.description) commitExecution(updateTerm(storedExecution(), term.id, { description }));
  };

  const doneGroup = t('execution.doneToDate');
  const labels = useMemo<RowLabels>(
    () => ({
      share: `${doneGroup}, %`, quantity: `${doneGroup}, ${tr('columns.quantity')}`, termQuantity: `${t('execution.thisTerm')}, ${tr('columns.quantity')}`,
      amount: `${t('execution.thisTerm')}, ${tr('columns.amount')}`, overrun: t('execution.overrun'),
      symbol: currencySymbol(schedule.currency), digits: currencyDigits(schedule.currency),
      lines: t('workspace.origin.kind.measurement'), linesSum: (count: number) => t('workspace.origin.measurement', { count }), of: (quantity: string) => t('execution.dropOf', { quantity }),
    }),
    [t, tr, doneGroup, schedule.currency],
  );

  // "Termijn 2 · 1 okt 2026 – 31 okt 2026 · ruwbouw": the number alone does not say which month it is.
  const locale = getNumberLocale();
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }), [locale]);
  const periodText = (candidate: ExecutionTerm) => {
    const start = parseLocalIsoDate(candidate.periodStart);
    const end = parseLocalIsoDate(candidate.periodEnd);
    if (start && end) return `${dateFormat.format(start)} – ${dateFormat.format(end)}`;
    if (end) return t('execution.periodUpTo', { date: dateFormat.format(end) });
    return start ? t('execution.periodFromOnly', { date: dateFormat.format(start) }) : '';
  };
  const periodAndName = (candidate: ExecutionTerm) => [periodText(candidate), candidate.description.trim()].filter(Boolean).join(' · ');
  const termLabel = (candidate: ExecutionTerm, number: number) => [t('execution.term', { number }), periodAndName(candidate)].filter(Boolean).join(' · ');
  // A tab that is not chosen names only its month ("okt 2026"), so many terms fit in the row.
  const monthFormat = useMemo(() => new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric' }), [locale]);
  const monthText = (candidate: ExecutionTerm) => {
    const day = parseLocalIsoDate(candidate.periodEnd) ?? parseLocalIsoDate(candidate.periodStart);
    return day ? monthFormat.format(day) : '';
  };

  const reversed = !!term && periodReversed(term);
  const overlaps = !!term && !reversed && periodOverlapsEarlier(execution, term.id);
  // A period that is wrong brings its fields on screen, so the warning has something to point at.
  useEffect(() => { if (reversed || overlaps) setEditing(true); }, [reversed, overlaps]);

  const pick = (value: string) => {
    if (value === ALL_TERMS) { setMode('terms'); setEditing(false); return; }
    setPickedId(value);
    setMode('entry');
  };

  const toggleDetails = () => (editing ? closeDetails() : openDetails());
  /** The arrow keys walk the tabs, as in any row of tabs. */
  const onTabKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
    const at = tabs.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    const forward = (e.key === 'ArrowRight') !== (getComputedStyle(e.currentTarget).direction === 'rtl');
    tabs[(at + (forward ? 1 : -1) + tabs.length) % tabs.length].focus();
  };

  const detailsLabel = t('execution.termDetails');
  // Without a term the overview is what is open: it says what a term is.
  const overviewOpen = mode === 'terms' || !term;
  // The terms are the tabs of the table; the first tab puts them all next to each other.
  const tabs = (
    <div className="exec-tabs">
      <div className="exec-tablist" role="tablist" aria-label={t('execution.termPicker')} onKeyDown={onTabKey}>
        <button type="button" role="tab" className="exec-tab" aria-selected={overviewOpen} tabIndex={overviewOpen ? 0 : -1} onClick={() => pick(ALL_TERMS)}>
          <span className="exec-tab-name">{t('execution.viewAllTerms')}</span>
        </button>
        {execution.terms.map((candidate, index) => {
          const label = [termLabel(candidate, numbers[index]), candidate.locked && t('execution.lockedTab')].filter(Boolean).join(' · ');
          const name = <span className="exec-tab-name">{candidate.locked && <Padlock />}{t('execution.term', { number: numbers[index] })}</span>;
          if (mode !== 'entry' || candidate.id !== termId) {
            const month = monthText(candidate);
            return (
              <button key={candidate.id} type="button" role="tab" className="exec-tab" aria-selected={false} aria-label={label} title={label} tabIndex={-1} onClick={() => pick(candidate.id)}>
                {name}{month && <span className="exec-tab-period">{month}</span>}
              </button>
            );
          }
          // The chosen tab tells the whole period and the name; a click on it opens them to change.
          const detail = periodAndName(candidate);
          return (
            <button key={candidate.id} ref={activeTabRef} type="button" role="tab" className="exec-tab" aria-selected aria-label={label} title={detailsLabel}
              aria-haspopup="dialog" aria-expanded={editing} tabIndex={0} onClick={toggleDetails}>
              {name}{detail && <span className="exec-tab-period">{detail}</span>}<Chevron />
            </button>
          );
        })}
      </div>
      <button type="button" className="exec-tab exec-tab-new" onClick={newTerm}>{t('execution.addTerm')}</button>
    </div>
  );
  // How the client pays is settled with the first locked term: another way after it could turn a term negative.
  const payByFixed = execution.terms.some(candidate => candidate.locked);
  // Paying in milestones starts next to the buttons that add an order; once in use they are a block of their own.
  const startMilestones = mode === 'entry' && term && !frozen && !payByFixed && !termMilestones(execution, term.id) && (
    <button type="button" className="oa-button oa-button--quiet oa-button--compact exec-add exec-milestones-start" title={`${t('execution.howPaid')} ${t('execution.payInParts')}`} onClick={() => startByMilestones.current()}>
      {t(execution.milestones?.length ? 'execution.milestonesUse' : 'execution.milestoneAdd')}
    </button>
  );
  // The orders stand as they are now; a term that can no longer change shows the ones it counted.
  const hasOrders = !frozen || level.counted.length > 0;
  const orders = mode === 'entry' && term && hasOrders && (
    <VariationsList execution={execution} at={execution.terms.indexOf(term)} frozen={frozen} counted={level.counted} numbers={numbers} statement={now?.statement ?? statement} level={now?.level ?? level} termLevel={level} previousLevel={previousLevel} termRows={statement.rows} byMilestones={!!termMilestones(execution, term.id)} showPrevious={showPrevious} showOrders={showOrders} request={orderRequest} more={startMilestones} levelFor={levelFor} money={moneyKeepZero}
      onVariations={(next) => commitExecution(setVariations(storedExecution(), next))}
      onShare={(orderId, share) => commitExecution(setOrderShare(storedExecution(), term.id, orderId, share))} />
  );

  if (!term) {
    return (
      <div className="exec-view" ref={viewRef} onKeyDown={onChoiceKeys}>
        {tabs}
        <div className="oa-empty exec-empty">
          <p>{t('execution.intro')}</p>
          <button className="oa-button oa-button--primary" onClick={newTerm}>{t('execution.addTerm')}</button>
        </div>
      </div>
    );
  }

  const posts = counts.all > 0;
  const earlier = term !== latest;
  const unlockable = canUnlock(execution, term.id);
  const lockedDay = parseLocalIsoDate(locked?.date);
  const lockedDate = lockedDay ? dateFormat.format(lockedDay) : '';
  // More done than agreed bills more than the sum after changes; with milestones the certificate counts those instead.
  const milestoneBasis = termMilestones(execution, termId);
  const progressOnly = (rowId: string) => !!milestoneBasis && !paidChapters.has(rowId);
  /** The line of the contract sum: with milestones in this term or one before it, what the certificates come to; else the value of the work. */
  const billed = certificate && execution.terms.slice(0, execution.terms.indexOf(term) + 1).some(candidate => termMilestones(execution, candidate.id))
    ? { before: certificate.previous, toDate: certificate.valueToDate } : { before, toDate: level.toDate };
  const overContract = level.sumAfter > 0 && level.toDate - level.sumAfter > 0.005 && !milestoneBasis;
  // With milestones the table still decides about extra work with a chapter of its own.
  const paidByTable = (execution.variations ?? []).filter(order => order.chapterId && level.counted.includes(order.id)).map(order => order.number.trim() || order.description.trim()).filter(Boolean).join(', ');
  const deviationCount = frozen ? 0 : contractDeviations(execution, statement).length;
  /** The report of this term; it follows the term picked here. */
  const openCertificate = () => {
    const state = useAppStore.getState();
    state.setReportTermId(term.id);
    state.setReportView(PAYMENT_CERTIFICATE_VIEW);
    state.setActiveContentTab('rapport');
  };
  /** By the state of the work, or in fixed parts; the choice for parts brings the first one along. */
  const payBy = (by: 'work' | 'milestones') => {
    const data = storedExecution();
    if (data.terms.some(candidate => candidate.locked)) return;
    // The choice is about the whole project: another term that is still open is worth something else after it.
    if (data.terms.some(other => other.id !== term.id && !isFrozen(data, other.id)) && !window.confirm(t('execution.payByConfirm'))) return;
    const ready = by === 'milestones' && !data.milestones?.length ? setMilestones(data, [{ id: crypto.randomUUID(), description: '', percent: 0 }]) : data;
    commitExecution(setSettleBy(ready, by));
  };
  startByMilestones.current = () => payBy('milestones');
  const milestoneRows = (
    <MilestoneRows key={term.id} execution={execution} term={term} numbers={numbers} contractSum={level.contractSum} showPrevious={showPrevious} paidByTable={paidByTable} payByFixed={payByFixed} money={moneyKeepZero}
      onMilestones={(milestones) => commitExecution(setMilestones(storedExecution(), milestones))}
      onReach={(milestoneId, reached) => commitExecution(reachMilestone(storedExecution(), milestoneId, reached ? term.id : null))}
      onPayBy={payBy} />
  );
  const contractHelp = milestoneBasis ? undefined : t('execution.valueOfWorkHelp', { amount: moneyKeepZero(level.contractSum) });
  const shareLabel = t('execution.shareBelow');
  const totalLabel = `${tr('columns.total')} · ${t('workspace.proposal.direct')}`;
  const collapseLabel = t(allCollapsed ? 'execution.expandAll' : 'execution.collapseAll');
  // In the header of the description column, where the chevrons of the chapters are.
  const collapseButton = chapterIds.length > 0 && (
    <button type="button" className={`grid-collapse-btn${allCollapsed ? ' is-collapsed' : ''}`} aria-expanded={!allCollapsed} aria-label={collapseLabel} title={collapseLabel}
      onClick={() => setCollapsed(allCollapsed ? NO_IDS : new Set(chapterIds))}>
      <Chevron />
    </button>
  );
  return (
    // The keys of the panel come by here too: it is drawn elsewhere on screen, not elsewhere in the view.
    <div className="exec-view" ref={viewRef} onKeyDown={onChoiceKeys}>
      {tabs}

      {mode === 'entry' && editing && (
        <div className="exec-popover" style={{ top: panelPlace.top, insetInlineStart: panelPlace.start }} role="dialog" data-help-topic="execution"
          aria-label={`${t('execution.term', { number: termNumber })} · ${detailsLabel}`}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            closeDetails();
            activeTabRef.current?.focus();
          }}>
          <label className="exec-popover-field">
            <span>{t('execution.termName')}</span>
            <input ref={nameRef} className="oa-field oa-field--compact" value={description} disabled={frozen} onChange={(e) => setDescription(e.target.value)} onBlur={commitDescription}
              onKeyDown={(e) => { if (e.key === 'Enter' || isSaveKey(e)) commitDescription(); }} />
          </label>
          {/* The period the term covers; its last day is the day the work was surveyed. */}
          <DateField key={`${term.id}-from`} label={t('execution.periodFrom')} value={term.periodStart} max={term.periodEnd} invalid={reversed || overlaps} disabled={frozen}
            onCommit={(value) => commitExecution(updateTerm(storedExecution(), term.id, { periodStart: value }))} />
          <DateField key={`${term.id}-to`} label={t('execution.periodTo')} value={term.periodEnd} min={term.periodStart} invalid={reversed} disabled={frozen}
            onCommit={(value) => commitExecution(updateTerm(storedExecution(), term.id, { periodEnd: value }))} />
          <div className="exec-popover-actions">
            {/* A locked term is opened again before anything else can happen to it. */}
            {frozen
              ? <span />
              : <button type="button" className="oa-button oa-button--quiet oa-button--compact exec-delete" onClick={deleteTerm}>{t('execution.removeTerm')}</button>}
            <button type="button" className="oa-button oa-button--compact" onClick={closeDetails}>{t('close')}</button>
          </div>
        </div>
      )}

      {mode === 'entry' && (earlier || frozen || reversed || overlaps || statement.missing > 0 || overContract || deviationCount > 0) && (
        <div className="exec-warnings" role="status">
          {locked && (
            <p>
              {t('execution.lockedOn', { date: lockedDate })}
              <button type="button" className="oa-button oa-button--quiet oa-button--compact" disabled={!unlockable} title={unlockable ? undefined : t('execution.unlockLaterFirst')} onClick={unlock}>{t('execution.unlock')}</button>
            </p>
          )}
          {frozen && !locked && <p>{t('execution.unlockLaterFirst')}</p>}
          {earlier && !locked && (
            <p>
              {t('execution.earlierTerm')}
              <button type="button" className="oa-button oa-button--quiet oa-button--compact" onClick={() => setPickedId(null)}>{t('execution.toLatestTerm')}</button>
            </p>
          )}
          {reversed && <p>{t('execution.periodReversed')}</p>}
          {overlaps && <p>{t('execution.periodOverlap')}</p>}
          {statement.missing > 0 && <p>{t('execution.missingPosts', { number: statement.missing })}</p>}
          {overContract && <p>{t('execution.overContract', { percent: percentText(levelShare(level)) })}</p>}
          {deviationCount > 0 && (
            <p>
              {t('execution.deviations', { count: deviationCount })}
              <button type="button" className="oa-button oa-button--quiet oa-button--compact" onClick={() => setShowOrders(count => count + 1)}>{t('execution.variations')}</button>
            </p>
          )}
        </div>
      )}

      {!posts ? <p className="oa-empty exec-empty">{t('execution.noPosts')}</p> : mode === 'terms' && overview ? (
        <TermsTable overview={overview} billed={billedTerms} terms={execution.terms} numbers={numbers} collapsed={collapsed} marks={overviewMarks}
          money={money} moneyKeepZero={moneyKeepZero} termTitle={termLabel} collapseAll={collapseButton} onToggle={onToggle} onPick={pick} />
      ) : (
        <>
        <div className="exec-table-wrap">
          <table className="oa-table exec-table">
            <thead>
              <tr className="exec-groups">
                {/* Which posts to show: in the corner of the head, above the column it filters. */}
                <td colSpan={2} className="exec-corner">
                  <select className="oa-field oa-field--compact exec-filter" aria-label={t('execution.show')} value={filter} onChange={(e) => setFilter(e.target.value as PostFilter)}>
                    {FILTERS.map(choice => <option key={choice} value={choice}>{`${t(FILTER_KEYS[choice])} (${counts[choice]})`}</option>)}
                  </select>
                </td>
                <th colSpan={4} scope="colgroup">{t('execution.budgeted')}</th>
                {showPrevious && <th scope="colgroup">{t('execution.previous')}</th>}
                <th colSpan={2} scope="colgroup">{t('execution.thisTerm')}</th>
                <th colSpan={3} scope="colgroup">{doneGroup}</th>
                <th scope="colgroup">{t('execution.remaining')}</th>
              </tr>
              <tr>
                <th scope="col">{tr('columns.code')}</th>
                <th scope="col" className="exec-description-head">{collapseButton}{tr('columns.description')}</th>
                <th scope="col" className="oa-number" title={tr('columns.quantity')}>{tr('columns.quantityShort')}</th>
                <th scope="col" title={tr('columns.unit')}>{tr('columns.unitShort')}</th>
                <th scope="col" className="oa-number" title={tr('columns.unitPrice')}>{tr('columns.unitPriceShort')}</th>
                <th scope="col" className="oa-number">{tr('columns.amount')}</th>
                {showPrevious && <th scope="col" className="oa-number">%</th>}
                <th scope="col" className="oa-number" title={tr('columns.quantity')}>{tr('columns.quantityShort')}</th>
                <th scope="col" className="oa-number">{tr('columns.amount')}</th>
                <th scope="col" className="oa-number">%</th>
                <th scope="col" className="oa-number" title={tr('columns.quantity')}>{tr('columns.quantityShort')}</th>
                <th scope="col" className="oa-number">{tr('columns.amount')}</th>
                <th scope="col" className="oa-number">{tr('columns.amount')}</th>
              </tr>
            </thead>
            {/* A fresh body per term and per number notation: no field keeps text typed for another one. */}
            <tbody key={`${term.id}${decimalSeparator()}`} onContextMenu={frozen ? undefined : onRowMenu}>
              {rows.length === 0 && <tr><td colSpan={showPrevious ? 13 : 12} className="exec-nothing">{t('execution.noMatches')}</td></tr>}
              {rows.map(row => row.kind === 'chapter'
                ? <ChapterRow key={row.id} row={row} money={money} moneyKeepZero={moneyKeepZero} collapsed={collapsed.has(row.id)} showPrevious={showPrevious} locked={frozen || marks.dropped.has(row.id)} progressOnly={progressOnly(row.id)} shareLabel={shareLabel}
                    overrun={labels.overrun} note={marks.notes.get(row.id)} open={openMark(marks, row.id)} onToggle={onToggle} onShare={onShare} />
                : (
                  <React.Fragment key={row.id}>
                    <PostRow row={row} money={money} moneyKeepZero={moneyKeepZero} labels={labels} showPrevious={showPrevious} locked={frozen || marks.dropped.has(row.id)} progressOnly={progressOnly(row.id)} open={openMark(marks, row.id)} note={marks.notes.get(row.id)} onQuantity={onQuantity}
                      lines={term.lines?.[row.id]?.length ?? 0} linesOpen={openLines.has(row.id)} onToggleLines={onToggleLines} />
                    {openLines.has(row.id) && (
                      <TermLinesRow itemId={row.id} lines={term.lines?.[row.id] ?? NO_LINES} colSpan={showPrevious ? 12 : 11} depth={row.depth} unit={row.unit}
                        name={[row.code, row.description].filter(Boolean).join(' ')} termQuantity={row.term} decimals={measurementDecimalsOf(schedule)} disabled={frozen || marks.dropped.has(row.id)} onLines={onLines} />
                    )}
                  </React.Fragment>
                ))}
            </tbody>
            {/* The variation orders: rows of their own under the posts. */}
            {orders}
            {/* The milestones the client pays in: a block of their own after the orders. Not in use, they are a button in the row that adds an order. */}
            {mode === 'entry' && milestoneRows}
            <tfoot>
              <tr className={`exec-total${milestoneBasis ? ' exec-total--progress' : ''}`}>
                <td />
                <td colSpan={4} title={t('execution.tableBasis')}>{totalLabel}</td>
                <td className="oa-number">{moneyKeepZero(todo.totals.budgetAmount)}</td>
                {showPrevious && <td className="oa-number">{percentText(previousShareOf(todo.totals))}</td>}
                <td />
                <td className="oa-number">{moneyKeepZero(todo.totals.termAmount)}</td>
                <td className="oa-number">{percentText(progressOf(todo.totals)) || '0%'}</td>
                <td />
                <td className="oa-number">{moneyKeepZero(todo.totals.toDateAmount)}</td>
                <Remaining row={todo.totals} money={moneyKeepZero} overrun={labels.overrun} />
              </tr>
              {/* The same line at the level the client pays at: the contract sum holds the markups. */}
              <tr className="exec-total exec-total--contract">
                <td />
                <td colSpan={4} title={contractHelp}>{t(level.variations ? 'execution.contractSumAfter' : 'contractSumExclVat')}</td>
                <td className="oa-number">{moneyKeepZero(level.sumAfter)}</td>
                {showPrevious && <td className="oa-number">{percentText(levelShare(level, billed.before))}</td>}
                <td />
                <td className="oa-number">{moneyKeepZero(billed.toDate - billed.before)}</td>
                <td className="oa-number">{percentText(levelShare(level, billed.toDate)) || '0%'}</td>
                <td />
                <td className="oa-number">{moneyKeepZero(billed.toDate)}</td>
                <td className="oa-number">{moneyKeepZero(level.sumAfter - billed.toDate)}</td>
              </tr>
            </tfoot>
          </table>
          {rowMenu && !frozen && rowMenuOf(rowMenu)}
        </div>
        {certificate && (
          <TermPanel key={term.id} execution={execution} term={term} title={t('execution.term', { number: termNumber })} subtitle={periodAndName(term)} certificate={certificate} workShare={levelShare(level)} estimated={estimated}
            blocked={locked ? (unlockable ? '' : t('execution.unlockLaterFirst')) : frozen ? t('execution.unlockLaterFirst') : ''} money={moneyKeepZero}
            onOpenCertificate={openCertificate} onLock={lock} onUnlock={unlock} />
        )}
        </>
      )}
    </div>
  );
};
