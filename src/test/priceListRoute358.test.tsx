import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { changeLanguage } from '@/i18n/config';
import { ResourcePicker } from '@/components/library/ResourcePicker';
import { askLibraryColumnMapping } from '@/components/library/askLibraryColumnMapping';
import { useAppStore } from '@/state/appStore';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { calcIfcxToProject } from '@/services/ifcx/readProject';
import { projectToIfcx } from '@/services/ifcx/writeProject';
import { installOwnLibrary, ownLibraryImportedMessage } from '@/services/pricing/installOwnLibrary';
import { memoryBackend, ownLibraryItems, loadOwnLibraries, setOwnLibraryBackend } from '@/services/pricing/ownLibraries';
import { prepareOwnLibrary, prepareOwnLibraryFromTable, type PrepareOptions } from '@/services/pricing/ownLibraryImport';
import { applyPriceUpdateRows, previewPriceUpdates } from '@/services/pricing/priceUpdates';

// The whole way of a price list, for every kind of file: import, add an article,
// save, open again, import the next version and apply its prices. Each report
// so far (#127, #203, #218, #339, #358) was about the step after the last fix.

const FILES: Record<string, { file: string; content: (price: string) => string; unit: string; first?: number }> = {
  'supplier XML': { file: 'lijst.xml', unit: 'm', content: price => `<L>${['A1', 'A2'].map(c => `<Artikel><Artikelnummer>${c}</Artikelnummer><Omschrijving>lat ${c}</Omschrijving><Eenheid>MTR</Eenheid><Nettoprijs>${price}</Nettoprijs></Artikel>`).join('')}</L>` },
  'CSV with an unknown unit': { file: 'lijst.csv', unit: 'ROL', content: price => `Artikelnummer;Omschrijving;Eenheid;Prijs\nA1;folie;ROL;${price}\nA2;tape;ROL;op aanvraag\n` },
  ZSX: { file: 'lijst.zsx', unit: 'ROL', content: price => `<Middelen><Middel code="A1" naam="folie" type="materiaal"><Eenheid>ROL</Eenheid><Prijs>${price}</Prijs></Middel></Middelen>` },
  BMEcat: { file: 'lijst.bmecat', unit: 'm', content: price => `<BMECAT><T_NEW_CATALOG><ARTICLE><SUPPLIER_AID>A1</SUPPLIER_AID><ARTICLE_DETAILS><DESCRIPTION_SHORT>kabel</DESCRIPTION_SHORT></ARTICLE_DETAILS><ARTICLE_ORDER_DETAILS><ORDER_UNIT>MTR</ORDER_UNIT></ARTICLE_ORDER_DETAILS><ARTICLE_PRICE_DETAILS><ARTICLE_PRICE><PRICE_AMOUNT>${price}</PRICE_AMOUNT></ARTICLE_PRICE></ARTICLE_PRICE_DETAILS></ARTICLE></T_NEW_CATALOG></BMECAT>` },
  BC3: { file: 'lijst.bc3', unit: 'm', content: price => `~V|X|FIEBDC-3/2004|X||ANSI|\r\n~K|\\2\\2\\2\\2\\2\\2\\2\\EUR\\|0|\r\n~C|A1|m|cable|${price}|010126|3|\r\n` },
  JSON: { file: 'lijst.json', unit: 'm', content: price => JSON.stringify({ name: 'lijst', currency: 'EUR', resources: [{ code: 'A1', description: 'lat', unit: 'm', resourceType: 'materiaal', defaultUnitPrice: Number(price) }] }) },
};
const csv = (rows: string, options: PrepareOptions = {}) => prepareOwnLibrary('lijst.csv', `Code;Omschrijving;Eenheid;Prijs;Prijs per\n${rows}`, options);
const prices = (p: ReturnType<typeof csv>) => p.items.map(i => i.defaultUnitPrice);

let container: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  await changeLanguage('en');
  Element.prototype.scrollIntoView = vi.fn();
  setOwnLibraryBackend(memoryBackend());
  await loadOwnLibraries();
  const schedule = { ...createDefaultSchedule(), currency: 'EUR' };
  useAppStore.setState({
    schedule, items: [], undoStack: [], redoStack: [], resourceLibrary: [],
    documents: [{ id: 'doc', fileName: 'a.ifcx', filePath: null, isModified: false, items: [], schedule } as never], activeDocumentId: 'doc',
    resourcePickerOpen: true, resourcePickerParentId: null,
  });
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); setOwnLibraryBackend(memoryBackend()); vi.restoreAllMocks(); });

describe.each(Object.entries(FILES))('%s', (_name, { file, content, unit }) => {
  it.each(['.ifcCalc', '.ifcx'])('goes from file to price update, saved as %s', async format => {
    // As the app imports it: the currency of the open estimate when the file has none.
    const options = { currency: 'EUR' };
    await installOwnLibrary(prepareOwnLibrary(file, content('4.25'), options));
    await act(async () => { root.render(<ResourcePicker />); });
    const row = [...container.querySelectorAll<HTMLElement>('.resource-picker-row')].find(r => r.textContent!.includes('A1'))!;
    await act(async () => { row.click(); });
    await act(async () => { container.querySelector<HTMLButtonElement>('.resource-picker-add-btn')!.click(); });

    const { schedule, items } = useAppStore.getState();
    const saved = format === '.ifcx'
      ? calcIfcxToProject(JSON.parse(JSON.stringify(projectToIfcx(deserializeProject(serializeProject(schedule, items))))))!
      : deserializeProject(serializeProject(schedule, items));
    const line = saved.items.find(i => i.rowType === 'regel')!;
    expect(line).toMatchObject({ code: 'A1', unit, normUnitPrice: 4.25 });

    const next = prepareOwnLibrary(file, content('5.50'), { ...options, updateId: 'lijst' });
    await installOwnLibrary(next, { askReplace: false });
    const plan = previewPriceUpdates(saved.items, saved.schedule, ownLibraryItems('lijst')!);
    expect(plan.rows).toMatchObject([{ itemId: line.id, status: 'changed', before: 4.25, after: 5.5 }]);
    const after = applyPriceUpdateRows(saved.items, saved.schedule, plan.rows, [line.id]);
    expect(after.find(i => i.id === line.id)).toMatchObject({ unit, normUnitPrice: 5.5 });
  });
});

describe('a table that is not perfect', () => {
  it('imports the list when some prices are no number, and says which', () => {
    const p = csv('A;lat;m;1,50;\nB;deur;st;op aanvraag;\nC;korting;st;-3,00;\n');
    expect(prices(p)).toEqual([1.5, null, null]);
    expect(p.warnings.join()).toContain('(2): B (op aanvraag), C (-3,00)');
    expect(ownLibraryImportedMessage(p)).toContain('Without a price: 2.');
  });
  it('still refuses a price column without one number', () => {
    expect(() => csv('A;lat;m;goedkoop;\nB;deur;st;duur;\n')).toThrow('row 2: price “goedkoop” is not a number.');
  });
  it('turns a price per 100 into a price per unit', () => {
    expect(prices(csv('A;schroef;st;12,50;100\nB;plug;st;9,00;per 1.000\nC;lat;m;3,00;\nD;deur;st;61,00;ST\nE;clip;st;1,00;3\n')))
      .toEqual([0.125, 0.009, 3, 61, 0.333333]);
  });
  it('reads 1.000 as one when the whole column has three decimals', () => {
    expect(prices(csv('A;schroef;st;12,50;100.000\nB;lat;m;3,00;1.000\n'))).toEqual([0.125, 3]);
  });
  it('names the units it kept', () => {
    expect(ownLibraryImportedMessage(csv('A;folie;ROL;1;\nB;lat;MTR;1;\n'))).toContain('Units kept as written in the file; the price is per that unit: ROL.');
  });
  it('uses the chosen type only where the file does not tell', () => {
    const p = prepareOwnLibrary('t.csv', 'Code;Omschrijving;Type;Categorie\nA;lat;;Hout\nB;kraan;materieel;\nC;ploeg;;MANUREN\nD;leges;overig;\n', { resourceType: 'materiaal' });
    expect(p.items.map(i => i.resourceType)).toEqual(['materiaal', 'materieel', 'arbeid', 'overig']);
    expect((p.library.library.resources as { resourceType?: string }[])[0].resourceType).toBe('materiaal');
  });
});

describe('a code that is used twice', () => {
  const ids = (p: ReturnType<typeof csv>) => Object.fromEntries(p.items.map(i => [i.description, i.id]));
  it('keeps the link per size when the next list has another order', async () => {
    const first = csv('D;deur 830;st;100;\nD;deur 930;st;130;\n');
    expect(ids(first)).toEqual({ 'deur 830': 'lijst:D', 'deur 930': 'lijst:D~2' });
    await installOwnLibrary(first);
    const next = csv('D;deur 930;st;135;\nD;deur 830;st;105;\n', { updateId: 'lijst' });
    expect(ids(next)).toEqual({ 'deur 930': 'lijst:D~2', 'deur 830': 'lijst:D' });
    expect(next.dropped).toEqual([]);
  });
  it('gives a new size a new link, also when the old one is gone', async () => {
    await installOwnLibrary(csv('D;deur 830;st;100;\nD;deur 930;st;130;\n'));
    const next = csv('D;deur 730;st;90;\nD;deur 930;st;135;\n', { updateId: 'lijst' });
    expect(ids(next)).toEqual({ 'deur 730': 'lijst:D~3', 'deur 930': 'lijst:D~2' });
    expect(next.dropped).toEqual(['D']);
  });
});

it('asks for the type and the currency under the columns, material and the estimate currency first', async () => {
  const table = { headers: ['Code', 'Omschrijving'], rows: [['A', 'kraan']], sourceName: 'lijst.csv' };
  let answer!: ReturnType<typeof askLibraryColumnMapping>;
  await act(async () => { answer = askLibraryColumnMapping(table); });
  const [type, currency] = document.querySelectorAll<HTMLSelectElement>('.cmd-extra select');
  expect([type.value, type.selectedOptions[0].textContent, currency.value]).toEqual(['materiaal', 'Material', 'EUR']);
  await act(async () => { type.value = 'materieel'; type.dispatchEvent(new Event('change', { bubbles: true })); });
  await act(async () => { document.querySelector<HTMLButtonElement>('.cmd-btn-primary')!.click(); });
  const choice = (await answer)!;
  expect(choice).toEqual({ columnMapping: ['code', 'description'], resourceType: 'materieel', currency: 'EUR' });
  expect(prepareOwnLibraryFromTable(table, 'lijst.csv', choice)).toMatchObject({ library: { currency: 'EUR' }, items: [{ resourceType: 'materieel', currency: 'EUR' }] });
});
