// Every import opens with markups at 0 %, tax and rounding, and with the total of the file (after #330).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { useAppStore } from '@/state/appStore';
import { changeLanguage } from '@/i18n/config';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { importBudget } from '@/lib/importers';
import { recalculateItems } from '@/services/calculation/calculator';
import { isMarkupRow } from '@/services/calculation/markupBlocks';
import { makeStaartItem } from '@/services/calculation/staartDefaults';
import { exportBudgetTable } from '@/services/exchange/tabularBudget';
import { exportXmlBudget } from '@/services/exchange/xmlBudget';
import { buildOnlv } from '@/services/export/onlvExporter';
import { openImportResult, openProjectJson, prepareImport } from '@/services/file/openProject';
import { serializeProject } from '@/services/file/fileService';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { generateIfcCostFile } from '@/services/ifc/ifcCostGenerator';
import { makeCostItem } from '@/services/importers/core';
import { buildDncImport } from '@/services/importers/dncImporter';
import { importTradxml } from '@/services/importers/tradxmlImporter';
import type { ImportResult } from '@/services/importers/types';
import { completeTail } from '@/services/project/importedTail';
import { setCountryDetector, withCountryDefaults } from '@/services/project/newEstimateCountry';
import type { CostItem, CostSchedule } from '@/types/costModel';

const initial = useAppStore.getState();
const store = () => useAppStore.getState();
const isTail = (item: CostItem) => item.rowType.startsWith('staart_');
const tail = (items = store().items) => items.filter(isTail);
const rows = (items = store().items) => tail(items).map(i => [i.rowType, i.staartPercentage]);
const rate = (rowType: string, items = store().items) => tail(items).find(i => i.rowType === rowType)?.staartPercentage;
const line = (total = 1000, extra: Partial<CostItem> = {}) =>
  makeCostItem({ rowType: 'begrotingspost', description: 'Concrete', quantity: 1, materialPrice: total, unitPrice: total, total, ...extra });
const file = (items: CostItem[], schedule: Partial<CostSchedule> = {}, format?: string): ImportResult => ({ schedule, items, warnings: [], format });

const XPWE = '<PweDocumento><PweDatiGenerali><PweDGProgetto><PweDGDatiGenerali><Oggetto>Casa</Oggetto></PweDGDatiGenerali></PweDGProgetto></PweDatiGenerali><PweMisurazioni><PweElencoPrezzi><EPItem ID="1"><Tariffa>A</Tariffa><DesEstesa>Muro</DesEstesa><UnMisura>mq</UnMisura><Prezzo1>12.50</Prezzo1></EPItem></PweElencoPrezzi><PweVociComputo><VCItem ID="1"><IDEP>1</IDEP><Quantita>2</Quantita></VCItem></PweVociComputo></PweMisurazioni></PweDocumento>';
const XC4 = '<XC4><verze>4.4</verze><stavba><nazev>Dům</nazev><objekt><znacka>SO1</znacka><nazev>Dům</nazev><stavDil><znacka>1</znacka><nazev>Zdi</nazev><polozka><id_polozka>7</id_polozka><znacka>311</znacka><nazev>Zeď</nazev><id_mj>m2</id_mj><mnozstvi>3</mnozstvi><joc>100</joc></polozka></stavDil></objekt></stavba></XC4>';
const CSV = 'Code;Omschrijving;Eenheid;Aantal;Prijs\r\n01;Beton;m3;2;50\r\n';
const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const fixture = (name: string) => new Uint8Array(readFileSync(`src/test/fixtures/imports/${name}`)).buffer;

beforeEach(async () => {
  await changeLanguage('en');
  useAppStore.setState(initial, true);
  setCountryDetector(() => 'BE');
});
afterEach(() => setCountryDetector(() => null));

describe('every format opens with a tail', () => {
  const formats: [string, () => Promise<ImportResult> | ImportResult, string, number, string][] = [
    // name, read, country, high rate, currency
    ['CSV (country of the user)', () => importBudget(bytes(CSV), 'offerte.csv'), 'BE', 21, 'EUR'],
    ['XPWE', () => importBudget(bytes(XPWE), 'casa.xpwe'), 'IT', 22, 'EUR'],
    ['XC4 (keeps CZK)', () => importBudget(bytes(XC4), 'dum.xc4'), 'CZ', 21, 'CZK'],
    ['CUF', () => importBudget(fixture('sample.cuf.xml'), 'sample.cuf'), 'NL', 21, 'EUR'],
    ['RSX', () => importBudget(fixture('sample.rsx'), 'sample.rsx'), 'NL', 21, 'EUR'],
    ['TRADXML', () => importTradxml(readFileSync('src/test/fixtures/imports/sample.tradxml', 'utf8')), 'NL', 21, 'EUR'],
    ['GAEB', () => importBudget(fixture('gaeb-schulhaus.x83'), 'schulhaus.x83'), 'DE', 19, 'EUR'],
    ['planning', () => importBudget(fixture('planner-rijwoningen-de-akkers.ifc'), 'planning.ifc'), 'BE', 21, 'EUR'],
    ['ONLV', () => importBudget(bytes(buildOnlv(createDefaultSchedule(), [
      makeCostItem({ id: 'h', rowType: 'chapter', code: '01', description: 'Rohbau' }), line(500, { parentId: 'h', depth: 1, code: '0101' }),
    ]).xml), 'lv.onlv'), 'AT', 20, 'EUR'],
    ['IFC cost file', () => importBudget(bytes(generateIfcCostFile(createDefaultSchedule(), recalculateItems([line()]))), 'kosten.ifc'), 'BE', 21, 'EUR'],
  ];

  it.each(formats)('%s', async (_name, read, country, high, currency) => {
    const result = await read();
    const direct = estimateTotals(recalculateItems(result.items.filter(i => !isTail(i)))).excl;
    const ids = result.items.filter(i => !isTail(i)).map(i => i.id);
    const complete = prepareImport(result);
    openImportResult(complete, 'import');
    expect(tail().some(isMarkupRow)).toBe(true);
    expect(tail().filter(isMarkupRow).every(i => i.staartPercentage === 0)).toBe(true);
    expect(rate('staart_btw')).toBe(high);
    expect(tail().filter(i => i.rowType === 'staart_afronding')).toHaveLength(1);
    expect(store().schedule).toMatchObject({ country, currency, uitvoeringskosten: 0, algemeneKosten: 0, winstRisico: 0 });
    expect(estimateTotals(store().items).excl).toBeCloseTo(direct, 6);
    expect(store().items.filter(i => !isTail(i)).map(i => i.id)).toEqual(ids);
    expect(complete.warnings[complete.warnings.length - 1]).toContain('This file has no markups. They are added at 0 %.');
    expect(complete.warnings[complete.warnings.length - 1]).toContain(`${high} % added`);
    // Once is enough: opening a prepared import adds nothing.
    expect(prepareImport(complete)).toEqual(complete);
  });

  it('keeps the currency of the file, and takes that of the country when it names none', () => {
    setCountryDetector(() => 'PL');
    openImportResult(file([line()], { currency: 'USD' }), 'usd');
    expect(store().schedule).toMatchObject({ country: 'PL', currency: 'USD' });
    openImportResult(file([line()]), 'none');
    expect(store().schedule).toMatchObject({ country: 'PL', currency: 'PLN', priceCountry: 'PL' });
  });

  it('DNC: the percentages of the file are real rows and count, each on the amount above it', () => {
    const read = buildDncImport({ KK: [{ CODE2: '1', TITEL: 'Deur', HOEV1: '1', EENH: 'st', TOTAAL: '1000', TOT1: '0', TOT2: '1000', TOT4: '0' }], KU: [], VU: [],
      VT: [{ OMSCHRIJF: 'Algemene Kosten', WAARDE: '7.00' }, { OMSCHRIJF: 'Winst en risico', WAARDE: '4.00' }] }, { projectName: 'T' });
    const complete = prepareImport({ ...read, format: 'dnc' });
    openImportResult(complete, 'dnc');
    expect(rows()).toEqual([['staart_ak', 7], ['staart_wr', 4], ['staart_btw_laag', 9], ['staart_btw', 21], ['staart_afronding', null]]);
    expect(estimateTotals(store().items).excl).toBeCloseTo(1000 * 1.07 * 1.04, 6);
    expect(store().schedule).toMatchObject({ algemeneKosten: 7, winstRisico: 4 });
    expect(complete.warnings.join(' ')).not.toContain('no markups');
  });
});

describe('a file with part of a tail', () => {
  const complete = (items: CostItem[], format?: string, country: string | null = 'NL') => completeTail(file(items, {}, format), country, 'en');
  const markup = (pct = 5) => ({ ...makeStaartItem('staart_ak', 'Overheads', pct, 1), staartBasis: 'kostprijs' as const });

  it('markups without tax: adds tax and rounding, leaves the markups as they are', () => {
    const own = [markup(), makeStaartItem('staart_wr', 'Profit', 3, 2)];
    const { items, warnings } = complete([line(), ...own], 'bascalc');
    expect(rows(items)).toEqual([['staart_ak', 5], ['staart_wr', 3], ['staart_btw_laag', 9], ['staart_btw', 21], ['staart_afronding', null]]);
    expect(tail(items).slice(0, 2).map(i => [i.id, i.staartBasis])).toEqual([[own[0].id, 'kostprijs'], [own[1].id, undefined]]);
    expect(warnings).toEqual(['Btw: 21 % added. Set it to 0 if the prices already include it.']);
  });

  it('a target amount for rounding stays, and tax goes above it', () => {
    const rounding = { ...makeStaartItem('staart_afronding', 'Rounding', null, 3), staartDoelbedrag: 1100 };
    const { items } = complete([line(), markup(), rounding], 'bascalc');
    expect(rows(items).map(([type]) => type)).toEqual(['staart_ak', 'staart_btw_laag', 'staart_btw', 'staart_afronding']);
    expect(estimateTotals(recalculateItems(items))).toMatchObject({ excl: 1100, vat: 231 });
  });

  it('tax without markups: keeps rate and caption, adds markups at 0 % above it', () => {
    const { items, warnings } = complete([line(), makeStaartItem('staart_btw', 'My tax', 17, 1)]);
    expect(rate('staart_btw', items)).toBe(17);
    expect(tail(items).find(i => i.rowType === 'staart_btw')?.description).toBe('My tax');
    expect(isMarkupRow(tail(items)[0])).toBe(true);
    expect(rate('staart_btw_laag', items)).toBeUndefined();
    expect(warnings).toEqual(['This file has no markups. They are added at 0 %.']);
  });

  it('tax at 0 % stays, and a complete tail does not change', () => {
    const whole = [line(), markup(), makeStaartItem('staart_btw', 'IVA:', 0, 2), makeStaartItem('staart_afronding', 'Redondeo', null, 3)];
    const result = complete(whole, 'bc3', 'ES');
    expect(result.items.map(i => i.id)).toEqual(whole.map(i => i.id));
    expect(result.warnings).toEqual([]);
  });

  it('lines marked low get a low row, so they are taxed', () => {
    const { items } = complete([line(1000, { btwTarief: 'laag' }), markup(0), makeStaartItem('staart_btw', 'Btw', 21, 2)]);
    expect(rate('staart_btw_laag', items)).toBe(9);
    expect(estimateTotals(recalculateItems(items)).vat).toBeCloseTo(90, 6);
    // A country without a reduced rate: the rate of the file, not nothing.
    const german = complete([line(1000, { btwTarief: 'laag' }), markup(0), makeStaartItem('staart_btw', 'USt', 19, 2)], 'gaeb').items;
    expect(estimateTotals(recalculateItems(german)).vat).toBeCloseTo(190, 6);
  });
});

describe('a country without a known rate', () => {
  it.each(['US', 'CA', 'IN', 'BR'])('%s: 0 %% tax in a new estimate and in an import, never 21 %%', (country) => {
    const { items } = withCountryDefaults(createDefaultSchedule(), createDefaultItems(), country, 'en');
    expect([rate('staart_btw', items), rate('staart_btw_laag', items)]).toEqual([0, 0]);
    const imported = completeTail(file([line()]), country, 'en');
    expect([rate('staart_btw', imported.items), rate('staart_btw_laag', imported.items)]).toEqual([0, 0]);
    expect(imported.warnings[0]).toContain('0 %. No standard rate is known for this country.');
  });
});

describe('what does not get rows', () => {
  it('an estimate of Calc without markups opens as it was saved', async () => {
    const json = serializeProject(createDefaultSchedule(), recalculateItems([line()]));
    openProjectJson(json, 'eigen');
    expect(tail()).toEqual([]);
    // Also through the import API (embedding, commands), under any name.
    openImportResult(await importBudget(bytes(json), 'eigen.json'), 'eigen');
    expect(tail()).toEqual([]);
  });

  it('the raw result of an importer, which comparing offers uses', async () => {
    expect(tail((await importBudget(bytes(CSV), 'offerte.csv')).items)).toEqual([]);
    expect(tail((await importBudget(bytes(XPWE), 'casa.xpwe')).items)).toEqual([]);
  });
});

describe('back to the source file', () => {
  it.each([['xpwe', XPWE, 'casa.xpwe'], ['xc4', XC4, 'dum.xc4']] as const)('%s: byte for byte when nothing changed, and refuses a real markup', async (format, source, name) => {
    openImportResult(await importBudget(bytes(source), name), name);
    expect(tail().length).toBeGreaterThan(0);
    expect(exportXmlBudget(store().schedule, store().items, format)).toEqual({ text: source, warnings: [] });
    // The converter's table has no markups either.
    expect(() => exportBudgetTable({ schedule: store().schedule, items: store().items } as never, 'csv')).not.toThrow();

    // Tax is not in the file, so its rate does not matter; a markup would be lost.
    store().updateItem(tail().find(i => i.rowType === 'staart_btw')!.id, 'staartPercentage', 10);
    expect(exportXmlBudget(store().schedule, store().items, format).text).toBe(source);
    store().updateItem(tail().find(isMarkupRow)!.id, 'staartPercentage', 5);
    expect(() => exportXmlBudget(store().schedule, store().items, format)).toThrow('Markups');
  });

  it('ONLV has the Austrian rate, not that of another country', () => {
    const items = recalculateItems([makeCostItem({ id: 'h', rowType: 'chapter', code: '01', description: 'Rohbau' }), line(500, { parentId: 'h', depth: 1 })]);
    const ust = (country: string, pct?: number) => {
      const { items: all, schedule } = completeTail(file(items), country, 'en');
      const edited = pct === undefined ? all : all.map(i => (i.rowType === 'staart_btw' ? { ...i, staartPercentage: pct } : i));
      const { xml, warnings } = buildOnlv({ ...createDefaultSchedule(), ...schedule }, edited);
      expect(warnings.join(' ')).not.toContain('surcharge rows');
      return Number(/<ustsatz>([\d.]+)</.exec(xml)?.[1]);
    };
    expect(ust('NL')).toBe(20);
    expect(ust('AT')).toBe(20);
    expect(ust('NL', 10)).toBe(10); // set by hand
    expect(Number(/<ustsatz>([\d.]+)</.exec(buildOnlv(createDefaultSchedule(), [...items, ...createDefaultItems()]).xml)?.[1])).toBe(20); // no country
  });
});
