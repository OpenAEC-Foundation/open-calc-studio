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
import { chapterProgress, lockTerm, readExecution, reachMilestone, setMilestones, setSettleBy } from '@/services/execution/executionStatement';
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
  const milestonesTab = () => node.querySelector<HTMLButtonElement>('[role="tab"][data-tab="milestones"]')!;
  const rows = () => [...node.querySelectorAll<HTMLTableRowElement>('.exec-milestones tbody tr:not(.exec-milestone-add)')];
  const inputs = (row: number) => [...rows()[row].querySelectorAll<HTMLInputElement>('input')];
  const select = (row: number) => rows()[row].querySelector<HTMLSelectElement>('.exec-milestone-term select')!;
  const chapterSelect = (row: number) => rows()[row].querySelector<HTMLSelectElement>('.exec-milestone-chapter select')!;
  const choose = (el: HTMLSelectElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const cells = (row: HTMLTableRowElement) => [...row.cells].map(cell => (cell.textContent ?? '').replace(/\s/g, ' ').trim());
  const pick = (row: number, value: string) => act(async () => {
    const el = select(row);
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    useAppStore.setState(initial, true);
    s().addDocument({ id: 'm142', items: sampleItems() });
    s().setSchedule({ execution: twoTerms, contract });
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    await act(async () => root.render(<ExecutionView />));
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

  it('the tab Mijlpalen starts empty; a milestone gets a name, a share and the term it was reached in', async () => {
    expect(milestonesTab().textContent).toBe('Mijlpalen');
    await act(async () => milestonesTab().click());
    expect(milestonesTab().getAttribute('aria-selected')).toBe('true');
    // No card and no big button: the table with the one row that adds a milestone, and a line that says what a schedule does.
    expect(node.querySelector('.exec-empty')).toBeNull();
    expect([...node.querySelectorAll('.exec-milestones thead th')].map(th => th.textContent)).toEqual(['Mijlpaal', '%', 'Bedrag', 'Hoort bij', 'Gereed', 'Bereikt in']);
    expect(rows()).toHaveLength(0);
    expect(node.querySelector('.exec-milestones tfoot')).toBeNull();
    expect(node.querySelector('.exec-milestones-foot p')!.textContent).toContain('Zonder mijlpalen volgt de termijnstaat de stand van het werk.');
    await act(async () => button('Mijlpaal toevoegen').click());
    expect(document.activeElement).toBe(inputs(0)[0]);
    // The first milestone starts at the whole sum; the next one at what is left.
    expect(execution().milestones).toMatchObject([{ description: '', percent: 100 }]);
    await type(inputs(0)[0], 'Bij opdracht');
    await type(inputs(0)[1], '10%', 'Enter');
    await act(async () => button('Mijlpaal toevoegen').click());
    await type(inputs(1)[0], 'Ruwbouw gereed');
    expect(execution().milestones).toMatchObject([{ description: 'Bij opdracht', percent: 10 }, { description: 'Ruwbouw gereed', percent: 90 }]);
    await type(inputs(1)[1], '30');
    // Amounts are taken of the contract sum of 8400.
    expect(cells(rows()[0])[2]).toBe('€ 840,00');
    expect(cells(rows()[1])[2]).toBe('€ 2.520,00');
    // Not the whole sum yet: the total says so.
    expect(cells(node.querySelector<HTMLTableRowElement>('.exec-milestones tfoot tr')!)).toEqual(['Totaal · Aanneemsom excl. BTW', '40', '€ 3.360,00', '', '', '0% bereikt', '']);
    expect(node.querySelector('.exec-milestones-foot p')!.textContent).toBe('De mijlpalen tellen op tot 40%, niet tot 100%.');

    // Reached in: not yet, or one of the terms.
    expect([...select(0).options].map(option => option.textContent)).toEqual(['nog niet', 'Termijn 1', 'Termijn 2']);
    await pick(0, 't1');
    await pick(1, 't2');
    expect(execution().terms.map(term => term.milestones?.length)).toEqual([1, 1]);
    expect(cells(node.querySelector<HTMLTableRowElement>('.exec-milestones tfoot tr')!)[5]).toBe('40% bereikt');
    await pick(1, '');
    expect(execution().terms[1].milestones).toBeUndefined();
    // An unreadable share stays in the field and is not stored.
    await type(inputs(1)[1], 'veel');
    expect(inputs(1)[1].getAttribute('aria-invalid')).toBe('true');
    expect(execution().milestones![1].percent).toBe(30);
    // Every change is one step back.
    await act(async () => { const restored = s().undo(); if (restored) s().setItems(restored); });
    expect(execution().terms[1].milestones).toHaveLength(1);
  });

  it('a milestone settled on a locked term stays where it is', async () => {
    const items = s().items;
    await act(async () => s().setSchedule({ execution: lockTerm(reached, 't1', items, paymentTermsOf(contract, items), '2026-11-02') }));
    await act(async () => milestonesTab().click());
    expect(rows()).toHaveLength(4);
    // Milestones 1 and 2 are on the locked term: no other term to pick, and no way to remove them.
    expect(select(0).disabled).toBe(true);
    expect(select(0).selectedOptions[0].textContent).toBe('Termijn 1 · vastgezet');
    expect(rows()[0].querySelector<HTMLButtonElement>('.exec-milestone-remove button')!.disabled).toBe(true);
    // Its share was billed with that term: changing it would bill the difference in the next one.
    const share = (row: number) => rows()[row].querySelector<HTMLInputElement>('.exec-input--share input')!;
    expect([share(0).disabled, share(2).disabled]).toEqual([true, false]);
    // The third one is on the open term: it can move, but not onto the locked term.
    expect(select(2).disabled).toBe(false);
    expect([...select(2).options].map(option => option.disabled)).toEqual([false, true, false]);
    await act(async () => rows()[3].querySelector<HTMLButtonElement>('.exec-milestone-remove button')!.click());
    expect(execution().milestones!.map(milestone => milestone.id)).toEqual(['m1', 'm2', 'm3']);
    expect(node.querySelector('.exec-milestones-foot p')!.textContent).toBe('De mijlpalen tellen op tot 60%, niet tot 100%.');
  });

  it('a milestone can belong to a chapter: it shows how far the chapter is and offers the term it was finished in', async () => {
    // Chapter 21 after term 2: 65 of 100 m² at 50 and 5 of 10 m² at 200, so 4250 of 7000.
    expect(chapterProgress(s().items, twoTerms)).toEqual([{ id: 'h1', code: '21', description: 'BETONWERK', share: 4250 / 7000, completeIn: null }]);
    expect(chapterProgress(s().items, { terms: [] })).toEqual([{ id: 'h1', code: '21', description: 'BETONWERK', share: 0, completeIn: null }]);
    await act(async () => s().setSchedule({ execution: setMilestones(twoTerms, [{ id: 'm1', description: 'Ruwbouw gereed', percent: 30 }]) }));
    await act(async () => milestonesTab().click());
    expect([...chapterSelect(0).options].map(option => option.textContent)).toEqual(['geen', '21 BETONWERK']);
    expect(cells(rows()[0])[4]).toBe('');
    await choose(chapterSelect(0), 'h1');
    expect(execution().milestones).toEqual([{ id: 'm1', description: 'Ruwbouw gereed', percent: 30, chapterId: 'h1' }]);
    expect(cells(rows()[0])[4]).toBe('60,7%');
    // Not done yet: nothing is offered.
    expect(rows()[0].querySelector('.exec-milestone-pick')).toBeNull();

    // Term 2 finishes the chapter: the milestone offers that term, and one click takes it.
    await act(async () => s().setSchedule({ execution: { ...execution(), terms: [twoTerms.terms[0], { ...twoTerms.terms[1], quantities: { a: 60, b: 10 } }] } }));
    expect(chapterProgress(s().items, execution())[0]).toMatchObject({ share: 1, completeIn: 't2' });
    expect(cells(rows()[0])[4]).toBe('100%');
    const offer = rows()[0].querySelector<HTMLButtonElement>('.exec-milestone-pick')!;
    expect(offer.textContent).toBe('Termijn 2 kiezen');
    await act(async () => offer.click());
    expect(execution().terms.map(term => term.milestones)).toEqual([undefined, ['m1']]);
    expect(rows()[0].querySelector('.exec-milestone-pick')).toBeNull();
    // The link goes with "geen"; a chapter that is no longer in the estimate reads as none.
    await choose(chapterSelect(0), '');
    expect(execution().milestones).toEqual([{ id: 'm1', description: 'Ruwbouw gereed', percent: 30 }]);
    await act(async () => s().setSchedule({ execution: setMilestones(execution(), [{ id: 'm1', description: 'Ruwbouw gereed', percent: 30, chapterId: 'gone' }]) }));
    expect(chapterSelect(0).value).toBe('');
    expect(cells(rows()[0])[4]).toBe('');
  });

  it('milestones can be chosen once they cover the whole sum, and the term then says what it reached', async () => {
    await act(async () => s().setSchedule({ execution: setMilestones(twoTerms, [{ id: 'm1', description: 'Ruwbouw gereed', percent: 40 }]) }));
    await act(async () => milestonesTab().click());
    const radio = (value: string) => node.querySelector<HTMLInputElement>(`.exec-settle-by input[value="${value}"]`)!;
    expect(radio('work').checked).toBe(true);
    expect(radio('milestones').disabled).toBe(true);
    // Chosen: the latest term (term 2) says which milestone it reached.
    await act(async () => s().setSchedule({ execution: reached }));
    await act(async () => [...node.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([data-tab])')][2].click());
    const warnings = () => (node.querySelector('.exec-warnings')?.textContent ?? '').replace(/\s/g, ' ');
    expect(warnings()).toContain('De termijnstaat rekent met mijlpalen. Bereikt in deze termijn: Ruwbouw gereed (30%).');
    // Its button goes to the schedule.
    await act(async () => [...node.querySelectorAll<HTMLButtonElement>('.exec-warnings button')].find(b => b.textContent === 'Mijlpalen')!.click());
    expect(milestonesTab().getAttribute('aria-selected')).toBe('true');
    // A term without a milestone has nothing to pay, and says so.
    await act(async () => s().setSchedule({ execution: reachMilestone(reached, 'm3', null) }));
    await act(async () => [...node.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([data-tab])')][2].click());
    expect(warnings()).toContain('In deze termijn is geen mijlpaal bereikt, dus er is niets te betalen.');
  });

  it('with the whole sum covered the tab says what the payment certificate counts with', async () => {
    await act(async () => s().setSchedule({ execution: reached }));
    await act(async () => milestonesTab().click());
    // The choice stands above the table, as two options.
    const bar = node.querySelector('.exec-settle-by')!;
    expect(bar.compareDocumentPosition(node.querySelector('.exec-milestones')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bar.textContent).toBe('Termijnstaat rekent metde stand van het werkdeze mijlpalen');
    const radio = (value: string) => bar.querySelector<HTMLInputElement>(`input[value="${value}"]`)!;
    expect(radio('milestones').checked).toBe(true);
    expect(node.querySelector('.exec-milestones-foot p')).toBeNull();
    await act(async () => radio('work').click());
    expect(execution().settleBy).toBeUndefined();
    await act(async () => radio('milestones').click());
    expect(execution().settleBy).toBe('milestones');
    expect(cells(node.querySelector<HTMLTableRowElement>('.exec-milestones tfoot tr')!)).toEqual(['Totaal · Aanneemsom excl. BTW', '100', '€ 8.400,00', '', '', '60% bereikt', '']);
    // The terms keep their tabs; a click on one goes back to its table.
    const termTabs = [...node.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([data-tab])')];
    expect(termTabs.map(tab => tab.getAttribute('aria-selected'))).toEqual(['false', 'false', 'false']);
    await act(async () => termTabs[2].click());
    expect(node.querySelector('.exec-milestones')).toBeNull();
    expect(node.querySelector('input[data-column]')).not.toBeNull();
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
