// Issue #46: the contract stands from the first term on, and extra work is a line of its own on top of it.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutionView } from '@/components/execution/ExecutionView';
import { commitExecution, makeContractWork, orderChoice, orderForItem } from '@/components/execution/orderActions';
import i18next from '@/i18n/config';
import { recalculateItems } from '@/services/calculation/calculator';
import { buildExecutionStatement, layContract, lockTerm, readExecution, setOrderShare, setTermQuantities } from '@/services/execution/executionStatement';
import { buildPaymentCertificate } from '@/services/execution/paymentCertificate';
import { buildProgressReport } from '@/services/execution/progressReport';
import { agreeOrder, contractDeviations, contractLevel, extraWorkIn, setVariations, withoutExtra } from '@/services/execution/variations';
import { makeCostItem } from '@/services/importers/core';
import { useAppStore } from '@/state/appStore';
import type { CostItem, ExecutionData, PaymentTerms, VariationOrder } from '@/types/costModel';

/** Chapter 21: a wall of 5000 and a floor of 2000, 8400 agreed: a factor of 1.2. */
const wall = makeCostItem({ id: 'a', code: '21.10', description: 'Wand', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: 50 });
const floor = makeCostItem({ id: 'b', code: '21.20', description: 'Vloer', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10, materialPrice: 200 });
const chapter = makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null });
const extra = makeCostItem({ id: 'c', code: '21.30', description: 'Extra wand', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10, materialPrice: 100 });
const estimate = (...items: CostItem[]) => recalculateItems([chapter, ...items]);
const before = estimate(wall, floor);
const agreed: PaymentTerms = { contractSum: 8400, retentionPercent: 0, advancePayment: 0, vatShare: 0 };
const terms: ExecutionData = { terms: [
  { id: 't1', number: 1, description: '', periodEnd: '2026-10-31', quantities: { a: 40 } },
  { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: {} },
] };
const data = layContract(terms, before, 8400, false, '2026-10-01');
const levelOf = (of: ExecutionData, items: CostItem[], termId: string | null = 't2', today = 8400, estimated = false) => contractLevel(of, termId, buildExecutionStatement(items, of, termId), today, estimated);
const order = (patch: Partial<VariationOrder> = {}): VariationOrder => ({ id: 'v1', number: 'MW-01', description: 'Extra wand', ...patch });

describe('the contract stands, whatever happens to the estimate (issue #46)', () => {
  it('a post that is added counts for nothing, and takes nothing from the others', () => {
    const items = estimate(wall, floor, extra);
    expect(levelOf(setTermQuantities(data, 't2', { c: 5 }), items)).toMatchObject({ contractSum: 8400, factor: 1.2, toDate: 2400 });
    // Without an agreed sum the one of the day of the contract stands, not the estimate of today.
    const laid = layContract(terms, before, 8400, true, '2026-10-01');
    expect(levelOf(laid, items, 't2', 9600, true)).toMatchObject({ contractSum: 8400, sumAfter: 8400, toDate: 2400 });
  });

  it('more, less, dearer or gone in the estimate: the contract pays what was agreed, up to the quantity agreed', () => {
    const more = estimate({ ...wall, quantity: 120 }, floor);
    expect(levelOf(data, more).toDate).toBeCloseTo(2400);
    expect(levelOf(setTermQuantities(data, 't2', { a: 80 }), more).toDate).toBeCloseTo(6000);
    expect(levelOf(data, estimate({ ...wall, materialPrice: 80, unitPrice: 80 }, floor)).toDate).toBeCloseTo(2400);
    const gone = estimate(wall);
    expect(levelOf(data, gone)).toMatchObject({ factor: 1.2, sumAfter: 8400 });
    const statement = buildExecutionStatement(gone, data, 't2');
    expect(statement.rows.map(row => row.id)).toEqual(['h1', 'a', 'b']);
    expect(statement.rows[2]).toMatchObject({ removed: true, inContract: true, code: '21.20', description: 'Vloer', budgetAmount: 2000 });
    expect(contractDeviations(data, statement)).toMatchObject([{ id: 'b', gone: true, before: 10 }]);
    // Dropped afterwards it comes off once.
    const dropped = agreeOrder(order({ less: true, droppedId: 'b' }), '2026-11-10', statement.rows, 1.2);
    expect(dropped).toMatchObject({ amount: -2400, droppedQuantity: 10 });
    expect(levelOf(setVariations(data, [dropped]), gone)).toMatchObject({ sumAfter: 6000 });
    expect(levelOf(setVariations(data, [dropped]), gone).toDate).toBeCloseTo(2400);
  });

  it('a new post as extra work: on top of the sum, by its own progress, and once in the table', () => {
    const items = estimate(wall, floor, extra);
    const rows = buildExecutionStatement(items, data, null).rows;
    expect(extraWorkIn(rows.find(row => row.id === 'c')!, rows)).toBe('new');
    expect(extraWorkIn(rows.find(row => row.id === 'a')!, rows)).toBeNull();
    const linked = agreeOrder(order({ chapterId: 'c' }), '2026-11-10', rows, 1.2);
    expect(linked).toMatchObject({ amount: 1200, worth: 1200 });
    const ordered = setVariations(data, [linked]);
    expect(levelOf(ordered, items)).toMatchObject({ sumAfter: 9600, toDate: 2400, orderValues: [{ rowId: 'c', toDate: 0 }] });
    const half = setTermQuantities(ordered, 't2', { c: 5 });
    expect(levelOf(half, items).toDate).toBeCloseTo(3000);
    // The post grows later: what was billed stays billed, and it never comes to more than agreed.
    const grown = estimate(wall, floor, { ...extra, quantity: 20 });
    expect(levelOf(half, grown).toDate).toBeCloseTo(3000);
    expect(levelOf(setTermQuantities(ordered, 't2', { c: 20 }), grown).toDate).toBeCloseTo(3600);
    const shown = withoutExtra(buildExecutionStatement(items, half, 't2'), levelOf(half, items));
    expect(shown.rows.map(row => row.id)).toEqual(['h1', 'a', 'b']);
    expect(shown.totals).toMatchObject({ budgetAmount: 7000, toDateAmount: 2000 });
    expect(shown.rows[0]).toMatchObject({ budgetAmount: 7000 });
    // The report adds up to the certificate.
    const report = buildProgressReport(items, half, 't2', 8400, 'contract')!;
    const posts = report.rows.filter(row => row.kind === 'post');
    expect(posts.reduce((sum, row) => sum + row.toDateAmount, 0)).toBeCloseTo(3000);
    expect(posts.reduce((sum, row) => sum + row.budgetAmount, 0)).toBeCloseTo(9600);
    expect(buildPaymentCertificate(items, half, 't2', agreed)).toMatchObject({ contractSumAfter: 9600, valueToDate: 3000, thisTerm: 600 });
  });

  it('more of a post of the contract: only what there is more of is extra work', () => {
    const items = estimate({ ...wall, quantity: 120 }, floor);
    const rows = buildExecutionStatement(items, data, null).rows;
    expect(extraWorkIn(rows.find(row => row.id === 'a')!, rows)).toBe('more');
    const ordered = setVariations(data, [agreeOrder(order({ chapterId: 'a' }), '2026-11-10', rows, 1.2)]);
    expect(ordered.variations![0].amount).toBe(1200);
    expect(levelOf(ordered, items)).toMatchObject({ sumAfter: 9600, approved: [] });
    expect(levelOf(ordered, items).toDate).toBeCloseTo(2400);
    // 110 m² done: the 100 of the contract, and half of the 20 on top of it.
    const done = setTermQuantities(ordered, 't2', { a: 70 });
    expect(levelOf(done, items).toDate).toBeCloseTo(6000 + 600);
    const report = buildProgressReport(items, done, 't2', 8400, 'contract')!;
    expect(report.rows.filter(row => row.kind === 'post').reduce((sum, row) => sum + row.toDateAmount, 0)).toBeCloseTo(6600);
  });

  it('extra work starts at nothing, stops at what was agreed, and once billed on a locked term it keeps counting', () => {
    const bare = setVariations(data, [order({ amount: 1000, approvedOn: '2026-10-15' })]);
    expect(levelOf(bare, before, 't1')).toMatchObject({ sumAfter: 9400, toDate: 2400 });
    expect(levelOf(setOrderShare(bare, 't1', 'v1', 0.5), before, 't1').toDate).toBeCloseTo(2900);
    expect(levelOf(setOrderShare(bare, 't1', 'v1', 1.5), before, 't1').toDate).toBeCloseTo(3400);
    const locked = lockTerm(setOrderShare(bare, 't1', 'v1', 1), 't1', before, agreed, '2026-11-01');
    const moved = setVariations(locked, [order({ amount: 1000, approvedOn: '2027-01-15' })]);
    expect(levelOf(moved, before, 't2')).toMatchObject({ sumAfter: 9400, toDate: 3400 });
    // Taken back altogether it does come off.
    expect(levelOf(setVariations(locked, [order({ amount: 1000 })]), before, 't2')).toMatchObject({ sumAfter: 8400, toDate: 2400 });
  });

  it('more of a post of the contract stays extra work when the contract is laid down again', () => {
    const items = estimate({ ...wall, quantity: 120 }, floor);
    const more = setVariations(data, [agreeOrder(order({ chapterId: 'a' }), '2026-10-15', buildExecutionStatement(items, data, null).rows, 1.2)]);
    expect(more.variations![0].amount).toBe(1200);
    for (const estimated of [false, true]) {
      const again = layContract(more, items, estimated ? 8000 : 8400, estimated, '2026-10-20');
      expect(again.baseline).toMatchObject({ contractSum: estimated ? 7000 : 8400, directTotal: 7000 });
      expect(again.baseline!.posts.a).toMatchObject({ quantity: 100, price: 50 });
      expect(again.variations).toEqual(more.variations);
    }
  });

  it('agreed extra work: another price in the estimate bills nothing, and a price that comes later fixes no amount and takes nothing back', () => {
    const items = estimate(wall, floor, extra);
    const rows = buildExecutionStatement(items, data, null).rows;
    const first = setTermQuantities(setVariations(data, [agreeOrder(order({ chapterId: 'c' }), '2026-10-15', rows, 1.2)]), 't1', { c: 5 });
    expect(levelOf(first, items, 't1').orderValues[0].toDate).toBeCloseTo(600);
    const locked = lockTerm(first, 't1', items, agreed, '2026-11-01');
    for (const materialPrice of [50, 200]) expect(levelOf(locked, estimate(wall, floor, { ...extra, materialPrice }), 't2').orderValues[0].toDate).toBeCloseTo(600);
    // No price yet: nothing to agree on, so the amount goes on following the estimate.
    const unpriced = estimate(wall, floor, { ...extra, materialPrice: 0 });
    expect(agreeOrder(order({ chapterId: 'c' }), '2026-10-15', buildExecutionStatement(unpriced, data, null).rows, 1.2)).not.toHaveProperty('amount');
    // Half filled in on the order while it had no price, and billed; then the price comes.
    const half = lockTerm(setOrderShare(setVariations(data, [order({ chapterId: 'c', amount: 1000, approvedOn: '2026-10-15' })]), 't1', 'v1', 0.5), 't1', unpriced, agreed, '2026-11-01');
    expect(levelOf(half, items, 't2').orderValues[0].toDate).toBeCloseTo(500);
  });

  it('survives a save; laid down again while no term is locked', () => {
    expect(readExecution(JSON.parse(JSON.stringify(data)))).toEqual(data);
    const items = estimate(wall, floor, extra);
    expect(Object.keys(layContract(data, items, 9600, false, '2026-10-05').baseline!.posts)).toEqual(['a', 'b', 'c']);
    const locked = lockTerm(data, 't1', before, agreed, '2026-11-01');
    expect(layContract(locked, items, 9600, false, '2026-11-05')).toBe(locked);
  });
});

describe('extra work in the term table (issue #46)', () => {
  let host: HTMLDivElement;
  let root: Root;
  const store = () => useAppStore.getState();
  const stored = () => store().schedule.execution!;
  const row = (code: string) => [...host.querySelectorAll('tbody tr')].find(tr => tr.querySelector('.exec-code')?.textContent === code);
  const menu = async (code: string) => {
    await act(async () => { row(code)!.querySelector('td')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    return [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
  };
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    store().addDocument({ id: `extra-${Math.random()}`, items: before });
    store().setSchedule({ contract: { contractor: '', contractNumber: '', contractSum: 8400, retentionPercent: 0, advancePayment: 0 } as never });
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); localStorage.clear(); vi.restoreAllMocks(); });

  it('the first term lays the contract down; a new post says it is not in it, and becomes extra work with a right click', async () => {
    await act(async () => root.render(<ExecutionView />));
    await act(async () => [...host.querySelectorAll('button')].find(button => button.classList.contains('oa-button--primary'))!.click());
    expect(stored().baseline).toMatchObject({ contractSum: 8400, directTotal: 7000 });
    await act(async () => store().setItems(estimate(wall, floor, extra)));
    expect(row('21.30')!.textContent).toContain('niet in het contract');
    expect(row('21.30')!.className).toContain('exec-variation-open');
    const items = await menu('21.30');
    expect(items.map(item => item.textContent)).toEqual(['Dit is meerwerk', 'Meerwerk toevoegen', 'Contract opnieuw vastleggen']);
    await act(async () => items[0].click());
    expect(stored().variations).toMatchObject([{ description: 'Extra wand', chapterId: 'c' }]);
    // It stands with its order now, once, and nothing is asked.
    expect(row('21.30')).toBeUndefined();
    await act(async () => host.querySelector<HTMLInputElement>('.exec-order-agreed input[type="checkbox"]')!.click());
    expect(stored().variations![0]).toMatchObject({ amount: 1200 });
    const share = () => host.querySelector<HTMLInputElement>('.exec-order-share input')!;
    expect(share().value).toBe('0');
    const type = async (value: string) => {
      await act(async () => { share().focus(); });
      await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(share(), value); share().dispatchEvent(new Event('input', { bubbles: true })); });
      await act(async () => { share().blur(); });
    };
    await type('50');
    expect(stored().terms[0].quantities).toEqual({ c: 5 });
    await type('120');
    expect(share().getAttribute('aria-invalid')).toBe('true');
    // Folded out: the post itself, to fill in by quantity.
    await act(async () => host.querySelector<HTMLButtonElement>('tbody.exec-order .exec-item-more')!.click());
    expect(row('21.30')!.closest('tbody')!.className).toContain('exec-order');
  });

  it('+ Meerwerk is an amount; worked out in the estimate it gets a chapter there, and follows it', async () => {
    store().setSchedule({ execution: data });
    await act(async () => root.render(<ExecutionView />));
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('.exec-tablist .exec-tab')].pop()!.click());
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('.exec-orders-add .exec-add')].find(button => button.textContent === 'Meerwerk')!.click());
    // The name, and the amount: nothing else to fill in.
    const fields = [...host.querySelectorAll<HTMLInputElement>('tbody.exec-order input:not([type="checkbox"])')];
    expect(fields).toHaveLength(3);
    // What folds out is the choice of a post there is more of; without one it is an amount of its own.
    expect(host.querySelector<HTMLSelectElement>('tbody.exec-order .exec-variation-work')!.value).toBe('');
    await act(async () => { fields[1].focus(); });
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(fields[1], 'Dakkapel'); fields[1].dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { fields[1].blur(); });
    const undone = store().undoStack.length;
    await act(async () => host.querySelector<HTMLButtonElement>('.exec-order-estimate')!.click());
    const chapter = store().items.find(item => item.code === stored().variations![0].number)!;
    const post = store().items.find(item => item.parentId === chapter.id)!;
    expect(chapter).toMatchObject({ rowType: 'chapter', depth: 0, description: 'Dakkapel' });
    expect(post.description).toBe('Dakkapel');
    expect(stored().variations![0]).toMatchObject({ chapterId: chapter.id, description: 'Dakkapel' });
    // It brings you there, and is one step to undo.
    expect([store().activeContentTab, store().activeItemId, store().undoStack.length]).toEqual(['grid', post.id, undone + 1]);
    // What is filled in there is what the order comes to; the contract stays as it was.
    await act(async () => store().updateItems([{ id: post.id, field: 'quantity', value: 2 }, { id: post.id, field: 'materialPrice', value: 500 }]));
    expect(host.querySelector<HTMLInputElement>('.exec-order-amount input')!.value.replace(/\u00a0/g, ' ')).toBe('€ 1.200,00');
    // A name changed there shows here, and the other way around.
    await act(async () => store().updateItem(chapter.id, 'description', 'Dakkapel achter'));
    expect(host.querySelector<HTMLInputElement>('.exec-item-name')!.value).toBe('Dakkapel achter');
    await act(async () => commitExecution({ ...stored(), variations: [{ ...stored().variations![0], number: 'VO-09', description: 'Dakkapel voor' }] }));
    expect(store().items.find(item => item.id === chapter.id)).toMatchObject({ code: 'VO-09', description: 'Dakkapel voor' });
    expect(stored().baseline!.contractSum).toBe(8400);
    // Back to a line like any other: the order goes, the work is in the contract, for the same sum.
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    expect(orderChoice(chapter.id)).toMatchObject({ order: { number: 'VO-09' }, locked: false });
    await act(async () => makeContractWork(chapter.id));
    expect(stored().variations).toBeUndefined();
    expect(stored().baseline).toMatchObject({ contractSum: 8400, directTotal: 8000 });
    expect(stored().baseline!.posts[post.id]).toMatchObject({ quantity: 2, price: 500 });
    expect(store().items.find(item => item.id === chapter.id)!.code).toBe('');
    // It is work of the contract now: that can only be dropped.
    expect(orderChoice(chapter.id)).toBe('contract');
    // A chapter that is still empty can be extra work; a line inside a post is part of its price.
    const empty = store().addChapter(null);
    expect(orderChoice(empty)).toBe('new');
    await act(async () => orderForItem(empty, false));
    expect(orderChoice(store().addItem(empty))).toBeNull();
    await act(async () => orderForItem('b', true));
    expect(stored().variations!.map(({ chapterId, droppedId }) => [chapterId, droppedId])).toEqual([[empty, undefined], [undefined, 'b']]);
    expect(orderChoice('h1')).toBeNull();
  });

  it('more filled in than budgeted is marked where it was typed, and the warning names the post', async () => {
    store().setSchedule({ execution: setTermQuantities(data, 't2', { a: 100 }) });
    await act(async () => root.render(<ExecutionView />));
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('.exec-tablist .exec-tab')].pop()!.click());
    const field = (id: string) => host.querySelector<HTMLInputElement>(`tr[data-row="${id}"] input[data-column="term"]`)!;
    expect(field('a').className).toContain('exec-over');
    expect(field('a').closest('td')!.title).toBe('Meer uitgevoerd dan begroot: 140,00 van 100,00 m²');
    expect(field('b').className).not.toContain('exec-over');
    expect(host.querySelector('.exec-warnings')!.textContent).toContain('Meer gedaan dan afgesproken: 21.10 Wand.');
  });

  it('work of the contract is not offered as extra work', async () => {
    store().setSchedule({ execution: data });
    await act(async () => root.render(<ExecutionView />));
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('.exec-tablist .exec-tab')].pop()!.click());
    expect((await menu('21')).map(item => item.textContent)).toEqual(['Laat vervallen (minderwerk)', 'Meerwerk toevoegen', 'Contract opnieuw vastleggen']);
  });
});
