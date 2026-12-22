import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { listOwnLibraries, loadOwnLibraries, memoryBackend, setOwnLibraryBackend } from '@/services/pricing/ownLibraries';
import { capturePriceOrigin } from '@/services/pricing/priceUpdates';
import { parseLibraryJson } from '@/services/pricing/libraryJson';
import { activeLibrariesOf, priceCountryOf } from '@/services/pricing/priceLibraries';
import { freshEstimate, modified, refused, run, store } from './commandsHelper';

const catalogue = (price: number) => ({ id: 'owned', version: '2', currency: 'EUR', articles: [{ id: 'brick', code: 'A', description: 'Zebra brick', unit: 'st', priceDate: '2026-10-30', price }] });
/** The same as a library file. */
const libraryFile = (price: number) => {
  const { articles, ...rest } = catalogue(price);
  return { ...rest, resources: articles.map(({ price: defaultUnitPrice, ...article }) => ({ ...article, defaultUnitPrice })) };
};

beforeEach(async () => {
  setOwnLibraryBackend(memoryBackend());
  await loadOwnLibraries();
  freshEstimate();
});

describe('code.* (#236)', () => {
  it('lists, adds and removes codes', async () => {
    expect((await run('code.list', { scheme: 'stabu', search: 'betonwerk' })).codes).toContainEqual({ scheme: 'stabu', code: '21', description: 'Betonwerk' });
    await run('code.add', { scheme: 'stabu', code: ' 99.x ', description: 'Test work' });
    expect(await run('code.list', { search: '99.x' })).toEqual({ total: 1, codes: [{ scheme: 'stabu', code: '99.x', description: 'Test work', own: true }] });
    expect(await refused('code.remove', { scheme: 'nlsfb', code: '99.x' })).toContain('not a code of your own');
    await run('code.remove', { scheme: 'stabu', code: '99.x' });
    expect((await run('code.list', { search: '99.x' })).total).toBe(0);
    expect(modified()).toBe(false);
    expect((await run('code.list', { limit: 3 })).codes).toHaveLength(3);
  });
});

describe('library.* (#236)', () => {
  const add = async () => (await run('library.import', { fileName: 'own.json', content: JSON.stringify({ name: 'Own', ...libraryFile(10) }) })).library.id as string;

  it('imports, uses, renames and removes an own library', async () => {
    const id = await add();
    expect(modified()).toBe(false);
    expect((await run('library.search', { search: 'zebra brick' })).total).toBe(0);
    expect(await run('library.select', { libraryIds: ['country', id] })).toMatchObject({ libraryIds: ['country', id] });
    expect(await run('library.list')).toMatchObject({ libraryIds: ['country', id], libraries: [{ id }] });
    expect(await run('library.search', { search: 'BRICK zebra' })).toMatchObject({ total: 1, articles: [{ code: 'A', unit: 'st', price: 10, currency: 'EUR', priceDate: '2026-10-30' }] });
    await run('library.rename', { id, name: ' Company ' });
    expect((await run('library.list')).libraries).toMatchObject([{ id, name: 'Company' }]);
    await run('library.remove', { id });
    expect(listOwnLibraries()).toEqual([]);
    expect(activeLibrariesOf(store().schedule)).toEqual(['country']);
    for (const [command, params] of [['library.rename', { id, name: 'x' }], ['library.remove', { id }], ['library.import', { fileName: 'a.json', content: '{}', libraryId: id }]] as const) {
      expect(await refused(command, params)).toContain('library.list has the ids');
    }
  });

  it('chooses the country and the libraries in one undo step', async () => {
    const id = await add();
    const country = priceCountryOf(store().schedule), other = country === 'NL' ? 'INT' : 'NL';
    await run('library.select', { priceCountry: other, libraryIds: [id] });
    expect(store().undoStack).toHaveLength(1);
    expect(modified()).toBe(true);
    store().undo();
    expect([priceCountryOf(store().schedule), activeLibrariesOf(store().schedule)]).toEqual([country, ['country']]);
    store().redo();
    expect([priceCountryOf(store().schedule), activeLibrariesOf(store().schedule)]).toEqual([other, [`own:${id}`]]);
    expect(await refused('library.select')).toContain('give libraryIds, priceCountry or both');
    expect(await refused('library.select', { priceCountry: 'DE', libraryIds: ['nope'] })).toContain('there is no library nope');
    expect(await refused('library.select', { priceCountry: 'XX' })).toContain('XX is not a country code');
  });

  it('reads a table with the columns that are given', async () => {
    const file = { fileName: 'list.csv', content: 'a;b;c;d\nX1;Zebra saw;12,50;materieel' };
    const { library } = await run('library.import', { ...file, columnMapping: ['code', 'description', 'price', 'resourceKind'] });
    await run('library.select', { libraryIds: [library.id] });
    expect((await run('library.search', { search: 'zebra saw' })).articles).toMatchObject([{ code: 'X1', price: 12.5, resourceKind: 'equipment' }]);
  });
});

describe('priceUpdate.* (#236)', () => {
  let rowId: string;
  beforeEach(() => {
    store().setSchedule({ currency: 'EUR' });
    const chapter = store().addChapter(null), item = store().addItem(chapter);
    rowId = store().addRegel(item);
    store().updateItems([{ id: rowId, field: 'quantity', value: 3 }, { id: rowId, field: 'normUnitPrice', value: 10 }]);
    const [article] = parseLibraryJson(libraryFile(10));
    useAppStore.setState(state => ({ items: state.items.map(row => row.id === rowId ? { ...row, priceOrigin: capturePriceOrigin(article, state.schedule.currency) } : row) }));
  });
  const price = () => store().items.find(row => row.id === rowId)!.normUnitPrice;

  it('shows what would change, and takes it over in one undo step', async () => {
    const preview = await run('priceUpdate.preview', { catalogue: catalogue(12) });
    expect(preview).toMatchObject({ counts: { changed: 1 }, total: 1, rows: [{ rowId, status: 'changed', before: 10, after: 12 }], chapters: [{ before: 30, after: 36 }] });
    expect(price()).toBe(10);
    expect(await refused('priceUpdate.apply', { proposalId: preview.proposalId, rowIds: ['nope'] })).toContain('priceUpdate.apply: ');
    expect(await run('priceUpdate.apply', { proposalId: preview.proposalId, rowIds: [rowId, rowId] })).toEqual({ changed: 1 });
    expect(price()).toBe(12);
    expect(store().undoStack).toHaveLength(1);
    expect((await run('priceUpdate.preview', { catalogue: catalogue(12) }))).toMatchObject({ counts: { unchanged: 1 }, total: 0, rows: [] });
  });

  it('knows an article also by the id that library.search gives', async () => {
    const { articles: [article], ...rest } = catalogue(12);
    expect((await run('priceUpdate.preview', { catalogue: { ...rest, articles: [{ ...article, id: 'owned:brick' }] } })).counts).toEqual({ changed: 1 });
  });

  it('stays valid while the person looks around, not when a row changes', async () => {
    const chapter = store().items.find(row => row.rowType === 'chapter')!.id;
    const first = await run('priceUpdate.preview', { catalogue: catalogue(12) });
    store().toggleCollapse(chapter);
    await run('priceUpdate.apply', { proposalId: first.proposalId, rowIds: [rowId] });
    const second = await run('priceUpdate.preview', { catalogue: catalogue(14) });
    store().updateItem(rowId, 'quantity', 4);
    expect(await refused('priceUpdate.apply', { proposalId: second.proposalId, rowIds: [rowId] })).toContain('The estimate changed');
  });

  it('says it when no row is linked to an article', async () => {
    freshEstimate();
    expect(await run('priceUpdate.preview', { catalogue: catalogue(12) })).toMatchObject({ total: 0, rows: [], note: expect.stringContaining('row.setArticle') });
  });

  it('says why a price is not taken over, and forgets a dropped preview', async () => {
    store().updateItem(rowId, 'normUnitPrice', 11);
    const { proposalId, rows } = await run('priceUpdate.preview', { catalogue: catalogue(12) });
    expect(rows).toMatchObject([{ status: 'ownPrice' }]);
    await run('priceUpdate.discard', { proposalId });
    expect(await refused('priceUpdate.apply', { proposalId, rowIds: [rowId] })).toContain('Unknown or expired');
    expect(await refused('priceUpdate.preview', { catalogue: { ...catalogue(12), articles: [{ id: 'brick', unit: 'st' }] } })).toContain('price is required');
  });
});
