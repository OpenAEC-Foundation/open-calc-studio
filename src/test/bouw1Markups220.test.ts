import { describe, expect, it } from 'vitest';
import { buildBouw1Html } from '@/services/print/bouw1PrintService';
import { makeReportContext } from '@/i18n/reportI18n';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { makeCostItem } from '@/services/importers/core';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { recalculateItems } from '@/services/calculation/calculator';
import type { CostItem, CostSchedule, RowType } from '@/types/costModel';

// #220: the Bouw 1 print in the browser had fixed names, a fixed order and a fixed base.
const schedule = { ...createDefaultSchedule(), name: 'Test', projectName: 'Test' } as CostSchedule;
const m = (type: RowType, name: string, pct: number | null) => makeStaartItem(type, name, pct, 0);
const estimate = (markups: CostItem[]) => recalculateItems([
  makeCostItem({ id: 'h', rowType: 'chapter', description: 'Grondwerk', depth: 0 }),
  makeCostItem({ id: 'p', parentId: 'h', rowType: 'begrotingspost', depth: 1, description: 'Ontgraven', quantity: 1, materialPrice: 1000, unitPrice: 1000 }),
  ...markups.map((i, n) => ({ ...i, sortOrder: 9000 + n })),
]);

function summary(items: CostItem[], lang = 'nl'): string[][] {
  const html = buildBouw1Html(schedule, items, false, undefined, undefined, makeReportContext(lang, null));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('.summary-table tr')].slice(1).map((tr) => [...tr.children].map((td) => td.textContent!.trim()));
}
const names = (rows: string[][]) => rows.map((r) => r[0]);

describe('Bouw 1 print in the browser follows Hours & markups (#220)', () => {
  const rows = summary(estimate([
    m('staart_abk', 'Kantoor:', 6),
    { ...m('staart_ukk', 'Bouwplaats:', 2), staartBasis: 'kostprijs' },
    { ...m('staart_winst', 'Winst:', 5), staartBasis: 'kostprijs' },
    m('staart_risico', 'Onvoorzien:', 10),
    m('staart_btw', 'Btw hoog:', 21),
  ]));

  it('prints the markups with their names, in their order, with the cost price after its block', () => {
    expect(names(rows)).toEqual([
      'Totaal kolommen:', 'Kantoor:', 'Bouwplaats:', 'Totaal kostprijs:', 'Winst:', 'Onvoorzien:',
      'Totaal excl. btw.:', 'Btw hoog:', 'Totaalprijs incl. btw.:',
    ]);
  });

  it('prints base and amount of each markup', () => {
    const row = (name: string) => rows.find((r) => r[0] === name)!;
    // The columns the markups are calculated on: a post without lines is material.
    expect(row('Totaal kolommen:').slice(2, 7)).toEqual(['0,00', '1.000,00', '0,00', '0,00', '0,00']);
    expect(row('Kantoor:').slice(7, 9)).toEqual(['1.000,00', '60,00']);
    expect(row('Totaal kostprijs:')[9]).toBe('1.080,00');
    expect(row('Winst:').slice(7, 9)).toEqual(['1.000,00', '50,00']); // without the markups above
    expect(row('Onvoorzien:').slice(7, 9)).toEqual(['1.130,00', '113,00']);
    expect(row('Totaal excl. btw.:')[2]).toBe('1.243,00');
  });

  it('prints the standard markups in the report language, a typed name as it is', () => {
    const items = recalculateItems(createDefaultItems());
    expect(names(summary(items, 'nl')).slice(1, 9)).toEqual([
      'Algemene kosten over onderaanneming:', 'Algemene bedrijfskosten:', 'Garanties:', 'Werkvoorbereiding & projectmanagement',
      'Totaal kostprijs:', 'Risico:', 'Winst:', 'Verzekering:',
    ]);
    const renamed = items.map((i) => (i.rowType === 'staart_risico' ? { ...i, description: 'Onvoorzien:' } : i));
    const en = names(summary(renamed, 'en'));
    expect(en).toContain('General overhead:');
    expect(en).toContain('Onvoorzien:');
  });

  it('leaves out a removed markup and the cost price line without overheads', () => {
    const got = names(summary(estimate([m('staart_ak', 'Gastos generales:', 13), m('staart_btw', 'Btw hoog:', 21)])));
    expect(got).toEqual(['Totaal kolommen:', 'Gastos generales:', 'Totaal excl. btw.:', 'Btw hoog:', 'Totaalprijs incl. btw.:']);
  });
});
