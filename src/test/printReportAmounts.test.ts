// Printing in the browser: which rows are shown, and the amounts per column and subtotal.
import { beforeAll, describe, expect, it } from 'vitest';
import { generatePrintHtml } from '@/services/print/printService';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { useAppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';

beforeAll(() => {
  const { settings, setSettings } = useAppStore.getState();
  setSettings({ ...settings, reportLocale: 'nl' });
});

const mkSchedule = (extra: Record<string, unknown> = {}) =>
  ({ ...createDefaultSchedule(), name: 'Testbegroting', projectName: 'Testproject', ...extra });

const chapter = (id: string, description: string, parentId: string | null = null) =>
  makeCostItem({ id, rowType: 'chapter', description, parentId, depth: parentId ? 1 : 0 });
const post = (id: string, description: string, parentId: string | null, price: number, depth = 1) =>
  makeCostItem({ id, rowType: 'begrotingspost', description, parentId, depth, quantity: 1, normUnitPrice: price });

/** Chapter with one item of 10 m³ and one equipment line: 1 × 80. */
const withLine = (): CostItem[] => [
  chapter('h', 'Grondwerk'),
  makeCostItem({ id: 'p', rowType: 'begrotingspost', parentId: 'h', depth: 1, description: 'Ontgraven', unit: 'm³', quantity: 10 }),
  makeCostItem({ id: 'r', rowType: 'regel', parentId: 'p', depth: 2, description: 'Graafmachine intern', unit: 'uur', quantity: 1, normUnitPrice: 80, resourceType: 'materieel' }),
];

/** Amounts of the subtotal rows, in the order they are printed. */
const subtotals = (html: string) =>
  [...html.matchAll(/>Subtotaal<\/td>\s*<td class="amount">([^<]*)</g)].map((m) => m[1]);

describe('browser print: rows and amounts', () => {
  it('the tender schedule for the client does not show the calculation lines', async () => {
    const html = await generatePrintHtml(mkSchedule(), recalculateItems(withLine()), 'inschrijfstaat');
    expect(html).toContain('Ontgraven');
    expect(html).not.toContain('Graafmachine intern');
  });

  it('Bouw 1 with chapter totals only prints the same chapter and column totals', async () => {
    const items = recalculateItems([...withLine(), ...createDefaultItems()]);
    const all = await generatePrintHtml(mkSchedule(), items, 'bouw1');
    const only = await generatePrintHtml(mkSchedule({ reportChapterTotalsOnly: true }), items, 'bouw1');
    const chapterRows = (html: string) => html.match(/<tr class="chapter-subtotal">[\s\S]*?<\/tr>/g);
    const summary = (html: string) => html.slice(html.indexOf('<div class="summary-section">'));
    expect(only).not.toContain('Graafmachine intern');
    expect(chapterRows(all)!.join('')).toContain('80,00');
    expect(chapterRows(only)).toEqual(chapterRows(all));
    expect(summary(only)).toBe(summary(all));
  });

  it('loose item: the subtotal of the last chapter stays when a loose item follows', async () => {
    const items = recalculateItems([chapter('h', 'Grondwerk'), post('p', 'Ontgraven', 'h', 100), post('l', 'Losse post', null, 50, 0)]);
    const html = await generatePrintHtml(mkSchedule(), items, 'hoofdaanneming');
    expect(subtotals(html)).toEqual(['100,00']);
    expect(html.indexOf('>Subtotaal<')).toBeLessThan(html.indexOf('Losse post'));
  });

  it('mixed chapter: a subtotal is the sum of the items above it, not of the whole chapter', async () => {
    const items = recalculateItems([
      chapter('h', 'Grondwerk'), post('p', 'Ontgraven', 'h', 100),
      chapter('s', 'Riolering', 'h'), post('q', 'Buizen', 's', 200, 2),
    ]);
    const html = await generatePrintHtml(mkSchedule(), items, 'hoofdaanneming');
    expect(subtotals(html)).toEqual(['100,00', '200,00']);
  });

  /** A material line of 10 × (20 + 0,5 h × 64) = 200 material + 320 labour. */
  const mixedLineRow = async () => {
    const items = recalculateItems([
      chapter('h', 'Metselwerk'),
      makeCostItem({ id: 'p', rowType: 'begrotingspost', parentId: 'h', depth: 1, description: 'Muur', unit: 'm²', quantity: 10 }),
      makeCostItem({ id: 'r', rowType: 'regel', parentId: 'p', depth: 2, description: 'Stenen', unit: 'm²', quantity: 10, normUnitPrice: 20, normQuantity: 0.5, normFactor: 1, tariefGroep: 'A', resourceType: 'materiaal' }),
    ], { A: 64, B: 43, C: 82 });
    expect(items.find((i) => i.id === 'r')!.total).toBeCloseTo(520, 6);
    const html = await generatePrintHtml(mkSchedule({ tarieven: { A: 64, B: 43, C: 82 } }), items, 'bouw1');
    return /<tr class="data-row regel-row">[\s\S]*?<\/tr>/.exec(html)![0];
  };

  it('columns: the wage of a material line is printed under labour', async () => {
    const row = await mixedLineRow();
    expect(row).toContain('<td class="col-loon num">320,00</td>');
    expect(row).toContain('<td class="col-mat num">200,00</td>');
  });

  it('norm: the Norm column prints the norm, not the capacity', async () => {
    expect(await mixedLineRow()).toContain('<td class="col-norm num">0,500</td>');
  });
});
