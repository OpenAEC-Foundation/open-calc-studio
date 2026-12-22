// Issue #46: the tab "Meer- en minderwerk" in the execution view.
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
  const tab = () => node.querySelector<HTMLButtonElement>('[role="tab"][data-tab="variations"]')!;
  const rows = () => [...node.querySelectorAll<HTMLTableRowElement>('.exec-variations tbody tr:not(.exec-add-row)')];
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
    await act(async () => root.render(<ExecutionView />));
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

  /** Text of an element with its spaces (also the one after the currency sign) made plain. */
  const plain = (el: Element | null) => (el?.textContent ?? '').replace(/\s/g, ' ').trim();
  const order = (patch: Record<string, unknown> = {}) => ({ id: 'v1', number: 'MW-01', description: 'Extra wand', chapterId: 'h2', ...patch });

  const amount = (row = 0) => rows()[row].cells[4].querySelector<HTMLInputElement>('input')!;
  const work = (row = 0) => rows()[row].querySelector<HTMLSelectElement>('.exec-variation-work select')!;
  const kind = (row = 0) => rows()[row].cells[1].querySelector<HTMLSelectElement>('select')!;
  const date = (row = 0) => rows()[row].querySelector<HTMLInputElement>('input[type="date"]')!;
  const counts = (row = 0) => plain(rows()[row].querySelector('.exec-counts'));
  const foot = () => [...node.querySelectorAll<HTMLTableRowElement>('.exec-variations tfoot tr')].map(row => cells(row).filter(Boolean));

  it('the tab comes after the terms and starts with the two kinds of work', async () => {
    expect([...node.querySelectorAll<HTMLButtonElement>('[role="tab"][data-tab]')].map(el => el.textContent)).toEqual(['Meer- en minderwerk']);
    await act(async () => tab().click());
    expect(tab().getAttribute('aria-selected')).toBe('true');
    expect(node.querySelector('.exec-variations')).toBeNull();
    expect(plain(node.querySelector('.exec-start'))).toBe('MeerwerkEr komt werk bij, bijvoorbeeld een extra raam.MinderwerkEr vervalt werk, bijvoorbeeld een binnenwand.Het telt mee zodra je de datum invult waarop de opdrachtgever akkoord gaf.');
  });

  it('the tab can be opened before there is a term, and stays when the last one is deleted', async () => {
    await act(async () => s().setSchedule({ execution: { terms: [], variations: [order({ approvedOn: '2026-10-15', amount: 1200 })] } }));
    expect(node.querySelector('.exec-empty')!.textContent).toContain('Een termijn is een periode waarover je afrekent');
    await act(async () => tab().click());
    expect(counts()).toBe('vanaf de eerste termijn');
  });

  it('extra work gets a number, its chapter and the day the client agreed; the row says whether it counts', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => tab().click());
    await act(async () => button('Meerwerk')!.click());
    expect(execution().variations).toEqual([{ id: expect.any(String), number: 'MW-01', description: '' }]);
    expect(document.activeElement?.classList.contains('exec-variation-description')).toBe(true);
    expect([...node.querySelectorAll('.exec-variations thead th')].map(th => th.textContent)).toEqual(['Nr.', 'Soort', 'Omschrijving', 'Werk in begroting', 'Bedrag', 'Akkoord opdrachtgever', 'Telt mee']);
    await type(rows()[0].querySelector<HTMLInputElement>('.exec-variation-description')!, 'Extra wand');
    expect([...work().options].map(option => option.textContent)).toEqual(['geen, bedrag in één keer', '21 BETONWERK', '90 MEERWERK']);
    await choose(work(), 'h2');
    // Before the first lock nobody knows which chapters are contract work: it says what happens, with the amount the order gets.
    expect(plain({ textContent: confirm.mock.calls[0][0] } as Element)).toBe('Het hele hoofdstuk 90 MEERWERK (€ 1.200,00) telt dan als meerwerk en niet meer als contractwerk. Doorgaan?');
    // 1000 direct at the factor of the contract (8400 / 7000), as the grey text of the empty field.
    expect([amount().value, amount().placeholder]).toEqual(['', '1.200,00']);
    expect(counts()).toBe('nee, nog geen akkoord');
    expect(rows()[0].classList.contains('exec-variation-open')).toBe(true);
    expect(foot()).toEqual([['Aanneemsom excl. BTW', '€ 8.400,00'], ['Meer- en minderwerk, akkoord', '€ 0,00'], ['Aanneemsom na wijzigingen', '€ 8.400,00'], ['Nog geen akkoord, telt niet mee', '€ 1.200,00']]);
    await type(date(), '2026-10-15');
    // Agreed: the amount is fixed that day, and can be set to the price agreed.
    expect(execution().variations).toEqual([{ id: expect.any(String), number: 'MW-01', description: 'Extra wand', chapterId: 'h2', amount: 1200, approvedOn: '2026-10-15' }]);
    expect(counts()).toBe('vanaf Termijn 1, nu 50% gereed');
    expect(foot()).toEqual([['Aanneemsom excl. BTW', '€ 8.400,00'], ['Meer- en minderwerk, akkoord', '€ 1.200,00'], ['Aanneemsom na wijzigingen', '€ 9.600,00']]);
    await type(amount(), '€ 1.100');
    expect(execution().variations![0].amount).toBe(1100);
    await type(date(), '2026-12-24');
    expect(counts()).toBe('vanaf de volgende termijn');
    // An agreed order goes only after a yes.
    confirm.mockReturnValue(false);
    await act(async () => rows()[0].querySelector<HTMLButtonElement>('.exec-line-remove button')!.click());
    expect(confirm).toHaveBeenLastCalledWith('MW-01 Extra wand heeft akkoord van de opdrachtgever. Toch verwijderen?');
    expect(execution().variations).toHaveLength(1);
  });

  it('a typed price is never lost: not when a chapter is chosen, nor when it goes again', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ chapterId: undefined, amount: 1850 })] } }));
    await act(async () => tab().click());
    await choose(work(), 'h2');
    expect(execution().variations![0]).toMatchObject({ chapterId: 'h2', amount: 1850 });
    await type(date(), '2026-10-15');
    await type(date(), '');
    expect(execution().variations![0].amount).toBe(1850);
    // An amount that came from the chapter goes along when the chapter does, so an agreed order is not left at nothing.
    await type(amount(), '');
    await type(date(), '2026-10-15');
    expect(execution().variations![0].amount).toBe(1200);
    await choose(work(), '');
    expect(execution().variations![0]).toMatchObject({ amount: 1200, approvedOn: '2026-10-15' });
    expect(execution().variations![0].chapterId).toBeUndefined();
    expect(counts()).toBe('in Termijn 1');
  });

  it('less work is taken off, with or without the minus, and points at what is dropped', async () => {
    await act(async () => tab().click());
    await act(async () => button('Minderwerk')!.click());
    expect(execution().variations).toEqual([{ id: expect.any(String), number: 'MW-01', description: '', less: true }]);
    expect(kind().value).toBe('less');
    await type(amount(), '430');
    expect(execution().variations![0].amount).toBe(-430);
    await type(amount(), 'veel');
    expect(amount().getAttribute('aria-invalid')).toBe('true');
    expect(execution().variations![0].amount).toBe(-430);
    await type(amount(), '');
    expect(plain(node.querySelector('.exec-foot-note'))).toContain('welk werk vervalt');
    // Chapters and posts, the posts set in.
    expect([...work().options].map(option => option.textContent)).toEqual(['geen, bedrag in één keer', '21 BETONWERK', '\u200321.10 Wand beton', '\u200321.20 Vloer beton', '90 MEERWERK', '\u200390.10 Extra wand']);
    await choose(work(), 'b');
    expect(execution().variations![0]).toMatchObject({ less: true, droppedId: 'b' });
    expect(node.querySelector('.exec-foot-note')).toBeNull();
    // 2000 of the 8000 direct, at 8400 for the whole.
    expect(amount().placeholder).toBe('-2.100,00');
    await type(date(), '2026-10-20');
    expect(foot()[2]).toEqual(['Aanneemsom na wijzigingen', '€ 6.300,00']);
    // Another order cannot take the same work.
    await act(async () => button('Minderwerk')!.click());
    expect([...work(1).options].filter(option => option.disabled).map(option => plain(option))).toEqual(['21 BETONWERK · MW-01', '21.20 Vloer beton · MW-01']);
    // In the term the post says so, and nothing can be filled in on it.
    await act(async () => node.querySelector<HTMLButtonElement>('[role="tab"]:nth-of-type(2)')!.click());
    const post = [...node.querySelectorAll<HTMLTableRowElement>('tbody tr')].find(row => row.textContent?.includes('Vloer beton'))!;
    expect(plain(post.querySelector('.exec-chapter-note'))).toBe('MW-01 · vervallen');
    expect([...post.querySelectorAll<HTMLInputElement>('.exec-input input')].every(input => input.disabled)).toBe(true);
  });

  it('the kind can be changed: the amount changes sign; a minus on extra work makes it less work', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ chapterId: undefined, amount: 300 })] } }));
    await act(async () => tab().click());
    await choose(kind(), 'less');
    expect(execution().variations![0]).toMatchObject({ less: true, amount: -300 });
    await choose(kind(), 'more');
    expect(execution().variations![0].amount).toBe(300);
    expect(execution().variations![0].less).toBeUndefined();
    await type(amount(), '-250');
    expect(execution().variations![0]).toMatchObject({ less: true, amount: -250 });
  });

  it('an order whose chapter was deleted says so and can be put right', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ chapterId: 'weg' })] } }));
    await act(async () => tab().click());
    expect(work().selectedOptions[0].textContent).toBe('staat niet meer in de begroting');
    await type(date(), '2026-10-15');
    await choose(work(), '');
    expect(execution().variations![0].chapterId).toBeUndefined();
    await type(amount(), '500');
    expect(counts()).toBe('in Termijn 1');
  });

  it('once the contract estimate is kept, new chapters come first and only a contract chapter asks', async () => {
    // Kept before chapter 90 came in: only chapter 21 is contract work.
    const kept = layBaseline(oneTerm, buildExecutionStatement(sampleItems().slice(0, 3), { terms: [] }, null), 8400, '2026-10-01');
    await act(async () => s().setSchedule({ execution: { ...kept, variations: [order({ chapterId: undefined })] } }));
    await act(async () => tab().click());
    expect([...work().querySelectorAll('optgroup')].map(group => [group.label, [...group.querySelectorAll('option')].map(option => option.textContent)])).toEqual([
      ['Nieuw sinds het contract', ['90 MEERWERK']], ['Contractwerk', ['21 BETONWERK']],
    ]);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await choose(work(), 'h1');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(execution().variations![0].chapterId).toBeUndefined();
    await choose(work(), 'h2');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(execution().variations![0].chapterId).toBe('h2');
  });

  it('posts that differ from the kept estimate without a variation show below the table and above the term', async () => {
    // Kept from the estimate as the screen prices it.
    const kept = layBaseline(oneTerm, buildExecutionStatement(recalculateItems(sampleItems()), oneTerm, 't1'), 8400, '2026-10-01');
    // In the contract post 21.20 had 8 m²; now it has 10, without a variation.
    await act(async () => s().setSchedule({ execution: { ...kept, baseline: { ...kept.baseline!, posts: { ...kept.baseline!.posts, b: { quantity: 8, price: 200 } } } } }));
    expect(plain(node.querySelector('.exec-warnings'))).toContain('Posten die zonder opdracht afwijken van het contract: 1');
    await act(async () => [...node.querySelectorAll<HTMLButtonElement>('.exec-warnings button')].find(b => b.textContent === 'Meer- en minderwerk')!.click());
    expect(tab().getAttribute('aria-selected')).toBe('true');
    expect(node.querySelector('.exec-deviations summary')!.textContent).toBe('Posten die zonder opdracht afwijken van het contract: 1');
    expect(node.querySelector('.exec-deviations li')!.textContent).toBe('21.20 Vloer beton · 8 → 10 m²');
    expect(plain(node.querySelector('.exec-deviations p'))).toMatch(/^Contractbegroting bewaard op .+: € 8\.400,00\.$/);
  });

  it('other work chosen for an agreed order: it keeps the worth of the new work, not of the old', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ chapterId: undefined, less: true, droppedId: 'b' })] } }));
    await act(async () => tab().click());
    await type(date(), '2026-10-20');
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
    await choose(kind(), 'more');
    expect(execution().variations![0]).not.toHaveProperty('worth');
    expect(execution().variations![0]).not.toHaveProperty('droppedId');
  });

  it('work that is gone gives no amount: the row asks for it', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ chapterId: 'weg', approvedOn: '2026-10-15' })] } }));
    await act(async () => tab().click());
    expect(counts()).toBe('nee, bedrag ontbreekt');
    await choose(work(), '');
    expect(execution().variations![0].amount).toBeUndefined();
    expect(counts()).toBe('nee, bedrag ontbreekt');
  });

  it('extra work on a chapter without prices counts at once', async () => {
    await act(async () => s().setItems(sampleItems().map(item => (item.id === 'c' ? makeCostItem({ ...item, materialPrice: 0 }) : item))));
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ approvedOn: '2026-10-15', amount: 500 })] } }));
    await act(async () => tab().click());
    expect(counts()).toBe('in Termijn 1');
  });

  it('an amount reads the same before and after the client agreed, also an amount of nothing', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order()] } }));
    await act(async () => tab().click());
    expect(amount().placeholder).toBe('1.200,00');
    await type(date(), '2026-10-15');
    expect(amount().value).toBe('1.200,00');
    await type(amount(), '0');
    expect(execution().variations![0].amount).toBe(0);
    expect(amount().value).toBe('0');
  });

  it('without orders the deviations stand open below the start; a post that is gone says so', async () => {
    const kept = layBaseline(oneTerm, buildExecutionStatement(recalculateItems(sampleItems()), oneTerm, 't1'), 8400, '2026-10-01');
    const posts = { ...kept.baseline!.posts, weg: { quantity: 4, price: 25 } };
    await act(async () => s().setSchedule({ execution: { ...kept, baseline: { ...kept.baseline!, posts } } }));
    await act(async () => tab().click());
    expect(node.querySelector('.exec-start')).not.toBeNull();
    expect(node.querySelector('.exec-variations')).toBeNull();
    const list = () => node.querySelector<HTMLDetailsElement>('.exec-deviations')!;
    expect(list().open).toBe(true);
    // Its name is not known any more: nothing but what happened, without a loose dot.
    expect([...list().querySelectorAll('li')].map(plain)).toEqual(['staat niet meer in de begroting']);
    expect(plain([...list().querySelectorAll('p')].pop()!)).toBe('Is er met de opdrachtgever meer- of minderwerk afgesproken? Voeg het hier dan toe.');
    // An order added from the list leaves it open.
    await act(async () => button('Meerwerk')!.click());
    expect(node.querySelector('.exec-start')).toBeNull();
    expect(list().open).toBe(true);
    expect(document.activeElement?.classList.contains('exec-variation-description')).toBe(true);
  });

  it('extra work without a chapter says how it is kept from counting twice', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => tab().click());
    await act(async () => button('Meerwerk')!.click());
    expect(plain(node.querySelector('.exec-foot-note'))).toContain('Anders telt het dubbel.');
    await choose(work(), 'h2');
    expect(node.querySelector('.exec-foot-note')).toBeNull();
  });

  it('Ctrl+Z and Ctrl+Y in the date step through the changes of the app, unless a date is half typed', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order()] } }));
    await act(async () => tab().click());
    const press = (key: string) => act(async () => { date().dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true })); });
    await type(date(), '2026-10-15');
    await press('z');
    expect(execution().variations![0].approvedOn).toBeUndefined();
    expect(date().value).toBe('');
    await press('y');
    expect(execution().variations![0].approvedOn).toBe('2026-10-15');
    // Half typed: the browser gives no date for it. Leaving the field puts back the day that was there.
    Object.defineProperty(date(), 'validity', { configurable: true, value: { badInput: true } });
    await press('z');
    expect(execution().variations![0].approvedOn).toBe('2026-10-15');
    await type(date(), '');
    expect(execution().variations![0].approvedOn).toBe('2026-10-15');
    expect(date().value).toBe('2026-10-15');
  });

  it('after an order is removed the focus goes to the next one, the one before, or the button to add', async () => {
    const three = ['v1', 'v2', 'v3'].map((id, index) => order({ id, number: `MW-0${index + 1}`, chapterId: undefined, amount: 100 }));
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: three } }));
    await act(async () => tab().click());
    const drop = async (row: number) => { await act(async () => rows()[row].querySelector<HTMLButtonElement>('.exec-line-remove button')!.click()); return document.activeElement; };
    expect((await drop(1))?.getAttribute('aria-label')).toContain('MW-03');
    expect((await drop(1))?.getAttribute('aria-label')).toContain('MW-01');
    expect((await drop(0))?.textContent).toBe('Meerwerk');
  });

  it('in the term a chapter says which variation it is in and whether it counts', async () => {
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order()] } }));
    const chapterRow = () => [...node.querySelectorAll<HTMLTableRowElement>('tbody tr.exec-chapter')].find(row => row.textContent?.includes('MEERWERK'))!;
    expect(plain(chapterRow().querySelector('.exec-chapter-note'))).toBe('MW-01 · nog geen akkoord, telt niet mee');
    expect(chapterRow().classList.contains('exec-variation-open')).toBe(true);
    const post = [...node.querySelectorAll<HTMLTableRowElement>('tbody tr')].find(row => row.textContent?.includes('Extra wand'))!;
    expect(post.classList.contains('exec-variation-open')).toBe(true);
    const waiting = () => [...node.querySelectorAll('.exec-panel-waiting > div')].map(plain);
    expect(waiting()).toEqual(['Nog geen akkoord, telt niet mee: MW-01€ 1.200,00']);
    expect(node.querySelectorAll('tfoot tr').length).toBe(2);
    // Agreed after this term is another reason than no agreement.
    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ approvedOn: '2026-11-15', amount: 1200 })] } }));
    expect(plain(chapterRow().querySelector('.exec-chapter-note'))).toBe('MW-01 · akkoord, telt later mee');
    expect(waiting()).toEqual(['Akkoord na deze termijn, telt later mee: MW-01€ 1.200,00']);

    await act(async () => s().setSchedule({ execution: { ...oneTerm, variations: [order({ approvedOn: '2026-10-15' })] } }));
    expect(plain(chapterRow().querySelector('.exec-chapter-note'))).toBe('MW-01 · akkoord');
    expect(chapterRow().classList.contains('exec-variation-open')).toBe(false);
    expect(node.querySelector('.exec-warnings')).toBeNull();
    // The sum spelled out next to the table, as on the certificate.
    expect([...node.querySelectorAll('.exec-panel-lines:not(.exec-panel-waiting) > div')].map(plain)).toEqual([
      'Aanneemsom excl. BTW€ 8.400,00', 'Meer- en minderwerk, akkoord€ 1.200,00', 'Aanneemsom na wijzigingen€ 9.600,00',
      'Waarde van het werk t/m deze termijn€ 3.000,00', 'Af: vorige termijnen€ 0,00', 'Deze termijn€ 3.000,00',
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
      retentionPercent: 0, retention: 0, advance: 0, payableExclVat: 3000, vatPercent: null, vat: 0, payableInclVat: 3000,
      basis: 'work', milestones: [], missing: 0,
    } as unknown as PaymentCertificate;
    expect(paymentCertificateLines(certificate, ctx).slice(0, 4).map(line => [line.label, line.amount])).toEqual([
      ['Aanneemsom excl. BTW', 8400], ['Meer- en minderwerk, akkoord', 1200], ['Aanneemsom na wijzigingen', 9600], ['Waarde van het werk t/m deze termijn', 3000],
    ]);
    // Without variations the two lines stay away.
    expect(paymentCertificateLines({ ...certificate, variations: 0 }, ctx).map(line => line.label)).not.toContain('Aanneemsom na wijzigingen');
  });
});
