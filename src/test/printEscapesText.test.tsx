import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { generatePrintHtml } from '@/services/print/printService';
import { printHtmlInPage } from '@/services/print/browserPrint';
import type { CostItem } from '@/types/costModel';

/** Text that would become a real element if a report wrote it unescaped. */
const MARKUP = '"><b class="leak">x</b>';

const schedule = () => ({ ...createDefaultSchedule(), name: 'Testbegroting', projectName: 'Testproject' });
/** A chapter with an item, a budget line and a text line, all filled with `text`. */
const items = (text: unknown = MARKUP) => {
  const base = createDefaultItems()[0];
  const row = (id: string, rowType: string, parentId: string | null, depth: number) => ({
    ...base, id, rowType, parentId, depth, description: `Rij ${id}`, quantity: 2, unitPrice: 5, total: 10,
    nr: text, code: String(text), unit: String(text), verrekenbaar: text, tariefGroep: text,
  }) as unknown as CostItem;
  return [row('h', 'chapter', null, 0), row('p', 'begrotingspost', 'h', 1), row('r', 'regel', 'p', 2), row('t', 'tekstregel', 'p', 2)];
};

afterEach(() => {
  window.dispatchEvent(new Event('afterprint'));
  vi.restoreAllMocks();
});

describe('a printed report shows special characters as text', () => {
  it.each(['bouw1', 'ibis', 'offerte', 'hoofdaanneming', 'onderaanneming', 'inschrijfstaat', 'nacalculatie', 'werkbeschrijving'] as const)('in the %s report', async view => {
    const company = { logoRight: `data:image/png;base64,AA==${MARKUP}` } as Parameters<typeof generatePrintHtml>[4];
    const html = await generatePrintHtml(schedule(), items(), view, true, company);
    const page = new DOMParser().parseFromString(html, 'text/html');
    expect(page.body.textContent).toContain('Rij p');
    expect(page.querySelector('.leak')).toBeNull();
  });

  it('shows a number from a file in the Nr. column', async () => {
    const html = await generatePrintHtml(schedule(), items(7), 'inschrijfstaat');
    expect(html).toContain('<td class="nr">7</td>');
  });

  it('prints only text, tables and pictures', async () => {
    vi.spyOn(window, 'print').mockImplementation(() => {});
    await printHtmlInPage('<html><body onload="x()"><table onclick="x()"><tr><td style="color:red">Muur</td></tr></table><iframe src="about:blank"></iframe></body></html>');
    const root = document.querySelector('.ocs-print-root')!;
    expect(root.textContent).toContain('Muur');
    expect(root.querySelector('td')!.getAttribute('style')).toBe('color:red');
    expect(root.querySelector('table')!.hasAttribute('onclick')).toBe(false);
    expect(root.querySelector('iframe')).toBeNull();
  });
});
