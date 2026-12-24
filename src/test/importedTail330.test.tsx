// #330: an imported planning has markup, tax and rounding rows, and an estimate
// without any of them can still get a markup, with tax.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useAppStore } from '@/state/appStore';
import { changeLanguage } from '@/i18n/config';
import { UrenStaartView } from '@/components/grid/WpCalcBottomPanel';
import { importBudget } from '@/lib/importers';
import { importPlannerCsv } from '@/services/importers/plannerCsvImporter';
import { parseCsv } from '@/services/importers/genericTabularImporter';
import { openImportResult } from '@/services/file/openProject';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { isMarkupRow } from '@/services/calculation/markupBlocks';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { setCountryDetector } from '@/services/project/newEstimateCountry';
import type { CostItem, CostSchedule } from '@/types/costModel';

const initial = useAppStore.getState();
const store = () => useAppStore.getState();
const tail = () => store().items.filter(i => i.rowType.startsWith('staart_'));
const rate = (rowType: string) => tail().find(i => i.rowType === rowType)?.staartPercentage;
const STANDARD = ['staart_ak_oa', 'staart_abk', 'staart_garanties', 'staart_wvpm', 'staart_risico', 'staart_winst',
  'staart_verzekering', 'staart_btw_laag', 'staart_btw', 'staart_afronding'];

const openPlanning = async (name = 'planner-kantoorgebouw-zuidas.ifc') => {
  const file = readFileSync(`src/test/fixtures/imports/${name}`);
  openImportResult(await importBudget(new Uint8Array(file).buffer, name), name);
};

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  useAppStore.setState(initial, true);
});
afterEach(() => setCountryDetector(() => null));

describe('an imported planning (#330)', () => {
  it.each([['planner-kantoorgebouw-zuidas.ifc', 1372848], ['planner-rijwoningen-de-akkers.ifc', 123168]])(
    'has the rows of a new estimate at 0 %%, with the same total excl. VAT: %s', async (name, total) => {
      setCountryDetector(() => 'NL');
      await openPlanning(name);
      expect(tail().map(i => i.rowType)).toEqual(STANDARD);
      expect(tail().filter(isMarkupRow).every(i => i.staartPercentage === 0 && i.total === 0)).toBe(true);
      expect([rate('staart_btw_laag'), rate('staart_btw')]).toEqual([9, 21]);
      expect(store().schedule).toMatchObject({ country: 'NL', currency: 'EUR', uitvoeringskosten: 0, algemeneKosten: 0, winstRisico: 0 });
      const totals = estimateTotals(store().items);
      expect(totals.excl).toBeCloseTo(total);
      expect(totals.vat).toBeCloseTo(total * 0.21);
    });

  it('takes tax, currency and price library of the country chosen last', async () => {
    setCountryDetector(() => 'NL');
    useAppStore.setState({ settings: { ...store().settings, lastCountry: 'PL' } });
    await openPlanning();
    expect(store().schedule).toMatchObject({ country: 'PL', currency: 'PLN', priceCountry: 'PL' });
    expect(rate('staart_btw')).toBe(23);
    expect(estimateTotals(store().items).excl).toBeCloseTo(1372848);
  });

  it('has the markups of Spain, also at 0 %', async () => {
    setCountryDetector(() => 'ES');
    await openPlanning();
    expect(tail().filter(isMarkupRow).map(i => [i.description, i.staartPercentage])).toEqual([['Gastos generales:', 0], ['Beneficio industrial:', 0]]);
    expect(rate('staart_btw')).toBe(21);
    expect(estimateTotals(store().items).excl).toBeCloseTo(1372848);
  });

  it('counts a markup filled in afterwards', async () => {
    await openPlanning();
    store().updateItem(tail().find(i => i.rowType === 'staart_winst')!.id, 'staartPercentage', 10);
    expect(estimateTotals(store().items).excl).toBeCloseTo(1372848 * 1.1);
  });

  it('gets the rows of its country from a CSV', () => {
    setCountryDetector(() => 'DE');
    const csv = 'OPS Task ID;WBS;Outline Level;Name;Duration (days)\r\n1;1;1;Ruwbouw;5\r\n2;1.1;2;Fundering;5\r\n';
    openImportResult(importPlannerCsv(parseCsv(csv, 'planning.csv')), 'planning');
    // This computer is in Germany: its own set (countryMarkups.ts).
    expect(tail().map(i => i.rowType)).toEqual(['staart_ak', 'staart_ak', 'staart_wr', 'staart_btw_laag', 'staart_btw', 'staart_afronding']);
    expect(rate('staart_btw')).toBe(19);
    expect(tail().filter(isMarkupRow).every(i => i.staartPercentage === 0)).toBe(true);
  });
});

describe('an estimate without markup rows (#330)', () => {
  let root: Root | null = null;
  let node: HTMLElement;

  const line: CostItem = { ...makeStaartItem('begrotingspost', 'Concrete', null, 0), unit: 'st', quantity: 1, materialPrice: 1000, unitPrice: 1000, total: 1000 };
  const render = async (schedule: Partial<CostSchedule> = {}) => {
    // An estimate of Calc itself whose rows were removed: those do not come back by themselves.
    openImportResult({ schedule, items: [line], warnings: [], ownEstimate: true }, 'import');
    node = document.createElement('div');
    document.body.appendChild(node);
    root = createRoot(node);
    await act(async () => root!.render(<UrenStaartView />));
  };
  const button = () => node.querySelector<HTMLButtonElement>('.hm-markup-table .hm-add-button');

  afterEach(async () => {
    await act(async () => root?.unmount());
    root = null;
    node.remove();
  });

  it('gets no rows by itself, but offers a markup, which brings tax and rounding', async () => {
    await render({ country: 'DE' });
    expect(tail()).toEqual([]);
    expect(node.textContent).toContain('No indirect costs configured');
    expect(button()?.textContent).toContain('Add markup');

    await act(async () => button()!.click());
    expect(tail().map(i => i.rowType)).toEqual(['staart_wr', 'staart_btw_laag', 'staart_btw', 'staart_afronding']);
    expect(node.textContent).not.toContain('No indirect costs configured');
    expect((document.activeElement as HTMLInputElement).value).toBe('New markup');
    expect(estimateTotals(store().items)).toMatchObject({ excl: 1000, vat: 190 });

    // One undo step takes all of it away.
    await act(async () => store().setItems(store().undo()!));
    expect(tail()).toEqual([]);
    expect(button()).not.toBeNull();
  });

  it('uses the country of the user when the estimate has none, and leaves the estimate without one', async () => {
    setCountryDetector(() => 'DE');
    await render({ directCostsOnly: true });
    expect(tail()).toEqual([]);
    await act(async () => button()!.click());
    expect(rate('staart_btw')).toBe(19);
    expect(store().schedule.country).toBeUndefined();
  });

  it('still shows the rows of an old WpCalc import', async () => {
    await render({ staartRows: [{ code: '1', label: 'Winst', percentage: 5, totaal: 50, itemtype: 2 }] as unknown as CostSchedule['staartRows'] });
    expect(node.textContent).toContain('Winst');
    expect(node.textContent).not.toContain('No indirect costs configured');
  });
});
