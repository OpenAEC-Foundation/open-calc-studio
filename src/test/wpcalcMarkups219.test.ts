import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildExportRequest } from '@/services/export/wpcalcExporter';
import { importWpCalcFile } from '@/services/importers/wpcalcImporter';
import { makeCostItem } from '@/services/importers/core';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { getGrandTotal, recalculateItems } from '@/services/calculation/calculator';
import { createDefaultSchedule } from '@/data/defaultBudget';
import type { CostItem, CostSchedule, RowType } from '@/types/costModel';

// #219: a WpCalc file kept fixed names, a fixed order and one markup per kind.
const mdb = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));
vi.mock('mdb-reader', () => ({
  default: class {
    getTableNames() { return Object.keys(mdb.tables); }
    getTable(name: string) { return { getData: () => mdb.tables[name] ?? [] }; }
  },
}));

const schedule = { ...createDefaultSchedule(), name: 'Test' } as CostSchedule;
const flat = (item: CostItem): CostItem => ({ ...item, staartBasis: 'kostprijs' });
const m = (type: RowType, name: string, pct: number | null) => makeStaartItem(type, name, pct, 0);

/** The estimate of the file below: one post of 1000 on materials. */
const estimate = (markups: CostItem[]) => recalculateItems([
  makeCostItem({ id: 'h', rowType: 'chapter', description: 'Grondwerk', depth: 0 }),
  makeCostItem({ id: 'p', parentId: 'h', rowType: 'begrotingspost', depth: 1, description: 'Ontgraven', quantity: 1, materialPrice: 1000, unitPrice: 1000 }),
  ...markups.map((i, n) => ({ ...i, sortOrder: 9000 + n })),
]);
const exported = (items: CostItem[]) => buildExportRequest(schedule, items).schedule.staartRows!;

/** The staart table as wpcalc_export.rs writes it: percentage as a fraction, no code → null. */
function reopen(rows: ReturnType<typeof exported>) {
  mdb.tables = {
    data: [
      { recnr: 1, docnr: 1, groep: 1, paragraaf: 0, volgnr: 0, tabs: 0, rectype: 8, omschrijving: 'Grondwerk' },
      { recnr: 2, docnr: 1, groep: 1, paragraaf: 0, volgnr: 1, tabs: 1, rectype: 0, omschrijving: 'Ontgraven', eenheid: 'st', aantal: 1, prijs: 1000, kosteneh: 1000 },
    ],
    staart: rows.map((r, i) => ({ ...r, volgnr: i + 1, omschrijving: r.label, percentage: Number(((r.percentage ?? 0) / 100).toFixed(6)), code: r.code ?? null })),
  };
  const result = importWpCalcFile(new ArrayBuffer(8));
  return { ...result, items: recalculateItems(result.items) };
}
const tail = (items: CostItem[]) => items
  .filter((i) => i.rowType.startsWith('staart_'))
  .map((i) => [i.rowType, i.description, i.staartPercentage ?? null, i.staartBasis ?? null]);

beforeEach(() => { mdb.tables = {}; });

describe('WpCalc file keeps the markups (#219)', () => {
  const markups = [
    m('staart_abk', 'Kantoor:', 6),
    { ...m('staart_ak_oa', 'Onderaanneming:', 8), staartBasis: 'cumulatief' as const },
    flat(m('staart_ukk', 'Bouwplaats:', 2.125)),
    flat(m('staart_ukk', 'Kraan:', 3)),
    flat(m('staart_winst', 'Verzekering en winst:', 5)), // a name that reads as another kind
    m('staart_risico', 'Onvoorzien:', 4),
    m('staart_wr', 'Extra 1:', 1),
    m('staart_wr', 'Extra 2:', 2),
    m('staart_btw_laag', 'Btw laag:', 9),
    m('staart_btw', 'Btw hoog:', 21),
    m('staart_afronding', 'Afronding', null),
  ];

  it('gives back the same markups and the same total', () => {
    const before = estimate(markups);
    const { items, warnings } = reopen(exported(before));
    expect(tail(items)).toEqual(tail(before));
    expect(getGrandTotal(items)).toBeCloseTo(getGrandTotal(before), 6);
    expect(warnings).toEqual([]);
  });

  it('puts an own markup on the direct costs above "Totaal kostprijs"', () => {
    const rows = exported(estimate(markups));
    const labels = rows.map((r) => r.label);
    expect(labels.slice(1, 6)).toEqual(['Kantoor:', 'Onderaanneming:', 'Bouwplaats:', 'Kraan:', 'Totaal kostprijs:']);
    expect(rows[5].totaal).toBeCloseTo(1000 + 60 + 4.8 + 21.25 + 30, 6);
  });

  it('keeps the order of an estimate whose overheads stand below another markup', () => {
    const before = estimate([m('staart_winst', 'Winst:', 5), m('staart_abk', 'Kantoor:', 6), m('staart_btw', 'Btw hoog:', 21), m('staart_btw_laag', 'Btw laag:', 9), m('staart_afronding', 'Afronding', null)]);
    const { items } = reopen(exported(before));
    expect(tail(items)).toEqual(tail(before));
    expect(getGrandTotal(items)).toBeCloseTo(getGrandTotal(before), 6);
  });

  it('keeps a row that was added in WpCalc in its place', () => {
    const rows = exported(estimate(markups));
    const at = rows.findIndex((r) => r.label === 'Onvoorzien:') + 1;
    rows.splice(at, 0, { ...rows[at], label: 'Verzekering:', percentage: 1, code: undefined });
    const names = tail(reopen(rows).items).map((r) => r[1]);
    expect(names.indexOf('Verzekering:')).toBe(names.indexOf('Onvoorzien:') + 1);
  });

  it('opens a file without our code as before: fixed names, one markup per kind', () => {
    const rows = exported(estimate([m('staart_winst', 'Winst extra', 5), m('staart_winst', 'Winst', 9), m('staart_abk', 'Algemene bedrijfskosten', 6)]))
      .map((r) => ({ ...r, code: undefined }));
    expect(tail(reopen(rows).items)).toEqual([
      ['staart_abk', 'Algemene bedrijfskosten:', 6, null],
      ['staart_winst', 'Winst:', 5, null],
      ['staart_afronding', 'Afronding', null, null],
    ]);
  });
});
