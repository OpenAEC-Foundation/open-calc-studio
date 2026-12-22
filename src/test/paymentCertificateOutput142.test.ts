// Issue #142: the payment certificate ("termijnstaat") on its way out. The
// app works the figures out and sends them along to the PDF (Rust) and the
// HTML print.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { getReportContext } from '@/i18n/reportI18n';
import { handleApiExport } from '@/services/mcp/apiExports';
import { lockTerm } from '@/services/execution/executionStatement';
import { paymentTermsOf } from '@/services/execution/paymentTerms';
import type { PaymentCertificate } from '@/services/execution/paymentCertificate';
import { generatePrintHtml } from '@/services/print/printService';
import { paymentCertificateLines, paymentCertificateNote } from '@/services/print/paymentCertificateHtml';
import { paymentCertificateFor } from '@/services/print/paymentCertificateRequest';
import { makeCostItem } from '@/services/importers/core';
import type { CostItem, ExecutionData } from '@/types/costModel';

const invoke = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined);
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock('@tauri-apps/api/path', () => ({ tempDir: async () => 'C:/tmp', join: async (...p: string[]) => p.join('/') }));

const s = () => useAppStore.getState();
const initial = useAppStore.getState();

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

const contract = { contractor: '', contractNumber: '', contractSum: 8400, retentionPercent: 5, advancePayment: 700 };
const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');

describe('payment certificate on its way out (issue #142)', () => {
  beforeEach(() => {
    useAppStore.setState(initial, true);
    const { settings, setSettings } = useAppStore.getState();
    setSettings({ ...settings, reportLocale: 'nl' });
    s().addDocument({ id: 'issue-142-certificate', items: sampleItems() });
    s().setSchedule({ execution: twoTerms, contract });
    invoke.mockClear();
  });

  const pdfRequest = async (reportView = 'termijnstaat') => {
    await handleApiExport('export_pdf_request', { reportView, outputPath: 'C:/uit/t.pdf' });
    const call = invoke.mock.calls.find((c) => c[0] === 'generate_pdf_report');
    return (call![1] as { request: { reportView: string; paymentCertificate: PaymentCertificate | null; progressReport: unknown; labels: Record<string, string> } }).request;
  };

  it('sends the certificate of the latest term along in the PDF request, with the texts of the report language', async () => {
    const request = await pdfRequest();
    expect(request.reportView).toBe('termijnstaat');
    expect(request.paymentCertificate).toMatchObject({
      termNumber: 2, periodEnd: '2026-11-30', lockedDate: null, contractSum: 8400,
      valueToDate: 5100, previous: 2400, thisTerm: 2700, retention: 135, advance: 225, payableExclVat: 2340, vat: 0, payableInclVat: 2340,
    });
    expect(request.progressReport).toBeNull();
    expect(request.labels['views.termijnstaat']).toBe('Termijnstaat');
    expect(request.labels['certificate.lessRetention']).toBe('Af: inhouding {{percent}}%');
    expect(request.labels['certificate.payableIncl']).toBe('Te betalen incl. BTW');
  });

  it('the term chosen on the report screen decides; other reports get no certificate, and without a term there is none', async () => {
    s().setReportTermId('t1');
    expect((await pdfRequest()).paymentCertificate).toMatchObject({ termNumber: 1, termName: 'ruwbouw', valueToDate: 2400, previous: 0, payableExclVat: 2080 });
    invoke.mockClear();
    expect((await pdfRequest('standvanhetwerk')).paymentCertificate).toBeNull();
    s().setSchedule({ execution: undefined });
    expect(paymentCertificateFor('termijnstaat', s().items, s().schedule)).toBeNull();
    invoke.mockClear();
    expect((await pdfRequest()).paymentCertificate).toBeNull();
  });

  it('the lines run from the value of the work to the amount to pay; what does not apply is left out', async () => {
    const ctx = await getReportContext();
    const certificate = paymentCertificateFor('termijnstaat', s().items, s().schedule)!;
    expect(paymentCertificateLines(certificate, ctx).map(line => [line.label, line.share, line.amount, line.strong])).toEqual([
      ['Aanneemsom excl. BTW', '', 8400, false],
      ['Waarde van het werk t/m deze termijn', '60,7%', 5100, false],
      ['Af: vorige termijnen', '', 2400, false],
      ['Deze termijn', '', 2700, true],
      ['Af: inhouding 5%', '', 135, false],
      ['Af: verrekening voorschot', '', 225, false],
      ['Te betalen excl. BTW', '', 2340, true],
    ]);
    expect(paymentCertificateNote(certificate, ctx)).toBe('Voorlopig, bedragen kunnen nog wijzigen.');
    expect(paymentCertificateNote({ ...certificate, lockedDate: '2026-12-01' }, ctx)).toBeNull();
    // With VAT the rate is named and the amount incl. VAT closes the list.
    const withVat = paymentCertificateLines({ ...certificate, vatPercent: 21, vat: 491.4, payableInclVat: 2831.4 }, ctx);
    expect(withVat.slice(-2).map(line => [line.label, line.amount, line.strong])).toEqual([['BTW 21%', 491.4, false], ['Te betalen incl. BTW', 2831.4, true]]);
    // Two rates in the estimate: no single percentage to name.
    expect(paymentCertificateLines({ ...certificate, vatPercent: null, vat: 300, payableInclVat: 2640 }, ctx).slice(-2)[0].label).toBe('BTW');
    // Nothing agreed besides the sum: three lines less.
    expect(paymentCertificateLines({ ...certificate, retentionPercent: 0, retention: 0, advance: 0 }, ctx).map(line => line.label))
      .toEqual(['Aanneemsom excl. BTW', 'Waarde van het werk t/m deze termijn', 'Af: vorige termijnen', 'Deze termijn', 'Te betalen excl. BTW']);
  });

  describe('agreed extra work next to milestones (issue #46)', () => {
    /** 30% reached in term 1 and 30% in term 2; 1000 of extra work agreed and done in term 2. */
    const byMilestones: ExecutionData = {
      terms: [{ ...twoTerms.terms[0], milestones: ['m1'] }, { ...twoTerms.terms[1], milestones: ['m2'], orderShares: { v1: 1 } }],
      milestones: [{ id: 'm1', description: 'Begane grondvloer', percent: 30 }, { id: 'm2', description: 'Ruwbouw gereed', percent: 30 }],
      settleBy: 'milestones',
      variations: [{ id: 'v1', number: 'MW-01', description: 'Extra raam', amount: 1000, approvedOn: '2026-11-10' }],
    };
    const linesOf = async (execution: ExecutionData) => {
      s().setSchedule({ execution });
      return paymentCertificateLines(paymentCertificateFor('termijnstaat', s().items, s().schedule)!, await getReportContext()).map(line => [line.label, line.share, line.amount]);
    };

    it('is a line of its own, so the percentage fits the milestones and the lines add up to the term', async () => {
      const lines = await linesOf(byMilestones);
      expect(lines.slice(0, 7)).toEqual([
        ['Aanneemsom excl. BTW', '', 8400],
        ['Meerwerk MW-01 Extra raam', '100%', 1000],
        ['Aanneemsom na wijzigingen', '', 9400],
        // 60% of 8400.
        ['Bereikte mijlpalen t/m deze termijn', '60%', 5040],
        ['Meer- en minderwerk t/m deze termijn', '', 1000],
        ['Af: vorige termijnen', '', 2520],
        ['Deze termijn', '', 3520],
      ]);
      const text = plain(await generatePrintHtml(s().schedule, s().items, 'termijnstaat'));
      expect(text).toMatch(/Bereikte mijlpalen t\/m deze termijn 60% 5\.040,00 Meer- en minderwerk t\/m deze termijn 1\.000,00 Af: vorige termijnen 2\.520,00 Deze termijn 3\.520,00/);
    });

    it('goes along to the PDF, with its text', async () => {
      s().setSchedule({ execution: byMilestones });
      const request = await pdfRequest();
      expect(request.paymentCertificate).toMatchObject({ basis: 'milestones', valueToDate: 6040, variationWork: 1000 });
      expect(request.labels['certificate.variationsToDate']).toBe('Meer- en minderwerk t/m deze termijn');
    });

    it('has no line when nothing is agreed, nor when the measured work is settled', async () => {
      const open = { ...byMilestones, variations: byMilestones.variations!.map(({ approvedOn: _day, ...order }) => order) };
      expect((await linesOf(open)).map(line => line[0]).slice(0, 4)).toEqual(['Aanneemsom excl. BTW', 'Bereikte mijlpalen t/m deze termijn', 'Af: vorige termijnen', 'Deze termijn']);
      const { settleBy: _by, ...measured } = byMilestones;
      const lines = await linesOf(measured);
      expect(lines.map(line => line[0])).not.toContain('Meer- en minderwerk t/m deze termijn');
      // 5100 of contract work and the 1000 of the order, against the sum after changes.
      expect(lines[3]).toEqual(['Waarde van het werk t/m deze termijn', '64,9%', 6100]);
    });
  });

  it('the HTML print shows the term, the lines and whether the figures are final', async () => {
    const html = await generatePrintHtml(s().schedule, s().items, 'termijnstaat');
    const text = plain(html);
    expect(text).toContain('Termijnstaat');
    expect(text).toContain('Termijn 2 · t/m 30 november 2026');
    expect(text).toMatch(/Waarde van het werk t\/m deze termijn 60,7% 5\.100,00/);
    expect(text).toMatch(/Af: vorige termijnen 2\.400,00/);
    expect(text).toMatch(/Deze termijn 2\.700,00/);
    expect(text).toMatch(/Af: inhouding 5% 135,00/);
    expect(text).toMatch(/Af: verrekening voorschot 225,00/);
    expect(text).toMatch(/Te betalen excl\. BTW 2\.340,00/);
    expect(text).toContain('Voorlopig, bedragen kunnen nog wijzigen.');
    // The markup rows of the estimate are no part of this document.
    expect(html).not.toContain('class="subtotal-row"');

    // Locked: no note any more, and the figures are those of that day.
    s().setSchedule({ execution: lockTerm(twoTerms, 't2', s().items, paymentTermsOf(contract, s().items), '2026-12-01') });
    s().setSchedule({ contract: { ...contract, contractSum: 9000 } });
    const locked = plain(await generatePrintHtml(s().schedule, s().items, 'termijnstaat'));
    expect(locked).not.toContain('Voorlopig');
    expect(locked).not.toContain('Vastgezet');
    expect(locked).toMatch(/Aanneemsom excl\. BTW 8\.400,00/);
    expect(locked).toMatch(/Te betalen excl\. BTW 2\.340,00/);
  });

  it('the HTML print says so when posts with booked quantities fell out of the estimate', async () => {
    expect(plain(await generatePrintHtml(s().schedule, s().items, 'termijnstaat'))).not.toContain('staan niet meer in deze begroting');
    s().setSchedule({ execution: { terms: [twoTerms.terms[0], { ...twoTerms.terms[1], quantities: { a: 25, b: 5, gone: 3 } }] } });
    const text = plain(await generatePrintHtml(s().schedule, s().items, 'termijnstaat'));
    expect(text).toContain('1 post(en) met geboekte hoeveelheden staan niet meer in deze begroting en tellen niet mee in de bedragen.');
    expect(text).toMatch(/Te betalen excl\. BTW 2\.340,00/);
  });

  it('the HTML print without a term says so', async () => {
    s().setSchedule({ execution: undefined });
    const text = plain(await generatePrintHtml(s().schedule, s().items, 'termijnstaat'));
    expect(text).toContain('Er is nog geen termijn.');
  });
});
