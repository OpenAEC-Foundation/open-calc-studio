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
import { buildExecutionStatement, chapterProgress, lockTerm, readExecution, reachMilestone, setMilestones, setSettleBy } from '@/services/execution/executionStatement';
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
  const payBy = () => ({ value: node.querySelector('.exec-milestones') ? 'milestones' : 'work', disabled: !node.querySelector('.exec-milestones-start, .exec-milestones-stop') });
  /** The heading Milestones is always there; a first milestone starts paying in parts, the line under the list goes back. */
  const choosePay = async (by: 'work' | 'milestones') => {
    const head = node.querySelector<HTMLButtonElement>('[data-section="milestones"] > button')!;
    if (head.getAttribute('aria-expanded') === 'false') await act(async () => head.click());
    await act(async () => node.querySelector<HTMLButtonElement>(by === 'milestones' ? '.exec-milestones-start' : '.exec-milestones-stop')!.click());
  };
  const more = (row: number) => rows()[row].querySelector<HTMLButtonElement>('.exec-item-more');
  const rows = () => [...node.querySelectorAll<HTMLLIElement>('.exec-milestones li')];
  const tick = (row: number) => rows()[row].querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  const inputs = (row: number) => [...rows()[row].querySelectorAll<HTMLInputElement>('input.exec-quantity')];
  const chapterSelect = (row: number) => rows()[row].querySelector<HTMLSelectElement>('select');
  const left = () => [...node.querySelectorAll('.exec-milestones .exec-item-sum span')].map(text);
  const reachedIn = (row: number) => text(rows()[row].querySelector('.exec-item-term'));
  const line = (label: string) => [...node.querySelectorAll('.exec-panel-lines > div')].map(text).find(entry => entry.startsWith(label));
  const choose = (el: HTMLSelectElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });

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
    localStorage.setItem('ocs-term-panel-sections', JSON.stringify({ calculation: true }));
    await act(async () => root.render(<ExecutionView />));
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

  it('the client pays by the work until you choose fixed parts; each part has a share or an amount', async () => {
    // Term 2 is open; there is no tab of its own for the milestones.
    expect(node.querySelector('[data-tab="milestones"]')).toBeNull();
    expect(payBy().value).toBe('work');
    expect(node.querySelector('.exec-milestones')).toBeNull();
    // No choice to make: the heading is there, folded, and says it is not in use.
    const head = () => node.querySelector<HTMLButtonElement>('[data-section="milestones"] > button')!;
    expect([text(head()), head().getAttribute('aria-expanded')]).toEqual(['MijlpalenNiet gebruikt', 'false']);
    expect(node.querySelector('.exec-pay')).toBeNull();
    await choosePay('milestones');
    expect(head().getAttribute('aria-expanded')).toBe('true');
    // The choice brings the first part along, in one step, with the cursor in its name.
    expect(execution()).toMatchObject({ settleBy: 'milestones', milestones: [{ description: '', percent: 0 }] });
    expect(document.activeElement).toBe(inputs(0)[0]);
    await type(inputs(0)[0], 'Bij opdracht');
    await type(inputs(0)[1], '10%', 'Enter');
    // Amounts are taken of the contract sum of 8400.
    expect(inputs(0)[2].value).toBe('840,00');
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
    expect(text(node.querySelector('[data-section="milestones"] > button'))).toBe('MijlpalenDeze termijn€ 840,00');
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
    await choosePay('work');
    expect(execution().settleBy).toBeUndefined();
    expect(execution().milestones).toHaveLength(4);
    expect(node.querySelector('.exec-milestones')).toBeNull();
    // Not in use, the heading folds. The parts are kept, so the button brings them back and adds none.
    const folded = node.querySelector<HTMLButtonElement>('[data-section="milestones"] > button')!;
    expect([text(folded), folded.getAttribute('aria-expanded')]).toEqual(['MijlpalenNiet gebruikt', 'false']);
    await act(async () => folded.click());
    expect(text(node.querySelector('.exec-milestones-start'))).toBe('Mijlpalen gebruiken');
    await choosePay('milestones');
    expect(execution()).toMatchObject({ settleBy: 'milestones' });
    expect(execution().milestones).toHaveLength(4);
  });

  it('a milestone reached in another term is shown there; on a locked term it stays as it is', async () => {
    await act(async () => s().setSchedule({ execution: reached }));
    // Term 2: the first two were reached in term 1, the third here.
    expect(rows().map((_, row) => [tick(row).checked, tick(row).disabled])).toEqual([[true, true], [true, true], [true, false], [false, false]]);
    expect(reachedIn(0)).toBe('Termijn 1');
    await act(async () => termTab(1).click());
    // Term 1: the third one came later.
    expect(rows().map((_, row) => [tick(row).checked, tick(row).disabled])).toEqual([[true, false], [true, false], [false, true], [false, false]]);
    expect(reachedIn(2)).toBe('Termijn 2');

    const items = s().items;
    await act(async () => s().setSchedule({ execution: lockTerm(reached, 't1', items, paymentTermsOf(contract, items), '2026-11-02') }));
    expect(payBy().disabled).toBe(true);
    expect(more(0)).toBeNull();
    expect(button('Mijlpaal toevoegen')).toBeUndefined();
    await act(async () => termTab(2).click());
    // Its share was billed with the locked term: changing it would bill the difference in the next one.
    expect([inputs(0).every(input => input.disabled), inputs(2).some(input => input.disabled)]).toEqual([true, false]);
    expect(more(0)).toBeNull();
    await act(async () => more(3)!.click());
    await act(async () => button('Mijlpaal verwijderen').click());
    expect(execution().milestones!.map(milestone => milestone.id)).toEqual(['m1', 'm2', 'm3']);
    expect(left()[1]).toBe('40%');
  });

  it('a milestone can belong to a chapter: it shows how far the chapter is, and is never ticked by itself', async () => {
    // Chapter 21 after term 2: 65 of 100 m² at 50 and 5 of 10 m² at 200, so 4250 of 7000.
    expect(chapterProgress(buildExecutionStatement(s().items, twoTerms, 't2').rows)).toEqual([{ id: 'h1', code: '21', description: 'BETONWERK', share: 4250 / 7000 }]);
    await act(async () => s().setSchedule({ execution: setSettleBy(setMilestones(twoTerms, [{ id: 'm1', description: 'Ruwbouw gereed', percent: 30 }]), 'milestones') }));
    // Its chapter is behind the arrow of the row.
    expect(chapterSelect(0)).toBeNull();
    await act(async () => more(0)!.click());
    expect([...chapterSelect(0)!.options].map(option => option.textContent)).toEqual(['geen', '21 BETONWERK']);
    expect(rows()[0].querySelector('p')).toBeNull();
    expect(chapterSelect(0)!.title).toBe('Kies een hoofdstuk om hier te zien hoe ver dat werk is.');
    await choose(chapterSelect(0)!, 'h1');
    expect(execution().milestones).toEqual([{ id: 'm1', description: 'Ruwbouw gereed', percent: 30, chapterId: 'h1' }]);
    expect(text(rows()[0].querySelector('p'))).toBe('60,7% gereed');
    await act(async () => s().setSchedule({ execution: { ...execution(), terms: [twoTerms.terms[0], { ...twoTerms.terms[1], quantities: { a: 60, b: 10 } }] } }));
    expect(text(rows()[0].querySelector('p'))).toBe('100% gereed');
    expect(tick(0).checked).toBe(false);
    // In term 1 it says how far the chapter was by then: 40 of 100 m² at 50, so 2000 of 7000.
    await act(async () => termTab(1).click());
    await act(async () => more(0)!.click());
    expect(text(rows()[0].querySelector('p'))).toBe('28,6% gereed');
    // The link goes with "geen"; a chapter that is no longer in the estimate reads as none.
    await choose(chapterSelect(0)!, '');
    expect(execution().milestones).toEqual([{ id: 'm1', description: 'Ruwbouw gereed', percent: 30 }]);
  });

  it('next to milestones agreed extra work is billed too: the panel never says there is nothing to pay', async () => {
    const data = { ...reachMilestone(reached, 'm3', null), variations: [{ id: 'v1', number: 'MW-01', description: 'Extra raam', amount: 1850, approvedOn: twoTerms.terms[1].periodEnd! }] };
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
    const sumLine = () => node.querySelector<HTMLElement>('.exec-panel-lines > div')!;
    expect(notes()).toEqual([]);
    expect(sumLine().title).toBe('Er is geen aanneemsom ingevuld: dit is het totaal van de begroting. Invullen kan bij Projectgegevens, kaart Contract.');
    await act(async () => s().setSchedule({ contract }));
    await act(async () => tick(2).click());
    expect(notes()).toEqual([]);
    expect(sumLine().title).toBe('');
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
    expect(lockButton().textContent).toBe('Vastzetten');
    await act(async () => lockButton().click());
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
      milestones: [{ description: 'Ruwbouw gereed', percent: 30, amount: 2520 }],
      contractNumber: '2026-014',
      signing: { place: 'Deventer', date: '2026-12-02', contractor: 'Bouwbedrijf De Wit, J. de Wit', client: 'Woonstichting Oost, M. Jansen' },
    });
    const ctx = await getReportContext();
    expect(paymentCertificateLines(certificate, ctx)[1]).toMatchObject({ label: 'Bereikte mijlpalen t/m deze termijn', share: '60%', amount: 5040 });
    expect(paymentCertificateMilestones(certificate, ctx)).toBe('In deze termijn bereikt: Ruwbouw gereed (30%)');
    expect(paymentCertificateTermLine(certificate, ctx)).toBe('Contract 2026-014 · Termijn 2 · t/m 30 november 2026');
    // A term without a milestone says so; a milestone without a name shows its share.
    expect(paymentCertificateMilestones({ ...certificate, milestones: [] }, ctx)).toBe('In deze termijn is geen mijlpaal bereikt.');
    expect(paymentCertificateMilestones({ ...certificate, milestones: [{ description: ' ', percent: 12.5, amount: 1050 }] }, ctx)).toBe('In deze termijn bereikt: 12,5%');
    // By measured work there is no such line, and without a contract number the term stands alone.
    expect(paymentCertificateMilestones({ ...certificate, basis: 'work' }, ctx)).toBeNull();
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
    expect(text).toContain('In deze termijn bereikt: Ruwbouw gereed (30%)');
    expect(text).toMatch(/Deventer, \d+ \w+ \d{4} Opdrachtnemer Bouwbedrijf De Wit, J\. de Wit Opdrachtgever Woonstichting Oost, M\. Jansen/);
    expect(html).toContain('class="certificate-signing"');
    // Another report has no signing block.
    expect(await generatePrintHtml(s().schedule, s().items, 'standvanhetwerk')).not.toContain('class="certificate-signing"');

    await handleApiExport('export_pdf_request', { reportView: 'termijnstaat', outputPath: 'C:/uit/t.pdf' });
    const call = invoke.mock.calls.find((c) => c[0] === 'generate_pdf_report');
    const request = (call![1] as { request: { paymentCertificate: PaymentCertificate; labels: Record<string, string> } }).request;
    expect(request.paymentCertificate).toMatchObject({ basis: 'milestones', contractNumber: '2026-014', milestones: [{ description: 'Ruwbouw gereed', percent: 30 }] });
    expect(request.paymentCertificate.signing).toMatchObject({ place: 'Deventer', contractor: 'Bouwbedrijf De Wit, J. de Wit', client: 'Woonstichting Oost, M. Jansen' });
    expect(request.labels['certificate.milestonesToDate']).toBe('Bereikte mijlpalen t/m deze termijn');
    expect(request.labels['certificate.milestonesThisTerm']).toBe('In deze termijn bereikt: {{list}}');
    expect(request.labels['certificate.signContractor']).toBe('Opdrachtnemer');
    expect(request.labels['certificate.contractNumber']).toBe('Contract {{number}}');
  });
});
