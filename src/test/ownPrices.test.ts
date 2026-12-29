import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CostItem, ResourceLibraryItem } from '@/types/costModel';
import { getOwnLibrary, indexedDbBackend, loadOwnLibraries, memoryBackend, ownLibraryItems, removeOwnLibrary, saveOwnLibrary, setOwnLibraryBackend } from '@/services/pricing/ownLibraries';
import { prepareOwnLibrary } from '@/services/pricing/ownLibraryImport';
import {
  addOwnArticle, clearOwnPrice, getOwnPrice, isOwnArticle, listOwnPrices, loadOwnPrices, OWN_ARTICLES_ID, ownPricesLoadError,
  removeOwnArticle, setOwnDetails, setOwnPrice, setOwnPriceBackend, subscribeOwnPrices, withOwnPrices, type OwnPrice, type OwnRecord,
} from '@/services/pricing/ownPrices';
import { ENGLISH_CATALOGUE_ID, libraryForFile, ownLibraryKey } from '@/services/pricing/priceLibraries';
import { activateOwnLibrary, choosePriceCountry, setActiveLibraries } from '@/services/pricing/choosePriceCountry';
import { applyPriceUpdateRows, previewPriceUpdates } from '@/services/pricing/priceUpdates';
import { serializeActiveDocument } from '@/services/file/documentSnapshot';
import { deserializeProject } from '@/services/file/fileService';
import { executeDesktopCommand } from '@/services/mcp/desktopCommand';
import { freshEstimate, refused, run, store } from './commandsHelper';

const list = (price: number, version = '1') => JSON.stringify({ id: 'rates', name: 'Rates', version, currency: 'EUR', resources: [
  { id: 'A', code: 'A', description: 'Zebra brick', unit: 'st', resourceType: 'materiaal', category: 'Bricks', defaultUnitPrice: price, source: 'List', priceDate: '2026-01-01' },
] });
const install = async (price: number, version?: string) => saveOwnLibrary(prepareOwnLibrary('rates.json', list(price, version), version ? { updateId: 'rates' } : {}).library);
const BRICK = 'rates:A';
const article = (id: string): ResourceLibraryItem => store().resourceLibrary.find(item => item.id === id)!;
const setCurrency = (currency: string) => store().setSchedule({ currency });

let prices: ReturnType<typeof memoryBackend<OwnRecord>>;
const stored = async () => (await prices.loadAll() as { libraries: OwnRecord[] }).libraries;
beforeEach(async () => {
  prices = memoryBackend<OwnRecord>();
  setOwnLibraryBackend(memoryBackend());
  setOwnPriceBackend(prices);
  await Promise.all([loadOwnLibraries(), loadOwnPrices()]);
  freshEstimate();
  setCurrency('EUR');
  store().setResourceLibrary([]);
  await install(10);
  setActiveLibraries(['country', ownLibraryKey('rates')]);
});

/** A resource with this article, as the library window puts it in. */
async function insert(articleId: string): Promise<string> {
  const chapter = store().addChapter(null), post = store().addItem(chapter), id = store().addRegel(post);
  store().updateItem(id, 'quantity', 2);
  await run('row.setArticle', { id, articleId });
  return id;
}
const row = (id: string): CostItem => store().items.find(item => item.id === id)!;
const statusOf = (id: string) => previewPriceUpdates(store().items, store().schedule, store().resourceLibrary).rows.find(r => r.itemId === id)!.status;

describe('an own price over a library article', () => {
  it('shows in the list with what the library says, and goes back when it is cleared', async () => {
    const before = article(BRICK);
    await setOwnPrice(BRICK, 'EUR', 12.345678);
    expect(article(BRICK)).toMatchObject({ defaultUnitPrice: 12.345678, currency: 'EUR', source: 'own price', libraryPrice: { price: 10, currency: 'EUR', priceDate: '2026-01-01', source: 'List' } });
    expect(article(BRICK).priceDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await setOwnPrice(BRICK, 'EUR', 0);
    expect(article(BRICK)).toMatchObject({ defaultUnitPrice: 0, libraryPrice: { price: 10 } });
    await clearOwnPrice(BRICK, 'EUR');
    expect(article(BRICK)).toEqual(before);
    expect(article(BRICK)).not.toHaveProperty('libraryPrice');
    expect(prices.stored).toEqual([]);
  });

  it('refuses what is no price', async () => {
    for (const wrong of [-1, NaN, Infinity]) await expect(setOwnPrice(BRICK, 'EUR', wrong)).rejects.toThrow('0 or more');
    expect(listOwnPrices()).toEqual([]);
  });

  it('is for one currency, and follows the currency of the estimate', async () => {
    await setOwnPrice(BRICK, 'EUR', 11);
    await setOwnPrice(BRICK, 'USD', 13);
    expect(article(BRICK).defaultUnitPrice).toBe(11);
    setCurrency('USD');
    expect(article(BRICK)).toMatchObject({ defaultUnitPrice: 13, currency: 'USD', libraryPrice: { price: 10, currency: 'EUR' } });
    setCurrency('GBP');
    expect(article(BRICK)).toMatchObject({ defaultUnitPrice: 10, currency: 'EUR' });
    expect(article(BRICK).libraryPrice).toBeUndefined();
  });

  it('stays with a new version of the list, which changes only the library price', async () => {
    await setOwnPrice(BRICK, 'EUR', 11);
    await install(20, '2');
    expect(article(BRICK)).toMatchObject({ catalogueVersion: '2', defaultUnitPrice: 11, libraryPrice: { price: 20 } });
    await clearOwnPrice(BRICK, 'EUR');
    expect(article(BRICK).defaultUnitPrice).toBe(20);
  });

  it('lies once over a loose article, and keeps no old price', async () => {
    store().setResourceLibrary([...store().resourceLibrary, { id: 'loose', code: 'L', description: 'Loose', unit: 'st', resourceType: 'overig', defaultUnitPrice: 5, category: '' }]);
    await setOwnPrice('loose', 'EUR', 6);
    choosePriceCountry('INT');
    await setOwnPrice('loose', 'EUR', 7);
    choosePriceCountry('NL');
    expect(article('loose')).toMatchObject({ defaultUnitPrice: 7, libraryPrice: { price: 5 } });
    await clearOwnPrice('loose', 'EUR');
    expect(article('loose').defaultUnitPrice).toBe(5);
    expect(article('loose').libraryPrice).toBeUndefined();
  });

  it('gives the same list back when nothing changes', async () => {
    await setOwnPrice(BRICK, 'EUR', 11);
    const { resourceLibrary } = store();
    expect(withOwnPrices(resourceLibrary, 'EUR')).toBe(resourceLibrary);
  });
});

describe('where own prices are kept', () => {
  it('is read again after a restart, on the web too', async () => {
    const web = indexedDbBackend<OwnPrice>('test-own-prices');
    setOwnPriceBackend(web);
    await Promise.all([setOwnPrice(BRICK, 'EUR', 1), setOwnPrice(BRICK, 'USD', 2), setOwnPrice(BRICK, 'EUR', 3)]);
    setOwnPriceBackend(web);
    expect(article(BRICK).defaultUnitPrice).toBe(10);
    await loadOwnPrices();
    expect(listOwnPrices()).toHaveLength(2);
    expect(getOwnPrice(BRICK, 'EUR')?.price).toBe(3);
    expect(article(BRICK).defaultUnitPrice).toBe(3);
  });

  it('is never written over when it cannot be read', async () => {
    const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const put = vi.fn(async () => {}), broken = { loadAll: async () => { throw Error('damaged'); }, put, remove: put };
    setOwnPriceBackend(broken);
    await loadOwnPrices();
    expect(ownPricesLoadError()).toBe('damaged');
    await expect(setOwnPrice(BRICK, 'EUR', 1)).rejects.toThrow('damaged');
    await expect(clearOwnPrice(BRICK, 'EUR')).rejects.toThrow('damaged');
    expect(put).not.toHaveBeenCalled();
    expect(article(BRICK).defaultUnitPrice).toBe(10);
    quiet.mockRestore();
  });

  it('shows nothing that could not be saved, and tells listeners once per change', async () => {
    const heard = vi.fn(), stop = subscribeOwnPrices(heard);
    await setOwnPrice(BRICK, 'EUR', 11);
    expect(heard).toHaveBeenCalledTimes(1);
    prices.put = async () => { throw Error('disk full'); };
    await expect(setOwnPrice(BRICK, 'EUR', 12)).rejects.toThrow('disk full');
    expect(article(BRICK).defaultUnitPrice).toBe(11);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });

  it('may be read and written by the desktop app', () => {
    const scope = readFileSync(join(process.cwd(), 'src-tauri/capabilities/default.json'), 'utf8');
    expect(scope).toContain('"$APPDATA/own-prices.json"');
    expect(scope).toContain('"$APPDATA/own-prices.json.bak"');
  });
});

describe('own articles', () => {
  const pump = { code: 'P', description: 'Pump', resourceType: 'materieel' as const, unit: 'st', price: 40 };

  it('are an own library like any other', async () => {
    const id = await addOwnArticle(pump, 'EUR');
    expect(id).toMatch(/^own-articles:\d+$/);
    expect(article(id)).toBeUndefined();
    activateOwnLibrary(OWN_ARTICLES_ID);
    expect(article(id)).toMatchObject({ catalogueId: OWN_ARTICLES_ID, code: 'P', defaultUnitPrice: 40, currency: 'EUR', unit: 'st', resourceType: 'materieel' });
    expect(article(id).libraryPrice).toBeUndefined();
    expect(isOwnArticle(article(id))).toBe(true);
    expect(isOwnArticle(article(BRICK))).toBe(false);
    await setOwnPrice(id, 'EUR', 45);
    expect(article(id)).toMatchObject({ defaultUnitPrice: 45, libraryPrice: { price: 40 } });
    await expect(addOwnArticle({ ...pump, description: ' ' }, 'EUR')).rejects.toThrow('description');
  });

  it('never give a number out twice', async () => {
    const ids = await Promise.all([1, 2, 3].map(() => addOwnArticle(pump, 'EUR')));
    expect(getOwnLibrary(OWN_ARTICLES_ID)?.count).toBe(3);
    await setOwnPrice(ids[2], 'EUR', 1);
    await removeOwnArticle(ids[2]);
    expect(ownLibraryItems(OWN_ARTICLES_ID)?.map(item => item.id)).toEqual(ids.slice(0, 2));
    expect(listOwnPrices()).toEqual([]);
    ids.push(await addOwnArticle(pump, 'EUR'));
    await removeOwnLibrary(OWN_ARTICLES_ID);
    ids.push(await addOwnArticle(pump, 'EUR'));
    expect(new Set(ids).size).toBe(5);
  });
});

describe('price updates', () => {
  it('offer the own price, and then the library price again', async () => {
    const id = await insert(BRICK);
    expect(statusOf(id)).toBe('unchanged');
    await setOwnPrice(BRICK, 'EUR', 12);
    expect(row(id).normUnitPrice).toBe(10);
    const { proposalId, rows } = await run('priceUpdate.preview');
    expect(rows).toMatchObject([{ rowId: id, status: 'changed', before: 10, after: 12 }]);
    await run('priceUpdate.apply', { proposalId, rowIds: [id] });
    expect(row(id)).toMatchObject({ normUnitPrice: 12, total: 24, priceOrigin: { itemId: BRICK, price: 12, currency: 'EUR', source: 'own price' } });
    expect(statusOf(id)).toBe('unchanged');
    await clearOwnPrice(BRICK, 'EUR');
    expect(statusOf(id)).toBe('changed');
  });

  it('work with the English library, also for a row that is still without a price', async () => {
    choosePriceCountry('INT');
    const english = store().resourceLibrary.find(item => item.catalogueId === ENGLISH_CATALOGUE_ID)!;
    const id = await insert(english.id);
    expect(row(id).normUnitPrice).toBeNull();
    expect(statusOf(id)).toBe('unmatched');
    await setOwnPrice(english.id, 'EUR', 30);
    expect(statusOf(id)).toBe('changed');
    const { rows } = previewPriceUpdates(store().items, store().schedule, store().resourceLibrary);
    const updated = applyPriceUpdateRows(store().items, store().schedule, rows, [id]).find(item => item.id === id)!;
    expect(updated).toMatchObject({ normUnitPrice: 30, total: 60, priceOrigin: { itemId: english.id, price: 30 } });
    // A price typed in the row itself is not taken away.
    store().updateItem(id, 'normUnitPrice', 99);
    expect(statusOf(id)).toBe('unmatched');
    const second = await insert(english.id);
    await setOwnPrice(english.id, 'EUR', 31);
    expect(statusOf(second)).toBe('changed');
  });
});

describe('another type or unit for a library article', () => {
  it('is laid over it next to an own price, in every currency, and comes back after a restart', async () => {
    const before = article(BRICK);
    await Promise.all([setOwnDetails(article(BRICK), { unit: 'pallet' }), setOwnDetails(article(BRICK), { resourceType: 'materieel' }), setOwnPrice(BRICK, 'EUR', 12)]);
    expect(article(BRICK)).toMatchObject({ unit: 'pallet', resourceType: 'materieel', defaultUnitPrice: 12, libraryDetails: { unit: 'st', resourceType: 'materiaal' }, libraryPrice: { price: 10 } });
    expect(listOwnPrices()).toHaveLength(1);
    setOwnPriceBackend(prices);
    expect(article(BRICK)).toEqual(before);
    await loadOwnPrices();
    expect(article(BRICK)).toMatchObject({ unit: 'pallet', defaultUnitPrice: 12 });
    setCurrency('USD');
    expect(article(BRICK)).toMatchObject({ unit: 'pallet', defaultUnitPrice: 10 });
    setCurrency('EUR');
    expect(withOwnPrices(store().resourceLibrary, 'EUR')).toBe(store().resourceLibrary);
    await clearOwnPrice(BRICK, 'EUR');
    await setOwnDetails(article(BRICK), { unit: 'st', resourceType: 'materiaal' });
    expect(article(BRICK)).toEqual(before);
    expect(await stored()).toEqual([]);
  });

  it('stays with a new version of the list, and never goes into a file as the library', async () => {
    await setOwnDetails(article(BRICK), { unit: 'pallet' });
    await install(20, '2');
    expect(article(BRICK)).toMatchObject({ catalogueVersion: '2', unit: 'pallet', defaultUnitPrice: 20 });
    expect(libraryForFile(store().resourceLibrary).find(item => item.id === BRICK) ?? { unit: 'st' }).toMatchObject({ unit: 'st' });
    const id = await insert(BRICK);
    expect(row(id)).toMatchObject({ unit: 'pallet', normUnitPrice: 20 });
    expect(serializeActiveDocument(store())).not.toContain('libraryDetails');
    expect(statusOf(id)).toBe('unchanged');
  });

  it('leaves the price of a row in the old unit alone', async () => {
    const id = await insert(BRICK);
    await setOwnDetails(article(BRICK), { unit: 'pallet' });
    await setOwnPrice(BRICK, 'EUR', 500);
    expect(statusOf(id)).toBe('unit');
  });

  it('goes with an own article that is removed', async () => {
    const id = await addOwnArticle({ code: '', description: 'Bead', resourceType: 'materiaal', unit: 'm', price: 1 }, 'EUR');
    activateOwnLibrary(OWN_ARTICLES_ID);
    await setOwnDetails(article(id), { unit: 'rol' });
    await setOwnPrice(id, 'EUR', 2);
    await removeOwnArticle(id);
    expect(await stored()).toEqual([]);
  });
});

describe('files', () => {
  it('keep the price of the row, and nothing about the library of this computer', async () => {
    await setOwnPrice(BRICK, 'EUR', 12);
    const id = await insert(BRICK);
    const text = serializeActiveDocument(store());
    expect(text).not.toContain('libraryPrice');
    const reopened = deserializeProject(text);
    expect(reopened.items.find(item => item.id === id)).toMatchObject({ normUnitPrice: 12, priceOrigin: { itemId: BRICK, price: 12 } });
    await executeDesktopCommand('openProject', { json: text, fileName: 'again.ifcCalc' });
    expect(store().resourceLibrary.filter(item => item.id === BRICK)).toMatchObject([{ defaultUnitPrice: 12, libraryPrice: { price: 10 } }]);
    expect(statusOf(id)).toBe('unchanged');
  });

  it('have the prices of the library itself when the whole library goes along, and never the English one', async () => {
    await setOwnPrice(BRICK, 'EUR', 12);
    expect(libraryForFile(store().resourceLibrary).find(item => item.id === BRICK)).toMatchObject({ defaultUnitPrice: 10, source: 'List' });
    choosePriceCountry('INT');
    const english = store().resourceLibrary.find(item => item.catalogueId === ENGLISH_CATALOGUE_ID)!;
    await setOwnPrice(english.id, 'EUR', 30);
    await insert(english.id);
    const { resourceLibrary } = JSON.parse(serializeActiveDocument(store())) as { resourceLibrary: ResourceLibraryItem[] };
    expect(resourceLibrary.some(item => item.catalogueId === ENGLISH_CATALOGUE_ID)).toBe(false);
  });
});

describe('commands', () => {
  it('set and clear an own price', async () => {
    expect(await run('library.setPrice', { articleId: BRICK, price: 15 })).toEqual({ articleId: BRICK, price: 15, currency: 'EUR', libraryPrice: 10 });
    expect((await run('library.search', { search: 'zebra' })).articles).toMatchObject([{ price: 15, ownPrice: true, libraryPrice: 10 }]);
    expect(await run('library.setPrice', { articleId: BRICK, price: null })).toEqual({ articleId: BRICK, price: 10, currency: 'EUR' });
    expect(await refused('library.setPrice', { articleId: 'nothing', price: 1 })).toContain('library.search has the ids');
    await refused('library.setPrice', { articleId: BRICK, price: -1 });
    await expect(executeDesktopCommand('libraries.setPrice', { itemId: BRICK })).rejects.toThrow('price is required');
  });

  it('add an own article and use it', async () => {
    const { articleId } = await run('library.addArticle', { description: 'Zebra pump', resourceKind: 'equipment', unit: 'st', price: 40 });
    expect(article(articleId)).toMatchObject({ description: 'Zebra pump', resourceType: 'materieel', defaultUnitPrice: 40 });
    expect((await run('library.list')).libraryIds).toContain(OWN_ARTICLES_ID);
    const id = await insert(articleId);
    expect(row(id)).toMatchObject({ normUnitPrice: 40, total: 80 });
  });
});
