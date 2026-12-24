// Issue #46, step 2: the execution statement. Per term the quantities carried
// out per post, next to the estimate; the estimate itself does not change.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutionView } from '@/components/execution/ExecutionView';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { serializeProject, deserializeProject } from '@/services/file/fileService';
import { sanitizeWorkspaceLayouts } from '@/utils/settings';
import { parseLocaleNumber } from '@/utils/formatting';
import {
  addTerm, buildExecutionStatement, buildTermsOverview, contractFactor, dayAfter, filterCounts, nextPeriod, parsePercent, periodOverlapsEarlier, periodReversed,
  postStatus, postsUnder, previousShareOf, progressOf, readExecution, removeTerm, setTermQuantities, setTermQuantity, shareEntries, termNumbers, updateTerm,
  valueOfTerm, valueOfWork, visibleRows,
  type ExecutionPostRow,
} from '@/services/execution/executionStatement';
import type { CostItem, ExecutionData } from '@/types/costModel';

/** Chapter 21 with two posts (one with a resource line and a sub-post), a loose line, and an empty chapter. */
function sampleItems(): CostItem[] {
  return recalculateItems([
    makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'a', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: 50 }),
    makeCostItem({ id: 'b', code: '21.20', description: 'Vloer beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10 }),
    makeCostItem({ id: 'b1', description: 'Beton', rowType: 'regel', depth: 2, parentId: 'b', quantity: 10, normQuantity: 0, normUnitPrice: 200 }),
    makeCostItem({ id: 'b2', description: 'Bewaking', rowType: 'bewakingspost', depth: 2, parentId: 'b', quantity: 1 }),
    makeCostItem({ id: 't', description: 'Toelichting', rowType: 'tekstregel', depth: 1, parentId: 'h1' }),
    makeCostItem({ id: 'h2', code: '22', description: 'LEEG', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 't2', description: 'Alleen tekst', rowType: 'tekstregel', depth: 1, parentId: 'h2' }),
  ]);
}

const twoTerms: ExecutionData = {
  terms: [
    { id: 't1', description: 'ruwbouw', periodEnd: '2026-11-01', quantities: { a: 40 } },
    { id: 't2', description: '', quantities: { a: 25, b: 5 } },
  ],
};

describe('execution data (issue #46)', () => {
  it('reads missing or broken data as no terms', () => {
    expect(readExecution(undefined)).toEqual({ terms: [] });
    expect(readExecution(null)).toEqual({ terms: [] });
    expect(readExecution({ terms: 'x' })).toEqual({ terms: [] });
    const read = readExecution({
      terms: [
        { id: 't1', description: 'een', periodEnd: '1-12-2026', quantities: { a: 4, b: 0, c: Number.NaN, d: '3' } },
        { id: 't1', description: 'dubbel', quantities: {} },
        { description: 'zonder id' },
        'x',
        { id: 't2', periodStart: '2026-11-01', periodEnd: '2026-12-01' },
        { id: 't3', periodStart: '2026-02-30', periodEnd: 20261201 },
      ],
    });
    expect(read).toEqual({
      terms: [
        { id: 't1', description: 'een', quantities: { a: 4 } },
        { id: 't2', description: '', periodStart: '2026-11-01', periodEnd: '2026-12-01', quantities: {} },
        { id: 't3', description: '', quantities: {} },
      ],
    });
  });

  it('adds, changes and removes terms without touching the old data', () => {
    const start: ExecutionData = { terms: [] };
    const one = addTerm(start, 't1', { periodEnd: '2026-12-01' });
    expect(start.terms).toHaveLength(0);
    expect(one.terms).toEqual([{ id: 't1', number: 1, description: '', periodEnd: '2026-12-01', quantities: {} }]);
    const named = updateTerm(one, 't1', { description: 'ruwbouw', periodEnd: '' });
    expect(named.terms[0]).toEqual({ id: 't1', number: 1, description: 'ruwbouw', quantities: {} });
    const filled = setTermQuantity(named, 't1', 'a', 12.5);
    expect(filled.terms[0].quantities).toEqual({ a: 12.5 });
    expect(named.terms[0].quantities).toEqual({});
    expect(setTermQuantity(filled, 't1', 'a', 0).terms[0].quantities).toEqual({});
    expect(removeTerm(filled, 't1').terms).toEqual([]);
  });

  it('a term covers a period; either side may stay open', () => {
    const one = addTerm({ terms: [] }, 't1', { periodStart: '2026-11-01', periodEnd: '2026-11-30' });
    expect(one.terms[0]).toEqual({ id: 't1', number: 1, description: '', periodStart: '2026-11-01', periodEnd: '2026-11-30', quantities: {} });
    const moved = updateTerm(one, 't1', { periodStart: '2026-11-03' });
    expect(moved.terms[0]).toMatchObject({ periodStart: '2026-11-03', periodEnd: '2026-11-30' });
    expect(updateTerm(moved, 't1', { periodStart: '' }).terms[0]).toEqual({ id: 't1', number: 1, description: '', periodEnd: '2026-11-30', quantities: {} });
    expect(periodReversed({ periodStart: '2026-12-02', periodEnd: '2026-12-01' })).toBe(true);
    expect(periodReversed({ periodStart: '2026-12-01', periodEnd: '2026-12-01' })).toBe(false);
    expect(periodReversed({ periodStart: '2026-12-02' })).toBe(false);
    expect(periodReversed({ periodEnd: '2026-12-01' })).toBe(false);
  });

  it('a period that begins on or before the end of an earlier term overlaps it', () => {
    const data: ExecutionData = {
      terms: [
        { id: 't1', description: '', periodStart: '2026-10-01', periodEnd: '2026-10-31', quantities: {} },
        { id: 't2', description: '', periodStart: '2026-11-01', periodEnd: '2026-11-30', quantities: {} },
        { id: 't3', description: '', periodStart: '2026-11-30', quantities: {} },
        { id: 't4', description: '', quantities: {} },
        { id: 't5', description: '', periodEnd: '2026-11-15', quantities: {} },
      ],
    };
    expect(['t1', 't2', 't3', 't4', 't5', 'x'].map(id => periodOverlapsEarlier(data, id))).toEqual([false, false, true, false, true, false]);
  });

  it('sets several quantities of a term at once', () => {
    const one = setTermQuantities(addTerm({ terms: [] }, 't1'), 't1', { a: 2, b: 3 });
    expect(one.terms[0].quantities).toEqual({ a: 2, b: 3 });
    expect(setTermQuantities(one, 't1', { a: 0, c: 4 }).terms[0].quantities).toEqual({ b: 3, c: 4 });
    expect(setTermQuantities(one, 'other', { a: 9 })).toEqual(one);
  });

  it('a new term starts the day after the latest one ended', () => {
    expect(dayAfter('2026-11-30')).toBe('2026-12-01');
    expect(dayAfter('2026-12-31')).toBe('2027-01-01');
    expect(dayAfter('2028-02-28')).toBe('2028-02-29');
    // The first term: no earlier end to start from.
    expect(nextPeriod({ terms: [] }, '2026-12-02')).toEqual({ periodStart: undefined, periodEnd: '2026-12-02' });
    const one = addTerm({ terms: [] }, 't1', { periodEnd: '2026-11-30' });
    expect(nextPeriod(one, '2026-12-20')).toEqual({ periodStart: '2026-12-01', periodEnd: '2026-12-20' });
    // A term without an end date is skipped; the one before it counts.
    expect(nextPeriod(addTerm(one, 't2'), '2026-12-20')).toEqual({ periodStart: '2026-12-01', periodEnd: '2026-12-20' });
    // Two terms on one day: the second starts tomorrow, so it cannot end today.
    expect(nextPeriod(one, '2026-11-30')).toEqual({ periodStart: '2026-12-01' });
  });
});

describe('execution statement (issue #46)', () => {
  const post = (statement: ReturnType<typeof buildExecutionStatement>, id: string) =>
    statement.rows.find(row => row.kind === 'post' && row.id === id) as ExecutionPostRow;

  it('lists the top-most posts under their chapters; parts of a post and empty chapters are left out', () => {
    const statement = buildExecutionStatement(sampleItems(), twoTerms, 't2');
    expect(statement.rows.map(row => `${row.kind}:${row.id}`)).toEqual(['chapter:h1', 'post:a', 'post:b']);
  });

  it('splits what is executed into previous terms, this term and the total to date', () => {
    const statement = buildExecutionStatement(sampleItems(), twoTerms, 't2');
    const a = post(statement, 'a');
    expect(a).toMatchObject({ budgetQuantity: 100, unitPrice: 50, budgetAmount: 5000, previous: 40, term: 25, toDate: 65, previousAmount: 2000, termAmount: 1250, toDateAmount: 3250 });
    expect(progressOf(a)).toBeCloseTo(0.65);
    const b = post(statement, 'b');
    expect(b).toMatchObject({ budgetQuantity: 10, unitPrice: 200, budgetAmount: 2000, previous: 0, term: 5, toDate: 5, toDateAmount: 1000 });
    expect(statement.rows[0]).toMatchObject({ kind: 'chapter', budgetAmount: 7000, previousAmount: 2000, termAmount: 2250, toDateAmount: 4250 });
    expect(statement.totals).toEqual({ budgetAmount: 7000, previousAmount: 2000, termAmount: 2250, toDateAmount: 4250 });
    expect(progressOf(statement.totals)).toBeCloseTo(4250 / 7000);
  });

  it('an earlier term does not see what came after it', () => {
    const statement = buildExecutionStatement(sampleItems(), twoTerms, 't1');
    expect(post(statement, 'a')).toMatchObject({ previous: 0, term: 40, toDate: 40 });
    expect(post(statement, 'b')).toMatchObject({ previous: 0, term: 0, toDate: 0 });
    expect(statement.totals.toDateAmount).toBe(2000);
  });

  it('a loose resource line directly under a chapter is a row of its own', () => {
    const items = recalculateItems([
      makeCostItem({ id: 'h', rowType: 'chapter', depth: 0, parentId: null }),
      makeCostItem({ id: 'r', description: 'Kraan', rowType: 'regel', depth: 1, parentId: 'h', quantity: 4, normQuantity: 0, normUnitPrice: 250 }),
    ]);
    const statement = buildExecutionStatement(items, { terms: [{ id: 't', description: '', quantities: { r: 1 } }] }, 't');
    expect(post(statement, 'r')).toMatchObject({ budgetQuantity: 4, budgetAmount: 1000, toDate: 1, toDateAmount: 250 });
  });

  it('a post without a budgeted quantity counts at its price per unit, and has no percentage', () => {
    const items = recalculateItems([
      makeCostItem({ id: 'z', rowType: 'begrotingspost', depth: 0, parentId: null, quantity: 0, materialPrice: 30 }),
    ]);
    const statement = buildExecutionStatement(items, { terms: [{ id: 't', description: '', quantities: { z: 3 } }] }, 't');
    const z = post(statement, 'z');
    expect(z).toMatchObject({ budgetQuantity: 0, budgetAmount: 0, unitPrice: 30, toDateAmount: 90 });
    expect(progressOf(z)).toBeNull();
  });

  it('counts booked posts that are no row any more; they are in none of the amounts', () => {
    // 'gone' is deleted, 'b1' is part of post b, 'zero' nets out to nothing.
    const data: ExecutionData = {
      terms: [
        { id: 't1', description: '', quantities: { a: 10, gone: 3, zero: 2 } },
        { id: 't2', description: '', quantities: { b1: 2, zero: -2, later: 1 } },
        { id: 't3', description: '', quantities: { later: 1 } },
      ],
    };
    expect(buildExecutionStatement(sampleItems(), data, 't1').missing).toBe(2);
    const second = buildExecutionStatement(sampleItems(), data, 't2');
    expect(second.missing).toBe(3);
    expect(second.totals.toDateAmount).toBe(500);
  });

  it('leaves out a row whose parent is not there, as the estimate total does', () => {
    const items = recalculateItems([
      ...sampleItems(),
      makeCostItem({ id: 'o', description: 'Wees', rowType: 'begrotingspost', depth: 1, parentId: 'elsewhere', quantity: 2, materialPrice: 10 }),
    ]);
    const statement = buildExecutionStatement(items, { terms: [{ id: 't', description: '', quantities: { o: 1 } }] }, 't');
    expect(statement.rows.map(row => row.id)).toEqual(['h1', 'a', 'b']);
    expect(statement.totals.budgetAmount).toBe(7000);
    expect(statement.missing).toBe(1);
  });

  it('a post with a total but no quantity is a lump sum of one', () => {
    const items = recalculateItems([
      makeCostItem({ id: 'l', rowType: 'begrotingspost', depth: 0, parentId: null, quantity: 0 }),
      makeCostItem({ id: 'l1', rowType: 'regel', depth: 1, parentId: 'l', quantity: 10, normQuantity: 0, normUnitPrice: 200 }),
    ]);
    const statement = buildExecutionStatement(items, { terms: [{ id: 't', description: '', quantities: { l: 0.5 } }] }, 't');
    const l = post(statement, 'l');
    expect(l).toMatchObject({ budgetQuantity: 1, unitPrice: 2000, budgetAmount: 2000, toDateAmount: 1000 });
    expect(progressOf(l)).toBe(0.5);
  });

  it('finds the posts below a chapter, also under its sub-chapters', () => {
    const items = recalculateItems([
      makeCostItem({ id: 'h', rowType: 'chapter', depth: 0, parentId: null }),
      makeCostItem({ id: 's', rowType: 'chapter', depth: 1, parentId: 'h' }),
      makeCostItem({ id: 'p1', rowType: 'begrotingspost', depth: 2, parentId: 's', quantity: 1, materialPrice: 10 }),
      makeCostItem({ id: 'p2', rowType: 'begrotingspost', depth: 1, parentId: 'h', quantity: 1, materialPrice: 10 }),
      makeCostItem({ id: 'k', rowType: 'chapter', depth: 0, parentId: null }),
      makeCostItem({ id: 'p3', rowType: 'begrotingspost', depth: 1, parentId: 'k', quantity: 1, materialPrice: 10 }),
    ]);
    const { rows } = buildExecutionStatement(items, { terms: [] }, null);
    expect(postsUnder(rows, 'h').map(row => row.id)).toEqual(['p1', 'p2']);
    expect(postsUnder(rows, 's').map(row => row.id)).toEqual(['p1']);
    expect(postsUnder(rows, 'k').map(row => row.id)).toEqual(['p3']);
    expect(postsUnder(rows, 'p1')).toEqual([]);
  });

  it('values the work at contract level by the share executed', () => {
    const totals = { budgetAmount: 7000, previousAmount: 0, termAmount: 0, toDateAmount: 3500 };
    expect(valueOfTerm({ ...totals, termAmount: 700 }, 10000)).toBe(1000);
    expect(valueOfTerm({ ...totals, budgetAmount: 0, termAmount: 700 }, 10000)).toBe(0);
    expect(valueOfWork(totals, 10000)).toBe(5000);
    expect(valueOfWork({ ...totals, budgetAmount: 0 }, 10000)).toBe(0);
    // One factor takes any amount of the statement to contract level.
    expect(contractFactor(totals, 10500)).toBe(1.5);
    expect(contractFactor({ ...totals, budgetAmount: 0 }, 10500)).toBe(0);
  });

  it('reads a typed percentage, with or without the sign', () => {
    const parse = (text: string) => parsePercent(text, t => parseLocaleNumber(t, ','));
    expect(parse('40')).toBe(40);
    expect(parse('40%')).toBe(40);
    expect(parse(' 12,5 % ')).toBe(12.5);
    expect(parse('-5')).toBe(-5);
    expect(parse('veel')).toBeNull();
    expect(parse('%')).toBeNull();
  });

  it('a term keeps its number when another term is deleted', () => {
    let data = addTerm(addTerm(addTerm({ terms: [] }, 't1'), 't2'), 't3');
    expect(termNumbers(data)).toEqual([1, 2, 3]);
    data = removeTerm(data, 't2');
    expect(termNumbers(data)).toEqual([1, 3]);
    expect(termNumbers(addTerm(data, 't4'))).toEqual([1, 3, 4]);
    expect(removeTerm(data, 'unknown')).toBe(data);
    // A file from before the numbers: the place in the list counts, and deleting writes the numbers down.
    const old: ExecutionData = { terms: [{ id: 'a', description: '', quantities: {} }, { id: 'b', description: '', quantities: {} }, { id: 'c', description: '', quantities: {} }] };
    expect(termNumbers(old)).toEqual([1, 2, 3]);
    expect(removeTerm(old, 'a').terms.map(term => term.number)).toEqual([2, 3]);
    // Numbers always go up: a stored number that does not, is passed over.
    expect(termNumbers({ terms: [{ ...old.terms[0], number: 4 }, { ...old.terms[1], number: 2 }, old.terms[2]] })).toEqual([4, 5, 6]);
    expect(readExecution({ terms: [{ id: 'a', number: 2 }, { id: 'b', number: 0 }, { id: 'c', number: 1.5 }, { id: 'd', number: '7' }] }).terms.map(term => term.number)).toEqual([2, undefined, undefined, undefined]);
  });

  it('one percentage for a chapter never books back a post that was already further', () => {
    const { rows } = buildExecutionStatement(sampleItems(), twoTerms, 't2');
    const posts = postsUnder(rows, 'h1');
    // Post a stood at 40 of 100 before this term, post b at nothing of 10.
    expect(shareEntries(posts, 0.5, {})).toEqual({ a: 10, b: 5 });
    expect(shareEntries(posts, 0.3, {})).toEqual({ b: 3 });
    expect(shareEntries(posts, 0.3, { a: 25, b: 5 })).toEqual({ a: 0, b: 3 });
    // What is stored already does not come back.
    expect(shareEntries(posts, 0.5, { a: 10, b: 5 })).toEqual({});
  });

  it('tells where a post stands, counts the posts per choice and draws only what is asked', () => {
    const data: ExecutionData = { terms: [{ id: 't', description: '', quantities: { a: 100, b: 12 } }] };
    const { rows } = buildExecutionStatement(sampleItems(), data, 't');
    const a = post({ rows } as ReturnType<typeof buildExecutionStatement>, 'a');
    const b = post({ rows } as ReturnType<typeof buildExecutionStatement>, 'b');
    expect(postStatus(a)).toBe('done');
    expect(postStatus(b)).toBe('over');
    expect(postStatus({ ...b, toDate: 4 })).toBe('busy');
    expect(postStatus({ ...b, toDate: 0 })).toBe('notStarted');
    // Anything on a post without a budget is more than budgeted.
    expect(postStatus({ ...b, budgetQuantity: 0, toDate: 1 })).toBe('over');
    expect(filterCounts(rows)).toEqual({ all: 2, notStarted: 0, busy: 0, done: 1, over: 1, thisTerm: 2 });
    const ids = (filter: Parameters<typeof visibleRows>[1], collapsed: string[] = [], keep: string[] = []) =>
      visibleRows(rows, filter, new Set(collapsed), new Set(keep)).map(row => row.id);
    expect(ids('all')).toEqual(['h1', 'a', 'b']);
    expect(ids('done')).toEqual(['h1', 'a']);
    expect(ids('notStarted')).toEqual([]);
    // A post you are filling in stays, also when it no longer passes the filter.
    expect(ids('notStarted', [], ['b'])).toEqual(['h1', 'b']);
    expect(ids('all', ['h1'])).toEqual(['h1']);
    expect(previousShareOf(a)).toBe(0);
    expect(previousShareOf({ ...b, budgetQuantity: 0 })).toBe(0);
    expect(previousShareOf({ budgetAmount: 0, previousAmount: 5, termAmount: 0, toDateAmount: 5 })).toBeNull();
  });

  it('puts all terms next to each other: what each one added per row', () => {
    const overview = buildTermsOverview(sampleItems(), twoTerms);
    expect(overview.rows.map(row => row.id)).toEqual(['h1', 'a', 'b']);
    expect(overview.termAmounts.get('a')).toEqual([2000, 1250]);
    expect(overview.termAmounts.get('b')).toEqual([0, 1000]);
    expect(overview.termAmounts.get('h1')).toEqual([2000, 2250]);
    expect(overview.termTotals).toEqual([2000, 2250]);
    expect(overview.totals.toDateAmount).toBe(4250);
    expect(buildTermsOverview(sampleItems(), { terms: [] }).termTotals).toEqual([]);
  });
});

describe('execution view', () => {
  const initial = useAppStore.getState();
  let node: HTMLDivElement, root: Root;
  const s = () => useAppStore.getState();
  const execution = () => readExecution(s().schedule.execution);
  const modified = () => s().documents.find(d => d.id === 'e46')!.isModified;
  const button = (text: string) => [...node.querySelectorAll('button')].find(b => b.textContent === text)!;
  const fields = (column: 'term' | 'share' | 'toDate' | 'amount' | 'chapterShare') => [...node.querySelectorAll<HTMLInputElement>(`input[data-column="${column}"]`)];
  /** The rows of the estimate; the orders and milestones under them have bodies of their own. */
  const bodyRows = () => [...node.querySelectorAll('tbody:not([class]) tr')];
  const plain = (text: string | null | undefined) => (text ?? '').replace(/\s/g, ' ');

  async function type(el: HTMLInputElement, value: string, key: 'Enter' | 'blur' = 'blur') {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      if (key === 'Enter') el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      else el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
  }
  /** The tabs above the table: "Alle termijnen" first, then one per term. */
  const tabs = () => [...node.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([data-tab])')];
  const chosenTab = () => node.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')!;
  const tabNames = () => tabs().map(tab => tab.getAttribute('aria-label') ?? tab.textContent!);
  const pickTerm = (index: number) => act(async () => tabs()[index + 1].click());
  const pickAll = () => act(async () => tabs()[0].click());
  /** The panel with the name and the period of the term; a new term opens it, and so does a click on the chosen tab. */
  const details = () => node.querySelector('.exec-popover');
  async function openDetails() {
    if (!details()) await act(async () => chosenTab().click());
  }

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    useAppStore.setState(initial, true);
    s().addDocument({ id: 'e46', items: sampleItems() });
    s().updateDocument('e46', { isModified: false });
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    await act(async () => root.render(<ExecutionView />));
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

  it('starts with one line and one button; the first term gets today as its date', async () => {
    expect(node.querySelector('table')).toBeNull();
    // What a term is and what you do in it; the help page has the rest.
    expect(node.querySelector('.exec-empty p')!.textContent).toBe('Een termijn is een periode waarover je afrekent, bijvoorbeeld een maand. Per termijn vul je in hoe ver het werk is.');
    await act(async () => button('Nieuwe termijn').click());
    expect(execution().terms).toHaveLength(1);
    expect(execution().terms[0].number).toBe(1);
    expect(execution().terms[0].periodEnd).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(modified()).toBe(true);
    expect(bodyRows()).toHaveLength(3);
    // The picker says which term and up to when.
    expect(tabNames()).toHaveLength(2);
    expect(tabNames()[0]).toBe('Alle termijnen');
    expect(tabNames()[1]).toMatch(/^Termijn 1 · t\/m .*\d{4}$/);
    expect(chosenTab()).toBe(tabs()[1]);
    expect(node.querySelector('[role="tablist"]')!.getAttribute('aria-label')).toBe('Termijn');
    // Name and period come with a new term, and are out of the way once you close them.
    expect(node.querySelectorAll('input[type="date"]')).toHaveLength(2);
    await act(async () => button('Sluiten').click());
    expect(node.querySelector('input[type="date"]')).toBeNull();
    expect(chosenTab().getAttribute('aria-expanded')).toBe('false');
  });

  it('a percentage complete is stored as a quantity; the totals are in direct costs and at contract level', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('share')[0], '40');
    expect(execution().terms[0].quantities).toEqual({ a: 40 });
    expect(fields('share')[0].value).toBe('40');
    expect(fields('toDate')[0].value).toBe('40');
    // Two total rows under the columns: budgeted, this term (quantity) and amount, total %, (quantity) and amount, still to do.
    // The first term has no column for the terms before it.
    const foot = [...node.querySelectorAll('tfoot tr')].map(row => [...row.querySelectorAll('td')].map(td => plain(td.textContent)));
    expect(foot.map(cells => cells[1])).toEqual(['Totaal · Directe kosten', 'Aanneemsom excl. BTW']);
    for (const cells of foot) {
      // No contract entered: the contract sum follows the estimate total, so both rows say the same.
      expect(cells[2]).toContain('7.000,00');
      expect(cells).toHaveLength(9);
      expect(cells[3]).toBe('');
      expect(cells[4]).toContain('2.000,00');
      expect(cells[5]).toBe('28,6%');
      expect(cells[7]).toContain('2.000,00');
      expect(cells[8]).toContain('5.000,00');
    }
    // What the amounts are is a tooltip, not a line of text on screen.
    expect(node.querySelector('tfoot td[title]')!.getAttribute('title')).toContain('Het is niet wat er is uitgegeven.');
    expect(node.textContent).not.toContain('Het is niet wat er is uitgegeven.');
  });

  it('in a later term the percentage and the quantity are the stand up to that term', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('share')[0], '40');
    await act(async () => button('Nieuwe termijn').click());
    expect(execution().terms).toHaveLength(2);
    expect(chosenTab()).toBe(tabs()[2]);
    const groups = () => [...node.querySelectorAll('.exec-groups th')].map(th => th.textContent);
    // Where the post stood before this term.
    expect(groups()).toEqual(['Begroot', 'Vorige termijnen', 'Deze termijn', 'Totaal gereed', 'Nog te doen']);
    expect(bodyRows()[1].querySelectorAll('td')).toHaveLength(13);
    expect(bodyRows()[1].querySelectorAll('td')[6].textContent).toBe('40%');
    // Back in the first term nothing came before it: the column is gone, in the head, the rows and the totals.
    await pickTerm(0);
    expect(groups()).toEqual(['Begroot', 'Deze termijn', 'Totaal gereed', 'Nog te doen']);
    expect(bodyRows()[0].querySelectorAll('td')).toHaveLength(9);
    expect(bodyRows()[1].querySelectorAll('td')).toHaveLength(12);
    expect(fields('share')[0].value).toBe('40');
    await pickTerm(1);
    await type(fields('toDate')[0], '65');
    expect(execution().terms[1].quantities).toEqual({ a: 25 });
    expect(fields('share')[0].value).toBe('65');
    expect(fields('amount')[0].value).toBe('1250');
    await type(fields('share')[0], '80%');
    expect(execution().terms[1].quantities).toEqual({ a: 40 });
    expect(fields('toDate')[0].value).toBe('80');
  });

  it('an amount typed for this term is stored as the quantity it buys', async () => {
    await act(async () => button('Nieuwe termijn').click());
    // Post a: 100 m² at 50 per m², so 1000 is 20 m².
    await type(fields('amount')[0], '1000');
    expect(execution().terms[0].quantities).toEqual({ a: 20 });
    expect(fields('toDate')[0].value).toBe('20');
    expect(fields('share')[0].value).toBe('20');
    expect(fields('amount')[0].value).toBe('1000');
    // Leaving the amount as it is stores nothing new.
    const steps = s().undoStack.length;
    await type(fields('amount')[0], '1000');
    expect(s().undoStack.length).toBe(steps);
    // An empty field shows what goes in it: a percentage, the unit, or the currency sign.
    expect(fields('share')[1].placeholder).toBe('%');
    expect(fields('toDate')[1].placeholder).toBe('m²');
    expect(fields('amount')[1].placeholder).toBe('€');
    expect([...node.querySelectorAll('.exec-groups th')].map(th => th.textContent)).toEqual(
      ['Begroot', 'Deze termijn', 'Totaal gereed', 'Nog te doen']);
  });

  it('unreadable input stores nothing and stays in the field, marked; clearing the field removes the quantity', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('toDate')[0], '40');
    await type(fields('toDate')[0], 'veel');
    expect(execution().terms[0].quantities).toEqual({ a: 40 });
    expect(fields('toDate')[0].value).toBe('veel');
    expect(fields('toDate')[0].getAttribute('aria-invalid')).toBe('true');
    // A percentage goes in the percentage column; in a quantity it is not a number.
    await type(fields('toDate')[0], '50%');
    expect(fields('toDate')[0].getAttribute('aria-invalid')).toBe('true');
    expect(execution().terms[0].quantities).toEqual({ a: 40 });
    // Enter does not walk away from it.
    fields('toDate')[0].focus();
    await type(fields('toDate')[0], 'heel veel', 'Enter');
    expect(document.activeElement).toBe(fields('toDate')[0]);
    await act(async () => fields('toDate')[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(fields('toDate')[0].value).toBe('40');
    expect(fields('toDate')[0].getAttribute('aria-invalid')).toBeNull();
    await type(fields('toDate')[0], '');
    expect(execution().terms[0].quantities).toEqual({});
  });

  it('an emptied field means nothing in this term, not everything booked back', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('toDate')[0], '40');
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('toDate')[0], '65');
    expect(execution().terms[1].quantities).toEqual({ a: 25 });
    await type(fields('share')[0], '');
    expect(execution().terms[1].quantities).toEqual({});
    expect(fields('toDate')[0].value).toBe('40');
    expect(fields('share')[0].value).toBe('40');
  });

  it('a typed amount stays exact on a post of one with a large price', async () => {
    await act(async () => s().setItems(recalculateItems([
      makeCostItem({ id: 'big', description: 'Aanneming', rowType: 'begrotingspost', depth: 0, parentId: null, unit: 'post', quantity: 1, materialPrice: 250000 }),
    ])));
    await act(async () => button('Nieuwe termijn').click());
    const amount = () => fields('amount')[0];
    await type(amount(), '12345,67');
    expect(execution().terms[0].quantities.big * 250000).toBeCloseTo(12345.67, 6);
    expect(amount().value).toBe('12345,67');
    await type(amount(), '12345,80');
    expect(execution().terms[0].quantities.big * 250000).toBeCloseTo(12345.8, 6);
    expect(amount().value).toBe('12345,8');
  });

  it('Enter passes over a field that is switched off, and never lands on the field of a chapter', async () => {
    await act(async () => s().setItems(recalculateItems([
      makeCostItem({ id: 'h1', rowType: 'chapter', depth: 0, parentId: null }),
      makeCostItem({ id: 'p1', rowType: 'begrotingspost', depth: 1, parentId: 'h1', quantity: 10, materialPrice: 5 }),
      makeCostItem({ id: 'p2', rowType: 'begrotingspost', depth: 1, parentId: 'h1', quantity: 10 }),
      makeCostItem({ id: 'h2', rowType: 'chapter', depth: 0, parentId: null }),
      makeCostItem({ id: 'p3', rowType: 'begrotingspost', depth: 1, parentId: 'h2', quantity: 10, materialPrice: 5 }),
    ])));
    await act(async () => button('Nieuwe termijn').click());
    // Without a price an amount cannot be converted.
    expect(fields('amount').map(el => el.disabled)).toEqual([false, true, false]);
    fields('amount')[0].focus();
    await type(fields('amount')[0], '10', 'Enter');
    expect(execution().terms[0].quantities).toEqual({ p1: 2 });
    expect(document.activeElement).toBe(fields('amount')[2]);
    // From the last post of a chapter to the first post of the next one.
    fields('share')[1].focus();
    await type(fields('share')[1], '50', 'Enter');
    expect(document.activeElement).toBe(fields('share')[2]);
    expect(execution().terms[0].quantities).toEqual({ p1: 2, p2: 5 });
  });

  it('a percentage on a chapter sets every post below it as one step, and shows where the chapter stands', async () => {
    await act(async () => button('Nieuwe termijn').click());
    // Chapters only: a field on the total would set the whole estimate with one typing error.
    expect(fields('chapterShare')).toHaveLength(1);
    expect(fields('chapterShare')[0].getAttribute('aria-label')).toBe('% gereed voor alle posten hieronder. Een post die in een eerdere termijn al verder was, blijft staan.: 21 BETONWERK');
    const steps = s().undoStack.length;
    await type(fields('chapterShare')[0], '50', 'Enter');
    expect(execution().terms[0].quantities).toEqual({ a: 50, b: 5 });
    expect(s().undoStack.length).toBe(steps + 1);
    expect(fields('chapterShare')[0].value).toBe('50');
    // In a later term a lower percentage books nothing back: the posts stay where they were.
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('chapterShare')[0], '40');
    expect(execution().terms[1].quantities).toEqual({});
    expect(s().undoStack.length).toBe(steps + 2);
    expect(fields('chapterShare')[0].value).toBe('50');
    await type(fields('chapterShare')[0], '100%');
    expect(execution().terms[1].quantities).toEqual({ a: 50, b: 5 });
    expect(fields('chapterShare')[0].value).toBe('100');
    // Text that is no number stays, marked.
    await type(fields('chapterShare')[0], 'alles');
    expect(fields('chapterShare')[0].getAttribute('aria-invalid')).toBe('true');
    expect(execution().terms[1].quantities).toEqual({ a: 50, b: 5 });
  });

  it('Ctrl+Z in a field with nothing half-typed is the undo of the app', async () => {
    await act(async () => button('Nieuwe termijn').click());
    fields('share')[0].focus();
    await type(fields('share')[0], '40', 'Enter');
    const key = (init: KeyboardEventInit) => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); });
    await key({ key: 'z', ctrlKey: true });
    expect(execution().terms[0].quantities).toEqual({});
    await key({ key: 'y', ctrlKey: true });
    expect(execution().terms[0].quantities).toEqual({ a: 40 });
    await key({ key: 'Z', ctrlKey: true, shiftKey: true });
    expect(s().redoStack).toHaveLength(0);
  });

  it('warns about posts that left the estimate, and says when an earlier term is on screen', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('share')[0], '40');
    expect(node.querySelector('.exec-warnings')).toBeNull();
    await act(async () => s().setItems(s().items.filter(item => item.id !== 'a')));
    expect(node.querySelector('.exec-warnings')!.textContent).toContain('Posten die zonder opdracht afwijken');
    await act(async () => button('Nieuwe termijn').click());
    expect(node.textContent).not.toContain('Dit is een eerdere termijn');
    await pickTerm(0);
    expect(node.querySelector('.exec-warnings')!.textContent).toContain('Dit is een eerdere termijn');
    // One click back to the term you normally work in.
    await act(async () => button('Naar laatste termijn').click());
    expect(chosenTab()).toBe(tabs()[2]);
    expect(node.textContent).not.toContain('Dit is een eerdere termijn');
  });

  it('Enter stores once and moves to the post below; leaving a field unchanged stores nothing', async () => {
    await act(async () => button('Nieuwe termijn').click());
    const steps = () => s().undoStack.length;
    const before = steps();
    fields('share')[0].focus();
    await type(fields('share')[0], '40', 'Enter');
    expect(document.activeElement).toBe(fields('share')[1]);
    expect(steps()).toBe(before + 1);
    s().updateDocument('e46', { isModified: false });
    await type(fields('share')[1], '', 'blur');
    await type(fields('share')[0], '40', 'blur');
    await type(fields('toDate')[0], '40', 'blur');
    expect(steps()).toBe(before + 1);
    expect(modified()).toBe(false);
  });

  it('shows what is still to do, and marks a post that got more executed than budgeted', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('toDate')[0], '40');
    const left = () => plain(bodyRows()[1].querySelector('td:last-child')!.textContent);
    expect(left()).toContain('3.000,00');
    expect(node.querySelectorAll('.exec-over')).toHaveLength(0);
    await type(fields('toDate')[0], '120');
    expect(fields('share')[0].value).toBe('120');
    // The fields where it was typed, and what is left.
    expect([...node.querySelectorAll('input.exec-over')]).toEqual([fields('term')[0], fields('share')[0], fields('toDate')[0]]);
    const over = node.querySelectorAll('.exec-over:not(input)');
    expect(over).toHaveLength(1);
    expect(plain(over[0].textContent)).toContain('1.000,00');
    expect(over[0].getAttribute('title')).toBe('Meer uitgevoerd dan begroot');
  });

  it('undo and redo take the quantities back and forth; the estimate rows stay as they were', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('share')[0], '40');
    const itemsBefore = JSON.stringify(s().items);
    await act(async () => { const restored = s().undo(); if (restored) s().setItems(restored); });
    expect(execution().terms[0].quantities).toEqual({});
    expect(fields('share')[0].value).toBe('');
    await act(async () => { const restored = s().undo(); if (restored) s().setItems(restored); });
    expect(s().schedule.execution).toBeUndefined();
    expect(node.querySelector('table')).toBeNull();
    await act(async () => { const restored = s().redo(); if (restored) s().setItems(restored); });
    await act(async () => { const restored = s().redo(); if (restored) s().setItems(restored); });
    expect(execution().terms[0].quantities).toEqual({ a: 40 });
    expect(JSON.stringify(s().items)).toBe(itemsBefore);
  });

  it('in the desktop app, where the answer comes later, Cancel keeps the term and OK deletes it', async () => {
    await act(async () => button('Nieuwe termijn').click());
    const confirm = vi.spyOn(window, 'confirm') as unknown as { mockReturnValue(answer: Promise<boolean>): void };
    confirm.mockReturnValue(Promise.resolve(false));
    await act(async () => button('Termijn verwijderen').click());
    expect(execution().terms).toHaveLength(1);
    confirm.mockReturnValue(Promise.resolve(true));
    await act(async () => button('Termijn verwijderen').click());
    expect(s().schedule.execution).toBeUndefined();
  });

  it('deleting a term asks first; the other terms keep their number', async () => {
    await act(async () => button('Nieuwe termijn').click());
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await act(async () => button('Termijn verwijderen').click());
    expect(confirm).toHaveBeenCalledWith('Termijn 1 verwijderen? De hoeveelheden van deze termijn gaan verloren.');
    expect(execution().terms).toHaveLength(1);
    confirm.mockReturnValue(true);
    await act(async () => button('Nieuwe termijn').click());
    await act(async () => button('Nieuwe termijn').click());
    await pickTerm(1);
    await act(async () => button('Termijn verwijderen').click());
    expect(confirm).toHaveBeenLastCalledWith('Termijn 2 verwijderen? De hoeveelheden van deze termijn gaan verloren.');
    expect(tabNames().map(name => name.slice(0, 9))).toEqual(['Alle term', 'Termijn 1', 'Termijn 3']);
    // The panel goes with the term it was about, so a second click cannot delete the next one.
    expect(details()).toBeNull();
    await act(async () => button('Nieuwe termijn').click());
    expect(execution().terms.map(term => term.number)).toEqual([1, 3, 4]);
    // The last term gone leaves no data behind.
    for (let left = 3; left > 0; left--) {
      await openDetails();
      await act(async () => button('Termijn verwijderen').click());
    }
    expect(s().schedule.execution).toBeUndefined();
  });

  it('the name of a term is stored when you leave the field', async () => {
    const name = () => node.querySelector<HTMLInputElement>('.exec-popover input:not([type="date"])')!;
    const typeOnly = (value: string) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name(), value);
      name().dispatchEvent(new Event('input', { bubbles: true }));
    });
    // A new term starts with its name and period: the panel is open, the cursor in the name.
    await act(async () => button('Nieuwe termijn').click());
    expect(chosenTab().getAttribute('aria-expanded')).toBe('true');
    expect(chosenTab().getAttribute('title')).toBe('Naam en periode');
    expect(details()!.getAttribute('aria-label')).toBe('Termijn 1 · Naam en periode');
    expect(document.activeElement).toBe(name());
    expect(name().closest('label')!.querySelector('span')!.textContent).toBe('Naam termijn');
    await type(name(), 'ruwbouw gereed');
    expect(execution().terms[0].description).toBe('ruwbouw gereed');
    expect(tabNames()[1]).toMatch(/^Termijn 1 · t\/m .* · ruwbouw gereed$/);
    // A click next to the panel closes it and keeps what you were typing.
    await typeOnly('ruwbouw');
    await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(details()).toBeNull();
    expect(chosenTab().getAttribute('aria-expanded')).toBe('false');
    expect(execution().terms[0].description).toBe('ruwbouw');
    // So does Escape; the button has the focus again.
    await openDetails();
    expect(document.activeElement).toBe(name());
    await typeOnly('fundering');
    await act(async () => { name().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(details()).toBeNull();
    expect(execution().terms[0].description).toBe('fundering');
    expect(document.activeElement).toBe(chosenTab());
    await openDetails();
    await act(async () => button('Sluiten').click());
    expect(details()).toBeNull();
  });

  it('a term has a period; the next term starts the day after', async () => {
    const dates = () => [...node.querySelectorAll<HTMLInputElement>('input[type="date"]')];
    await act(async () => button('Nieuwe termijn').click());
    expect(dates().map(el => el.closest('label')!.querySelector('span')!.textContent)).toEqual(['Periode van', 'Periode t/m']);
    expect(dates()[0].value).toBe('');
    await type(dates()[0], '2026-10-01');
    await type(dates()[1], '2026-10-31');
    expect(execution().terms[0]).toMatchObject({ periodStart: '2026-10-01', periodEnd: '2026-10-31' });
    expect(dates()[0].getAttribute('aria-invalid')).toBeNull();
    // The picker names the period, so you see which month a term is.
    expect(tabNames()[1]).toMatch(/^Termijn 1 · 1 okt\.? 2026 – 31 okt\.? 2026$/);
    expect(plain(chosenTab().textContent)).toMatch(/^Termijn 11 okt\.? 2026 – 31 okt\.? 2026$/);
    await act(async () => button('Nieuwe termijn').click());
    // A tab that is not chosen names only its month.
    expect(tabs()[1].textContent).toMatch(/^Termijn 1okt\.? 2026$/);
    expect(execution().terms[1].periodStart).toBe('2026-11-01');
    expect(dates()[0].value).toBe('2026-11-01');
    // A start after the end is kept as typed, and marked.
    await type(dates()[1], '2026-10-15');
    expect(dates().map(el => el.getAttribute('aria-invalid'))).toEqual(['true', 'true']);
    expect(node.querySelector('.exec-warnings')!.textContent).toBe('De periode begint na de einddatum.');
    // A start inside the earlier term is marked too.
    await type(dates()[1], '2026-11-30');
    await type(dates()[0], '2026-10-31');
    expect(dates().map(el => el.getAttribute('aria-invalid'))).toEqual(['true', null]);
    expect(node.querySelector('.exec-warnings')!.textContent).toBe('De periode overlapt met een eerdere termijn.');
    await type(dates()[0], '2026-11-01');
    expect(node.querySelector('.exec-warnings')).toBeNull();
    // A period that is wrong brings its fields on screen when you come to that term.
    await type(dates()[0], '2026-10-31');
    await act(async () => chosenTab().click());
    expect(dates()).toHaveLength(0);
    await pickTerm(0);
    expect(dates()).toHaveLength(0);
    await pickTerm(1);
    expect(dates()).toHaveLength(2);
    await type(dates()[0], '2026-11-01');
    expect(dates()).toHaveLength(2);
    // A date is stored when you leave the field: one step, however it was typed.
    const steps = s().undoStack.length;
    await act(async () => {
      for (const year of ['0002', '0020', '0202', '2026']) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(dates()[1], `${year}-12-15`);
        dates()[1].dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    expect(s().undoStack.length).toBe(steps);
    await act(async () => { dates()[1].dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    expect(s().undoStack.length).toBe(steps + 1);
    expect(execution().terms[1].periodEnd).toBe('2026-12-15');
    // Clearing a date leaves that side open.
    await type(dates()[1], '');
    expect(execution().terms[1].periodEnd).toBeUndefined();
    expect(dates()[0].getAttribute('aria-invalid')).toBeNull();
    expect(tabNames()[2]).toMatch(/^Termijn 2 · vanaf 1 nov\.? 2026$/);
  });

  it('shows only the posts you ask for, with their number; a post you fill in stays on screen', async () => {
    const filter = () => node.querySelector<HTMLSelectElement>('select.exec-filter')!;
    const choose = (value: string) => act(async () => {
      filter().value = value;
      filter().dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('share')[0], '40');
    expect(filter().getAttribute('aria-label')).toBe('Toon');
    expect([...filter().options].map(option => option.textContent)).toEqual(
      ['Alle posten (2)', 'Niet begonnen (1)', 'Bezig (1)', 'Gereed (0)', 'Meer dan begroot (0)', 'Met werk deze termijn (1)']);
    await choose('notStarted');
    // The chapter and the one post that has nothing yet.
    expect(bodyRows().map(row => row.querySelector('.exec-code')!.textContent)).toEqual(['21', '21.20']);
    await type(fields('share')[0], '100');
    expect(execution().terms[0].quantities).toEqual({ a: 40, b: 10 });
    expect(bodyRows()).toHaveLength(2);
    expect([...filter().options].map(option => option.textContent).slice(1, 4)).toEqual(['Niet begonnen (0)', 'Bezig (1)', 'Gereed (1)']);
    // Choosing again starts clean.
    await choose('over');
    expect(bodyRows()).toHaveLength(1);
    expect(bodyRows()[0].textContent).toBe('Geen posten bij deze keuze.');
    // The total stays that of all posts.
    expect(plain(node.querySelector('tfoot')!.textContent)).toContain('4.000,00');
  });

  it('folds the posts of a chapter away, one chapter or all of them', async () => {
    await act(async () => button('Nieuwe termijn').click());
    const toggle = () => node.querySelector<HTMLButtonElement>('tbody .grid-collapse-btn')!;
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().getAttribute('aria-label')).toBe('21 BETONWERK');
    await act(async () => toggle().click());
    expect(bodyRows()).toHaveLength(1);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    // The chevron in the header does all chapters at once.
    const all = () => node.querySelector<HTMLButtonElement>('thead .grid-collapse-btn')!;
    expect(all().getAttribute('aria-label')).toBe('Alles uitklappen');
    await act(async () => all().click());
    expect(bodyRows()).toHaveLength(3);
    expect(all().getAttribute('aria-label')).toBe('Alles inklappen');
    await act(async () => all().click());
    expect(bodyRows()).toHaveLength(1);
  });

  it('puts all terms next to each other; a click on a term opens it', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('share')[0], '40');
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('toDate')[0], '65');
    // The first tab.
    expect(tabNames().map(name => name.slice(0, 9))).toEqual(['Alle term', 'Termijn 1', 'Termijn 2']);
    await pickAll();
    expect(chosenTab().textContent).toBe('Alle termijnen');
    expect(tabs().map(tab => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(node.querySelector('table.exec-terms')).not.toBeNull();
    expect(node.querySelector('thead .grid-collapse-btn')).not.toBeNull();
    expect(node.querySelectorAll('input')).toHaveLength(0);
    const links = () => [...node.querySelectorAll<HTMLButtonElement>('thead .exec-term-link')];
    expect(links().map(link => link.textContent)).toEqual(['Termijn 1', 'Termijn 2']);
    const cells = [...bodyRows()[1].querySelectorAll('td')].map(td => plain(td.textContent));
    expect(cells[3]).toContain('2.000,00');
    expect(cells[4]).toContain('1.250,00');
    expect(cells[5]).toContain('3.250,00');
    expect(cells[6]).toBe('65%');
    expect(cells[7]).toContain('1.750,00');
    // Two total rows: direct costs, and the same at the level of the contract sum.
    const totals = [...node.querySelectorAll('tfoot tr')].map(row => row.querySelectorAll('td')[1].textContent);
    expect(totals).toEqual(['Totaal · Directe kosten', 'Aanneemsom excl. BTW']);
    await act(async () => links()[0].click());
    expect(node.querySelector('table.exec-terms')).toBeNull();
    expect(chosenTab()).toBe(tabs()[1]);
    expect(node.querySelector('.exec-warnings')!.textContent).toContain('Dit is een eerdere termijn');
  });

  it('survives saving and opening the project file', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('share')[0], '40');
    const back = deserializeProject(serializeProject(s().schedule, s().items));
    expect(readExecution(back.schedule.execution).terms[0]).toMatchObject({ number: 1, quantities: { a: 40 } });
  });
});

describe('execution as a workspace view', () => {
  it('a saved workspace layout may open on the execution view', () => {
    const layout = {
      id: 'mine', name: 'Uitvoering', activeContentTab: 'uitvoering', showSchedulePanel: false, showPropertiesPanel: false, showChatPanel: false,
      leftPanelWidth: 240, rightPanelWidth: 300, ifcSplitPercent: 50, gridView: 'wpcalc', gridZoom: 100, pdfZoom: 1, hiddenColumns: {},
    };
    expect(sanitizeWorkspaceLayouts([layout])).toHaveLength(1);
  });
});
