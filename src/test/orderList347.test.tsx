// #347: the material of the estimate per supplier, to ask for a quotation or to order.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { changeLanguage } from '@/i18n/config';
import { makeReportContext } from '@/i18n/reportI18n';
import { ReportPreview } from '@/components/report/ReportPreview';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { recalculateItems } from '@/services/calculation/calculator';
import { contractDocument } from '@/services/execution/contractChanges';
import { layContract } from '@/services/execution/executionStatement';
import { setVariations } from '@/services/execution/variations';
import { makeCostItem } from '@/services/importers/core';
import { installOwnLibrary } from '@/services/pricing/installOwnLibrary';
import { loadOwnLibraries, memoryBackend, ownLibraryItems, setOwnLibraryBackend } from '@/services/pricing/ownLibraries';
import { prepareOwnLibrary } from '@/services/pricing/ownLibraryImport';
import { builtInLibraryItems } from '@/services/pricing/priceLibraries';
import { printHtmlNow } from '@/services/print/printService';
import { orderListSources } from '@/services/print/orderListRequest';
import { projectDocumentFor } from '@/services/print/reportRequest';
import { catalogueOfArticle, orderSuppliers, type OrderListOptions } from '@/services/report/orderList';
import { buildProjectDocument } from '@/services/report/projectDocuments';
import { useAppStore } from '@/state/appStore';
import type { CostItem, VariationOrder } from '@/types/costModel';

const names: Record<string, string> = { a: 'Supplier A', b: 'Supplier B' };
const kinds: Record<string, string> = { 'a:balk': 'Hout', 'a:folie': 'Folies', 'b:folie': 'Folies', 'a:lat': 'Hout' };
const sources = { supplierName: (id: string) => names[id] ?? null, article: (id: string) => (kinds[id] ? { code: ({ 'a:lat': 'L1', 'a:balk': 'L2' } as Record<string, string>)[id] ?? 'F1', category: kinds[id] } : null) };
let nr = 0;
const line = (library: string | null, quantity: number | null, price: number | null, fields: Partial<CostItem> = {}) =>
  makeCostItem({ rowType: 'regel', id: `r${++nr}`, parentId: 'p', code: 'F1', description: 'Folie', unit: 'ROL' as never, resourceType: 'materiaal',
    quantity, normUnitPrice: price, resourceLibraryId: library, ...fields });
const estimate = (...lines: CostItem[]) => recalculateItems([makeCostItem({ rowType: 'begrotingspost', id: 'p', parentId: null, quantity: 1, description: 'Post' }), ...lines]);
const found = (items: CostItem[], byPrice = false) => orderSuppliers(items, sources, byPrice)
  .map(({ name, lines }) => [name, lines.map((l) => [l.description, l.quantity, l.unit, l.price])]);
const document = (items: CostItem[], options: Partial<OrderListOptions> = {}) =>
  buildProjectDocument('orderList', items, createDefaultSchedule(), makeReportContext('nl', 'NL'), { sources, supplier: null, prices: false, ...options });
const cells = (doc: ReturnType<typeof document>) => doc.rows.filter((r) => r.kind !== 'spacer').map((r) => r.cells);

describe('material per supplier', () => {
  const trial = () => estimate(line('a:folie', 2, 10), line('b:folie', 3, 10), line(null, 4, null, { code: '', description: 'Pakken', unit: 'PAK' as never }));

  it('keeps the same article of two suppliers apart, and what has no price yet stays', () => {
    expect(found(trial())).toEqual([
      ['Supplier A', [['Folie', 2, 'ROL', 10]]], ['Supplier B', [['Folie', 3, 'ROL', 10]]], ['', [['Pakken', 4, 'PAK', null]]],
    ]);
    expect(cells(document(trial(), { supplier: 'b' }))).toEqual([['', 'Supplier B', '', ''], ['', 'Folies', '', ''], ['F1', 'Folie', '3,00', 'ROL']]);
    expect(cells(document(trial(), { supplier: '' }))).toEqual([['Leverancier onbekend', '', ''], ['Pakken', '4,00', 'PAK']]);
    // A supplier of another estimate: all of them, never an empty list.
    expect(cells(document(trial(), { supplier: 'gone' }))).toEqual(cells(document(trial())));
  });

  it('has no code column without codes, and a unit column wide enough for its header', () => {
    const doc = document(trial(), { supplier: '' });
    expect(doc.columns.map((c) => c.key)).toEqual(['description', 'quantity', 'unit']);
    expect(doc.columns[2]).toMatchObject({ label: 'Eenheid', widthMm: 15 });
  });

  it('has no supplier heading when no supplier is known', () => {
    const items = estimate(line(null, 4, null, { code: '', description: 'Pakken', unit: 'PAK' as never }));
    expect(cells(document(items))).toEqual([['Pakken', '4,00', 'PAK']]);
  });

  it('has no price, amount or share anywhere without prices', () => {
    const doc = document(trial());
    expect(doc.columns.map((c) => c.key)).toEqual(['code', 'description', 'quantity', 'unit']);
    expect(JSON.stringify(doc.rows)).not.toMatch(/10,00|opvragen/);
  });

  it('with prices: amount and share per article and kind, and says what is not in the total', () => {
    const items = estimate(line('a:folie', 2, 10), line('a:lat', 6, 10, { code: 'L1', description: 'Lat' }), line('b:folie', 2, 10), line('a:balk', 5, null, { code: 'L2', description: 'Balk' }));
    expect(cells(document(items, { prices: true }))).toEqual([
      ['', 'Supplier A', '', '', '', '', ''],
      ['', 'Folies', '', '', '', '20,00', '20,00'], ['F1', 'Folie', '2,00', 'ROL', '10,00', '20,00', '20,00'],
      ['', 'Hout', '', '', '', '60,00', '60,00'], ['L1', 'Lat', '6,00', 'ROL', '10,00', '60,00', '60,00'], ['L2', 'Balk', '5,00', 'ROL', 'opvragen', '', ''],
      ['', 'Totaal Supplier A', '', '', '', '80,00', '80,00'],
      ['', 'Supplier B', '', '', '', '', ''], ['', 'Folies', '', '', '', '20,00', '20,00'], ['F1', 'Folie', '2,00', 'ROL', '10,00', '20,00', '20,00'],
      ['', 'Totaal Supplier B', '', '', '', '20,00', '20,00'],
      ['', 'Totaal Materiaal', '', '', '', '100,00', '100,00'],
      ['', 'Artikelen zonder prijs, niet in het totaal: 1', '', '', '', '', ''],
    ]);
  });

  it('adds up an article with two prices, except when the prices are shown', () => {
    const items = estimate(line('a:folie', 2, 10), line('a:folie', 1, 12));
    expect(found(items)).toEqual([['Supplier A', [['Folie', 3, 'ROL', 10]]]]);
    expect(found(items, true)[0][1]).toHaveLength(2);
  });

  it('counts usage per unit, and only the material of a line with wage', () => {
    const items = estimate(line('a:folie', 10, 5, { normQuantity: 3, normFactor: 2 }), line('a:lat', 4, 2, { code: 'L1', description: 'Lat', laborPrice: 50 }));
    expect(orderSuppliers(items, sources, true)[0].lines.map((l) => [l.description, l.quantity, l.price, l.amount])).toEqual([['Folie', 15, 5, 75], ['Lat', 4, 2, 8]]);
    // Without a price the usage counts all the same.
    expect(found(estimate(line('a:folie', 10, null, { normQuantity: 3, normFactor: 2 })))[0][1]).toEqual([['Folie', 15, 'ROL', null]]);
  });

  it('has typed lines without a cost type and articles whose type was guessed wrong', () => {
    const items = estimate(
      line(null, 500, 0.8, { code: '', description: 'Baksteen', resourceType: null }), line(null, 8, 50, { description: 'Metselaar', unit: 'uur', resourceType: null }),
      line('a:x', 1, 30, { description: 'Kraan', resourceType: 'materieel' }), line('a:y', 2, 9, { description: 'Montagekit', resourceType: 'arbeid' }), line('a:z', 3, 60, { description: 'Monteur', unit: 'uur', resourceType: 'arbeid' }),
      line(null, 1, 30, { description: 'Hoogwerker', resourceType: 'materieel' }),
    );
    expect(found(items).map(([name, lines]) => [name, (lines as unknown[][]).map((l) => [l[0], l[1], l[3]])])).toEqual([
      ['Supplier A', [['Kraan', 1, 30], ['Montagekit', 2, 9]]], ['', [['Baksteen', 500, 0.8]]],
    ]);
  });

  it('does not order an article of the old supplier after another code was typed over it', () => {
    expect(found(estimate(line('a:folie', 2, 10, { code: 'ZZ', description: 'Iets anders' })))).toEqual([['', [['Iets anders', 2, 'ROL', 10]]]]);
  });

  it('has approved extra work, and not the extra work that is still open', () => {
    const post = (id: string) => makeCostItem({ rowType: 'begrotingspost', id, parentId: null, quantity: 1, description: id });
    const agreed = [post('p'), line('a:folie', 2, 10)];
    const items = recalculateItems([...agreed, post('yes'), line('a:folie', 3, 10, { parentId: 'yes' }), post('no'), line('b:folie', 9, 10, { parentId: 'no' })]);
    const laid = layContract({ terms: [] }, recalculateItems(agreed), 20, true, '2026-10-01');
    const execution = setVariations(laid, [
      { id: 'v1', number: '1', description: '', chapterId: 'yes', approvedOn: '2026-12-01', amount: 30 }, { id: 'v2', number: '2', description: '', chapterId: 'no' }]);
    // Another report shows the contract only, so this estimate does have extra work.
    expect(found(contractDocument('listadoRecursos', items, { ...createDefaultSchedule(), execution } as never).items)).toEqual([['Supplier A', [['Folie', 2, 'ROL', 10]]]]);
    const rows = contractDocument('orderList', items, { ...createDefaultSchedule(), execution } as never).items;
    expect(found(rows)).toEqual([['Supplier A', [['Folie', 5, 'ROL', 10]]]]);
  });

  it('has the agreed quantities of a post of the contract, which the estimate does not follow', () => {
    const make = (quantity: number) => recalculateItems([makeCostItem({ rowType: 'begrotingspost', id: 'p', parentId: null, quantity, description: 'p' }), line('a:folie', quantity * 2, 10)]);
    const laid = layContract({ terms: [] }, make(100), 2000, true, '2026-10-01');
    const rolls = (order: Partial<VariationOrder>, now = 100) => {
      const execution = setVariations(laid, [{ id: 'v', number: '1', description: '', ...order }]);
      const rows = contractDocument('orderList', make(now), { ...createDefaultSchedule(), execution } as never).items;
      return orderSuppliers(rows, sources, false)[0]?.lines[0].quantity;
    };
    const approvedOn = '2026-12-01';
    expect(rolls({ extraOf: 'p', extraQuantity: 25 })).toBe(200);
    expect(rolls({ extraOf: 'p', extraQuantity: 25, approvedOn, amount: 500 })).toBe(250);
    // Filled in in the estimate as well: not twice.
    expect(rolls({ extraOf: 'p', extraQuantity: 25, approvedOn, amount: 500 }, 125)).toBe(250);
    const less = { less: true, droppedId: 'p', approvedOn, droppedOf: 100, amount: -800 } as const;
    expect(rolls({ ...less, droppedQuantity: 40 })).toBe(120);
    expect(rolls({ ...less, droppedQuantity: 40 }, 60)).toBe(120);
    expect(rolls({ ...less, droppedQuantity: 100 })).toBeUndefined();
    expect(rolls({ less: true, droppedId: 'p' })).toBe(200);
  });

  it('keeps kinds that differ in capitals together, each with its own amount', () => {
    kinds['c:1'] = 'Hout'; kinds['c:2'] = 'hout'; kinds['c:3'] = 'Hout'; names.c = 'C';
    const items = estimate(...['1', '2', '3'].map((n) => line(`c:${n}`, 1, 10, { code: 'F1', description: n })));
    expect(document(items, { prices: true }).rows.filter((r) => r.kind === 'item').map((r) => [r.cells[1], r.cells[5]])).toEqual([['Hout', '20,00'], ['hout', '10,00']]);
  });

  it('gives an article typed as labour its own price, and leaves out labour of a price list', () => {
    const items = estimate(line('a:y', 4, 9, { description: 'Montagekit', resourceType: 'arbeid', laborPrice: 50 }),
      ...['u', 'manuur', 'dgn'].map((unit) => line('a:m', 4, 60, { description: 'Monteur', resourceType: 'arbeid', unit: unit as never })));
    expect(orderSuppliers(items, sources, true)[0].lines.map((l) => [l.description, l.quantity, l.price, l.amount])).toEqual([['Montagekit', 4, 9, 36]]);
  });

  it('leaves out what is nothing to order', () => {
    const items = estimate(
      line(null, 5, 40, { resourceType: 'arbeid' }), line(null, 5, 40, { resourceType: 'onderaannemer' }), line(null, 5, null, { laborPrice: 40 }),
      line(null, 5, null, { code: '', description: '' }), line('a:folie', 0, 10), line('a:folie', null, 10),
      line(null, 10, null, { percentageBase: 'running', normQuantity: 0.1 }),
    );
    expect(found(items)).toEqual([]);
    expect(document(items).empty).toBeTruthy();
  });

  it('reads the price list from the id of an article', () => {
    expect(catalogueOfArticle('Supplier%20X%3A1:A%3A1')).toBe('Supplier X:1');
    for (const id of [null, undefined, '', 'legacy', ':a', '%E0%A4%A:a']) expect(catalogueOfArticle(id)).toBeNull();
  });
});

describe('with real price lists, on screen and on paper', () => {
  beforeEach(async () => {
    await changeLanguage('en');
    setOwnLibraryBackend(memoryBackend());
    await loadOwnLibraries();
    for (const name of ['Bouwhandel', 'Groothandel']) {
      await installOwnLibrary(prepareOwnLibrary(`${name}.csv`, 'Code;Omschrijving;Eenheid;Prijs;Categorie\nF1;Folie;ROL;10;Folies\nT1;Tape;ROL;op aanvraag;Tape\n', { currency: 'EUR' }));
    }
    const article = (library: string, code: string, quantity: number) => {
      const found = ownLibraryItems(library)!.find((item) => item.code === code)!;
      return line(found.id, quantity, found.defaultUnitPrice, { code, description: found.description, unit: found.unit });
    };
    const country = builtInLibraryItems('NL').find((item) => item.resourceType === 'materiaal')!;
    const items = estimate(article('Bouwhandel', 'F1', 2), article('Groothandel', 'F1', 3), article('Groothandel', 'T1', 4),
      line(country.id, 1, 7, { code: 'NL', description: 'Uit de landenbibliotheek' }));
    useAppStore.setState({ items, schedule: { ...createDefaultSchedule(), currency: 'EUR' }, resourceLibrary: [], reportView: 'orderList', reportOrderSupplier: null, reportOrderPrices: false });
  });
  afterEach(() => setOwnLibraryBackend(memoryBackend()));

  it('names the price lists, and the choice of the screen counts for print and PDF', async () => {
    const container = window.document.createElement('div'); window.document.body.append(container);
    const root = createRoot(container);
    await act(async () => { root.render(<ReportPreview />); });
    const select = container.querySelector<HTMLSelectElement>('select')!;
    expect([...select.options].map((o) => o.text)).toEqual(['All suppliers', 'Bouwhandel', 'Groothandel', 'Supplier unknown']);
    const html = () => { const s = useAppStore.getState(); return printHtmlNow(s.schedule, s.items, 'orderList'); };
    expect(html()).toContain('Bouwhandel');
    expect(html()).not.toContain('10.00');

    await act(async () => { select.value = 'Groothandel'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    await act(async () => { [...container.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].pop()!.click(); });
    expect(select.value).toBe('Groothandel');
    expect(html()).not.toContain('Bouwhandel');
    const { items, schedule } = useAppStore.getState();
    const pdf = (await projectDocumentFor('orderList', items, schedule))!;
    expect(pdf.rows.map((r) => r.cells[1])).toEqual(['Groothandel', 'Folies', 'Folie', 'Tape', 'Tape', 'Total Material', 'Articles without a price, not in the total: 1']);
    expect(pdf.rows[pdf.rows.length - 2].cells).toContain('30.00');

    await act(async () => { select.selectedIndex = 0; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(useAppStore.getState().reportOrderSupplier).toBeNull();
    await act(async () => root.unmount()); container.remove();
  });

  it('does not take prices or a supplier along to another estimate', () => {
    useAppStore.setState({ reportOrderPrices: true, reportOrderSupplier: 'Bouwhandel' });
    useAppStore.getState().addDocument({ fileName: 'other' });
    expect(useAppStore.getState()).toMatchObject({ reportOrderPrices: false, reportOrderSupplier: null });
  });

  it('goes by the name in the article when the list is not on this computer', () => {
    const [first] = useAppStore.getState().items.filter((item) => item.resourceLibraryId);
    setOwnLibraryBackend(memoryBackend());
    // As a project file brings it: with the code of a line somebody typed over.
    useAppStore.setState({ resourceLibrary: [{ id: first.resourceLibraryId, code: 'ZZ', category: 'Folies' } as never] });
    expect(orderSuppliers([first], orderListSources(), false)).toMatchObject([{ name: 'Bouwhandel', lines: [{ category: 'Folies', quantity: 2 }] }]);
  });
});
