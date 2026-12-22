// Issue #142: locking a term. A locked term carries the estimate as it stood
// that day, so its figures stay when the estimate changes, and it refuses changes.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutionView } from '@/components/execution/ExecutionView';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { serializeProject, deserializeProject } from '@/services/file/fileService';
import { progressReportFor } from '@/services/print/progressReportRequest';
import {
  buildExecutionStatement, buildTermsOverview, canUnlock, isFrozen, lockTerm, openBefore, setTermLines, termLines, readExecution, removeTerm, setTermQuantities, termContractSum, termPaymentTerms, unlockTerm,
  updateTerm,
  type ExecutionPostRow,
} from '@/services/execution/executionStatement';
import { paymentTermsOf } from '@/services/execution/paymentTerms';
import type { CostItem, ExecutionData, PaymentTerms } from '@/types/costModel';

/** Chapter 21 with a sub-chapter: post a (100 m² at 50) directly under 21, post b (10 m² at 200) under 21.A. */
function sampleItems(priceA = 50): CostItem[] {
  return recalculateItems([
    makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'a', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: priceA }),
    makeCostItem({ id: 'h1a', code: '21.A', description: 'Vloeren', rowType: 'chapter', depth: 1, parentId: 'h1' }),
    makeCostItem({ id: 'b', code: '21.20', description: 'Vloer beton', rowType: 'begrotingspost', depth: 2, parentId: 'h1a', unit: 'm²', quantity: 10 }),
    makeCostItem({ id: 'b1', description: 'Beton', rowType: 'regel', depth: 3, parentId: 'b', quantity: 10, normQuantity: 0, normUnitPrice: 200 }),
  ]);
}

const twoTerms: ExecutionData = {
  terms: [
    { id: 't1', number: 1, description: 'ruwbouw', periodEnd: '2026-10-31', quantities: { a: 40 } },
    { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: { a: 25, b: 5 } },
  ],
};

/** Terms of payment with this contract sum: 5% retention, an advance of 700 and 21% VAT. */
const terms = (contractSum: number): PaymentTerms => ({ contractSum, retentionPercent: 5, advancePayment: 700, vatShare: 0.21, vatPercent: 21 });

const post = (statement: ReturnType<typeof buildExecutionStatement>, id: string) =>
  statement.rows.find(row => row.kind === 'post' && row.id === id) as ExecutionPostRow;

/** The statement with its posts marked as work of the contract: the first lock lays that down. */
const inContract = (statement: ReturnType<typeof buildExecutionStatement>) =>
  ({ ...statement, rows: statement.rows.map(row => (row.kind === 'post' ? { ...row, inContract: true } : row)) });

describe('locking a term (issue #142)', () => {
  it('a locked term keeps the rows, quantities and prices of the day it was locked', () => {
    const before = inContract(buildExecutionStatement(sampleItems(), twoTerms, 't1'));
    const data = lockTerm(twoTerms, 't1', sampleItems(), terms(8400), '2026-11-02');
    expect(data.terms[0].locked).toMatchObject({ date: '2026-11-02', contractSum: 8400, missing: 0 });
    expect(data.terms[1].locked).toBeUndefined();
    expect(twoTerms.terms[0].locked).toBeUndefined();

    // The estimate moves on: post a gets dearer and another name, post b is gone.
    const later = sampleItems(60).filter(item => item.id !== 'b' && item.id !== 'b1').map(item => (item.id === 'a' ? { ...item, description: 'Wand prefab' } : item));
    expect(buildExecutionStatement(later, data, 't1')).toEqual(before);
    expect(post(buildExecutionStatement(later, data, 't1'), 'a')).toMatchObject({ description: 'Wand beton', unitPrice: 50, budgetAmount: 5000, termAmount: 2000 });
    // The open term after it counts by the contract laid down with the lock (#46): the price and the posts of then, by their name of today.
    const open = buildExecutionStatement(later, data, 't2');
    expect(post(open, 'a')).toMatchObject({ description: 'Wand prefab', unitPrice: 50, estimatePrice: 60, previousAmount: 2000, termAmount: 1250 });
    expect(post(open, 'b')).toMatchObject({ removed: true, budgetAmount: 2000, termAmount: 1000 });
    expect(open.missing).toBe(0);
  });

  it('chapters of a locked term carry the sums of the posts below them, at any depth', () => {
    const data = lockTerm(twoTerms, 't2', sampleItems(), terms(7000), '2026-12-01');
    const statement = buildExecutionStatement([], data, 't2');
    expect(statement.rows.map(row => `${row.kind}:${row.id}`)).toEqual(['chapter:h1', 'post:a', 'chapter:h1a', 'post:b']);
    expect(statement.rows[0]).toMatchObject({ budgetAmount: 7000, previousAmount: 2000, termAmount: 2250, toDateAmount: 4250 });
    expect(statement.rows[2]).toMatchObject({ budgetAmount: 2000, previousAmount: 0, termAmount: 1000, toDateAmount: 1000 });
    expect(statement.totals).toEqual({ budgetAmount: 7000, previousAmount: 2000, termAmount: 2250, toDateAmount: 4250 });
    expect(statement).toEqual(inContract(buildExecutionStatement(sampleItems(), twoTerms, 't2')));
  });

  it('locking a term locks the open terms before it too, each with its own statement', () => {
    expect(openBefore(twoTerms, 't2')).toBe(1);
    expect(openBefore(twoTerms, 't1')).toBe(0);
    const data = lockTerm(twoTerms, 't2', sampleItems(), terms(7000), '2026-12-01');
    expect(data.terms.map(term => term.locked?.date)).toEqual(['2026-12-01', '2026-12-01']);
    expect(openBefore(data, 't2')).toBe(0);
    expect(buildExecutionStatement([], data, 't1').totals).toMatchObject({ termAmount: 2000, toDateAmount: 2000 });
    // A term locked earlier keeps the copy it had.
    const first = lockTerm(twoTerms, 't1', sampleItems(), terms(7000), '2026-11-02');
    const both = lockTerm(first, 't2', sampleItems(60), terms(8000), '2026-12-01');
    expect(both.terms[0].locked).toBe(first.terms[0].locked);
    expect(both.terms[1].locked).toMatchObject({ date: '2026-12-01', contractSum: 8000 });
    // An unknown term or a date that is none locks nothing.
    expect(lockTerm(twoTerms, 'nope', sampleItems(), terms(7000), '2026-12-01')).toBe(twoTerms);
    expect(lockTerm(twoTerms, 't1', sampleItems(), terms(7000), 'today')).toBe(twoTerms);
  });

  it('a locked term refuses a new name, period or quantity, and cannot be deleted', () => {
    const data = lockTerm(twoTerms, 't1', sampleItems(), terms(7000), '2026-11-02');
    expect(updateTerm(data, 't1', { description: 'anders', periodEnd: '2026-12-31' }).terms[0]).toBe(data.terms[0]);
    expect(setTermQuantities(data, 't1', { a: 99 }).terms[0]).toBe(data.terms[0]);
    expect(removeTerm(data, 't1')).toBe(data);
    // The open term next to it is free.
    expect(setTermQuantities(data, 't2', { a: 30 }).terms[1].quantities.a).toBe(30);
    expect(removeTerm(data, 't2').terms).toHaveLength(1);
  });

  it('only the latest locked term can be opened again; it keeps counting by the contract', () => {
    const data = lockTerm(twoTerms, 't2', sampleItems(), terms(7000), '2026-12-01');
    expect(canUnlock(data, 't1')).toBe(false);
    expect(unlockTerm(data, 't1')).toBe(data);
    expect(canUnlock(data, 't2')).toBe(true);
    const open = unlockTerm(data, 't2');
    expect(open.terms[1]).toEqual(twoTerms.terms[1]);
    expect('locked' in open.terms[1]).toBe(false);
    expect(canUnlock(open, 't1')).toBe(true);
    expect(canUnlock(open, 't2')).toBe(false);
    expect(post(buildExecutionStatement(sampleItems(60), open, 't2'), 'a')).toMatchObject({ unitPrice: 50, estimatePrice: 60 });
  });

  it('a locked term counts with the contract sum of the day it was locked', () => {
    const data = lockTerm(twoTerms, 't1', sampleItems(), terms(8400), '2026-11-02');
    expect(termContractSum(data, 't1', 9000)).toBe(8400);
    expect(termContractSum(data, 't2', 9000)).toBe(9000);
    expect(termContractSum(data, null, 9000)).toBe(9000);
    // And with the retention, the advance and the VAT of that day.
    const today: PaymentTerms = { contractSum: 9000, retentionPercent: 10, advancePayment: 0, vatShare: 0.09, vatPercent: 9 };
    expect(termPaymentTerms(data, 't1', today)).toEqual(terms(8400));
    expect(termPaymentTerms(data, 't2', today)).toBe(today);
  });

  it('the terms of payment come from the contract data and the estimate', () => {
    // Without contract data: the total of the estimate, nothing withheld, no VAT rows.
    expect(paymentTermsOf(undefined, sampleItems())).toEqual({ contractSum: 7000, retentionPercent: 0, advancePayment: 0, vatShare: 0, estimated: true });
    const contract = { contractor: '', contractNumber: '', contractSum: 8400, retentionPercent: 5, advancePayment: 700 };
    expect(paymentTermsOf(contract, sampleItems())).toEqual({ contractSum: 8400, retentionPercent: 5, advancePayment: 700, vatShare: 0 });
    // One VAT rate in the estimate gives its share and its percentage.
    const vat = makeCostItem({ id: 'vat', description: 'BTW', rowType: 'staart_btw', depth: 0, parentId: null, staartPercentage: 21 });
    const withVat = recalculateItems([...sampleItems(), vat]);
    const read = paymentTermsOf(undefined, withVat);
    expect(read.vatShare).toBeCloseTo(0.21);
    expect(read.vatPercent).toBe(21);
  });

  it('all terms next to each other: a locked term shows its own amounts', () => {
    const data = lockTerm(twoTerms, 't1', sampleItems(), terms(7000), '2026-11-02');
    const overview = buildTermsOverview(sampleItems(60), data);
    // Both at the price of the contract: 40 × 50, and 25 × 50 + 5 × 200.
    expect(overview.termTotals).toEqual([2000, 2250]);
    expect(overview.termAmounts.get('a')).toEqual([2000, 1250]);
  });

  it('all terms next to each other: a post added after the lock stays in the column of its own term', () => {
    const locked = lockTerm(twoTerms, 't1', sampleItems(), terms(7000), '2026-11-02');
    // Afterwards post c comes in above post a (10 m² at 100), and term 2 books 2 m² of it.
    const c = makeCostItem({ id: 'c', code: '21.05', description: 'Fundering', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10, materialPrice: 100 });
    const later = sampleItems(60);
    const items = recalculateItems([later[0], c, ...later.slice(1)]);
    const data = setTermQuantities(locked, 't2', { c: 2 });
    const overview = buildTermsOverview(items, data, 9000);
    // Term 1 did not have post c: nothing there, and the 200 stands under term 2.
    expect(overview.termAmounts.get('c')).toEqual([0, 200]);
    expect(overview.termAmounts.get('a')).toEqual([2000, 1250]);
    expect(overview.termAmounts.get('b')).toEqual([0, 1000]);
    // It is no work of the contract and no order holds it, so no total counts it.
    expect(overview.termTotals).toEqual([2000, 2250]);
    // At contract level each term as on its certificate: term 1 with its own sum of 7000 (2000 of 7000 done),
    // term 2 what the value of now (4250 of 7000 in direct costs, of a sum of 9000) adds to that.
    expect(overview.termValues[0]).toBe(2000);
    expect(overview.termValues[1]).toBeCloseTo(4250 / 7000 * 9000 - 2000);
    // Without terms there is nothing to show.
    expect(buildTermsOverview(items, { terms: [] }, 9000).termValues).toEqual([]);
  });

  it('a term below a locked one stays as it is, also when its own lock got lost', () => {
    const both = lockTerm(twoTerms, 't2', sampleItems(), terms(8400), '2026-12-01');
    const { locked: _lost, ...open } = both.terms[0];
    const damaged: ExecutionData = { terms: [open, both.terms[1], { id: 't3', description: '', quantities: {} }] };
    expect(isFrozen(damaged, 't1')).toBe(true);
    expect(isFrozen(damaged, 't2')).toBe(true);
    expect(isFrozen(damaged, 't3')).toBe(false);
    expect(isFrozen(damaged, 'nope')).toBe(false);
    expect(isFrozen(damaged, null)).toBe(false);
    expect(setTermQuantities(damaged, 't1', { a: 90 })).toBe(damaged);
    expect(updateTerm(damaged, 't1', { description: 'anders', periodEnd: '2026-10-15' })).toBe(damaged);
    expect(removeTerm(damaged, 't1')).toBe(damaged);
    // The open term after them takes changes as before.
    expect(setTermQuantities(damaged, 't3', { a: 5 }).terms[2].quantities).toEqual({ a: 5 });
    // Locking it again closes the gap, with the estimate of today.
    expect(lockTerm(damaged, 't1', sampleItems(), terms(8400), '2026-12-02').terms[0].locked).toMatchObject({ date: '2026-12-02' });
  });

  it('a lock in a damaged file reads its depths and its count as whole numbers, not below zero', () => {
    const raw = { terms: [{ id: 't1', description: '', quantities: {}, locked: {
      date: '2026-11-02', contractSum: 100, missing: -3.5,
      rows: [{ kind: 'chapter', id: 'h', depth: -2 }, { kind: 'post', id: 'p', depth: 1.7, under: 'h' }, { kind: 'post', id: 'q', depth: 'deep' }],
    } }] };
    const lock = readExecution(raw).terms[0].locked!;
    expect(lock.missing).toBe(0);
    expect(lock.rows.map(row => row.depth)).toEqual([0, 1, 0]);
  });

  it('measurement lines of a term: their sum is what the term books on the post', () => {
    const line = (id: string, description: string, count: number | null, length: number | null, height: number | null) => ({ id, description, count, length, width: null, height });
    // Two walls measured in term 2: 1 × 5,00 × 3,00 and 2 × 2,50 × 2,00.
    const lines = [line('l1', 'As 1–4', 1, 5, 3), line('l2', 'As 5–6', 2, 2.5, 2)];
    const data = setTermLines(twoTerms, 't2', 'a', lines, 3);
    expect(termLines(data, 't2', 'a')).toEqual(lines);
    expect(termLines(data, 't1', 'a')).toEqual([]);
    expect(data.terms[1].quantities).toEqual({ a: 25, b: 5 });
    expect(post(buildExecutionStatement(sampleItems(), data, 't2'), 'a')).toMatchObject({ previous: 40, toDate: 65, termAmount: 1250 });
    // The post follows its lines: a typed quantity, also one for the whole chapter, leaves it alone.
    const typed = setTermQuantities(data, 't2', { a: 60, b: 8 });
    expect(typed.terms[1].quantities).toEqual({ a: 25, b: 8 });
    // One line less; without lines the post is booked as a quantity again, from nothing.
    expect(setTermLines(data, 't2', 'a', [lines[0]], 3).terms[1].quantities).toEqual({ a: 15, b: 5 });
    const none = setTermLines(data, 't2', 'a', [], 3);
    expect(none.terms[1].lines).toBeUndefined();
    expect(none.terms[1].quantities).toEqual({ b: 5 });
    expect(setTermQuantities(none, 't2', { a: 60 }).terms[1].quantities).toEqual({ a: 60, b: 5 });
    // A locked term keeps its lines; so does a term below it.
    const locked = lockTerm(data, 't2', sampleItems(), terms(8400), '2026-12-01');
    expect(setTermLines(locked, 't2', 'a', [], 3)).toBe(locked);
    expect(setTermLines(locked, 't1', 'a', lines, 3)).toBe(locked);
    expect(setTermLines(data, 'nope', 'a', lines, 3)).toBe(data);
    // The file: lines come back as they went, and whatever else it holds is dropped.
    expect(readExecution(JSON.parse(JSON.stringify(data)))).toEqual(data);
    const raw = { terms: [{ id: 't1', description: '', quantities: { a: 15 }, lines: { a: [{ id: 'l1', description: 7, count: 'one', length: 5, height: 3, formulas: { count: '=1' } }, { id: 'l1' }, null, { description: 'no id' }], b: [], c: 'x' } }] };
    expect(readExecution(raw).terms[0].lines).toEqual({ a: [{ id: 'l1', description: '', count: null, length: 5, width: null, height: 3 }] });
  });

  it('a VAT rate is named only when the whole sum carries it', () => {
    const vat = makeCostItem({ id: 'vat', description: 'BTW', rowType: 'staart_btw', depth: 0, parentId: null, staartPercentage: 21 });
    const withVat = recalculateItems([...sampleItems(), vat]);
    expect(paymentTermsOf(undefined, withVat)).toMatchObject({ vatShare: 0.21, vatPercent: 21 });
    // Half of the sum without VAT: the amount is not 21% of the whole, so the certificate takes the mix and names no rate.
    const half = withVat.map(item => (item.id === 'vat' ? { ...item, total: item.total / 2 } : item));
    const read = paymentTermsOf(undefined, half);
    expect(read.vatShare).toBeCloseTo(0.105);
    expect(read.vatPercent).toBeUndefined();
  });

  it('the lock survives the project file; a broken lock reads as an open term', () => {
    const data = lockTerm(twoTerms, 't1', sampleItems(), terms(8400), '2026-11-02');
    const back = deserializeProject(serializeProject({ ...useAppStore.getState().schedule, execution: data }, sampleItems()));
    expect(readExecution(back.schedule.execution)).toEqual(data);

    const raw = JSON.parse(JSON.stringify(data)) as { terms: { locked?: unknown }[] };
    raw.terms[0].locked = { date: 'never', rows: [] };
    expect(readExecution(raw).terms[0].locked).toBeUndefined();
    raw.terms[0].locked = { date: '2026-11-02', contractSum: 'much', missing: null, rows: [null, { id: 'x' }, { kind: 'post', id: 'a', depth: 1, code: 7, quantity: 'ten', price: 50 }, { kind: 'post', id: 'a' }] };
    expect(readExecution(raw).terms[0].locked).toEqual({
      date: '2026-11-02', contractSum: 0, retentionPercent: 0, advancePayment: 0, vatShare: 0, missing: 0,
      rows: [{ kind: 'post', id: 'a', depth: 1, code: '', description: '', unit: '', quantity: 0, price: 50, amount: 0 }],
    });
  });

  it('the report of a locked term has the figures and the contract sum of then', () => {
    const initial = useAppStore.getState();
    try {
      const s = () => useAppStore.getState();
      s().addDocument({ id: 'lock-report', items: sampleItems() });
      s().setSchedule({ execution: lockTerm(twoTerms, 't1', sampleItems(), terms(8400), '2026-11-02') });
      s().setItems(sampleItems(60));
      const direct = progressReportFor('standvanhetwerk', s().items, s().schedule, { termId: 't1', level: 'direct' })!;
      expect(direct.totals).toMatchObject({ budgetAmount: 7000, termAmount: 2000, toDateAmount: 2000 });
      expect(direct.contractTotals).toMatchObject({ budgetAmount: 8400, toDateAmount: 2400 });
      // The open term counts by the contract, whatever the estimate says today.
      expect(progressReportFor('standvanhetwerk', s().items, s().schedule, { termId: 't2', level: 'direct' })!.totals.budgetAmount).toBe(7000);
    } finally {
      useAppStore.setState(initial, true);
    }
  });
});

describe('locking a term in the execution view (issue #142)', () => {
  const initial = useAppStore.getState();
  let node: HTMLDivElement, root: Root;
  const s = () => useAppStore.getState();
  const execution = () => readExecution(s().schedule.execution);
  const button = (text: string) => [...node.querySelectorAll('button')].find(b => b.textContent === text)!;
  const fields = () => [...node.querySelectorAll<HTMLInputElement>('input[data-column]')];
  const tabs = () => [...node.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([data-tab])')];
  const chosenTab = () => node.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')!;
  const details = () => node.querySelector('.exec-popover');
  const plain = (text: string | null | undefined) => (text ?? '').replace(/\s/g, ' ');
  async function openDetails() {
    if (!details()) await act(async () => chosenTab().click());
  }
  const pickTerm = (index: number) => act(async () => tabs()[index + 1].click());

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    useAppStore.setState(initial, true);
    s().addDocument({ id: 'e142', items: sampleItems() });
    s().setSchedule({ execution: twoTerms });
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    // The window of the tests is narrow: there the panel starts folded.
    localStorage.setItem('ocs-term-panel-open', '1');
    await act(async () => root.render(<ExecutionView />));
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

  it('the panel next to a term locks it: the fields are to read, the tab gets a padlock and one line says since when', async () => {
    await pickTerm(0);
    await openDetails();
    expect(fields().some(field => !field.disabled)).toBe(true);
    await act(async () => button('Vastzetten').click());
    expect(execution().terms[0].locked).toMatchObject({ contractSum: 7000 });
    expect(execution().terms[1].locked).toBeUndefined();

    expect(fields().length).toBeGreaterThan(0);
    expect(fields().every(field => field.disabled)).toBe(true);
    expect([...details()!.querySelectorAll('input')].every(input => input.disabled)).toBe(true);
    expect(button('Termijn verwijderen')).toBeUndefined();
    expect(button('Vastzetten')).toBeUndefined();
    expect(button('Openzetten').disabled).toBe(false);
    expect(chosenTab().getAttribute('aria-label')).toMatch(/^Termijn 1 · .* · vastgezet$/);
    expect(chosenTab().querySelector('.exec-tab-name svg')).not.toBeNull();
    expect(tabs()[2].querySelector('.exec-tab-name svg')).toBeNull();
    const lines = [...node.querySelectorAll('.exec-warnings p')].map(p => plain(p.textContent));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Vastgezet op .*\d{4}\. De cijfers blijven zoals ze toen waren\.Openzetten$/);
  });

  it('the figures of a locked term stay when the estimate changes, and so does the contract of the open one', async () => {
    await pickTerm(0);
    await openDetails();
    await act(async () => button('Vastzetten').click());
    await act(async () => { s().setItems(sampleItems(60)); });
    const total = () => plain(node.querySelector('tfoot tr')!.textContent);
    // Term 1: 7000 budgeted, 2000 done, as on the day it was locked.
    expect(total()).toMatch(/7\.000,00.*2\.000,00.*2\.000,00/);
    await pickTerm(1);
    // Term 2 too: 7000 in the contract, 65 × 50 + 5 × 200 done.
    expect(total()).toMatch(/7\.000,00.*4\.250,00/);
    expect(fields().some(field => !field.disabled)).toBe(true);
  });

  it('locking a later term asks about the open terms before it; opening goes from the latest back, and undo takes a lock away', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await openDetails();
    await act(async () => button('Vastzetten').click());
    expect(confirm).toHaveBeenCalledWith('Eerdere termijnen die nog open staan worden ook vastgezet. Doorgaan?');
    expect(execution().terms.some(term => term.locked)).toBe(false);
    confirm.mockReturnValue(true);
    await act(async () => button('Vastzetten').click());
    expect(execution().terms.every(term => term.locked)).toBe(true);

    // Term 1 cannot be opened while term 2 is locked on top of it.
    await pickTerm(0);
    await openDetails();
    expect(button('Openzetten').disabled).toBe(true);
    expect(button('Openzetten').title).toBe('Zet eerst de latere termijnen open.');
    await pickTerm(1);
    await openDetails();
    // Opening drops the prices kept with the term, so it asks first; no keeps the lock.
    confirm.mockReturnValueOnce(false);
    await act(async () => button('Openzetten').click());
    expect(confirm).toHaveBeenLastCalledWith('Termijn 2 openzetten? De vastgelegde prijzen en aanneemsom van deze termijn vervallen; hij rekent weer met de begroting van nu.');
    expect(execution().terms.map(term => !!term.locked)).toEqual([true, true]);
    await act(async () => button('Openzetten').click());
    expect(execution().terms.map(term => !!term.locked)).toEqual([true, false]);
    expect(confirm).toHaveBeenCalledTimes(4);

    // Opening and locking are steps like any other.
    await act(async () => { const restored = s().undo(); if (restored) s().setItems(restored); });
    expect(execution().terms.map(term => !!term.locked)).toEqual([true, true]);
    await act(async () => { const restored = s().undo(); if (restored) s().setItems(restored); });
    expect(execution().terms.map(term => !!term.locked)).toEqual([false, false]);
  });
});
