// Issue #46: all terms next to each other, with the variation orders and the milestones. What a term bills there is what its payment certificate says.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTermsBlocks, TermsTable, type TermsBlocks, type TermsTableOverview } from '@/components/execution/TermsTable';
import i18next from '@/i18n/config';
import { recalculateItems } from '@/services/calculation/calculator';
import { buildExecutionStatement, buildTermsOverview, lockTerm, reachMilestone, termMilestones, termNumbers } from '@/services/execution/executionStatement';
import { buildPaymentCertificate } from '@/services/execution/paymentCertificate';
import { contractLevel, withoutDropped, withoutExtra } from '@/services/execution/variations';
import { makeCostItem } from '@/services/importers/core';
import type { CostItem, ExecutionData, PaymentTerms, VariationOrder } from '@/types/costModel';
import { formatMoney, formatMoneyKeepZero } from '@/utils/formatting';

/** Chapter 21 of 7000 in direct costs and chapter 90 (extra work) of 1000; `without` leaves a row out. */
const sampleItems = (without = '', price = 50): CostItem[] => recalculateItems([
  makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
  makeCostItem({ id: 'a', code: '21.10', description: 'Wand', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: price }),
  makeCostItem({ id: 'b', code: '21.20', description: 'Vloer', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10, materialPrice: 200 }),
  makeCostItem({ id: 'h2', code: '90', description: 'MEERWERK', rowType: 'chapter', depth: 0, parentId: null }),
  makeCostItem({ id: 'c', code: '90.10', description: 'Extra wand', rowType: 'begrotingspost', depth: 1, parentId: 'h2', unit: 'm²', quantity: 10, materialPrice: 100 }),
].filter(item => item.id !== without));

/** 8400 agreed on 7000 of direct costs: a factor of 1.2. */
const agreed: PaymentTerms = { contractSum: 8400, retentionPercent: 0, advancePayment: 0, vatShare: 0 };
const extra: VariationOrder = { id: 'extra', number: 'MW-01', description: 'Extra wand', chapterId: 'h2', amount: 1200, approvedOn: '2026-10-15' };
/** Six of the ten square metres of floor; the other four are done in term 1. */
const omitted: VariationOrder = { id: 'omitted', number: 'MW-02', description: 'Minder vloer', less: true, droppedId: 'b', amount: -1440, worth: 2400, droppedQuantity: 6, droppedOf: 10, approvedOn: '2026-11-10' };
const bare: VariationOrder = { id: 'bare', number: 'MW-03', description: 'Extra raam', amount: 500, approvedOn: '2026-10-20' };
const discount: VariationOrder = { id: 'discount', number: 'MW-04', description: 'Korting', less: true, amount: -200, approvedOn: '2026-11-10' };
const pending: VariationOrder = { id: 'pending', number: 'MW-05', description: 'Dakraam', amount: 900 };
const data = (variations: VariationOrder[], more: Partial<ExecutionData> = {}): ExecutionData => ({
  terms: [
    { id: 't1', number: 1, description: '', periodEnd: '2026-10-31', quantities: { a: 40, b: 4, c: 5 }, orderShares: { bare: 0.4 } },
    { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: { a: 20, c: 3 }, orderShares: { bare: 1 } },
  ],
  ...(variations.length > 0 ? { variations } : {}), ...more,
});
const paidInParts: Partial<ExecutionData> = {
  settleBy: 'milestones',
  milestones: [{ id: 'm1', description: 'Start', percent: 30 }, { id: 'm2', description: 'Ruwbouw', percent: 50 }, { id: 'm3', description: '', percent: 20 }],
};

function made(execution: ExecutionData, items = sampleItems(), terms = agreed) {
  const statements = execution.terms.map(term => buildExecutionStatement(items, execution, term.id));
  const levels = statements.map((statement, at) => contractLevel(execution, execution.terms[at].id, statement, terms.contractSum));
  // The contract work alone in the rows: extra work stands with its order.
  const contract = statements.map((statement, at) => withoutExtra(statement, levels[at]));
  const last = levels.length - 1;
  const left = withoutExtra(withoutDropped(statements[last], levels[last]), levels[last]);
  const overview: TermsTableOverview = {
    ...buildTermsOverview(items, execution, terms.contractSum), statements, levels, rows: left.rows, totals: left.totals,
    termAmounts: new Map(left.rows.map(row => [row.id, contract.map(({ rows }) => rows.find(other => other.id === row.id)?.termAmount ?? 0)])),
    termTotals: contract.map(({ totals }) => totals.termAmount),
  };
  const certificates = execution.terms.map(term => buildPaymentCertificate(items, execution, term.id, terms)!);
  const billed = execution.terms.some(term => termMilestones(execution, term.id)) ? certificates : null;
  return { execution, overview, certificates, billed, blocks: buildTermsBlocks(execution, overview, billed) };
}
const line = (blocks: TermsBlocks, id: string) => [...blocks.orders, ...blocks.milestones].find(candidate => candidate.id === id)!;
/** Every term bills what its certificate says, and the three rows of the foot add up. */
function reconciles({ blocks, certificates }: ReturnType<typeof made>) {
  expect(blocks.billed).toEqual(certificates.map(certificate => certificate.thisTerm));
  expect(blocks.toDate.billed).toBe(certificates[certificates.length - 1].valueToDate);
  blocks.billed.forEach((value, at) => expect(blocks.contract[at] + blocks.variations[at]).toBeCloseTo(value));
}
/** What the rows of the blocks add up to in each term. */
const columns = (lines: TermsBlocks['orders']) => [0, 1].map(at => lines.reduce((total, entry) => total + entry.terms[at], 0));

describe('orders and milestones over the terms (issue #46)', () => {
  it('by the work: extra work by its progress, omitted work on its own row, and a bare amount by what is filled in', () => {
    const result = made(data([extra, omitted, bare, discount, pending]));
    const { blocks, overview } = result;
    expect(line(blocks, 'extra')).toMatchObject({ amount: 1200, terms: [600, 360], toDate: 960, remaining: 240, share: 0.8 });
    // The four square metres that were done stand on the row of the floor.
    expect(line(blocks, 'omitted')).toMatchObject({ amount: -1440, terms: [0, 0], toDate: null, remaining: null, share: null, counts: true });
    expect(line(blocks, 'bare')).toMatchObject({ terms: [200, 300], toDate: 500, remaining: 0 });
    expect(line(blocks, 'discount')).toMatchObject({ terms: [0, -200], toDate: -200, remaining: 0, share: null });
    expect(line(blocks, 'pending')).toMatchObject({ amount: 900, counts: false, why: 'notAgreed', terms: [0, 0], toDate: null });
    // The amounts of the orders that count are the variations of the foot.
    expect(blocks.orders.filter(order => order.counts).reduce((total, order) => total + order.amount!, 0)).toBeCloseTo(overview.level.variations);
    // The contract is what the posts outside the orders come to: 2800 and 1000 direct, at 1.2.
    expect(blocks.contract).toEqual([3360, 1200]);
    expect(columns(blocks.orders)).toEqual(blocks.variations);
    reconciles(result);
  });

  it('omitted work shows what is given back, and a price other than it was worth', () => {
    // The whole floor off, also the part that was billed: 960 comes back.
    const back = made(data([{ ...omitted, amount: -2400 }]));
    expect(line(back.blocks, 'omitted')).toMatchObject({ terms: [0, -960], toDate: -960, remaining: null });
    reconciles(back);
    const cheaper = made(data([{ ...omitted, amount: -1000 }]));
    expect(line(cheaper.blocks, 'omitted').terms).toEqual([0, 440]);
    reconciles(cheaper);
  });

  it('omitted work whose row is deleted bills nothing again and gives nothing back', () => {
    const execution = data([extra, omitted]);
    const locked = lockTerm(execution, 't1', sampleItems(), agreed, '2026-11-02');
    const result = made(locked, sampleItems('b'));
    expect(line(result.blocks, 'omitted')).toMatchObject({ amount: -1440, terms: [0, 0] });
    expect(result.blocks.contract).toEqual([3360, 1200]);
    reconciles(result);
  });

  it('an order billed on a locked term and then withdrawn or removed still shows, and is taken back', () => {
    const locked = lockTerm(data([bare]), 't1', sampleItems(), agreed, '2026-11-02');
    const withdrawn = made({ ...locked, variations: [{ ...bare, approvedOn: undefined }] });
    expect(line(withdrawn.blocks, 'bare')).toMatchObject({ counts: false, terms: [200, -200], toDate: null });
    reconciles(withdrawn);
    const removed = made({ ...locked, variations: undefined });
    expect(line(removed.blocks, 'bare')).toMatchObject({ code: 'MW-03', name: 'Extra raam', terms: [200, -200] });
    reconciles(removed);
  });

  it('an order agreed after the latest term counts in none of them', () => {
    const { blocks } = made(data([{ ...bare, approvedOn: '2026-12-01' }]));
    expect(line(blocks, 'bare')).toMatchObject({ counts: false, why: 'later', terms: [0, 0] });
  });

  it('with milestones: each in the term it was reached in, extra work by its progress and omitted work whole', () => {
    const reached = reachMilestone(reachMilestone(data([extra, omitted], paidInParts), 'm1', 't1'), 'm2', 't2');
    const result = made(reached);
    const { blocks } = result;
    expect(line(blocks, 'm1')).toMatchObject({ percent: 30, amount: 2520, terms: [2520, 0], toDate: 2520, remaining: 0, share: 1 });
    expect(line(blocks, 'm2')).toMatchObject({ amount: 4200, terms: [0, 4200] });
    expect(line(blocks, 'm3')).toMatchObject({ amount: 1680, terms: [0, 0], toDate: 0, remaining: 1680 });
    expect(line(blocks, 'omitted')).toMatchObject({ terms: [0, -1440], toDate: -1440, remaining: 0 });
    // The rows themselves add up to what each term bills.
    expect([columns(blocks.milestones), columns(blocks.orders)]).toEqual([blocks.contract, blocks.variations]);
    reconciles(result);
  });

  it('a milestone of a locked term keeps its amount; a higher contract sum since is billed by the next term', () => {
    const reached = reachMilestone(reachMilestone(data([], paidInParts), 'm1', 't1'), 'm2', 't2');
    const result = made(lockTerm(reached, 't1', sampleItems(), agreed, '2026-11-02'), sampleItems(), { ...agreed, contractSum: 10000 });
    expect(line(result.blocks, 'm1')).toMatchObject({ amount: 3000, terms: [2520, 480], toDate: 3000 });
    expect(line(result.blocks, 'm2').terms).toEqual([0, 5000]);
    expect(columns(result.blocks.milestones)).toEqual(result.blocks.contract);
    reconciles(result);
  });

  it('the certificate holds omitted work back until there is something to take it from: the foot follows it', () => {
    // Nothing reached in term 2, so the 1440 waits.
    const result = made(reachMilestone(data([omitted], paidInParts), 'm1', 't1'));
    expect(line(result.blocks, 'omitted').terms).toEqual([0, -1440]);
    expect([result.blocks.variations, result.blocks.billed]).toEqual([[0, 0], [2520, 0]]);
    reconciles(result);
  });

  it('the rows of the estimate are the contract work, so at the factor they come to the contract line of the foot', () => {
    const { overview, blocks } = made(data([extra, omitted]));
    expect(overview.rows.map(row => row.id)).toEqual(['h1', 'a', 'b']);
    expect(overview.termTotals.map(total => total * overview.level.factor)).toEqual(blocks.contract);
  });

  it('cents are rounded as on the certificate', () => {
    const third = made(data([{ ...bare, amount: 100.01 }]), sampleItems(), { ...agreed, contractSum: 8333.33 });
    reconciles(third);
  });

  describe('on screen', () => {
    let host: HTMLDivElement, root: Root;
    beforeEach(async () => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      localStorage.clear();
      await i18next.changeLanguage('nl');
      host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    });
    afterEach(async () => { await act(async () => root.unmount()); host.remove(); localStorage.clear(); });
    const show = (execution: ExecutionData, onPick = vi.fn()) => {
      const { overview, billed } = made(execution);
      return act(async () => root.render(
        <TermsTable execution={execution} overview={overview} billed={billed} numbers={termNumbers(execution)} digits={2} collapsed={new Set()}
          money={value => formatMoney(value, 'EUR')} moneyKeepZero={value => formatMoneyKeepZero(value, 'EUR')} termTitle={() => ''} collapseAll={null}
          marks={{ notes: new Map(), open: new Set(), gone: new Set() }} contractNote={() => undefined} onToggle={() => undefined} onPick={onPick} />));
    };
    const cells = (row: Element) => [...row.querySelectorAll('td')].map(cell => (cell.textContent ?? '').replace(/\s/g, ' ').trim());
    const parts = () => [...host.querySelectorAll('table > *')].map(part => part.className || part.tagName.toLowerCase());

    it('without orders and milestones the table is what it was', async () => {
      await show(data([]));
      expect(parts()).toEqual(['thead', 'tbody', 'tfoot']);
      expect(host.querySelectorAll('tfoot tr')).toHaveLength(2);
    });

    it('the blocks stand under the posts as in the table of one term, with nothing to fill in, and every row fills the columns', async () => {
      await show(reachMilestone(data([extra, omitted, pending], paidInParts), 'm1', 't1'));
      expect(parts()).toEqual(['thead', 'tbody', 'exec-orders-head', 'exec-order', 'exec-order', 'exec-order is-waiting', 'exec-milestones-head', 'exec-milestone', 'exec-milestone', 'exec-milestone', 'exec-foot--split']);
      expect(host.querySelectorAll('input, select')).toHaveLength(0);
      const widths = [...host.querySelectorAll('tr')].map(row => [...row.children].reduce((total, cell) => total + (cell as HTMLTableCellElement).colSpan, 0));
      expect(new Set(widths)).toEqual(new Set([8]));
      expect(cells(host.querySelector('.exec-orders-head tr')!)).toEqual(['', 'Meer- en minderwerk', '€ -240,00', '€ 600,00', '€ -1.080,00', '€ -480,00', '', '€ 240,00']);
      expect(cells(host.querySelector('[data-order="extra"]')!)).toEqual(['MW-01', 'Extra wand', '€ 1.200,00', '€ 600,00', '€ 360,00', '€ 960,00', '80%', '€ 240,00']);
      expect(cells(host.querySelector('[data-order="pending"]')!)).toEqual(['MW-05', 'Dakraam', '€ 900,00', 'Telt mee: nee, nog geen akkoord']);
      expect(cells(host.querySelector('[data-milestone="m1"]')!)).toEqual(['', 'Start30%', '€ 2.520,00', '€ 2.520,00', '', '€ 2.520,00', '100%', '€ 0,00']);
      expect(cells(host.querySelector('[data-milestone="m3"]')!)[1]).toBe('Mijlpaal 320%');
    });

    it('the orders fold under their heading', async () => {
      await show(data([extra]));
      await act(async () => host.querySelector<HTMLButtonElement>('.exec-orders-head button')!.click());
      expect(parts()).toEqual(['thead', 'tbody', 'exec-orders-head', 'exec-foot--split']);
    });

    it('orders that come to nothing together are still spelled out in the foot', async () => {
      await show(data([bare, { ...discount, amount: -500 }]));
      const foot = [...host.querySelectorAll('tfoot tr')].map(cells);
      expect(foot).toHaveLength(4);
      expect(foot[2].slice(2)).toEqual(['€ 0,00', '€ 200,00', '€ -200,00', '€ 0,00', '']);
    });
  });
});
