// Issue #142: the milestone payment schedule in the execution view, and
// milestones, contract reference and signing on the payment certificate.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExecutionView } from '@/components/execution/ExecutionView';
import { ProjectInfoSettings } from '@/components/report/ProjectInfoSettings';
import { useAppStore } from '@/state/appStore';
import i18next from '@/i18n/config';
import { getReportContext } from '@/i18n/reportI18n';
import { makeCostItem } from '@/services/importers/core';
import { hasContractInfo, readContractInfo } from '@/services/contract/contractInfo';
import { lockTerm, readExecution, reachMilestone, setMilestones, setOrderShare, setSettleBy } from '@/services/execution/executionStatement';
import { paymentTermsOf } from '@/services/execution/paymentTerms';
import { handleApiExport } from '@/services/mcp/apiExports';
import { generatePrintHtml } from '@/services/print/printService';
import { paymentCertificateLines, paymentCertificateMilestones, paymentCertificateTermLine } from '@/services/print/paymentCertificateHtml';
import { paymentCertificateFor } from '@/services/print/paymentCertificateRequest';
import type { PaymentCertificate } from '@/services/execution/paymentCertificate';
import type { CostItem, ExecutionData } from '@/types/costModel';

const invoke = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined);
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock('@tauri-apps/api/path', () => ({ tempDir: async () => 'C:/tmp', join: async (...p: string[]) => p.join('/') }));

/** Chapter 21 with two posts: 100 m² at 50 and 10 m² at 200, 7000 in direct costs and no markups. */
function sampleItems(): CostItem[] {
  return [
    makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'a', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: 50 }),
    makeCostItem({ id: 'b', code: '21.20', description: 'Vloer beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10 }),
    makeCostItem({ id: 'b1', description: 'Beton', rowType: 'regel', depth: 2, parentId: 'b', quantity: 10, normQuantity: 0, normUnitPrice: 200 }),
  ];
}

const twoTerms: ExecutionData = {
  terms: [
    { id: 't1', number: 1, description: 'ruwbouw', periodStart: '2026-10-01', periodEnd: '2026-10-31', quantities: { a: 40 } },
    { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: { a: 25, b: 5 } },
  ],
};
const schedule = [
  { id: 'm1', description: 'Bij opdracht', percent: 10 },
  { id: 'm2', description: 'Begane grondvloer gereed', percent: 20 },
  { id: 'm3', description: 'Ruwbouw gereed', percent: 30 },
  { id: 'm4', description: 'Oplevering', percent: 40 },
];
/** Term 1 reaches the first two milestones, term 2 the third. */
const reached = setSettleBy(reachMilestone(reachMilestone(reachMilestone(setMilestones(twoTerms, schedule), 'm1', 't1'), 'm2', 't1'), 'm3', 't2'), 'milestones');
const contract = { contractor: 'Bouwbedrijf De Wit', contractNumber: '2026-014', contractSum: 8400, retentionPercent: 5, advancePayment: 700 };
const signing = { signContractor: 'J. de Wit', signClient: 'M. Jansen', signPlace: 'Deventer', signBoxes: true };

const s = () => useAppStore.getState();
const initial = useAppStore.getState();
const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
async function type(el: HTMLInputElement, value: string, key: 'Enter' | 'blur' = 'blur') {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    if (key === 'Enter') el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    else el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}

describe('milestone payment schedule in the execution view (issue #142)', () => {
  let node: HTMLDivElement, root: Root;
  const execution = () => readExecution(s().schedule.execution);
  const button = (text: string) => [...node.querySelectorAll('button')].find(b => b.textContent === text)!;
  const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s/g, ' ').trim();
  const termTab = (number: number) => [...node.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([data-tab])')][number];
  /** How the client pays: by milestones once there is one in use; nothing to change it means it is fixed. */
  const payBy = () => ({ value: fold() ? 'milestones' : 'work', disabled: !node.querySelector('.exec-milestones-start, .exec-milestones-stop') });
  /** The milestones are rows of the table of the term, above its posts: a heading, a body per milestone, and what is left to divide. */
  const cells = (row: HTMLTableRowElement | null | undefined) => [...(row?.cells ?? [])].map(text);
  /** The heading row, without the button that stops the milestones. */
  const band = () => [...(node.querySelector<HTMLTableRowElement>('.exec-milestones-head tr')?.cells ?? [])].map(cell => { const copy = cell.cloneNode(true) as HTMLElement; copy.querySelectorAll('.exec-milestones-stop').forEach(button => button.remove()); return text(copy); });
  /** The arrow of the heading: only there once milestones are in use. */
  const fold = () => node.querySelector<HTMLButtonElement>('.exec-milestones-head .grid-collapse-btn');
  /** The heading Milestones is always there; a first milestone starts paying in parts, the line under the rows goes back. */
  const choosePay = async (by: 'work' | 'milestones') => {
    if (fold()?.getAttribute('aria-expanded') === 'false') await act(async () => fold()!.click());
    await act(async () => node.querySelector<HTMLButtonElement>(by === 'milestones' ? '.exec-milestones-start' : '.exec-milestones-stop')!.click());
  };
  const rows = () => [...node.querySelectorAll<HTMLTableSectionElement>('tbody.exec-milestone')];
  /** The tick of a milestone; one reached in another term has none, the name of that term stands there. */
  const tick = (row: number) => rows()[row].querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  const inputs = (row: number) => [...rows()[row].querySelectorAll<HTMLInputElement>('input.exec-quantity')];
  /** What is still to divide: the share stands in the columns of the quantity and the unit, the amount under the amounts. */
  const left = () => { const row = node.querySelector<HTMLTableRowElement>('.exec-milestones-sum')!; const sum = cells(row); return [(row.querySelector('[role="status"]')!.textContent ?? '').trim(), sum[2] + sum[3], sum[5]]; };
  const reachedIn = (row: number) => text(rows()[row].querySelector('.exec-item-term'));
  /** The tick of each milestone, ticked and locked or not; the term it was reached in where that is another one. */
  const ticks = () => rows().map((_, row) => (tick(row) ? [tick(row).checked, tick(row).disabled] : reachedIn(row)));
  const line = (label: string) => [...node.querySelectorAll('.exec-panel-lines > div')].map(text).find(entry => entry.startsWith(label));

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    useAppStore.setState(initial, true);
    s().addDocument({ id: 'm142', items: sampleItems() });
    s().setSchedule({ execution: twoTerms, contract });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    // The window of the tests is narrow: there the panel starts folded.
    localStorage.setItem('ocs-term-panel-open', '1');
    localStorage.removeItem('ocs-exec-milestones-open');
    await act(async () => root.render(<ExecutionView />));
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

  it('the client pays by the work until you choose fixed parts; each part has a share or an amount', async () => {
    // Term 2 is open; there is no tab of its own for the milestones.
    expect(node.querySelector('[data-tab="milestones"]')).toBeNull();
    expect(payBy().value).toBe('work');
    expect(rows()).toEqual([]);
    // Not in use, the milestones take no row: the button that starts them stands with the ones that add an order.
    expect(node.querySelector('.exec-milestones-head')).toBeNull();
    expect(node.querySelector('.exec-orders-add .exec-milestones-start')!.textContent).toBe('Mijlpaal toevoegen');
    expect([fold(), node.querySelector('.exec-milestones-foot'), node.querySelector('.exec-panel [data-section="milestones"]')]).toEqual([null, null, null]);
    expect(node.querySelector('.exec-pay')).toBeNull();
    await choosePay('milestones');
    expect(fold()!.getAttribute('aria-expanded')).toBe('true');
    // The choice brings the first part along, in one step, with the cursor in its name.
    expect(execution()).toMatchObject({ settleBy: 'milestones', milestones: [{ description: '', percent: 0 }] });
    expect(document.activeElement).toBe(inputs(0)[0]);
    await type(inputs(0)[0], 'Bij opdracht');
    await type(inputs(0)[1], '10%', 'Enter');
    // Amounts are taken of the contract sum of 8400.
    // Enter goes on to the amount, which shows without its currency while you are in it.
    expect([document.activeElement === inputs(0)[2], inputs(0)[2].value]).toEqual([true, '840,00']);
    expect(text(rows()[0].querySelector('.exec-unit'))).toBe('%');
    expect(left()).toEqual(['Nog te verdelen', '90%', '€ 7.560,00']);
    await act(async () => button('Mijlpaal toevoegen').click());
    await type(inputs(1)[0], 'Ruwbouw gereed');
    // The amount can be typed too; the share follows.
    await type(inputs(1)[2], '€ 2.520,-');
    expect(execution().milestones).toMatchObject([{ description: 'Bij opdracht', percent: 10 }, { description: 'Ruwbouw gereed', percent: 30 }]);
    expect(inputs(1)[1].value).toBe('30');
    await type(inputs(1)[1], '95');
    expect(left()).toEqual(['Te veel verdeeld', '5%', '€ 420,00']);
    await type(inputs(1)[1], '90');
    expect(left()).toEqual(['Totaal', '100%', '€ 8.400,00']);
    // An unreadable share stays in the field and is not stored.
    await type(inputs(1)[1], 'veel');
    expect(inputs(1)[1].getAttribute('aria-invalid')).toBe('true');
    expect(execution().milestones![1].percent).toBe(90);

    // Ticked in the term on screen, and what is to pay follows at once.
    await act(async () => tick(0).click());
    expect(execution().terms.map(term => term.milestones?.length)).toEqual([undefined, 1]);
    // The heading: all milestones together, what this term reaches, what is reached up to it and what is left. The row says the same.
    expect(band()).toEqual(['', 'Mijlpalen', '% van de aanneemsom', '€ 8.400,00', '', '', '€ 840,00', '', '', '€ 840,00', '€ 7.560,00']);
    expect(cells(rows()[0].rows[0]).slice(6)).toEqual(['', 'Bereikt€ 840,00', '100%', '', '€ 840,00', '']);
    expect(cells(rows()[1].rows[0]).slice(6)).toEqual(['', 'Bereikt', '', '', '', '€ 7.560,00']);
    expect(line('Deze termijn')).toBe('Deze termijn€ 840,00');
    await act(async () => tick(0).click());
    expect(execution().terms[1].milestones).toBeUndefined();
    expect(line('Deze termijn')).toBe('Deze termijn€ 0,00');
    // Every change is one step back.
    await act(async () => { const restored = s().undo(); if (restored) s().setItems(restored); });
    expect(execution().terms[1].milestones).toHaveLength(1);
  });

  it('back to the state of the work keeps the parts; without parts there is nothing to choose', async () => {
    await act(async () => s().setSchedule({ execution: reached }));
    expect(rows().map(row => row.querySelector<HTMLInputElement>('input.exec-item-name')?.value)).toEqual(['Bij opdracht', 'Begane grondvloer gereed', 'Ruwbouw gereed', 'Oplevering']);
    expect(left()).toEqual(['Totaal', '100%', '€ 8.400,00']);
    expect(node.querySelector('.exec-panel-note')).toBeNull();
    // The rows fold under their heading, and stay that way.
    await act(async () => fold()!.click());
    expect([rows().length, node.querySelector('.exec-milestones-foot'), fold()!.getAttribute('aria-expanded'), localStorage.getItem('ocs-exec-milestones-open')]).toEqual([0, null, 'false', '0']);
    expect(band().slice(0, 4)).toEqual(['', 'Mijlpalen', '', '€ 8.400,00']);
    await act(async () => fold()!.click());
    expect(rows()).toHaveLength(4);
    await choosePay('work');
    expect(execution().settleBy).toBeUndefined();
    expect(execution().milestones).toHaveLength(4);
    expect(rows()).toEqual([]);
    // Not in use, no row is left. The parts are kept, so the button brings them back and adds none.
    expect([node.querySelector('.exec-milestones-head'), fold()]).toEqual([null, null]);
    expect(text(node.querySelector('.exec-milestones-start'))).toBe('Mijlpalen gebruiken');
    await choosePay('milestones');
    expect(execution()).toMatchObject({ settleBy: 'milestones' });
    expect(execution().milestones).toHaveLength(4);
  });

  it('a milestone reached in another term is shown there; on a locked term it stays as it is', async () => {
    await act(async () => s().setSchedule({ execution: reached }));
    // Term 2: the first two were reached in term 1, the third here.
    expect(ticks()).toEqual(['Termijn 1', 'Termijn 1', [true, false], [false, false]]);
    expect(reachedIn(0)).toBe('Termijn 1');
    // Reached before this term: whole in the column of the earlier terms and in what is done, nothing left.
    expect(cells(rows()[0].rows[0]).slice(6)).toEqual(['100%', 'Termijn 1', '100%', '', '€ 840,00', '']);
    expect(band()).toEqual(['', 'Mijlpalen', '% van de aanneemsom', '€ 8.400,00', '', '', '€ 2.520,00', '', '', '€ 5.040,00', '€ 3.360,00']);
    await act(async () => termTab(1).click());
    // Term 1: the third one came later, so here it is still to come.
    expect(ticks()).toEqual([[true, false], [true, false], 'Termijn 2', [false, false]]);
    expect(reachedIn(2)).toBe('Termijn 2');
    expect(cells(rows()[2].rows[0]).slice(6)).toEqual(['Termijn 2', '', '', '', '€ 2.520,00']);

    const items = s().items;
    await act(async () => s().setSchedule({ execution: lockTerm(reached, 't1', items, paymentTermsOf(contract, items), '2026-11-02') }));
    expect(payBy().disabled).toBe(true);
    expect(rows()[0].querySelector('.exec-item-remove')).toBeNull();
    expect(button('Mijlpaal toevoegen')).toBeUndefined();
    await act(async () => termTab(2).click());
    // Its share was billed with the locked term: changing it would bill the difference in the next one.
    expect([inputs(0).every(input => input.disabled), inputs(2).some(input => input.disabled)]).toEqual([true, false]);
    expect(rows()[0].querySelector('.exec-item-remove')).toBeNull();
    // The cross at the end of the name takes a milestone away; one that was billed has none.
    expect(rows()[0].querySelector('.exec-item-remove')).toBeNull();
    await act(async () => node.querySelectorAll<HTMLElement>('tbody.exec-milestone')[3].querySelector<HTMLButtonElement>('.exec-item-remove')!.click());
    expect(execution().milestones!.map(milestone => milestone.id)).toEqual(['m1', 'm2', 'm3']);
    expect(left()[1]).toBe('40%');
  });

  it('a milestone is ticked by the user, whatever the posts say, and has nothing to fold out', async () => {
    // All the work done, and still nothing is reached.
    const done = { terms: [twoTerms.terms[0], { ...twoTerms.terms[1], quantities: { a: 60, b: 10 } }] };
    // A chapter kept with a milestone by an earlier version is let go.
    await act(async () => s().setSchedule({ execution: setSettleBy(setMilestones(done, [{ id: 'm1', description: 'Ruwbouw gereed', percent: 30, chapterId: 'h1' } as never]), 'milestones') }));
    expect(execution().milestones).toEqual([{ id: 'm1', description: 'Ruwbouw gereed', percent: 30 }]);
    expect([tick(0).checked, tick(0).disabled, rows()[0].querySelector('.exec-item-more')]).toEqual([false, false, null]);
    await act(async () => tick(0).click());
    expect(text(rows()[0].querySelector('.exec-milestone-reached .oa-number'))).toBe('€ 2.520,00');
  });

  it('with milestones the contract line of the table bills what the certificate bills, and the posts only show progress', async () => {
    const foot = () => cells(node.querySelector<HTMLTableRowElement>('tfoot .exec-total--contract'));
    const post = () => node.querySelector<HTMLTableRowElement>('tr[data-row="a"]')!;
    const work = foot();
    expect(post().classList.contains('exec-progress-only')).toBe(false);
    await act(async () => s().setSchedule({ execution: reached }));
    // Term 1 reached 30% of 8400 and term 2 another 30%, whatever the posts say.
    expect(foot()).not.toEqual(work);
    expect(foot().slice(2)).toEqual(['€ 8.400,00', '30%', '', '€ 2.520,00', '60%', '', '€ 5.040,00', '€ 3.360,00']);
    expect(line('Deze termijn')).toBe('Deze termijn€ 2.520,00');
    expect(post().classList.contains('exec-progress-only')).toBe(true);
    // Still to fill in: it says how far the work is.
    expect([...post().querySelectorAll('input')].every(input => !input.disabled)).toBe(true);
    // All terms next to each other bill the same.
    await act(async () => termTab(0).click());
    expect(foot().slice(2)).toEqual(['€ 8.400,00', '€ 2.520,00', '€ 2.520,00', '€ 5.040,00', '60%', '€ 3.360,00']);
  });

  it('extra work with a chapter of its own is paid by its progress next to milestones, so its posts stay in the colour of what is paid', async () => {
    const data = { ...reached, variations: [{ id: 'v1', number: 'MW-01', description: 'Beton', chapterId: 'h1', amount: 1000, approvedOn: twoTerms.terms[1].periodEnd! }] };
    await act(async () => s().setSchedule({ execution: data }));
    // They stand with the order, folded out.
    await act(async () => node.querySelector<HTMLButtonElement>('tbody.exec-order .exec-item-more')!.click());
    const posts = [...node.querySelectorAll('tbody.exec-order tr')].slice(1);
    expect(posts.length).toBeGreaterThan(0);
    expect(posts.some(row => row.classList.contains('exec-progress-only'))).toBe(false);
  });

  it('locking asks first when the milestones are not 100% together, and settles how the client pays', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const lock = () => act(async () => [...node.querySelectorAll<HTMLButtonElement>('.exec-panel-actions button')][1].click());
    const part = setSettleBy(setMilestones(twoTerms, schedule.slice(0, 3)), 'milestones');
    await act(async () => s().setSchedule({ execution: part }));
    await act(async () => termTab(1).click());
    await lock();
    expect(confirm.mock.calls).toEqual([['De mijlpalen zijn samen 60% in plaats van 100%. Doorgaan?']]);
    expect(execution().terms[0].locked).toBeUndefined();
    expect(node.querySelector('.exec-milestones-stop')).not.toBeNull();
    // Whole, it does not ask. From then on the way of paying stands: no way back to the work in the term after it.
    confirm.mockClear();
    await act(async () => s().setSchedule({ execution: reached }));
    await lock();
    expect([confirm.mock.calls.length, !!execution().terms[0].locked]).toEqual([0, true]);
    await act(async () => termTab(2).click());
    expect([rows().length, node.querySelector('.exec-milestones-stop')]).toEqual([4, null]);
    // The other way round: billed by the work, milestones are not offered any more.
    await act(async () => s().setSchedule({ execution: lockTerm(twoTerms, 't1', s().items, paymentTermsOf(contract, s().items), '2026-11-02') }));
    expect([node.querySelector('.exec-orders-add') !== null, node.querySelector('.exec-milestones-start')]).toEqual([true, null]);
  });

  it('next to milestones agreed extra work is billed too: the panel never says there is nothing to pay', async () => {
    const base = { ...reachMilestone(reached, 'm3', null), variations: [{ id: 'v1', number: 'MW-01', description: 'Extra raam', amount: 1850, approvedOn: twoTerms.terms[1].periodEnd! }] };
    const data = setOrderShare(base, twoTerms.terms[1].id, 'v1', 1);
    await act(async () => s().setSchedule({ execution: data }));
    expect(line('Deze termijn')).toBe('Deze termijn€ 1.850,00');
  });

  it('changing how the client pays asks first when it changes another open term too', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await choosePay('milestones');
    expect(confirm).toHaveBeenCalledOnce();
    expect(execution().settleBy).toBeUndefined();
    expect(payBy().value).toBe('work');
    await act(async () => s().setSchedule({ execution: { terms: [twoTerms.terms[0]] } }));
    await choosePay('milestones');
    expect(confirm).toHaveBeenCalledOnce();
    expect(execution().settleBy).toBe('milestones');
  });

  it('the panel has no lines of explanation; without an agreed sum the contract sum says so on hover', async () => {
    await act(async () => s().setSchedule({ execution: reachMilestone(reached, 'm3', null), contract: undefined }));
    const notes = () => [...node.querySelectorAll('.exec-panel-note')].map(text);
    const sumLine = () => node.querySelector<HTMLElement>('[data-section="contract"] .exec-panel-lines > div')!;
    expect(notes()).toEqual([]);
    expect(sumLine().title).toBe('Er is geen aanneemsom ingevuld: dit is het totaal van de begroting. Invullen kan bij Projectgegevens, kaart Contract. Vanaf de eerste termijn staat dat bedrag vast.');
    await act(async () => s().setSchedule({ contract }));
    await act(async () => tick(2).click());
    expect(notes()).toEqual([]);
    expect(sumLine().title).toBe('');
  });

  it('the panel says every amount once: what is to pay and what it is made of, where the contract stands, and the buttons under it', async () => {
    expect([...node.querySelectorAll('.exec-panel-body > *, .exec-panel-body ~ *')].map(part => part.className)).toEqual(['exec-answer', 'exec-panel-contract', 'exec-panel-signing', 'exec-panel-actions']);
    const names = (id: string) => [...node.querySelectorAll(`.exec-panel [data-section="${id}"] dt`)].map(entry => entry.firstChild!.textContent);
    expect(names('payment')).toEqual(['Deze termijn', 'Af: inhouding 5%', 'Af: verrekening voorschot']);
    expect(names('contract')).toEqual(['Aanneemsom excl. BTW', 'Werk gereed', 'Nog te factureren']);
    expect(text(node.querySelector('.exec-panel-contract h3'))).toBe('Contract');
    expect(line('Aanneemsom')).toBe('Aanneemsom excl. BTW€ 8.400,00');
    expect(node.querySelectorAll('.exec-panel-body > section [aria-expanded], .exec-panel-body > section button')).toHaveLength(0);
    // What this term is made of adds up to the amount to pay, and the work with what is left to the contract sum.
    const figures = (id: string) => [...node.querySelectorAll(`.exec-panel [data-section="${id}"] dd`)].map(entry => Number(text(entry).replace(/[^\d,-]/g, '').replace(',', '.')));
    const [sum, done, left] = figures('contract');
    expect(done + left).toBeCloseTo(sum, 2);
    // What comes off says so in its name, as on the certificate.
    const [term, retention, advance] = figures('payment');
    expect(term - retention - advance).toBeCloseTo(Number(text(node.querySelector('.exec-panel-pay strong')).replace(/[^\d,-]/g, '').replace(',', '.')), 2);
    // By milestones the client pays for what is reached; how far the work is stands under it.
    await act(async () => s().setSchedule({ execution: reached }));
    expect(names('contract')).toEqual(['Aanneemsom excl. BTW', 'Bereikte mijlpalen t/m deze termijn', 'Werk gereed', 'Nog te factureren']);
    // No width chosen yet: the table keeps the rest.
    expect(node.querySelector<HTMLElement>('.exec-panel')!.style.width).toBe('380px');
  });

  it('the panel folds to a bar at the side and stays that way in every term', async () => {
    const bar = () => node.querySelector<HTMLButtonElement>('.exec-panel-tab');
    expect(bar()).toBeNull();
    await act(async () => node.querySelector<HTMLButtonElement>('.exec-panel .right-panel-close-btn')!.click());
    expect(node.querySelector('.exec-panel')).toBeNull();
    expect(document.activeElement).toBe(bar());
    expect(bar()!.textContent).toBe('Termijnstaat');
    await act(async () => termTab(1).click());
    expect(bar()).not.toBeNull();
    await act(async () => bar()!.click());
    expect(node.querySelector('.exec-panel')).not.toBeNull();
    await act(async () => termTab(2).click());
    expect(bar()).toBeNull();
  });

  it('the button opens the payment certificate of this term, and the panel locks and opens the term', async () => {
    await act(async () => termTab(1).click());
    await act(async () => [...node.querySelectorAll<HTMLButtonElement>('.exec-panel button')].find(b => b.textContent === 'Termijnstaat openen')!.click());
    expect(s()).toMatchObject({ reportTermId: 't1', reportView: 'termijnstaat', activeContentTab: 'rapport' });
    const lockButton = () => node.querySelectorAll<HTMLButtonElement>('.exec-panel-actions button')[1];
    // On top, whether the amounts still move: not locked yet, or the day the term was locked.
    const status = () => text(node.querySelector('.exec-answer .exec-panel-status'));
    expect(status()).toBe('Nog niet vastgezet');
    expect(lockButton().textContent).toBe('Vastzetten');
    await act(async () => lockButton().click());
    expect(status()).toMatch(/^Vastgezet op \d{1,2} \S+ \d{4}\. De cijfers blijven zoals ze toen waren\.$/);
    expect(execution().terms.map(term => !!term.locked)).toEqual([true, false]);
    expect(lockButton().textContent).toBe('Openzetten');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => lockButton().click());
    expect(execution().terms.some(term => term.locked)).toBe(false);
  });
});

describe('who signs the payment certificate, in the contract data (issue #142)', () => {
  let node: HTMLDivElement, root: Root;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    useAppStore.setState(initial, true);
    s().addDocument({ id: 's142', items: [] });
    s().setSchedule({ contract });
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    await act(async () => root.render(<ProjectInfoSettings />));
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

  it('the contract card has the names, the place and the choice to print boxes to sign', async () => {
    const stored = () => readContractInfo(s().schedule.contract);
    expect(node.querySelector('.contract-settings__sub')!.textContent).toBe('Ondertekening termijnstaat');
    expect(node.querySelector('label[for="contract-sign-contractor"]')!.textContent).toBe('Namens opdrachtnemer');
    await type(node.querySelector<HTMLInputElement>('#contract-sign-contractor')!, 'J. de Wit');
    await type(node.querySelector<HTMLInputElement>('#contract-sign-client')!, 'M. Jansen');
    await type(node.querySelector<HTMLInputElement>('#contract-sign-place')!, 'Deventer');
    const boxes = node.querySelector<HTMLInputElement>('.contract-settings__check input')!;
    expect(boxes.checked).toBe(false);
    await act(async () => boxes.click());
    expect(stored()).toEqual({ ...contract, ...signing });
    await act(async () => boxes.click());
    expect(stored().signBoxes).toBeUndefined();
    // Reading back: text only, and only a real "yes" prints the boxes.
    expect(readContractInfo({ signContractor: 7, signPlace: 'Zwolle', signBoxes: 'ja' })).toEqual({ contractor: '', contractNumber: '', contractSum: null, retentionPercent: 0, advancePayment: 0, signPlace: 'Zwolle' });
    expect(hasContractInfo({ signPlace: 'Zwolle' })).toBe(true);
  });
});

describe('milestones, contract reference and signing on the payment certificate (issue #142)', () => {
  beforeEach(() => {
    useAppStore.setState(initial, true);
    const { settings, setSettings } = useAppStore.getState();
    setSettings({ ...settings, reportLocale: 'nl' });
    s().addDocument({ id: 'p142', items: sampleItems() });
    s().setSchedule({ execution: reached, contract: { ...contract, ...signing }, client: 'Woonstichting Oost' });
    invoke.mockClear();
  });

  it('the certificate carries the milestones of the term, the contract reference and who signs', async () => {
    const certificate = paymentCertificateFor('termijnstaat', s().items, s().schedule, { termId: 't2', today: '2026-12-02' })!;
    expect(certificate).toMatchObject({
      basis: 'milestones', share: 0.6, valueToDate: 5040, previous: 2520, thisTerm: 2520,
      milestones: [
        { description: 'Bij opdracht', percent: 10, amount: 840, term: 1 }, { description: 'Begane grondvloer gereed', percent: 20, amount: 1680, term: 1 },
        { description: 'Ruwbouw gereed', percent: 30, amount: 2520, term: 2 }, { description: 'Oplevering', percent: 40, amount: 3360, term: null },
      ],
      contractNumber: '2026-014',
      signing: { place: 'Deventer', date: '2026-12-02', contractor: 'Bouwbedrijf De Wit, J. de Wit', client: 'Woonstichting Oost, M. Jansen' },
    });
    const ctx = await getReportContext();
    expect(paymentCertificateLines(certificate, ctx)[1]).toMatchObject({ label: 'Bereikte mijlpalen t/m deze termijn', share: '60%', amount: 5040 });
    expect(paymentCertificateMilestones(certificate, ctx).map(line => [line.label, line.share, line.amount, line.strong])).toEqual([
      ['Bij opdracht · Termijn 1', '10%', 840, false], ['Begane grondvloer gereed · Termijn 1', '20%', 1680, false],
      ['Ruwbouw gereed · Termijn 2', '30%', 2520, true], ['Oplevering · nog niet bereikt', '40%', 3360, false],
    ]);
    // On the certificate of term 1 the milestone of term 2 is still to come.
    expect(paymentCertificateFor('termijnstaat', s().items, s().schedule, { termId: 't1' })!.milestones.map(milestone => milestone.term)).toEqual([1, 1, null, null]);
    expect(paymentCertificateTermLine(certificate, ctx)).toBe('Contract 2026-014 · Termijn 2 · t/m 30 november 2026');
    // A milestone without a name shows the term.
    expect(paymentCertificateMilestones({ ...certificate, milestones: [{ description: ' ', percent: 12.5, amount: 1050, term: 2 }] }, ctx)).toMatchObject([{ label: 'Termijn 2', share: '12,5%' }]);
    // By measured work there is no such line, and without a contract number the term stands alone.
    expect(paymentCertificateMilestones({ ...certificate, basis: 'work' }, ctx)).toEqual([]);
    expect(paymentCertificateTermLine({ ...certificate, contractNumber: '' }, ctx)).toBe('Termijn 2 · t/m 30 november 2026');
  });

  it('a locked term is dated the day it was locked; without boxes to sign there is no signing', () => {
    const items = s().items;
    s().setSchedule({ execution: lockTerm(reached, 't2', items, paymentTermsOf(contract, items), '2026-12-01') });
    expect(paymentCertificateFor('termijnstaat', s().items, s().schedule, { termId: 't2', today: '2026-12-20' })!.signing).toMatchObject({ date: '2026-12-01' });
    s().setSchedule({ contract: { ...contract, ...signing, signBoxes: false } });
    expect(paymentCertificateFor('termijnstaat', s().items, s().schedule, { termId: 't2' })!.signing).toBeNull();
  });

  it('the HTML print shows them; the PDF request sends them along with their texts', async () => {
    s().setReportTermId('t2');
    const html = await generatePrintHtml(s().schedule, s().items, 'termijnstaat');
    const text = plain(html);
    expect(text).toContain('Contract 2026-014 · Termijn 2 · t/m 30 november 2026');
    expect(text).toMatch(/Bereikte mijlpalen t\/m deze termijn 60% 5\.040,00/);
    expect(text).toMatch(/Deze termijn 2\.520,00/);
    expect(text).toMatch(/Mijlpalen Bij opdracht · Termijn 1 10% 840,00 .*Ruwbouw gereed · Termijn 2 30% 2\.520,00 Oplevering · nog niet bereikt 40% 3\.360,00/);
    expect(text).toMatch(/Deventer, \d+ \w+ \d{4} Opdrachtnemer Bouwbedrijf De Wit, J\. de Wit Opdrachtgever Woonstichting Oost, M\. Jansen/);
    expect(html).toContain('class="certificate-signing"');
    // Another report has no signing block.
    expect(await generatePrintHtml(s().schedule, s().items, 'standvanhetwerk')).not.toContain('class="certificate-signing"');

    await handleApiExport('export_pdf_request', { reportView: 'termijnstaat', outputPath: 'C:/uit/t.pdf' });
    const call = invoke.mock.calls.find((c) => c[0] === 'generate_pdf_report');
    const request = (call![1] as { request: { paymentCertificate: PaymentCertificate; labels: Record<string, string> } }).request;
    expect(request.paymentCertificate).toMatchObject({ basis: 'milestones', contractNumber: '2026-014', milestones: [{ term: 1 }, { term: 1 }, { description: 'Ruwbouw gereed', percent: 30, term: 2 }, { term: null }] });
    expect(request.paymentCertificate.signing).toMatchObject({ place: 'Deventer', contractor: 'Bouwbedrijf De Wit, J. de Wit', client: 'Woonstichting Oost, M. Jansen' });
    expect(request.labels['certificate.milestonesToDate']).toBe('Bereikte mijlpalen t/m deze termijn');
    expect(request.labels['certificate.milestoneOpen']).toBe('nog niet bereikt');
    expect(request.labels['certificate.signContractor']).toBe('Opdrachtnemer');
    expect(request.labels['certificate.contractNumber']).toBe('Contract {{number}}');
  });
});
