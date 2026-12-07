// Issue #142: the payment certificate of a term ("termijnstaat"). From the
// value of the work the earlier terms go off; retention and advance come off
// what is left, and VAT on top.
import { describe, expect, it } from 'vitest';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { lockTerm } from '@/services/execution/executionStatement';
import { buildPaymentCertificate } from '@/services/execution/paymentCertificate';
import type { CostItem, ExecutionData, PaymentTerms } from '@/types/costModel';

/** Chapter 21 with two posts: 100 m² at 50 (or another price) and 10 m² at 200; 7000 in direct costs. */
function sampleItems(priceA = 50): CostItem[] {
  return recalculateItems([
    makeCostItem({ id: 'h1', code: '21', description: 'BETONWERK', rowType: 'chapter', depth: 0, parentId: null }),
    makeCostItem({ id: 'a', code: '21.10', description: 'Wand beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 100, materialPrice: priceA }),
    makeCostItem({ id: 'b', code: '21.20', description: 'Vloer beton', rowType: 'begrotingspost', depth: 1, parentId: 'h1', unit: 'm²', quantity: 10 }),
    makeCostItem({ id: 'b1', description: 'Beton', rowType: 'regel', depth: 2, parentId: 'b', quantity: 10, normQuantity: 0, normUnitPrice: 200 }),
  ]);
}

const twoTerms: ExecutionData = {
  terms: [
    { id: 't1', number: 1, description: 'ruwbouw', periodStart: '2026-10-01', periodEnd: '2026-10-31', quantities: { a: 40 } },
    { id: 't2', number: 2, description: '', periodEnd: '2026-11-30', quantities: { a: 25, b: 5 } },
  ],
};

/** Contract sum 8400 on 7000 of direct costs, 5% retention, an advance of 700 and 21% VAT. */
const agreed: PaymentTerms = { contractSum: 8400, retentionPercent: 5, advancePayment: 700, vatShare: 0.21, vatPercent: 21 };

describe('payment certificate of a term (issue #142)', () => {
  it('the first term: the value of the work, less retention and the advance in step with the work, plus VAT', () => {
    // 40 m² of post a is 2000 of 7000 in direct costs, so 2400 of the contract sum.
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 't1', agreed)).toEqual({
      termNumber: 1, termName: 'ruwbouw', periodStart: '2026-10-01', periodEnd: '2026-10-31', lockedDate: null,
      contractSum: 8400, share: 2000 / 7000,
      valueToDate: 2400, previous: 0, thisTerm: 2400,
      retentionPercent: 5, retention: 120,
      // 2400 of 8400 is done, so that share of the advance of 700 is settled.
      advance: 200,
      payableExclVat: 2080, vatPercent: 21, vat: 436.8, payableInclVat: 2516.8,
    });
  });

  it('a later term pays what it adds to the earlier terms', () => {
    const certificate = buildPaymentCertificate(sampleItems(), twoTerms, 't2', agreed)!;
    // 4250 of 7000 in direct costs is 5100 of the contract sum; term 1 came to 2400.
    expect(certificate).toMatchObject({
      termNumber: 2, periodStart: null, periodEnd: '2026-11-30',
      valueToDate: 5100, previous: 2400, thisTerm: 2700, retention: 135, advance: 225,
      payableExclVat: 2340, vat: 491.4, payableInclVat: 2831.4,
    });
    expect(certificate.share).toBeCloseTo(4250 / 7000);
  });

  it('a locked term keeps its certificate; the next one takes it off as it stood', () => {
    const data = lockTerm(twoTerms, 't1', sampleItems(), agreed, '2026-11-02');
    // Afterwards post a gets dearer, a higher sum is agreed and the retention is dropped.
    const later = sampleItems(60);
    const today: PaymentTerms = { contractSum: 9000, retentionPercent: 0, advancePayment: 700, vatShare: 0.21, vatPercent: 21 };
    expect(buildPaymentCertificate(later, data, 't1', today)).toMatchObject({
      lockedDate: '2026-11-02', contractSum: 8400, valueToDate: 2400, thisTerm: 2400, retention: 120, advance: 200, payableInclVat: 2516.8,
    });
    // Term 2 at today: 4900 of 8000 in direct costs is 5512.50 of 9000. Term 1 comes off as 2400, not as today's 2700.
    expect(buildPaymentCertificate(later, data, 't2', today)).toMatchObject({
      lockedDate: null, contractSum: 9000, valueToDate: 5512.5, previous: 2400, thisTerm: 3112.5, retentionPercent: 0, retention: 0,
      // 700 × 5512.50 / 9000 is settled by now, of which 200 in term 1.
      advance: 228.75, payableExclVat: 2883.75, vat: 605.59, payableInclVat: 3489.34,
    });
  });

  it('the advance is settled once, also when more is done than was budgeted', () => {
    const over: ExecutionData = { terms: [{ id: 't1', description: '', quantities: { a: 100, b: 10 } }, { id: 't2', description: '', quantities: { a: 10 } }] };
    expect(buildPaymentCertificate(sampleItems(), over, 't1', agreed)).toMatchObject({ share: 1, valueToDate: 8400, advance: 700 });
    // Ten more m² of post a: 500 in direct costs, 600 at contract level, and no advance left to settle.
    expect(buildPaymentCertificate(sampleItems(), over, 't2', agreed)).toMatchObject({ thisTerm: 600, retention: 30, advance: 0, payableExclVat: 570 });
  });

  it('a correction below zero gives a certificate below zero', () => {
    const back: ExecutionData = { terms: [{ id: 't1', description: '', quantities: { a: 40 } }, { id: 't2', description: '', quantities: { a: -10 } }] };
    expect(buildPaymentCertificate(sampleItems(), back, 't2', agreed)).toMatchObject({ valueToDate: 1800, previous: 2400, thisTerm: -600, retention: -30, advance: -50, payableExclVat: -520 });
  });

  it('without retention, advance or VAT those lines are zero; two VAT rates have no single percentage', () => {
    const plain: PaymentTerms = { contractSum: 7000, retentionPercent: 0, advancePayment: 0, vatShare: 0 };
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 't1', plain)).toMatchObject({
      valueToDate: 2000, thisTerm: 2000, retention: 0, advance: 0, payableExclVat: 2000, vatPercent: null, vat: 0, payableInclVat: 2000,
    });
    const mixed: PaymentTerms = { ...plain, vatShare: 0.15 };
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 't1', mixed)).toMatchObject({ vatPercent: null, vat: 300, payableInclVat: 2300 });
  });

  it('an estimate without amounts has nothing to pay, and an unknown term has no certificate', () => {
    expect(buildPaymentCertificate([], twoTerms, 't2', agreed)).toMatchObject({ share: null, valueToDate: 0, previous: 0, thisTerm: 0, payableInclVat: 0 });
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 'nope', agreed)).toBeNull();
  });

  it('amounts are rounded per line to the decimals of the currency', () => {
    const odd: PaymentTerms = { contractSum: 10000, retentionPercent: 3.3, advancePayment: 0, vatShare: 0.21, vatPercent: 21 };
    // 2000 / 7000 of 10000 is 2857.142857…
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 't1', odd)).toMatchObject({ valueToDate: 2857.14, retention: 94.29, payableExclVat: 2762.85, vat: 580.2, payableInclVat: 3343.05 });
    expect(buildPaymentCertificate(sampleItems(), twoTerms, 't1', odd, 0)).toMatchObject({ valueToDate: 2857, retention: 94, payableExclVat: 2763, vat: 580, payableInclVat: 3343 });
  });
});
