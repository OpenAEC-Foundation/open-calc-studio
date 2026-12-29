// Issue #46: the variation orders in the side panel of the execution view.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutionView } from '@/components/execution/ExecutionView';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';
import { getReportContext } from '@/i18n/reportI18n';
import { makeCostItem } from '@/services/importers/core';
import { recalculateItems } from '@/services/calculation/calculator';
import { buildExecutionStatement, readExecution, setTermQuantities } from '@/services/execution/executionStatement';
import { layBaseline } from '@/services/execution/variations';
import { paymentCertificateLines } from '@/services/print/paymentCertificateHtml';
import type { PaymentCertificate } from '@/services/execution/paymentCertificate';
import { localIsoDate } from '@/utils/localDate';
import type { CostItem, ExecutionData } from '@/types/costModel';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }));

/** Chapter 21 (7000 direct) and chapter 90 meerwerk (1000 direct), no markups. */
function sampleItems(): CostItem[] {
  return [
    makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'a', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: 50 }),
    makeCostItem({ id: 'b', code: '21.20', description: 'Vloer beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10, materialPrice: 200 }),
    makeCostItem({ id: 'h2', code: '90', description: 'MEERWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'c', code: '90.10', description: 'Extra wand', rowType: 'begrotingspost', depth: 1, parentId: 'h2', unit: 'm²', quantity: 10, materialPrice: 100 }),
  ];
}

const oneTerm: ExecutionData = { terms: [{ id: 't1', number: 1, description: '', periodEnd: '2026-10-31', quantities: { a: 40, c: 5 } }] };
/** 8400 agreed on the 7000 of chapter 21: a factor of 1.2. */
const contract = { contractor: '', contractNumber: '', contractSum: 8400, retentionPercent: 0, advancePayment: 0 };

const s = () => useAppStore.getState();
const initial = useAppStore.getState();
async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
}

describe('variation orders in the execution view (issue #46)', () => {
  let node: HTMLDivElement, root: Root;
  const execution = () => readExecution(s().schedule.execution);
  const button = (text: string) => [...node.querySelectorAll('button')].find(b => b.textContent === text);
  /** The orders are rows of the table of the term: each order a body of its own, with its details. The parts of the panel have a heading there. */
  const section = (id: string) => (id === 'orders' ? node.querySelector<HTMLElement>('table.exec-table')! : node.querySelector<HTMLElement>(`.exec-panel [data-section="${id}"]`)!);
  const heading = (id: string) => (id === 'orders' ? node.querySelector<HTMLButtonElement>('.exec-orders-head button')! : section(id).querySelector<HTMLButtonElement>('button')!);
  const band = () => cells(heading('orders').closest('tr')!);
  const rows = () => [...node.querySelectorAll<HTMLElement>('tbody.exec-order')];
  const more = (row: number) => rows()[row].querySelector<HTMLButtonElement>('.exec-item-more')!;
  const unfold = async (row = 0) => { if (more(row)?.getAttribute('aria-expanded') === 'false') await act(async () => more(row).click()); };
  /** Opens the part with the orders, and the details of the first one. */
  const openOrders = async () => {
    if (heading('orders')?.getAttribute('aria-expanded') === 'false') await act(async () => heading('orders').click());
    if (rows().length > 0) await unfold();
  };
  const tick = (row = 0) => rows()[row].querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  /** The cross at the end of the name of an order. */
  const removeButton = (row = 0) => rows()[row].querySelector<HTMLButtonElement>('.exec-item-remove')!;
  const cells = (row: HTMLTableRowElement) => [...row.cells].map(cell => (cell.textContent ?? '').replace(/\s/g, ' ').trim());
  const choose = (el: HTMLSelectElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    useAppStore.setState(initial, true);
    s().addDocument({ id: 'v46', items: sampleItems() });
    s().setSchedule({ execution: oneTerm, contract });
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    // The window of the tests is narrow: there the panel starts folded.
    localStorage.setItem('ocs-term-panel-open', '1');
    localStorage.removeItem('ocs-term-panel-sections');
    localStorage.removeItem('ocs-exec-orders-open');
    await act(async () => root.render(<ExecutionView />));
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

  /** Text of an element with its spaces (also the one after the currency sign) made plain. */
  const plain = (el: Element | null) => (el?.textContent ?? '').replace(/\s/g, ' ').trim();
  const order = (patch: Record<string, unknown> = {}) => ({ id: 'v1', number: 'MW-01', description: 'Extra wand', chapterId: 'h2', ...patch });

  const amount = (row = 0) => rows()[row].querySelector<HTMLInputElement>('.exec-order-amount input')!;
  const work = (row = 0) => rows()[row].querySelector<HTMLSelectElement>('.exec-variation-work')!;
  /** What a field shows, its spaces made plain. */
  const shown = (input: HTMLInputElement) => input.value.replace(/\s/g, ' ');
  const date = (row = 0) => rows()[row].querySelector<HTMLInputElement>('input[type="date"]')!;
  /** The day the client agreed: the date stands next to the tick once it is ticked. */
  const agreeOn = async (value: string, row = 0) => {
    if (!date(row)) await act(async () => tick(row).click());
    await type(date(row), value);
  };
  /** Whether the order counts: what the tick says when you hover it. */
  const counts = (row = 0) => tick(row).title.replace(/^Telt mee: /, '');
  /** Whether the order has an amount in the term on screen. */
  const countsIn = (row = 0) => (rows()[row].querySelector('.exec-order-term') ? 'telt' : '');
  const lines = () => [...node.querySelectorAll('.exec-panel-lines > div')].map(line => [plain(line.querySelector('dt')), plain(line.querySelector('dd'))]);

  it('the orders are rows of the table, under the posts, without a tab or a part of the panel; it starts with one row to add work', async () => {
    expect([...node.querySelectorAll('[role="tab"]')].map(el => el.querySelector('.exec-tab-name')!.textContent)).toEqual(['Alle termijnen', 'Termijn 1']);
    // After the posts and before the totals. Without an order there is no heading: only the row that adds one, and paying in milestones starts there too.
    const parts = () => [...node.querySelectorAll('table.exec-table > *')].map(part => part.className || part.tagName.toLowerCase());
    expect(parts()).toEqual(['thead', 'tbody', 'exec-orders-foot exec-orders-foot--alone', 'tfoot']);
    expect(plain(node.querySelector('.exec-orders-add'))).toBe('MeerwerkMinderwerkMijlpaal toevoegen');
    // The first order brings the heading, with the agreed orders together in the column of the amounts.
    await act(async () => button('Meerwerk')!.click());
    expect(parts()).toEqual(['thead', 'tbody', 'exec-orders-head', 'exec-order is-waiting', 'exec-orders-foot', 'tfoot']);
    expect(band().slice(0, 3)).toEqual(['', 'Meer- en minderwerk', '€ 0,00']);
    expect(heading('orders').getAttribute('aria-expanded')).toBe('true');
    expect(node.querySelector('.exec-panel [data-section="orders"]')).toBeNull();
  });

  it('the orders fold under their heading, and stay the way you left them', async () => {
    await act(async () => button('Meerwerk')!.click());
    expect(heading('orders').getAttribute('aria-expanded')).toBe('true');
    await act(async () => heading('orders').click());
    // The orders go, the row that adds one stays.
    expect([rows().length, plain(node.querySelector('.exec-orders-add'))]).toEqual([0, 'MeerwerkMinderwerkMijlpaal toevoegen']);
    await act(async () => root.render(<div />));
    await act(async () => root.render(<ExecutionView />));
    expect(heading('orders').getAttribute('aria-expanded')).toBe('false');
  });

  it('the amount to pay stands on top, with what is left to bill and how far the work is; with VAT it is the one incl. VAT, with the other under it', async () => {
    const top = () => [...node.querySelectorAll('.exec-answer > .exec-panel-pay, .exec-answer > .exec-panel-excl')].map(plain);
    // 2500 of the 8000 direct done, at 8400 for the whole.
    expect(top()).toEqual(['Te betalen excl. BTW€ 2.625,00', 'Nog te factureren€ 5.775,00', 'Werk gereed31,3%']);
    await act(async () => s().setItems([...sampleItems(), makeCostItem({ id: 'vat', description: 'BTW', rowType: 'staart_btw', depth: 0, parentId: null, staartPercentage: 21 })]));
    expect(top().slice(0, 2)).toEqual(['Te betalen incl. BTW€ 3.176,25', 'Te betalen excl. BTW€ 2.625,00']);
    expect(lines().pop()).toEqual(['Te betalen incl. BTW', '€ 3.176,25']);
  });

  it('more work done than the contract holds: the top says by how much, in place of what is left to bill', async () => {
    const top = () => [...node.querySelectorAll('.exec-answer > .exec-panel-excl')].map(plain);
    // 200 of the 100 m² of post a: 10000 of the 8000 direct, so 10500 on the 8400 agreed.
    await act(async () => s().setSchedule({ execution: { terms: [{ ...oneTerm.terms[0], quantities: { a: 200 } }] } }));
    expect(top()).toEqual(['Boven de aanneemsom€ 2.100,00', 'Werk gereed125%']);
    expect(node.querySelector('.exec-answer > .exec-over')).not.toBeNull();
  });

  it('a tick says the client agreed today; a locked term shows only what counted in it, to read', async () => {
    await act(async () => s().setSchedule({ execution: { terms: [{ ...oneTerm.terms[0], periodEnd: '2099-12-31' }], variations: [order(), order({ id: 'v2', number: 'MW-02', description: 'Later', chapterId: undefined, amount: 50 })] } }));
    await openOrders();
    expect(countsIn()).toBe('');
    await act(async () => tick().click());
    expect(execution().variations![0]).toMatchObject({ approvedOn: localIsoDate(), amount: 1200 });
    expect(countsIn()).toBe('telt');
    expect(band()[2]).toBe('€ 1.200,00');
    await act(async () => tick().click());
    expect(execution().variations![0].approvedOn).toBeUndefined();
    await act(async () => tick().click());
    await act(async () => [...node.querySelectorAll<HTMLButtonElement>('.exec-panel-actions button')][1].click());
    expect(rows().map(row => row.querySelector<HTMLInputElement>('.exec-item-number')!.value)).toEqual(['MW-01']);
    expect([...section('orders').querySelectorAll('input')].every(input => input.disabled)).toBe(true);
    expect(section('orders').querySelectorAll('.exec-add')).toHaveLength(0);
  });

  it('extra work gets a number, its chapter and the day the client agreed; the row says whether it counts', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await openOrders();
    await act(async () => button('Meerwerk')!.click());
    expect(execution().variations).toEqual([{ id: expect.any(String), number: 'MW-01', description: '' }]);
    expect(document.activeElement?.classList.contains('exec-item-name')).toBe(true);
    // An amount is all it asks: there is nothing to fold out, and the way to the estimate stands on the row.
    expect(more(0)).toBeNull();
    expect(rows()[0].querySelector<HTMLButtonElement>('.exec-order-estimate')!.title).toBe('Uitwerken in de begroting');
    await type(rows()[0].querySelector<HTMLInputElement>('.exec-item-name')!, 'Extra wand');
    // Its work is chapter 90 of the estimate.
    await act(async () => s().setSchedule({ execution: { ...execution(), variations: [{ ...execution().variations![0], chapterId: 'h2' }] } }));
    // 1000 direct at the factor of the contract (8400 / 7000), and the name it has there.
    expect(shown(amount())).toBe('€ 1.200,00');
    expect(rows()[0].querySelector<HTMLInputElement>('.exec-item-name')!.value).toBe('MEERWERK');
    expect(counts()).toBe('Vink het aan zodra de opdrachtgever akkoord is. Pas dan telt het mee.');
    expect(rows()[0].classList.contains('is-waiting')).toBe(true);
    expect(plain(node.querySelector('.exec-orders-add'))).not.toContain('1.200,00');
    expect(lines()[0]).toEqual(['Aanneemsom excl. BTW', '€ 8.400,00']);
    expect(lines()[1][0]).not.toBe('Meer- en minderwerk, akkoord');
    await agreeOn('2026-10-15');
    // Agreed: the amount is fixed that day, and can be set to the price agreed.
    expect(execution().variations).toHaveLength(1);
    expect(execution().variations![0]).toMatchObject({ number: 'MW-01', description: 'MEERWERK', chapterId: 'h2', amount: 1200, worth: 1200, approvedOn: '2026-10-15' });
    expect(counts()).toBe('vanaf Termijn 1, nu 50% gereed');
    expect(countsIn()).toBe('telt');
    expect(lines().slice(0, 3)).toEqual([['Aanneemsom excl. BTW', '€ 8.400,00'], ['Meerwerk MW-01 MEERWERK50%', '€ 1.200,00'], ['Aanneemsom na wijzigingen', '€ 9.600,00']]);
    await type(amount(), '€ 1.100');
    expect(execution().variations![0].amount).toBe(1100);
    await agreeOn('2026-12-24');
    expect(counts()).toBe('vanaf de volgende termijn');
    // The line says why it is ticked and does not count here.
    expect([countsIn(), plain(rows()[0].querySelector('.exec-item-reason'))]).toEqual(['', 'Voor termijn 2']);
    // An agreed order goes only after a yes.
    confirm.mockReturnValue(false);
    await act(async () => removeButton().click());
    expect(confirm).toHaveBeenLastCalledWith('MW-01 MEERWERK heeft akkoord van de opdrachtgever. Toch verwijderen?');
    expect(execution().variations).toHaveLength(1);
  });

  it('a typed price is never lost: not when what is dropped is chosen, nor when it goes again', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ chapterId: undefined, less: true, amount: -1850 })] } }));
    await openOrders();
    await choose(work(), 'b');
    expect(execution().variations![0]).toMatchObject({ droppedId: 'b', amount: -1850 });
    await agreeOn('2026-10-15');
    await agreeOn('');
    expect(execution().variations![0].amount).toBe(-1850);
    // An amount that came from the post goes along when the post does, so an agreed order is not left at nothing.
    await type(amount(), '');
    await agreeOn('2026-10-15');
    expect(execution().variations![0].amount).toBe(-2100);
    await choose(work(), '');
    expect(execution().variations![0]).toMatchObject({ amount: -2100, approvedOn: '2026-10-15' });
    expect(execution().variations![0].droppedId).toBeUndefined();
    expect(counts()).toBe('in Termijn 1');
  });

  it('less work is taken off, with or without the minus, and points at what is dropped', async () => {
    await openOrders();
    await act(async () => button('Minderwerk')!.click());
    expect(execution().variations).toEqual([{ id: expect.any(String), number: 'MW-01', description: '', less: true }]);
    expect(rows()[0].querySelector<HTMLInputElement>('.exec-item-name')!.placeholder).toBe('Minderwerk');
    await type(amount(), '430');
    expect(execution().variations![0].amount).toBe(-430);
    await type(amount(), 'veel');
    expect(amount().getAttribute('aria-invalid')).toBe('true');
    expect(execution().variations![0].amount).toBe(-430);
    await type(amount(), '');
    expect([plain(rows()[0].querySelector('.exec-order-field > span')), work().options[0].textContent, work().title]).toEqual(['Vervalt', 'korting, geen post', expect.stringContaining('precies één keer af')]);
    // Chapters and posts, the posts set in.
    expect([...work().options].map(option => option.textContent)).toEqual(['korting, geen post', '21 BETONWERK', '\u200321.10 Wand beton', '\u200321.20 Vloer beton', '90 MEERWERK', '\u200390.10 Extra wand']);
    await choose(work(), 'b');
    expect(execution().variations![0]).toMatchObject({ less: true, droppedId: 'b' });
    expect(work().title).toBe('');
    // 2000 of the 8000 direct, at 8400 for the whole.
    expect(shown(amount())).toBe('€ -2.100,00');
    await agreeOn('2026-10-20');
    expect(lines()[2]).toEqual(['Aanneemsom na wijzigingen', '€ 6.300,00']);
    // Another order cannot take the same work.
    await act(async () => button('Minderwerk')!.click());
    expect([...work(1).options].filter(option => option.disabled).map(option => plain(option))).toEqual(['21 BETONWERK · MW-01', '21.20 Vloer beton · MW-01']);
    // In the term the post says so, and nothing can be filled in on it.
    const post = [...node.querySelectorAll<HTMLTableRowElement>('tbody tr')].find(row => row.textContent?.includes('Vloer beton'))!;
    expect(plain(post.querySelector('.exec-chapter-note'))).toBe('MW-01 · vervallen');
    expect([...post.querySelectorAll<HTMLInputElement>('.exec-input input')].every(input => input.disabled)).toBe(true);
  });

  it('the kind is the button you added it with, there is no choice to make; a minus on extra work makes it less work', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ chapterId: undefined, amount: 300 })] } }));
    await openOrders();
    expect(node.querySelector('.exec-variation-kind')).toBeNull();
    // The tick has its word next to it, and the amount its currency.
    expect(plain(rows()[0].querySelector('.exec-order-agreed'))).toBe('Akkoord');
    expect(shown(amount())).toBe('€ 300,00');
    await type(amount(), '-250');
    expect(execution().variations![0]).toMatchObject({ less: true, amount: -250 });
  });

  it('how far extra work without work in the estimate is, is filled in on its row; the amount of the term follows', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ chapterId: undefined, amount: 1000, approvedOn: '2026-10-15' })] } }));
    const share = () => rows()[0].querySelector<HTMLInputElement>('.exec-order-share input')!;
    // Nothing filled in: nothing done yet, so nothing billed.
    expect([share().value, plain(rows()[0].querySelector('.exec-order-term'))]).toEqual(['0', '€ 0,00']);
    await type(share(), '40%');
    expect(execution().terms[0].orderShares).toEqual({ v1: 0.4 });
    expect([share().value, plain(rows()[0].querySelector('.exec-order-term'))]).toEqual(['40', '€ 400,00']);
    await type(share(), 'veel');
    expect(share().getAttribute('aria-invalid')).toBe('true');
    await type(share(), '');
    expect(execution().terms[0].orderShares).toBeUndefined();
    // Work in the estimate is filled in the same way and goes to its posts; less work comes off whole: nothing to fill in there.
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ approvedOn: '2026-10-15', amount: 1200 }), order({ id: 'v2', number: 'MW-02', chapterId: undefined, less: true, amount: -100, approvedOn: '2026-10-15' })] } }));
    expect(rows().map(row => !!row.querySelector('.exec-order-share'))).toEqual([true, false]);
  });

  it('a right click on a row of the table drops it as less work', async () => {
    const menu = async (code: string) => {
      const cell = [...node.querySelectorAll('tbody tr[data-row] .exec-code')].find(td => td.textContent === code)!;
      await act(async () => { cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })); });
      return [...node.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    };
    const items = await menu('21.20');
    expect(items.map(item => item.textContent)).toEqual(['Laat vervallen (minderwerk)', 'Meerwerk toevoegen', 'Contract opnieuw vastleggen']);
    await act(async () => items[0].click());
    expect(node.querySelector('[role="menu"]')).toBeNull();
    expect(execution().variations).toEqual([{ id: expect.any(String), number: 'MW-01', description: 'Vloer beton', less: true, droppedId: 'b' }]);
    expect(shown(amount())).toBe('€ -2.100,00');
    // The row is in an order now: nothing to choose on it, nor on the chapter above it.
    expect((await menu('21.20'))[0].disabled).toBe(true);
    await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect((await menu('21')).map(item => item.disabled)).toEqual([true, false, false]);
  });

  it('dropped work that is gone from the estimate has no way there, and stays omitted work', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, baseline: { date: '2026-10-01', contractSum: 8400, directTotal: 7000, posts: { a: { quantity: 100, price: 50, under: 'h1' }, b: { quantity: 10, price: 200, under: 'h1' } } },
      variations: [{ id: 'v1', number: 'MW-01', description: 'Vloer', less: true, droppedId: 'b', amount: -2400, worth: 2400, approvedOn: '2026-10-15' }] } }));
    await openOrders();
    expect(rows()[0].querySelector('.exec-order-estimate')).not.toBeNull();
    await act(async () => s().deleteItem('b'));
    expect(rows()[0].querySelector('.exec-order-estimate')).toBeNull();
    expect(execution().variations![0]).toMatchObject({ droppedId: 'b', amount: -2400 });
  });

  it('an emptied percentage is nothing done in this term, and typing what is there changes nothing', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order()] } }));
    await openOrders();
    await agreeOn('2026-10-15');
    const share = () => rows()[0].querySelector<HTMLInputElement>('.exec-order-share input')!;
    expect(share().value).toBe('50');
    await type(share(), '');
    expect(execution().terms[0].quantities).toEqual({ a: 40 });
    const before = s().schedule.execution;
    await type(rows()[0].querySelector<HTMLInputElement>('.exec-item-number')!, 'MW-01 ');
    expect(s().schedule.execution).toBe(before);
  });

  it('the panel leads to who signs the payment certificate', async () => {
    await act(async () => button('Ondertekening termijnstaat')!.click());
    await vi.waitFor(() => expect(document.querySelector('#contract-sign-contractor')).not.toBeNull());
    // The contract, and nothing to fold in it.
    expect(document.querySelector('.project-data-dialog details')).toBeNull();
    expect(document.querySelector('.project-data-dialog')!.textContent).toMatch(/^Contract/);
  });

  it('extra work whose chapter was deleted goes on as an amount', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ chapterId: 'weg' })] } }));
    await openOrders();
    await agreeOn('2026-10-15');
    await type(amount(), '500');
    expect(execution().variations![0].amount).toBe(500);
    expect(counts()).toBe('in Termijn 1');
  });

  it('posts that differ from the kept estimate without a variation show above the term, and the button there opens the orders', async () => {
    // Kept from the estimate as the screen prices it.
    const kept = layBaseline(oneTerm, buildExecutionStatement(recalculateItems(sampleItems()), oneTerm, 't1'), 8400, '2026-10-01');
    // In the contract post 21.20 had 8 m²; now it has 10, without a variation.
    await act(async () => s().setSchedule({ execution: { ...kept, baseline: { ...kept.baseline!, posts: { ...kept.baseline!.posts, b: { quantity: 8, price: 200 } } } } }));
    expect(plain(node.querySelector('.exec-warnings'))).toContain('Posten die zonder opdracht afwijken van het contract: 1');
    await act(async () => [...node.querySelectorAll<HTMLButtonElement>('.exec-warnings button')].find(b => b.textContent === 'Meer- en minderwerk')!.click());
    // Without orders there is no heading: the first button that adds one gets the focus.
    expect(document.activeElement).toBe(button('Meerwerk'));
    expect(node.querySelector('.exec-deviations summary')!.textContent).toBe('Posten die zonder opdracht afwijken van het contract: 1');
    expect(node.querySelector('.exec-deviations li')!.textContent).toBe('21.20 Vloer beton · 8 → 10 m²');
    expect(plain(node.querySelector('.exec-deviations p'))).toMatch(/^Contractbegroting bewaard op .+: € 8\.400,00\.$/);
  });

  it('other work chosen for an agreed order: it keeps the worth of the new work, not of the old', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ chapterId: undefined, less: true, droppedId: 'b' })] } }));
    await openOrders();
    await agreeOn('2026-10-20');
    // 2000 and 5000 of the 8000 direct, at 8400 for the whole.
    expect(execution().variations![0]).toMatchObject({ droppedId: 'b', amount: -2100, worth: 2100 });
    // The amount came from the post before, so it goes with it.
    await choose(work(), 'a');
    expect(execution().variations![0]).toMatchObject({ droppedId: 'a', worth: 5250 });
    await choose(work(), '');
    expect(execution().variations![0].droppedId).toBeUndefined();
    expect(execution().variations![0].worth).toBeUndefined();
    await choose(work(), 'b');
    expect(execution().variations![0].worth).toBe(2100);
  });

  it('work that is gone gives no amount: agreed, it stands at nothing', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ chapterId: 'weg', approvedOn: '2026-10-15' })] } }));
    await openOrders();
    expect(shown(amount())).toBe('€ 0,00');
    expect(node.textContent).not.toContain('bedrag ontbreekt');
  });

  it('extra work on a chapter without prices counts at once', async () => {
    await act(async () => s().setItems(sampleItems().map(item => (item.id === 'c' ? makeCostItem({ ...item, materialPrice: 0 }) : item))));
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ approvedOn: '2026-10-15', amount: 500 })] } }));
    await openOrders();
    expect(counts()).toBe('in Termijn 1');
  });

  it('an amount reads the same before and after the client agreed, also an amount of nothing', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order()] } }));
    await openOrders();
    expect(shown(amount())).toBe('€ 1.200,00');
    await agreeOn('2026-10-15');
    expect(shown(amount())).toBe('€ 1.200,00');
    await type(amount(), '0');
    expect(execution().variations![0].amount).toBe(0);
    expect(shown(amount())).toBe('€ 0,00');
  });

  it('without orders the deviations stand open below the buttons; a post that is gone says so', async () => {
    const kept = layBaseline(oneTerm, buildExecutionStatement(recalculateItems(sampleItems()), oneTerm, 't1'), 8400, '2026-10-01');
    const posts = { ...kept.baseline!.posts, weg: { quantity: 4, price: 25 } };
    await act(async () => s().setSchedule({ execution: { ...kept, baseline: { ...kept.baseline!, posts } } }));
    await openOrders();
    expect(rows()).toHaveLength(0);
    const list = () => node.querySelector<HTMLDetailsElement>('.exec-deviations')!;
    expect(list().open).toBe(true);
    // Its name is not known any more: nothing but what happened, without a loose dot.
    expect([...list().querySelectorAll('li')].map(plain)).toEqual(['staat niet meer in de begroting']);
    expect(plain([...list().querySelectorAll('p')].pop()!)).toMatch(/^Het contract blijft zoals het was afgesproken/);
    // An order added from the list leaves it open.
    await act(async () => button('Meerwerk')!.click());
    expect(rows()).toHaveLength(1);
    expect(list().open).toBe(true);
    expect(document.activeElement?.classList.contains('exec-item-name')).toBe(true);
  });

  it('Ctrl+Z and Ctrl+Y in the date step through the changes of the app, unless a date is half typed', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ approvedOn: '2026-10-01', amount: 1200 })] } }));
    await openOrders();
    const press = (key: string) => act(async () => { date().dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true })); });
    await agreeOn('2026-10-15');
    await press('z');
    expect(execution().variations![0].approvedOn).toBe('2026-10-01');
    expect(date().value).toBe('2026-10-01');
    await press('y');
    expect(execution().variations![0].approvedOn).toBe('2026-10-15');
    // Half typed: the browser gives no date for it. Leaving the field puts back the day that was there.
    Object.defineProperty(date(), 'validity', { configurable: true, value: { badInput: true } });
    await press('z');
    expect(execution().variations![0].approvedOn).toBe('2026-10-15');
    await agreeOn('');
    expect(execution().variations![0].approvedOn).toBe('2026-10-15');
    expect(date().value).toBe('2026-10-15');
  });

  it('after an order is removed the focus goes to the next one, the one before, or the button to add', async () => {
    const three = ['v1', 'v2', 'v3'].map((id, index) => order({ id, number: `MW-0${index + 1}`, chapterId: undefined, amount: 100 }));
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: three } }));
    await openOrders();
    const drop = async (row: number) => { await act(async () => removeButton(row).click()); return document.activeElement; };
    expect((await drop(1))?.getAttribute('aria-label')).toContain('MW-03');
    expect((await drop(1))?.getAttribute('aria-label')).toContain('MW-01');
    expect((await drop(0))?.textContent).toBe('Meerwerk');
  });

  it('extra work stands with its order, not among the posts, and counts once it is agreed', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order()] } }));
    // It is no contract work, so it stands with its order and not among the posts.
    const among = () => [...node.querySelectorAll('tbody:not(.exec-order) tr')].some(row => /90\.10/.test(row.textContent ?? ''));
    expect([among(), rows().length]).toEqual([false, 1]);
    await openOrders();
    expect(plain(rows()[0])).toContain('90.10Extra wand');
    expect(node.querySelectorAll('tfoot tr').length).toBe(2);
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ approvedOn: '2026-11-15', amount: 1200 })] } }));
    expect(counts()).toBe('vanaf de volgende termijn');

    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ approvedOn: '2026-10-15' })] } }));
    expect(node.querySelector('.exec-warnings')).toBeNull();
    // The sum spelled out next to the table, as on the certificate.
    expect(lines()).toEqual([
      ['Aanneemsom excl. BTW', '€ 8.400,00'], ['Meerwerk MW-01 MEERWERK50%', '€ 1.200,00'], ['Aanneemsom na wijzigingen', '€ 9.600,00'],
      ['Waarde van het werk t/m deze termijn31,3%', '€ 3.000,00'], ['Af: vorige termijnen', '€ 0,00'], ['Deze termijn', '€ 3.000,00'], ['Te betalen excl. BTW', '€ 3.000,00'],
    ]);
    expect(plain(node.querySelector('.exec-panel-pay'))).toBe('Te betalen excl. BTW€ 3.000,00');
  });

  it('the contract row of a term says the sum after changes once an order is agreed', async () => {
    const agreed = { ...setTermQuantities(oneTerm, 't1', {}), variations: [order({ approvedOn: '2026-10-15' })] };
    await act(async () => s().setSchedule({ execution: agreed }));
    const contractRow = [...node.querySelectorAll<HTMLTableRowElement>('.exec-total--contract')].pop()!;
    expect(cells(contractRow)[1]).toBe('Aanneemsom na wijzigingen');
    expect(cells(contractRow)[2]).toBe('€ 9.600,00');
  });

  it('the payment certificate shows the variations under the contract sum', async () => {
    const ctx = await getReportContext('nl');
    const certificate = {
      termNumber: 1, termName: '', periodStart: null, periodEnd: '2026-10-31', lockedDate: null,
      contractSum: 8400, variations: 1200, contractSumAfter: 9600, share: 0.3125, valueToDate: 3000, previous: 0, thisTerm: 3000, variationWork: 0,
      orders: [{ number: 'MW-01', description: 'Extra wand', amount: 1200, share: 0.5 }],
      retentionPercent: 0, retention: 0, advance: 0, payableExclVat: 3000, vatPercent: null, vat: 0, payableInclVat: 3000,
      basis: 'work', milestones: [], missing: 0,
    } as unknown as PaymentCertificate;
    // By name, with how much of it is billed.
    expect(paymentCertificateLines(certificate, ctx)[1].share).toBe('50%');
    // A locked term that kept no names has one line for all of them.
    expect(paymentCertificateLines({ ...certificate, orders: [] }, ctx)[1]).toMatchObject({ label: 'Meer- en minderwerk, akkoord', amount: 1200 });
    expect(paymentCertificateLines(certificate, ctx).slice(0, 4).map(line => [line.label, line.amount])).toEqual([
      ['Aanneemsom excl. BTW', 8400], ['Meerwerk MW-01 Extra wand', 1200], ['Aanneemsom na wijzigingen', 9600], ['Waarde van het werk t/m deze termijn', 3000],
    ]);
    // Without variations the two lines stay away.
    expect(paymentCertificateLines({ ...certificate, variations: 0, orders: [] }, ctx).map(line => line.label)).not.toContain('Aanneemsom na wijzigingen');
  });
});
