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
  addTerm, buildExecutionStatement, parseExecutedInput, progressOf, readExecution, removeTerm, setTermQuantity, updateTerm, valueOfWork,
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
    { id: 't1', description: 'ruwbouw', date: '2026-11-01', quantities: { a: 40 } },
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
        { id: 't1', description: 'een', date: '1-12-2026', quantities: { a: 4, b: 0, c: Number.NaN, d: '3' } },
        { id: 't1', description: 'dubbel', quantities: {} },
        { description: 'zonder id' },
        'x',
        { id: 't2', date: '2026-12-01' },
      ],
    });
    expect(read).toEqual({
      terms: [
        { id: 't1', description: 'een', quantities: { a: 4 } },
        { id: 't2', description: '', date: '2026-12-01', quantities: {} },
      ],
    });
  });

  it('adds, changes and removes terms without touching the old data', () => {
    const start: ExecutionData = { terms: [] };
    const one = addTerm(start, 't1', '2026-12-01');
    expect(start.terms).toHaveLength(0);
    expect(one.terms).toEqual([{ id: 't1', description: '', date: '2026-12-01', quantities: {} }]);
    const named = updateTerm(one, 't1', { description: 'ruwbouw', date: '' });
    expect(named.terms[0]).toEqual({ id: 't1', description: 'ruwbouw', quantities: {} });
    const filled = setTermQuantity(named, 't1', 'a', 12.5);
    expect(filled.terms[0].quantities).toEqual({ a: 12.5 });
    expect(named.terms[0].quantities).toEqual({});
    expect(setTermQuantity(filled, 't1', 'a', 0).terms[0].quantities).toEqual({});
    expect(removeTerm(filled, 't1').terms).toEqual([]);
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

  it('values the work at contract level by the share executed', () => {
    const totals = { budgetAmount: 7000, previousAmount: 0, termAmount: 0, toDateAmount: 3500 };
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
    expect(execution().terms[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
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
    expect([...node.querySelectorAll('.exec-groups th')].map(th => th.textContent)).toEqual(['', 'Begroot', 'Uitgevoerd · Hoeveelheid', 'Uitgevoerd · Bedrag']);
  });

  it('unreadable input keeps the old value; clearing the field removes the quantity', async () => {
    await act(async () => button('Nieuwe termijn').click());
    await type(fields('term')[0], '40');
    await type(fields('term')[0], 'veel');
    expect(execution().terms[0].quantities).toEqual({ a: 40 });
    expect(fields('term')[0].value).toBe('40');
    await type(fields('term')[0], '');
    expect(execution().terms[0].quantities).toEqual({});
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
