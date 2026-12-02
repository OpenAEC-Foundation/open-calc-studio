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
  addTerm, buildExecutionStatement, dayAfter, nextPeriod, parseExecutedInput, periodOverlapsEarlier, periodReversed, postsUnder, progressOf, readExecution,
  removeTerm, setTermQuantities, setTermQuantity, updateTerm, valueOfTerm, valueOfWork,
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
    expect(one.terms).toEqual([{ id: 't1', description: '', periodEnd: '2026-12-01', quantities: {} }]);
    const named = updateTerm(one, 't1', { description: 'ruwbouw', periodEnd: '' });
    expect(named.terms[0]).toEqual({ id: 't1', description: 'ruwbouw', quantities: {} });
    const filled = setTermQuantity(named, 't1', 'a', 12.5);
    expect(filled.terms[0].quantities).toEqual({ a: 12.5 });
    expect(named.terms[0].quantities).toEqual({});
    expect(setTermQuantity(filled, 't1', 'a', 0).terms[0].quantities).toEqual({});
    expect(removeTerm(filled, 't1').terms).toEqual([]);
  });

  it('a term covers a period; either side may stay open', () => {
    const one = addTerm({ terms: [] }, 't1', { periodStart: '2026-11-01', periodEnd: '2026-11-30' });
    expect(one.terms[0]).toEqual({ id: 't1', description: '', periodStart: '2026-11-01', periodEnd: '2026-11-30', quantities: {} });
    const moved = updateTerm(one, 't1', { periodStart: '2026-11-03' });
    expect(moved.terms[0]).toMatchObject({ periodStart: '2026-11-03', periodEnd: '2026-11-30' });
    expect(updateTerm(moved, 't1', { periodStart: '' }).terms[0]).toEqual({ id: 't1', description: '', periodEnd: '2026-11-30', quantities: {} });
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
  });

  it('reads a typed quantity or a percentage of the budgeted quantity', () => {
    const parse = (text: string, budget: number) => parseExecutedInput(text, budget, t => parseLocaleNumber(t, ','));
    expect(parse('12,5', 80)).toBe(12.5);
    expect(parse('50%', 80)).toBe(40);
    expect(parse(' 12,5 % ', 80)).toBe(10);
    expect(parse('-5', 80)).toBe(-5);
    expect(parse('veel', 80)).toBeNull();
    expect(parse('50%', 0)).toBeNull();
  });
});

describe('execution view', () => {
  const initial = useAppStore.getState();
  let node: HTMLDivElement, root: Root;
  const s = () => useAppStore.getState();
  const execution = () => readExecution(s().schedule.execution);
  const modified = () => s().documents.find(d => d.id === 'e46')!.isModified;
  const button = (text: string) => [...node.querySelectorAll('button')].find(b => b.textContent === text)!;
  const fields = (column: 'term' | 'toDate') => [...node.querySelectorAll<HTMLInputElement>(`input[data-column="${column}"]`)];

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

  it('starts with an explanation and one button; the first term gets today as its date', async () => {
    expect(node.querySelector('table')).toBeNull();
    expect(node.textContent).toContain('De begroting zelf verandert niet');
    await act(async () => button('Nieuwe termijn').click());
    expect(execution().terms).toHaveLength(1);
    expect(execution().terms[0].periodEnd).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(modified()).toBe(true);
    expect(node.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(node.querySelector('select')!.textContent).toContain('Termijn 1');
  });

  it('stores what is typed for this term, and shows the totals', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('term')[0], '40');
    expect(execution().terms[0].quantities).toEqual({ a: 40 });
    expect(fields('toDate')[0].value).toBe('40');
    const figures = [...node.querySelectorAll('.exec-figure strong')].map(el => el.textContent!.replace(/\s/g, ' '));
    expect(figures[0]).toContain('7.000,00');
    expect(figures[2]).toContain('2.000,00');
    expect(figures[3]).toBe('28,6%');
    // No contract entered: the value of the work follows the estimate total.
    expect(figures[4]).toContain('2.000,00');
    expect(figures[5]).toContain('2.000,00');
    // Under each figure what it is a figure of.
    const basis = [...node.querySelectorAll('.exec-figure small')].map(el => el.textContent!.replace(/\s/g, ' '));
    expect(basis[0]).toBe('Directe kosten');
    expect(basis[4]).toContain('Aanneemsom excl. BTW');
    expect(basis[4]).toContain('7.000,00');
  });

  it('a total to date is stored as what this term adds; a percentage is taken of the budgeted quantity', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('term')[0], '40');
    await act(async () => button('Nieuwe termijn').click());
    expect(execution().terms).toHaveLength(2);
    expect(node.querySelector('select')!.value).toBe(execution().terms[1].id);
    await type(fields('toDate')[0], '65%');
    expect(execution().terms[1].quantities).toEqual({ a: 25 });
    expect(fields('term')[0].value).toBe('25');
    expect(fields('toDate')[0].value).toBe('65');
  });

  it('an amount typed for this term is stored as the quantity it buys', async () => {
    await act(async () => button('Nieuwe termijn').click());
    const amounts = () => [...node.querySelectorAll<HTMLInputElement>('input[data-column="amount"]')];
    // Post a: 100 m² at 50 per m², so 1000 is 20 m².
    await type(amounts()[0], '1000');
    expect(execution().terms[0].quantities).toEqual({ a: 20 });
    expect(fields('term')[0].value).toBe('20');
    expect(amounts()[0].value).toBe('1000');
    // Leaving the amount as it is stores nothing new.
    const steps = s().undoStack.length;
    await type(amounts()[0], '1000');
    expect(s().undoStack.length).toBe(steps);
    // An empty field shows what goes in it: the unit, or the currency sign.
    expect(fields('term')[1].placeholder).toBe('m²');
    expect(amounts()[1].placeholder).toBe('€');
    expect([...node.querySelectorAll('.exec-groups th')].map(th => th.textContent)).toEqual(['Begroot', 'Uitgevoerd · Hoeveelheid', 'Uitgevoerd · Bedrag']);
  });

  it('unreadable input stores nothing and stays in the field, marked; clearing the field removes the quantity', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('term')[0], '40');
    await type(fields('term')[0], 'veel');
    expect(execution().terms[0].quantities).toEqual({ a: 40 });
    expect(fields('term')[0].value).toBe('veel');
    expect(fields('term')[0].getAttribute('aria-invalid')).toBe('true');
    // Enter does not walk away from it.
    fields('term')[0].focus();
    await type(fields('term')[0], 'heel veel', 'Enter');
    expect(document.activeElement).toBe(fields('term')[0]);
    await act(async () => fields('term')[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(fields('term')[0].value).toBe('40');
    expect(fields('term')[0].getAttribute('aria-invalid')).toBeNull();
    await type(fields('term')[0], '');
    expect(execution().terms[0].quantities).toEqual({});
  });

  it('an emptied total to date means nothing in this term, not everything booked back', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('term')[0], '40');
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('toDate')[0], '65');
    expect(execution().terms[1].quantities).toEqual({ a: 25 });
    await type(fields('toDate')[0], '');
    expect(execution().terms[1].quantities).toEqual({});
    expect(fields('toDate')[0].value).toBe('40');
  });

  it('a typed amount stays exact on a post of one with a large price', async () => {
    await act(async () => s().setItems(recalculateItems([
      makeCostItem({ id: 'big', description: 'Aanneming', rowType: 'begrotingspost', depth: 0, parentId: null, unit: 'post', quantity: 1, materialPrice: 250000 }),
    ])));
    await act(async () => button('Nieuwe termijn').click());
    const amount = () => node.querySelector<HTMLInputElement>('input[data-column="amount"]')!;
    await type(amount(), '12345,67');
    expect(execution().terms[0].quantities.big * 250000).toBeCloseTo(12345.67, 6);
    expect(amount().value).toBe('12345,67');
    await type(amount(), '12345,80');
    expect(execution().terms[0].quantities.big * 250000).toBeCloseTo(12345.8, 6);
    expect(amount().value).toBe('12345,8');
  });

  it('Enter in the amount column passes over a post without a price', async () => {
    await act(async () => s().setItems(recalculateItems([
      makeCostItem({ id: 'p1', rowType: 'begrotingspost', depth: 0, parentId: null, quantity: 10, materialPrice: 5 }),
      makeCostItem({ id: 'p2', rowType: 'begrotingspost', depth: 0, parentId: null, quantity: 10 }),
      makeCostItem({ id: 'p3', rowType: 'begrotingspost', depth: 0, parentId: null, quantity: 10, materialPrice: 5 }),
    ])));
    await act(async () => button('Nieuwe termijn').click());
    const amounts = () => [...node.querySelectorAll<HTMLInputElement>('input[data-column="amount"]')];
    expect(amounts().map(el => el.disabled)).toEqual([false, true, false]);
    amounts()[0].focus();
    await type(amounts()[0], '10', 'Enter');
    expect(execution().terms[0].quantities).toEqual({ p1: 2 });
    expect(document.activeElement).toBe(amounts()[2]);
  });

  it('a percentage on a chapter or the total sets every post below it, as one step', async () => {
    const shares = () => [...node.querySelectorAll<HTMLInputElement>('input[data-column="share"]')];
    await act(async () => button('Nieuwe termijn').click());
    expect(shares()).toHaveLength(2);
    expect(shares()[0].getAttribute('aria-label')).toBe('% gereed voor alle posten hieronder: 21 BETONWERK');
    const steps = s().undoStack.length;
    await type(shares()[0], '50', 'Enter');
    expect(execution().terms[0].quantities).toEqual({ a: 50, b: 5 });
    expect(s().undoStack.length).toBe(steps + 1);
    expect(shares()[0].value).toBe('');
    // In a later term the share is the total up to that term.
    await act(async () => button('Nieuwe termijn').click());
    await type(shares()[1], '100%');
    expect(execution().terms[1].quantities).toEqual({ a: 50, b: 5 });
    // The same share again changes nothing; text that is no number stays, marked.
    await type(shares()[1], '100');
    expect(s().undoStack.length).toBe(steps + 3);
    await type(shares()[0], 'alles');
    expect(shares()[0].getAttribute('aria-invalid')).toBe('true');
    expect(execution().terms[1].quantities).toEqual({ a: 50, b: 5 });
  });

  it('Ctrl+Z in a field with nothing half-typed is the undo of the app', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('term')[0], '40', 'Enter');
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
    await type(fields('term')[0], '40');
    expect(node.querySelector('.exec-warnings')).toBeNull();
    expect(node.textContent).not.toContain('Dit is een eerdere termijn');
    await act(async () => s().setItems(s().items.filter(item => item.id !== 'a')));
    expect(node.querySelector('.exec-warnings')!.textContent).toContain('1 post(en) met geboekte hoeveelheden');
    await act(async () => button('Nieuwe termijn').click());
    const select = node.querySelector('select')!;
    await act(async () => {
      select.value = execution().terms[0].id;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(node.textContent).toContain('Dit is een eerdere termijn');
  });

  it('Enter stores once and moves to the post below; leaving a field unchanged stores nothing', async () => {
    await act(async () => button('Nieuwe termijn').click());
    const steps = () => s().undoStack.length;
    const before = steps();
    fields('term')[0].focus();
    await type(fields('term')[0], '40', 'Enter');
    expect(document.activeElement).toBe(fields('term')[1]);
    expect(steps()).toBe(before + 1);
    s().updateDocument('e46', { isModified: false });
    await type(fields('term')[1], '', 'blur');
    await type(fields('term')[0], '40', 'blur');
    expect(steps()).toBe(before + 1);
    expect(modified()).toBe(false);
  });

  it('marks a post that got more executed than budgeted', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('term')[0], '120');
    const over = node.querySelectorAll('.exec-over');
    expect(over).toHaveLength(1);
    expect(over[0].textContent).toBe('120%');
    expect(over[0].getAttribute('title')).toBe('Meer uitgevoerd dan begroot');
  });

  it('undo and redo take the quantities back and forth; the estimate rows stay as they were', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('term')[0], '40');
    const itemsBefore = JSON.stringify(s().items);
    await act(async () => { const restored = s().undo(); if (restored) s().setItems(restored); });
    expect(execution().terms[0].quantities).toEqual({});
    expect(fields('term')[0].value).toBe('');
    await act(async () => { const restored = s().undo(); if (restored) s().setItems(restored); });
    expect(s().schedule.execution).toBeUndefined();
    expect(node.querySelector('table')).toBeNull();
    await act(async () => { const restored = s().redo(); if (restored) s().setItems(restored); });
    await act(async () => { const restored = s().redo(); if (restored) s().setItems(restored); });
    expect(execution().terms[0].quantities).toEqual({ a: 40 });
    expect(JSON.stringify(s().items)).toBe(itemsBefore);
  });

  it('deleting a term asks first; the last term gone leaves no data behind', async () => {
    await act(async () => button('Nieuwe termijn').click());
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await act(async () => button('Termijn verwijderen').click());
    expect(confirm).toHaveBeenCalledWith('Termijn 1 verwijderen? De hoeveelheden van deze termijn gaan verloren.');
    expect(execution().terms).toHaveLength(1);
    confirm.mockReturnValue(true);
    await act(async () => button('Termijn verwijderen').click());
    expect(s().schedule.execution).toBeUndefined();
  });

  it('the description of a term is stored when you leave the field', async () => {
    await act(async () => button('Nieuwe termijn').click());
    const description = node.querySelector<HTMLInputElement>('.exec-toolbar-description input')!;
    await type(description, 'ruwbouw gereed');
    expect(execution().terms[0].description).toBe('ruwbouw gereed');
    expect(node.querySelector('select')!.textContent).toBe('Termijn 1 · ruwbouw gereed');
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
    await act(async () => button('Nieuwe termijn').click());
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
  });

  it('survives saving and opening the project file', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('term')[0], '40');
    const back = deserializeProject(serializeProject(s().schedule, s().items));
    expect(readExecution(back.schedule.execution).terms[0].quantities).toEqual({ a: 40 });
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
