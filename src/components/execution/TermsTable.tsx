import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { localStore } from '@/utils/browserStorage';
import { formatDecimals } from '@/utils/formatting';
import {
  postsUnder, progressOf, termMilestones, visibleRows,
  type ExecutionAmounts, type ExecutionChapterRow, type ExecutionPostRow, type ExecutionRow, type ExecutionStatement, type TermsOverview,
} from '@/services/execution/executionStatement';
import { countsFrom, isLessWork, orderAmount, splitPost, type ContractLevel } from '@/services/execution/variations';
import type { PaymentCertificate } from '@/services/execution/paymentCertificate';
import type { ExecutionData, ExecutionTerm, OrderValue, PaymentMilestone, VariationOrder } from '@/types/costModel';

/**
 * All terms next to each other, to read (issue #46): the posts of the
 * estimate, the variation orders and the milestones, each with what every term
 * did or billed of it, in the order of the table of one term.
 *
 * The posts are direct costs, the orders and milestones are at the level the
 * client pays at. The foot brings the two together: what each term billed of
 * the contract, of the orders, and in all, as on its payment certificate.
 */

type Money = (value: number) => string;

export const percentText = (share: number | null) => (share === null || share === 0 ? '' : `${formatDecimals(share * 100, 0, 1) || '0'}%`);

/** Share of the sum after changes that is done; null without a sum. */
export const levelShare = (level: ContractLevel, value = level.toDate): number | null => (level.sumAfter !== 0 ? value / level.sumAfter : null);

/** What is left of the budget; below zero is work beyond the budget. */
export const Remaining: React.FC<{ row: ExecutionAmounts & { gone?: true }; money: Money; overrun: string }> = ({ row, money, overrun }) => {
  // Dropped whole: nothing is left to do.
  const left = row.gone ? 0 : row.budgetAmount - row.toDateAmount;
  // Half a cent of rounding is no overrun.
  const over = left < -0.005;
  return <td className={`oa-number${over ? ' exec-over' : ''}`} title={over ? overrun : undefined}>{money(Math.abs(left) < 0.005 ? 0 : left)}</td>;
};

/** The chevron of the grid: one arrow that turns when the chapter is folded. */
export const Chevron: React.FC = () => (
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
export const PostName: React.FC<{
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
export const ChapterName: React.FC<{ row: ExecutionChapterRow; colSpan?: number; collapsed: boolean; note?: string; onToggle: (id: string) => void }> = ({ row, colSpan, collapsed, note, onToggle }) => (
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

/** The overview with the statement and the level of every term it was made from, in the order of the terms. */
export type TermsTableOverview = TermsOverview & { statements: readonly ExecutionStatement[]; levels: readonly ContractLevel[] };

/** An order or a milestone next to the terms. */
export interface TermsLine {
  id: string;
  /** The number of an order; empty for a milestone. */
  code: string;
  name: string;
  /** What it comes to; null when nothing says so yet. */
  amount: number | null;
  /** It is in the sums of the latest term. */
  counts: boolean;
  /** What each term billed of it; below zero is taken off or given back. */
  terms: number[];
  /** All terms together, and what is left to bill; null when the row of the estimate says so. */
  toDate: number | null;
  remaining: number | null;
  /** Share billed; null when a share says nothing. */
  share: number | null;
  /** Of a milestone: its part of the contract sum, in percent. */
  percent?: number;
  /** Why an order does not count. */
  why?: 'notAgreed' | 'noAmount' | 'later';
}

export interface TermsBlocks {
  orders: TermsLine[];
  milestones: TermsLine[];
  /** What each term billed at the level the client pays at: of the contract, of the orders, and in all. */
  contract: number[];
  variations: number[];
  billed: number[];
  /** The last up to the latest term. */
  toDate: { contract: number; variations: number; billed: number };
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/**
 * The variation orders and the milestones over the terms, and the foot of the
 * table. `billed` are the certificates of the terms when one of them is paid
 * in milestones, else null; `digits` the decimals of the currency.
 *
 * Every figure is a stand up to a term less the stand up to the one before,
 * both rounded as the payment certificate rounds, so a term adds here what it
 * adds there, also when an order was withdrawn or the contract sum changed
 * after a term was locked.
 *
 * Omitted work whose row is in the estimate is billed on that row, for as far
 * as it stays. The order then has a figure only for what it bills itself: a
 * price other than the work was worth, or work billed before that is given
 * back. Paid in milestones the rows bill nothing, and the order comes off
 * whole in the term it counts in.
 */
export function buildTermsBlocks(execution: ExecutionData, { statements, levels, level }: Pick<TermsTableOverview, 'statements' | 'levels' | 'level'>, billed: readonly PaymentCertificate[] | null, digits = 2): TermsBlocks {
  const scale = 10 ** Math.min(2, Math.max(0, digits));
  // Adding zero makes a negative zero a plain one.
  const round = (value: number) => Math.round(value * scale) / scale + 0;
  const { terms } = execution;
  const schedules = terms.map(term => termMilestones(execution, term.id));
  const orders = execution.variations ?? [];
  const values = levels.map(of => new Map(of.orderValues.map(value => [value.id, value])));
  const counted = levels.map(of => new Set(of.counted));
  const latest = statements[statements.length - 1];
  const latestRows = new Set(latest?.rows.map(row => row.id));

  /** What a row of the contract comes to up to a term, at contract level; undefined when it is not in the estimate there. */
  const doneOn = (rowId: string, at: number): number | undefined => {
    const { rows } = statements[at];
    const row = rows.find(candidate => candidate.id === rowId);
    return row && sum((row.kind === 'post' ? [row] : postsUnder(rows, rowId)).map(post => splitPost(post).contract.toDate)) * levels[at].factor;
  };

  const orderLine = (id: string, order: VariationOrder | undefined, kept: OrderValue | undefined): TermsLine => {
    const now = values[values.length - 1]?.get(id);
    const counts = !!counted[counted.length - 1]?.has(id);
    const less = order ? isLessWork(order) : kept?.rest !== undefined || (kept?.amount ?? 0) < 0;
    const drops = order ? !!order.droppedId : kept?.rest !== undefined;
    const rowId = order?.droppedId ?? kept?.rowId;
    let stand = 0, before = 0, rowBefore = 0;
    const billedPerTerm = terms.map((_term, at) => {
      const inTerm = counted[at].has(id);
      const value = values[at].get(id);
      const row = drops && rowId ? doneOn(rowId, at) : undefined;
      let own = 0;
      if (inTerm && drops && schedules[at]) own = value?.amount ?? order?.amount ?? 0;
      // What the row did without the order is on the row.
      else if (inTerm) own = (value?.toDate ?? 0) - (row ?? 0);
      // The row went out of the estimate: what it billed before is no longer on a row, so the order carries it on.
      const carried = inTerm && drops && !schedules[at] && row === undefined ? rowBefore : 0;
      const next = stand + own - before - carried;
      const term = round(round(next) - round(stand));
      stand = next;
      before = own;
      rowBefore = row ?? 0;
      return term;
    });
    const toDate = round(sum(billedPerTerm));
    const present = !!rowId && latestRows.has(rowId);
    const amount = counts ? now?.amount ?? order?.amount ?? 0
      : order?.amount ?? (order && (order.chapterId ?? order.extraOf ? latestRows.has((order.chapterId ?? order.extraOf)!) : present) ? orderAmount(order, latest.rows, level.factor, orders) : kept?.amount ?? null);
    // Billed on its own row, or gone with it: a figure only when the order billed something itself.
    const quiet = !counts || (drops && !schedules[schedules.length - 1]);
    return {
      id, code: order?.number ?? kept?.number ?? '', name: (order?.description ?? kept?.description ?? '').trim(),
      amount: amount === null ? null : round(amount), counts, terms: billedPerTerm,
      toDate: quiet && toDate === 0 ? null : toDate,
      remaining: quiet || amount === null ? null : round(round(amount) - toDate),
      share: quiet || less || !amount ? null : toDate / amount,
      ...(counts ? {} : { why: !order?.approvedOn ? 'notAgreed' as const : amount === null ? 'noAmount' as const : 'later' as const }),
    };
  };
  const known = new Set(orders.map(order => order.id));
  // An order that is gone since: a locked term still billed it.
  const removed = new Map(values.flatMap(of => [...of]).filter(([id]) => !known.has(id)));
  const orderLines = [
    ...orders.map(order => orderLine(order.id, order, undefined)),
    ...[...removed].map(([id, value]) => orderLine(id, undefined, value)).filter(line => line.counts || line.terms.some(value => value !== 0)),
  ];

  // The schedule of the latest term, and what only an earlier one had.
  const schedule = new Map<string, PaymentMilestone>();
  for (const list of [...schedules].reverse()) for (const milestone of list ?? []) if (!schedule.has(milestone.id)) schedule.set(milestone.id, milestone);
  const milestoneLines = [...schedule.values()].map((milestone): TermsLine => {
    const reached = terms.findIndex(term => term.milestones?.includes(milestone.id));
    let stand = 0;
    const billedPerTerm = terms.map((_term, at) => {
      const list = schedules[at];
      // A term that is not paid in milestones leaves what was billed as it is.
      const next = !list ? stand : reached >= 0 && reached <= at ? round(levels[at].contractSum * (list.find(other => other.id === milestone.id)?.percent ?? 0) / 100) : 0;
      const term = round(next - stand);
      stand = next;
      return term;
    });
    const amount = round(level.contractSum * milestone.percent / 100);
    return { id: milestone.id, code: '', name: milestone.description.trim(), amount, counts: true, terms: billedPerTerm, toDate: stand, remaining: round(amount - stand), share: amount !== 0 ? stand / amount : null, percent: milestone.percent };
  });

  // The foot: stands up to each term first, so the terms add up to the last one.
  const stands = terms.map((_term, at) => {
    const all = billed ? billed[at].valueToDate : round(levels[at].toDate);
    // With milestones the certificate says what is taken off: it may hold back omitted work until there is something to take it from.
    const variations = billed && schedules[at] ? billed[at].variationWork : round(sum(orderLines.map(line => sum(line.terms.slice(0, at + 1)))));
    return { billed: all, variations, contract: round(all - variations) };
  });
  const perTerm = (key: 'contract' | 'variations' | 'billed') => stands.map((stand, at) => round(stand[key] - (at > 0 ? stands[at - 1][key] : 0)));
  return {
    orders: orderLines, milestones: milestoneLines,
    contract: perTerm('contract'), variations: perTerm('variations'), billed: perTerm('billed'),
    toDate: stands[stands.length - 1] ?? { contract: 0, variations: 0, billed: 0 },
  };
}

/** The blocks fold as in the table of one term, and stay the way they were left there. */
function useFold(key: string): [boolean, () => void] {
  const [open, setOpen] = useState(() => localStore.getItem(key) !== '0');
  return [open, () => { localStore.setItem(key, open ? '0' : '1'); setOpen(!open); }];
}

/** Every term next to the others, to read: who did what when, and where a figure came from. */
export const TermsTable: React.FC<{
  execution: ExecutionData;
  overview: TermsTableOverview;
  /** The certificates of the terms, when the client pays in milestones; else null and the value of the work counts. */
  billed: readonly PaymentCertificate[] | null;
  numbers: readonly number[];
  /** The decimals of the currency. */
  digits: number;
  collapsed: ReadonlySet<string>;
  money: Money;
  moneyKeepZero: Money;
  termTitle: (term: ExecutionTerm, number: number) => string;
  /** The button in the header that folds every chapter. */
  collapseAll: React.ReactNode;
  /** The orders on the rows of the estimate: a note after the name, and the rows that count for nothing. */
  marks: { notes: ReadonlyMap<string, string>; open: ReadonlySet<string>; gone: ReadonlySet<string> };
  /** What a post says about the contract, when no order says something of it. */
  contractNote: (row: ExecutionRow) => string | undefined;
  onToggle: (id: string) => void;
  onPick: (termId: string) => void;
}> = ({ execution, overview, billed, numbers, digits, collapsed, money, moneyKeepZero, termTitle, collapseAll, marks, contractNote, onToggle, onPick }) => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const { terms } = execution;
  const { level } = overview;
  const rows = useMemo(() => visibleRows(overview.rows, 'all', collapsed), [overview.rows, collapsed]);
  const blocks = useMemo(() => buildTermsBlocks(execution, overview, billed, digits), [execution, overview, billed, digits]);
  const [ordersOpen, foldOrders] = useFold('ocs-exec-orders-open');
  const [milestonesOpen, foldMilestones] = useFold('ocs-exec-milestones-open');
  const overrun = t('execution.overrun');
  const orNothing = (value: number | null, show: Money) => (value === null ? '' : show(value));
  const amounts = (values: readonly number[], show = money) => terms.map((term, index) => <td key={term.id} className="oa-number">{show(values[index] ?? 0)}</td>);
  const tail = (row: ExecutionAmounts) => (
    <>
      <td className="oa-number">{money(row.toDateAmount)}</td>
      <td className="oa-number">{percentText(progressOf(row))}</td>
      <Remaining row={row} money={moneyKeepZero} overrun={overrun} />
    </>
  );
  /** The heading of a block, with what its rows show together. */
  const heading = (name: string, lines: readonly TermsLine[], amount: number, open: boolean, onFold: () => void, options: { note?: string; title?: string } = {}) => {
    const label = <><button type="button" className={`grid-collapse-btn${open ? '' : ' is-collapsed'}`} aria-expanded={open} aria-label={name} onClick={onFold}><Chevron /></button>{name}</>;
    return (
      <tr className="exec-chapter exec-orders-band">
      <td className="exec-code" />
      <td className="exec-description" style={{ paddingInlineStart: 4 }}>
        {options.note && open ? <div className="exec-name-part"><div>{label}</div><span>{options.note}</span></div> : label}
      </td>
      <td className="oa-number" title={options.title}>{moneyKeepZero(amount)}</td>
      {amounts(terms.map((_term, at) => sum(lines.map(line => line.terms[at]))))}
      <td className="oa-number">{money(sum(lines.map(line => line.toDate ?? 0)))}</td>
      <td />
      <td className="oa-number">{lines.some(line => line.remaining !== null) ? moneyKeepZero(sum(lines.map(line => line.remaining ?? 0))) : ''}</td>
    </tr>
    );
  };
  const lineTail = (line: TermsLine) => (
    <>
      <td className="oa-number">{orNothing(line.toDate, money)}</td>
      <td className="oa-number">{percentText(line.share)}</td>
      <td className="oa-number">{orNothing(line.remaining, moneyKeepZero)}</td>
    </>
  );
  /** Whether an order counts, and from which term; or why not. */
  const countsText = (line: TermsLine): string => {
    if (line.why) return t({ notAgreed: 'execution.countsNotAgreed', noAmount: 'execution.countsNoAmount', later: 'execution.countsNext' }[line.why]);
    const order = execution.variations?.find(candidate => candidate.id === line.id);
    const from = order ? countsFrom(execution, order) : null;
    return from === null ? '' : t('execution.countsIn', { term: t('execution.term', { number: numbers[from] }) });
  };
  const orderRow = (line: TermsLine) => {
    const order = execution.variations?.find(candidate => candidate.id === line.id);
    const less = order ? isLessWork(order) : (line.amount ?? 0) < 0;
    const name = line.name || t(less ? 'execution.lessWork' : 'execution.moreWork');
    const text = countsText(line);
    const why = text && `${t('execution.counts')}: ${text}`;
    return (
      <tbody key={line.id} className={`exec-order${line.counts ? '' : ' is-waiting'}`}>
        <tr data-order={line.id}>
          <td className="exec-code">{line.code}</td>
          <td className="exec-description" style={{ paddingInlineStart: 4 }} title={[name, why].filter(Boolean).join(' · ')}>
            <span className="grid-collapse-spacer" aria-hidden="true" />{name}
          </td>
          <td className="oa-number">{orNothing(line.amount, moneyKeepZero)}</td>
          {/* In no term: the empty columns say why. */}
          {!line.counts && line.terms.every(value => value === 0)
            ? <td colSpan={terms.length + 3} className="exec-order-status">{why}</td>
            : <>{amounts(line.terms)}{lineTail(line)}</>}
        </tr>
      </tbody>
    );
  };
  const milestoneRow = (line: TermsLine, index: number) => {
    const name = line.name || `${t('execution.milestone')} ${index + 1}`;
    return (
      <tbody key={line.id} className="exec-milestone">
        <tr data-milestone={line.id}>
          <td className="exec-code" />
          {/* The share stands against the column of the amounts, under the words that say what it is of. */}
          <td className="exec-description" style={{ paddingInlineStart: 4 }} title={name}>
            <div className="exec-name-part">
              <div><span className="grid-collapse-spacer" aria-hidden="true" />{name}</div>
              <span className="oa-number">{`${formatDecimals(line.percent ?? 0, 0, 2) || '0'}%`}</span>
            </div>
          </td>
          <td className="oa-number">{orNothing(line.amount, moneyKeepZero)}</td>
          {amounts(line.terms)}
          {lineTail(line)}
        </tr>
      </tbody>
    );
  };
  // Also when the orders come to nothing together, or one was billed and withdrawn since.
  const split = level.variations !== 0 || blocks.orders.some(line => line.counts || line.terms.some(value => value !== 0));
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
            <tr key={row.id} className={[row.kind === 'chapter' && 'exec-chapter', (marks.open.has(row.id) || (row.kind === 'post' && row.inContract === false)) && 'exec-variation-open', marks.gone.has(row.id) && 'exec-row-gone'].filter(Boolean).join(' ') || undefined}>
              {row.kind === 'chapter'
                ? <ChapterName row={row} collapsed={collapsed.has(row.id)} note={marks.notes.get(row.id)} onToggle={onToggle} />
                : <PostName row={row} note={marks.notes.get(row.id) ?? contractNote(row)} />}
              <td className="oa-number">{money(row.budgetAmount)}</td>
              {amounts(overview.termAmounts.get(row.id) ?? [])}
              {tail(row)}
            </tr>
          ))}
        </tbody>
        {blocks.orders.length > 0 && (
          <>
            <tbody className="exec-orders-head">{heading(t('execution.variations'), blocks.orders, level.variations, ordersOpen, foldOrders, { title: t('execution.agreed') })}</tbody>
            {ordersOpen && blocks.orders.map(line => orderRow(line))}
          </>
        )}
        {blocks.milestones.length > 0 && (
          <>
            <tbody className="exec-milestones-head" data-help-topic="execution-milestones">
              {heading(t('execution.milestones'), blocks.milestones, sum(blocks.milestones.map(line => line.amount ?? 0)), milestonesOpen, foldMilestones, { note: t('execution.milestoneShare') })}
            </tbody>
            {milestonesOpen && blocks.milestones.map(milestoneRow)}
          </>
        )}
        <tfoot className={split ? 'exec-foot--split' : undefined}>
          <tr className={`exec-total${billed ? ' exec-total--progress' : ''}`}>
            <td />
            <td title={t('execution.tableBasis')}>{`${tr('columns.total')} · ${t('workspace.proposal.direct')}`}</td>
            <td className="oa-number">{moneyKeepZero(overview.totals.budgetAmount)}</td>
            {amounts(overview.termTotals, moneyKeepZero)}
            {tail(overview.totals)}
          </tr>
          {/* With orders the sum is spelled out as on the payment certificate, and so is what each term billed of it. */}
          {split && (
            <>
              <tr className="exec-total exec-total--contract exec-total--base">
                <td />
                <td>{t('contractSumExclVat')}</td>
                <td className="oa-number">{moneyKeepZero(level.contractSum)}</td>
                {amounts(blocks.contract, moneyKeepZero)}
                <td className="oa-number">{moneyKeepZero(blocks.toDate.contract)}</td>
                <td colSpan={2} />
              </tr>
              <tr className="exec-total exec-total--contract exec-total--variations">
                <td />
                <td>{t('execution.variationsTotal')}</td>
                <td className="oa-number">{moneyKeepZero(level.variations)}</td>
                {amounts(blocks.variations, moneyKeepZero)}
                <td className="oa-number">{moneyKeepZero(blocks.toDate.variations)}</td>
                <td colSpan={2} />
              </tr>
            </>
          )}
          {/* The same line at the level the client pays at. */}
          <tr className="exec-total exec-total--contract">
            <td />
            <td>{t(split ? 'execution.contractSumAfter' : 'contractSumExclVat')}</td>
            <td className="oa-number">{moneyKeepZero(level.sumAfter)}</td>
            {amounts(blocks.billed, moneyKeepZero)}
            <td className="oa-number">{moneyKeepZero(blocks.toDate.billed)}</td>
            <td className="oa-number">{percentText(levelShare(level, blocks.toDate.billed))}</td>
            <td className="oa-number">{moneyKeepZero(level.sumAfter - blocks.toDate.billed)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
};
