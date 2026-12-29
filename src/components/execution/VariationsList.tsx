import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/appStore';
import { localStore } from '@/utils/browserStorage';
import { confirmThen } from '@/utils/confirmDialog';
import { formatDecimals, getNumberLocale } from '@/utils/formatting';
import { localIsoDate, parseLocalIsoDate } from '@/utils/localDate';
import { orderTermNumber, progressOf, type ExecutionRow, type ExecutionStatement } from '@/services/execution/executionStatement';
import { agreeOrder, canRelayBaseline, contractDeviations, countsFrom, extraWorkIn, isLessWork, nextVariationNumber, openQuantity, orderAmount, postsOfOrder, sharedOnOrder, type ContractDeviation, type ContractLevel } from '@/services/execution/variations';
import type { ExecutionData, VariationOrder } from '@/types/costModel';
import { AgreedDate } from './AgreedDate';
import { ExtraWorkIcon } from './ExtraWorkIcon';
import { Field } from './Field';
import { MoreButton } from './MoreButton';
import { parseAmount } from './parseAmount';

/**
 * Meer- en minderwerk (issue #46): the variation orders on top of the
 * contract, as rows of the table of the term, under its posts. One row each:
 * a tick says the client agreed, and the arrow folds out the rest. The columns
 * of the posts say the same here: the amount, and what of it is billed up to
 * this term. Extra work is a line with a price of its own, on top of the
 * contract, and starts at nothing done. It can hold work that came into the
 * estimate after the contract (right click on it): its posts then stand here,
 * and no longer among the contract work. Less work points at the chapter or
 * post that is dropped, or is a bare amount. Only an order the client agreed
 * counts.
 *
 * The amount can be typed at any time. Left empty it follows the work the
 * order points at, until the client agrees: that day it is fixed.
 *
 * Below the rows: the posts that differ from the contract without an order.
 */

const OPEN_KEY = 'ocs-exec-orders-open';

const Chevron: React.FC = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="2,3 5,7 8,3" /></svg>
);

export interface OrderRequest { id: number; kind: 'drop' | 'extra' | 'add'; rowId?: string }

/** Shown in a list of deviations, so a long list stays short. */
const DEVIATIONS_SHOWN = 12;

export const VariationsList: React.FC<{
  execution: ExecutionData;
  /** The term on screen, by its place; an order that counts from a later one says so. */
  at: number;
  /** The term can no longer change: only the orders that count in it, to read. */
  frozen: boolean;
  counted: readonly string[];
  numbers: readonly number[];
  /** The statement of the estimate of today: the chapters and their amounts as they stand now. */
  statement: ExecutionStatement;
  /** The same at contract level, every agreed order counted. */
  level: ContractLevel;
  /** The level of the term on screen: what of each order is billed up to it. */
  termLevel: ContractLevel;
  /** The level of the term before it, or none: what of an order was billed before this term. */
  previousLevel: ContractLevel | null;
  /** The rows of the term on screen: what each term did on the dropped work. */
  termRows: readonly ExecutionRow[];
  /** The client pays the term in milestones: then dropped work is not billed by its row, but comes off as an amount. What came off so far, and before this term. */
  takenOff: { toDate: number; before: number } | null;
  /** The table has a column for the terms before this one. */
  showPrevious: boolean;
  /** Goes up each time the orders are asked for elsewhere on screen: they then come into view. */
  showOrders: number;
  /** Asked for from a row of the table: that row dropped ('drop'), that chapter as extra work ('extra'), or a new order ('add'). */
  request: OrderRequest | null;
  /** The rows of the milestones, after the orders. */
  milestones?: React.ReactNode;
  /** Stands after the buttons that add an order: the one that adds a milestone. All three are one row, always under the last block. */
  more?: React.ReactNode;
  /** The level with another list of orders (see `contractLevel`). */
  levelFor: (orders: VariationOrder[]) => ContractLevel;
  money: (value: number) => string;
  onVariations: (orders: VariationOrder[]) => void;
  /** How far the work of an order without work in the estimate is, up to this term; null: not filled in. */
  onShare: (orderId: string, share: number | null) => void;
  /** The same for an order whose work is in the estimate: its posts go to that share. */
  onWorkShare: (order: VariationOrder, share: number | null) => void;
  /** The rows of the posts an order holds, to fill in. */
  work: (order: VariationOrder) => React.ReactNode;
  /** Brings you to the work of an order in the estimate, and makes a place for it there first when it has none. */
  onWorkOut: (order: VariationOrder) => void;
  /** Takes the estimate as it stands as the contract, again. */
  onLayContract: () => void;
}> = ({ execution, at, frozen, counted, numbers, statement, level, termLevel, previousLevel, termRows, takenOff, showPrevious, showOrders, request, milestones, more, levelFor, money, onVariations, onShare, onWorkShare, work, onWorkOut, onLayContract }) => {
  const byMilestones = takenOff !== null;
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const orders = execution.variations ?? [];
  const baseline = execution.baseline;
  const locked = !!execution.terms[at]?.locked;
  // A term that can no longer change shows the orders as it billed them, also one that was changed or removed since.
  const shown: VariationOrder[] = !frozen ? orders : !locked ? orders.filter(order => counted.includes(order.id)) : termLevel.orderValues.map(({ id, number, description, amount, rowId, rest }) => {
    const now = orders.find(order => order.id === id);
    return { id, number, description, amount, approvedOn: now?.approvedOn ?? execution.terms[at].locked!.date, ...(amount < 0 ? { less: true as const } : {}), ...(rowId ? (rest !== undefined ? { droppedId: rowId } : { chapterId: rowId }) : {}) };
  });
  const deviations = frozen ? [] : contractDeviations(execution, statement);

  const rootRef = useRef<HTMLTableSectionElement>(null);
  /** The rows fold under their heading, and stay the way you left them. */
  const [open, setOpen] = useState(() => localStore.getItem(OPEN_KEY) !== '0');
  const fold = (next: boolean) => { localStore.setItem(OPEN_KEY, next ? '1' : '0'); setOpen(next); };
  /** Where the focus goes once the list has changed: the description of a new order, the choice of what is dropped, or the place an order was removed from. */
  const focusNext = useRef<'new' | 'work' | number | null>(null);
  useEffect(() => {
    const next = focusNext.current;
    focusNext.current = null;
    const table = rootRef.current?.closest('table');
    if (next === null || !table) return;
    const find = (selector: string) => [...table.querySelectorAll<HTMLElement>(selector)];
    if (next === 'new') { find('tbody.exec-order .exec-item-name').pop()?.focus(); return; }
    if (next === 'work') { find('tbody.exec-order .exec-variation-work').pop()?.focus(); return; }
    const names = find('tbody.exec-order .exec-item-name');
    (names[next] ?? names[next - 1] ?? find('.exec-orders-add .exec-add')[0])?.focus();
  }, [orders.length]);
  /** The order whose details are folded out; a new one starts that way. */
  const [openId, setOpenId] = useState<string | null>(null);
  // Without orders the deviations are what there is to see; adding one from the list does not fold it.
  const [deviationsOpen, setDeviationsOpen] = useState(orders.length === 0);
  /** The orders are asked for: unfold them, and bring their heading into view. */
  const seenOrders = useRef(showOrders);
  useEffect(() => {
    if (seenOrders.current === showOrders) return;
    seenOrders.current = showOrders;
    fold(true);
    const heading = rootRef.current?.querySelector<HTMLElement>('button');
    heading?.scrollIntoView?.({ block: 'nearest' });
    heading?.focus();
  }, [showOrders]);

  const change = (id: string, patch: Partial<VariationOrder>) => onVariations(orders.map(order => (order.id === id ? { ...order, ...patch } : order)));
  const rowName = (row: ExecutionRow) => [row.code, row.description].filter(Boolean).join(' ');
  /** The work an order points at, or none: then it is a bare amount. A price that was typed stays. */
  const link = (order: VariationOrder, rowId: string, list: VariationOrder[] = orders): boolean => {
    const orders = list;
    const less = isLessWork(order);
    const row = statement.rows.find(candidate => candidate.id === rowId);
    const present = statement.rows.some(candidate => candidate.id === (order.chapterId ?? order.droppedId));
    const next = orders.map((candidate): VariationOrder => {
      if (candidate.id !== order.id) return candidate;
      // What the work before was worth goes with it: an agreed order keeps that of the new work.
      const { chapterId: _chapter, droppedId: _dropped, worth: _worth, droppedQuantity: _quantity, droppedOf: _of, prices: _prices, amount, ...rest } = candidate;
      // Nobody gave it a name of its own: it is called after its work.
      const before = statement.rows.find(other => other.id === (candidate.chapterId ?? candidate.droppedId))?.description ?? '';
      if (row && (!rest.description.trim() || rest.description === before)) rest.description = row.description;
      // The amount that came from the work before goes with it; into a bare amount it stays, so nothing is lost. Work that is gone has no amount to give.
      const own = agreeOrder(candidate, '', statement.rows, level.factor, orders).amount;
      const keep = rowId ? own : amount ?? (present ? Math.round(orderAmount(candidate, statement.rows, level.factor, orders) * 100) / 100 : undefined);
      return { ...rest, ...(less ? { less: true as const } : {}), ...(rowId ? (less ? { droppedId: rowId } : { chapterId: rowId }) : {}), ...(keep !== undefined ? { amount: keep } : {}) };
    });
    // An agreed order gets the amount of its new work, at the factor once that chapter is no contract work.
    const factor = levelFor(next).factor;
    onVariations(next.map(candidate => (candidate.id === order.id && candidate.approvedOn ? agreeOrder({ ...candidate, approvedOn: undefined }, candidate.approvedOn, statement.rows, factor, next) : candidate)));
    return true;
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
    else if (order.approvedOn && order.chapterId) {
      // Another price is another agreement: about the work as it stands in the estimate now.
      const { worth: _worth, prices: _prices, approvedOn, ...open } = order;
      onVariations(orders.map(other => (other.id === order.id ? agreeOrder({ ...open, amount }, approvedOn, statement.rows, level.factor, orders) : other)));
    } else change(order.id, { amount, ...(amount < 0 && !order.chapterId ? { less: true as const } : {}) });
    return true;
  };
  /** How much of a post is dropped. An amount that was calculated goes with it; a typed one is the price agreed, and stays. */
  const setQuantity = (order: VariationOrder, text: string): boolean => {
    const row = statement.rows.find(candidate => candidate.id === order.droppedId);
    const whole = order.droppedOf ?? (row?.kind === 'post' ? row.budgetQuantity : 0);
    const quantity = text.trim() ? parseAmount(text) : order.approvedOn ? openQuantity(row) ?? null : undefined;
    if (quantity === null || (quantity !== undefined && (quantity < 0 || quantity > whole))) return false;
    const typed = agreeOrder(order, '', statement.rows, level.factor, orders).amount;
    const { amount: _amount, droppedQuantity: _quantity, ...rest } = order;
    const next: VariationOrder = { ...rest, ...(quantity !== undefined ? { droppedQuantity: quantity } : {}), ...(typed !== undefined ? { amount: typed } : {}) };
    onVariations(orders.map(other => (other.id !== order.id ? other : next.approvedOn ? agreeOrder(next, next.approvedOn, statement.rows, level.factor, orders) : next)));
    return true;
  };
  /** The posts of the contract there can be more of, with their chapters as headings. */
  const extraRows = useMemo(() => {
    const posts = statement.rows.filter(row => row.kind === 'post' && row.inContract === true && !row.removed);
    const used = new Set(posts.map(row => row.id));
    const above: ExecutionRow[] = [];
    const chapters = new Set<string>();
    for (const row of statement.rows) {
      while (above.length > 0 && above[above.length - 1].depth >= row.depth) above.pop();
      if (row.kind === 'chapter') above.push(row);
      else if (used.has(row.id)) for (const chapter of above) chapters.add(chapter.id);
    }
    return posts.length > 0 ? statement.rows.filter(row => used.has(row.id) || chapters.has(row.id)) : [];
  }, [statement.rows]);
  /** The order with another post, or another quantity of it. An amount that was calculated goes along; a typed one is the price agreed, and stays. */
  const setExtra = (order: VariationOrder, extraOf: string, quantity: number | undefined, description = order.description) => {
    const typed = agreeOrder(order, '', statement.rows, level.factor, orders).amount;
    const { amount: _amount, extraOf: _of, extraQuantity: _quantity, ...rest } = order;
    // No post any more: the amount it came to stays, so nothing is lost.
    const amount = typed ?? (extraOf || !order.extraOf ? undefined : Math.round(orderAmount(order, statement.rows, level.factor, orders) * 100) / 100 || undefined);
    const next: VariationOrder = { ...rest, description, ...(extraOf ? { extraOf, ...(quantity !== undefined ? { extraQuantity: quantity } : {}) } : {}), ...(amount !== undefined ? { amount } : {}) };
    onVariations(orders.map(other => (other.id !== order.id ? other : next.approvedOn ? agreeOrder(next, next.approvedOn, statement.rows, level.factor, orders) : next)));
  };
  const pickExtra = (order: VariationOrder, rowId: string) => {
    const row = statement.rows.find(candidate => candidate.id === rowId);
    // Nobody gave it a name of its own: it is called after its post.
    const before = statement.rows.find(candidate => candidate.id === order.extraOf)?.description ?? '';
    const named = row && (!order.description.trim() || order.description === before) ? row.description : order.description;
    // What the estimate has more of it already is where the quantity starts.
    const added = row?.kind === 'post' ? Math.round(((row.estimateQuantity ?? row.budgetQuantity) - row.budgetQuantity) * 1e6) / 1e6 : 0;
    setExtra(order, rowId, added > 0 ? added : undefined, named);
  };
  const setExtraQuantity = (order: VariationOrder, text: string): boolean => {
    const quantity = text.trim() ? parseAmount(text) : undefined;
    if (quantity === null || (quantity !== undefined && quantity < 0)) return false;
    setExtra(order, order.extraOf!, quantity);
    return true;
  };
  /** Ticked in a term that ended already: the day falls in that term, so the order counts where you are. */
  const agreeDay = () => {
    const today = localIsoDate();
    const end = execution.terms[at]?.periodEnd;
    return end && end < today ? end : today;
  };
  /** False when you would rather not take the agreement back, or have not answered yet (desktop). */
  const agree = (id: string, date: string): boolean => {
    const order = orders.find(candidate => candidate.id === id);
    const from = order ? countsFrom(execution, order) : null;
    // Billed on a term that is locked: taking the agreement back changes the next one.
    const question = !!order && !date && from !== null && !!execution.terms[from].locked
      && t('execution.variationWithdrawConfirm', { name: [order.number, order.description.trim()].filter(Boolean).join(' '), number: numbers[from] });
    let stored = false;
    confirmThen(question, () => { setAgreed(id, date); stored = true; });
    return stored;
  };
  const setAgreed = (id: string, date: string) => onVariations(orders.map(order => (order.id === id ? agreeOrder(order, date, statement.rows, level.factor, orders) : order)));
  /** An agreed order goes only when you say so. */
  const remove = (order: VariationOrder, name: string) => confirmThen(!!order.approvedOn && t('execution.variationRemoveConfirm', { name }), () => {
    focusNext.current = orders.indexOf(order);
    onVariations(orders.filter(other => other.id !== order.id));
  });
  const add = (less: boolean) => {
    const id = crypto.randomUUID();
    // Less work starts with what is dropped: that gives it its name and its amount.
    focusNext.current = less ? 'work' : 'new';
    if (less || extraRows.length > 0) setOpenId(id);
    // A new order shows, also when the others were folded away.
    if (!open) fold(true);
    onVariations([...orders, { id, number: nextVariationNumber(orders, t('execution.variationPrefix')), description: '', ...(less ? { less: true as const } : {}) }]);
  };
  /** From a row of the table: an order for that row, named after it, or a new one. */
  const seenRequest = useRef(request?.id);
  useEffect(() => {
    if (!request || seenRequest.current === request.id) return;
    seenRequest.current = request.id;
    if (frozen) return;
    fold(true);
    if (request.kind === 'add') { add(false); return; }
    const row = statement.rows.find(candidate => candidate.id === request.rowId);
    if (!row || taken.size > 0 && [...taken.values()].some(ids => ids.has(row.id))) return;
    const less = request.kind === 'drop';
    // More of a post of the contract: how much more, in its name.
    const more = !less && row.kind === 'post' && extraWorkIn(row, statement.rows) === 'more' ? row : null;
    const extra = more && `${formatDecimals((more.estimateQuantity ?? 0) - more.budgetQuantity, 0, 6)} ${more.unit}`.trim();
    const fresh: VariationOrder = { id: crypto.randomUUID(), number: nextVariationNumber(orders, t('execution.variationPrefix')), description: [row.description, extra && `+ ${extra}`].filter(Boolean).join(' '), ...(less ? { less: true as const } : {}) };
    if (!link(fresh, row.id, [...orders, fresh])) return;
    // How much of it is dropped stands in the details.
    if (less) setOpenId(fresh.id);
    focusNext.current = 'new';
  }, [request]);
  const addButton = (less: boolean) => (
    <button type="button" className="oa-button oa-button--quiet oa-button--compact exec-add" title={t(less ? 'execution.lessWorkHint' : 'execution.moreWorkHint')} onClick={() => add(less)}>{t(less ? 'execution.lessWork' : 'execution.moreWork')}</button>
  );

  /** Whether an order counts, and from when; or why not. */
  const countsText = (order: VariationOrder, row: ExecutionRow | undefined): string => {
    if (!order.approvedOn) return t('execution.countsNotAgreed');
    const from = countsFrom(execution, order);
    if (from === null) return t(execution.terms.length > 0 ? 'execution.countsNext' : 'execution.countsFirst');
    const term = t('execution.term', { number: numbers[from] });
    // A chapter without prices has no progress to bill by: its order counts at once, as a bare amount does.
    // How far it is comes from the order: more of a post of the contract starts where that post ends.
    const value = level.orderValues.find(candidate => candidate.id === order.id);
    const done = value && value.amount !== 0 ? value.toDate / value.amount : (row && progressOf(row)) ?? 0;
    return order.chapterId && row && (row.budgetAmount !== 0 || !order.amount)
      ? t('execution.countsFrom', { term, percent: `${formatDecimals(done * 100, 0, 1) || '0'}%` })
      : t('execution.countsIn', { term });
  };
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
      {canRelayBaseline(execution) && <button type="button" className="oa-button oa-button--quiet oa-button--compact" onClick={onLayContract}>{t('execution.layContract')}</button>}
    </details>
  );

  /** Paid in milestones, what came off is spread over the orders that drop work, the first one first. */
  const spread = (of: ContractLevel | null, total: number) => {
    let left = total;
    return new Map((of?.orderValues ?? []).filter(value => value.rest !== undefined).map(value => {
      const part = value.amount < 0 ? Math.max(value.amount, Math.min(0, left)) : value.amount;
      left -= part;
      return [value.id, part];
    }));
  };
  const offNow = spread(takenOff && termLevel, takenOff?.toDate ?? 0);
  const offBefore = spread(takenOff && previousLevel, takenOff?.before ?? 0);
  /** What of an order is billed up to a term; null when it does not count there. */
  const billed = (of: ContractLevel | null, order: VariationOrder, amount: number, off: ReadonlyMap<string, number>): number | null => {
    if (!of?.counted.includes(order.id)) return null;
    const value = of.orderValues.find(candidate => candidate.id === order.id);
    // Dropped work comes off whole; so does an order that has no work to go by.
    return order.droppedId || !value ? off.get(order.id) ?? amount : value.toDate;
  };
  /** An order that was billed before, and counts no longer: what this term gives back of it. */
  const givenBack = (order: VariationOrder): number => {
    const value = previousLevel?.orderValues.find(candidate => candidate.id === order.id);
    if (!value) return 0;
    if (offBefore.has(order.id)) return -offBefore.get(order.id)!;
    const row = value.rest !== undefined ? termRows.find(candidate => candidate.id === order.droppedId) : undefined;
    return (row ? row.previousAmount * previousLevel!.factor : 0) - value.toDate;
  };
  const percent = (part: number, whole: number) => (whole !== 0 ? `${formatDecimals(part / whole * 100, 0, 1) || '0'}%` : '');
  /** The share typed on an order: a number of percents, with or without the sign. */
  const setShare = (order: VariationOrder, text: string): boolean => {
    // Emptied: nothing of it in this term, on the order or on its posts.
    if (!text.trim()) { if (sharedOnOrder(order, statement.rows)) onShare(order.id, null); else onWorkShare(order, null); return true; }
    const value = parseAmount(text.replace('%', ''));
    // More than was agreed is another agreement: then the amount goes up.
    if (value === null || value < 0 || value > 100) return false;
    if (sharedOnOrder(order, statement.rows)) onShare(order.id, value / 100);
    else onWorkShare(order, value / 100);
    return true;
  };
  /**
   * Dropped work of which the row is still in the table: the row says what is
   * billed, so the order shows its amount only. What the term bills for the
   * order itself, or gives back, is `term`: a price other than what the work
   * was worth, or work billed before that is dropped after all. Null for any
   * other order.
   */
  const onItsRow = (order: VariationOrder): { term: number } | null => {
    if (byMilestones || !order.droppedId || !termLevel.counted.includes(order.id)) return null;
    const row = termRows.find(candidate => candidate.id === order.droppedId);
    const value = termLevel.orderValues.find(candidate => candidate.id === order.id);
    if (!row || !value?.rowId) return null;
    const past = previousLevel?.counted.includes(order.id) ? previousLevel.orderValues.find(candidate => candidate.id === order.id)?.toDate ?? 0 : row.previousAmount * (previousLevel?.factor ?? 0);
    const term = value.toDate - past - row.termAmount * termLevel.factor;
    return { term: Math.abs(term) < 0.01 ? 0 : term };
  };
  const wide = showPrevious ? 3 : 2;
  const all = wide + 10;
  const heading = t('execution.variations');
  // Together what the rows of the orders show.
  const shownValues = termLevel.orderValues.filter(value => { const order = orders.find(candidate => candidate.id === value.id); return !order || !onItsRow(order); });
  const counting = shownValues.length > 0;
  const shownToDate = shownValues.reduce((sum, value) => sum + (value.rest !== undefined ? offNow.get(value.id) ?? value.amount : value.toDate), 0);
  const shownAmount = shownValues.reduce((sum, value) => sum + value.amount, 0);
  // Without an order there is nothing to head: the row that adds one stands alone, right above the totals.
  const none = orders.length === 0;

  return (
    <>
      {!none && <tbody ref={rootRef} className="exec-orders-head" data-section="orders" data-help-topic="execution-variations">
        <tr className="exec-chapter exec-orders-band">
          <td className="exec-code" />
          <td className="exec-description" colSpan={4} style={{ paddingInlineStart: 4 }}>
            <button type="button" className={`grid-collapse-btn${open ? '' : ' is-collapsed'}`} aria-expanded={open} aria-label={heading} onClick={() => fold(!open)}><Chevron /></button>
            {heading}
          </td>
          <td className="oa-number" title={t('execution.agreed')}>{money(termLevel.variations)}</td>
          <td colSpan={wide} />
          <td />
          <td />
          <td className="oa-number">{counting ? money(shownToDate) : ''}</td>
          <td className="oa-number">{counting ? money(shownAmount - shownToDate) : ''}</td>
        </tr>
      </tbody>}
      {open && shown.map((order) => {
        const name = [order.number, order.description.trim()].filter(Boolean).join(' ') || `${heading} ${orders.indexOf(order) + 1}`;
        const less = isLessWork(order);
        const own = order.chapterId ?? order.droppedId ?? order.extraOf;
        const row = statement.rows.find(candidate => candidate.id === own);
        // Work of the contract that is gone from the estimate still has a row here.
        const inEstimate = !!row && useAppStore.getState().items.some(item => item.id === row.id);
        const expanded = !frozen && openId === order.id;
        const from = countsFrom(execution, order);
        // Ticked and yet not in this term: the row says which term it is for.
        const reason = order.approvedOn && (from === null || from > at) ? t('execution.forTerm', { number: orderTermNumber(execution, order) }) : '';
        const agreed = `${t('execution.variationApprovedOn')}: ${name}`;
        // Hovering the tick says whether the order counts, and from when; or what makes it count.
        const tick = order.approvedOn && (row || order.amount !== undefined) ? `${t('execution.counts')}: ${countsText(order, row)}` : t('execution.variationsRule');
        const workLabel = t('execution.variationDrops');
        const amount = orderAmount(order, statement.rows, level.factor, orders);
        // The way to the estimate says what the work comes to there, when another amount was typed or agreed.
        const worked = row && order.amount !== undefined ? orderAmount({ ...order, amount: undefined }, statement.rows, level.factor, orders) : undefined;
        const estimateText = [t(less || order.extraOf ? 'execution.toEstimate' : 'execution.workOut'), worked !== undefined && Math.abs(worked - order.amount!) >= 0.005 && money(worked)].filter(Boolean).join(': ');
        const setAt = order.amount ?? Math.round(amount * 100) / 100;
        // In the term on screen: the amount it counts with there, and what of it is billed.
        const whole = termLevel.orderValues.find(candidate => candidate.id === order.id)?.amount ?? amount;
        const done = billed(termLevel, order, whole, offNow);
        const earlier = billed(previousLevel, order, whole, offBefore) ?? 0;
        const back = done === null && order.id && !frozen ? givenBack(order) : 0;
        // Billed in a term that is locked: then it stays in the list, and the tick is what takes it back.
        const settled = execution.terms.some(term => term.locked?.orders?.includes(order.id));
        // Extra work without work in the estimate: how far it is, is filled in on the row.
        const agreedDay = parseLocalIsoDate(order.approvedOn);
        const itsRow = onItsRow(order);
        // Of a dropped post: how much of it goes, in the unit of the post.
        const postQuantity = less && row?.kind === 'post' && row.budgetQuantity > 0 ? order.droppedOf ?? row.budgetQuantity : null;
        // What an order holds of the estimate: its posts, to fold out. More of a post of the contract follows that post.
        const held = less ? 0 : postsOfOrder(order, termRows).length;
        // Work in the estimate: the quantity of it this order is about.
        const quantity = row?.kind !== 'post' ? undefined : order.extraOf ? order.extraQuantity : less ? order.droppedQuantity ?? openQuantity(row) : row.inContract === false ? row.budgetQuantity : (row.estimateQuantity ?? row.budgetQuantity) - row.budgetQuantity;
        // Extra work that is no work of its own in the estimate can be more of a post of the contract.
        const picks = !less && !frozen && !order.chapterId && (extraRows.length > 0 || !!order.extraOf);
        const typed = done !== null && !frozen && !less && whole > 0 && (sharedOnOrder(order, statement.rows) || held > 0);
        return (
          <tbody key={order.id} className={['exec-order', expanded && 'is-open', !order.approvedOn && 'is-waiting'].filter(Boolean).join(' ')} data-help-topic="execution-variations">
            <tr>
              <td className="exec-code exec-order-code">
                <Field className="exec-quantity exec-item-number" value={order.number} label={`${t('execution.variationNumber')}: ${name}`} disabled={frozen}
                  onCommit={(text) => { change(order.id, { number: text.trim() }); return true; }} />
              </td>
              <td className="exec-description exec-order-name">
                <div>
                  {(less ? frozen : held === 0 && !picks) ? <span className="exec-order-space" /> : <MoreButton open={openId === order.id} name={name} onClick={() => setOpenId(openId === order.id ? null : order.id)} />}
                  {/* Without a description the row says which of the two it is. */}
                  <Field className="exec-quantity exec-item-name" value={order.description} label={`${tr('columns.description')}: ${name}`} disabled={frozen}
                    placeholder={t(less ? 'execution.lessWork' : 'execution.moreWork')} onCommit={(text) => { change(order.id, { description: text.trim() }); return true; }} />
                  {/* Agreed by the client: the tick with its word, and once ticked the day. */}
                  <label className="exec-order-agreed" title={tick}>
                    <input type="checkbox" aria-label={agreed} title={tick} checked={!!order.approvedOn} disabled={frozen}
                      onChange={(e) => agree(order.id, e.target.checked ? agreeDay() : '')} />
                    {!agreedDay && <span>{t('execution.agreed')}</span>}
                  </label>
                  {order.approvedOn && !frozen && <AgreedDate value={order.approvedOn} label={agreed} onCommit={(date) => agree(order.id, date)} />}
                  {agreedDay && frozen && <span className="exec-order-day">{dateFormat.format(agreedDay)}</span>}
                  {/* Away with one click: the cross at the end of the name; an agreed order asks first. */}
                  {!frozen && !settled && (
                    <button type="button" className="exec-row-remove exec-item-remove" aria-label={`${t('execution.variationRemove')}: ${name}`} title={t('execution.variationRemove')} onClick={() => remove(order, name)}>
                      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" /></svg>
                    </button>
                  )}
                </div>
              </td>
              {/* What the amount is made of, for a post of the estimate; work without one is an amount and no more. */}
              {postQuantity !== null ? (
                <td className="exec-input">
                  <Field className="exec-quantity exec-order-quantity" value={order.droppedQuantity === undefined ? '' : formatDecimals(order.droppedQuantity, 0, 6) || '0'} label={`${workLabel}, ${tr('columns.quantity')}: ${name}`} disabled={frozen}
                    placeholder={formatDecimals(openQuantity(row) ?? 0, 0, 6) || '0'} onCommit={(text) => setQuantity(order, text)} />
                </td>
              ) : order.extraOf && row && !frozen ? (
                <td className="exec-input">
                  <Field className="exec-quantity exec-order-quantity" value={order.extraQuantity === undefined ? '' : formatDecimals(order.extraQuantity, 0, 6) || '0'} label={`${t('execution.variationMoreOf')}, ${tr('columns.quantity')}: ${name}`}
                    placeholder="0" onCommit={(text) => setExtraQuantity(order, text)} />
                </td>
              ) : <td className="oa-number">{quantity ? formatDecimals(quantity, 0, 6) : ''}</td>}
              <td className="exec-unit" title={postQuantity !== null && row?.kind === 'post' ? t('execution.dropOf', { quantity: `${formatDecimals(postQuantity, 0, 6)} ${row.unit}`.trim() }) : undefined}>{(quantity || order.extraOf) && row?.kind === 'post' ? row.unit : ''}</td>
              <td className="oa-number">{quantity ? money(Math.abs(amount / quantity)) : ''}</td>
              {/* Nothing typed: what the work in the estimate comes to. */}
              <td className="exec-input exec-order-amount">
                {/* The way to its work in the estimate, with all the columns there are; work that is only an amount gets its place there first. */}
                {(inEstimate || (!less && !frozen)) && (
                  <button type="button" className={`exec-order-estimate${row ? ' is-linked' : ''}`} title={estimateText} aria-label={`${estimateText}: ${name}`} onClick={() => onWorkOut(order)}><ExtraWorkIcon less={less} /></button>
                )}
                <Field value={setAt === 0 && order.amount === undefined ? '' : formatDecimals(setAt, 2) || '0'} display={money(setAt)} label={`${tr('columns.amount')}: ${name}`} disabled={frozen}
                  placeholder={money(0)} onCommit={(text) => setAmount(order, text)} />
              </td>
              {back !== 0 ? (
                <>
                  {showPrevious && <td />}
                  <td />
                  <td className="oa-number exec-order-term">{money(back)}</td>
                  <td /><td /><td /><td />
                </>
              ) : done === null ? (
                // Not in this term: the row says why, when there is a reason.
                <>
                  <td colSpan={wide} className="exec-order-status">
                    {reason && <span className="exec-item-reason" title={agreedDay ? t('execution.agreedAfterTerm', { date: dateFormat.format(agreedDay) }) : undefined}>{reason}</span>}
                  </td>
                  <td /><td /><td /><td />
                </>
              ) : itsRow ? (
                <>
                  {showPrevious && <td />}
                  <td />
                  <td className="oa-number exec-order-term">{itsRow.term !== 0 ? money(itsRow.term) : ''}</td>
                  <td /><td /><td /><td />
                </>
              ) : (
                // The columns of the posts: before this term, in it, and up to it.
                <>
                  {showPrevious && <td className="oa-number">{earlier !== 0 && !less ? percent(earlier, whole) : ''}</td>}
                  <td />
                  <td className="oa-number exec-order-term">{money(done - earlier)}</td>
                  {typed ? (
                    <td className="exec-input exec-input--share exec-order-share">
                      <Field value={formatDecimals(done / whole * 100, 0, 2) || '0'} label={`${t('execution.workDone')}: ${name}`} placeholder="%" onCommit={(text) => setShare(order, text)} />
                    </td>
                  ) : <td className="oa-number">{less ? '' : percent(done, whole)}</td>}
                  <td />
                  <td className="oa-number">{money(done)}</td>
                  <td className="oa-number">{money(whole - done)}</td>
                </>
              )}
            </tr>
            {!less && held > 0 && openId === order.id && work(order)}
            {picks && expanded && (
              <tr className="exec-order-more">
                <td />
                <td colSpan={all - 1}>
                  <div className="exec-item-details">
                    <label className="exec-order-field">
                      <span>{t('execution.variationMoreOf')}</span>
                      <select className="oa-field oa-field--compact exec-variation-work" aria-label={`${t('execution.variationMoreOf')}: ${name}`} value={order.extraOf ?? ''} onChange={(e) => pickExtra(order, e.target.value)}>
                        <option value="">{t('execution.variationOwnAmount')}</option>
                        {order.extraOf && !extraRows.some(candidate => candidate.id === order.extraOf) && <option value={order.extraOf}>{t('execution.variationGone')}</option>}
                        {extraRows.map(candidate => <option key={candidate.id} value={candidate.id} disabled={candidate.kind === 'chapter'}>{'\u2003'.repeat(candidate.depth) + rowName(candidate)}</option>)}
                      </select>
                    </label>
                  </div>
                </td>
              </tr>
            )}
            {less && expanded && (
              <tr className="exec-order-more">
                <td />
                <td colSpan={all - 1}>
                  <div className="exec-item-details">
                    {/* One question, by the kind of work: where it stands in the estimate, or what is dropped from it. */}
                    <label className="exec-order-field">
                      <span>{workLabel}</span>
                      <select className="oa-field oa-field--compact exec-variation-work" aria-label={`${workLabel}: ${name}`} title={own ? undefined : t('execution.lessWorkPoint')} value={own ?? ''} onChange={(e) => link(order, e.target.value)}>
                        <option value="">{t('execution.variationAmountOnly')}</option>
                        {own && !row && <option value={own}>{t('execution.variationGone')}</option>}
                        {statement.rows.filter(candidate => candidate.kind === 'chapter' || candidate.inContract !== false).map(candidate => option(candidate, order))}
                      </select>
                    </label>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        );
      })}
      {milestones}
      {/* The row that adds work is always there: folding takes the orders away, not the way to add one. */}
      {(!frozen || ((open || none) && deviationList)) && (
        <tbody ref={none ? rootRef : undefined} className={`exec-orders-foot${none ? ' exec-orders-foot--alone' : ''}`} data-section={none ? 'orders' : undefined}>
          {/* The buttons, and nothing else: an order that is not agreed yet says so on its own row. */}
          {!frozen && (
            <tr className="exec-orders-add">
              <td />
              <td colSpan={all - 1}>
                <div className="exec-foot-line">
                  {addButton(false)}{addButton(true)}{more}
                </div>
              </td>
            </tr>
          )}
          {(open || none) && deviationList && <tr className="exec-orders-deviations"><td /><td colSpan={all - 1}>{deviationList}</td></tr>}
        </tbody>
      )}
    </>
  );
};
