/** Codes, price libraries and price updates. The libraries and updates run through the commands the screen and the old MCP tools use. */
import type { CodeScheme } from '@/data/codeLibrary';
import { chooseLibraries } from '@/services/pricing/choosePriceCountry';
import { getOwnLibrary, loadOwnLibraries, ownLibrariesLoaded, type OwnLibraryInfo } from '@/services/pricing/ownLibraries';
import { loadOwnPrices } from '@/services/pricing/ownPrices';
import { activeLibrariesOf, COUNTRY_LIBRARY, ENGLISH_LIBRARY, missingOwnLibraries, ownLibraryIdOfKey, ownLibraryKey, priceCountryOf } from '@/services/pricing/priceLibraries';
import type { PriceUpdatePlan, PriceUpdateStatus } from '@/services/pricing/priceUpdates';
import { outsideList, planResourcePrices, pricedResources, type ResourcePriceChange } from '@/services/pricing/resourcePrices';
import { COUNTRY_CODES } from '@/utils/countries';
import { RESOURCE_KIND } from '../rowFields';
import { desktop, fail, filled, matches, pageOf, store, type Handlers } from './common';
import { total } from './markups';

/** Why a price is or is not taken over, in words that say it. */
const STATUS: Record<PriceUpdateStatus, string> = {
  changed: 'changed', unchanged: 'unchanged', unmatched: 'notInLibrary', ambiguous: 'twiceInLibrary', override: 'ownPrice', inactive: 'otherVariant',
  unit: 'otherUnit', currency: 'otherCurrency', 'missing-price': 'noPrice', tariff: 'hourlyRate',
};

async function ownLibrary(id: string): Promise<void> {
  if (!ownLibrariesLoaded()) await loadOwnLibraries();
  if (!getOwnLibrary(id)) fail(`there is no own library ${id}; library.list has the ids.`);
}

/** The columns of a price list that have another name in the app. */
const COLUMN: Record<string, string> = { price: 'unitPrice', resourceKind: 'type' };

/** What the estimate uses, by the id of a library; the app keeps own ones as own:<id>. */
const libraryChoice = () => {
  const { schedule } = store();
  return { priceCountry: priceCountryOf(schedule), libraryIds: activeLibrariesOf(schedule).map(key => ownLibraryIdOfKey(key) ?? key) };
};

interface Catalogue { id: string; version?: string; currency: string; articles: { id: string; price: number }[] }

/** A catalogue as the app reads it. library.search and row.setArticle have the id of an article with its library in front. */
function catalogueFile({ articles, ...catalogue }: Catalogue) {
  const prefix = `${encodeURIComponent(catalogue.id)}:`;
  return { ...catalogue, resources: articles.map(({ id, price, ...article }) => ({ ...article, id: id.startsWith(prefix) ? decodeURIComponent(id.slice(prefix.length)) : id, defaultUnitPrice: price })) };
}

export const priceHandlers: Handlers = {
  'code.list': ({ scheme, search, limit }: { scheme?: CodeScheme; search?: string; limit?: number }) => {
    const { customCodes } = store();
    const found = store().getAllCodes().filter(code => (!scheme || code.scheme === scheme) && matches(search, code.code, code.description));
    const { total, entries } = pageOf(found, { limit });
    return { total, codes: entries.map(code => ({ scheme: code.scheme, code: code.code, description: code.description, ...(customCodes.includes(code) ? { own: true } : {}) })) };
  },

  'code.add': ({ scheme, code, description }: { scheme: CodeScheme; code: string; description: string }) => store().addCustomCode({ scheme, code, description }),

  'code.remove': ({ scheme, code }: { scheme: CodeScheme; code: string }) => {
    const known = code.trim();
    if (!store().customCodes.some(own => own.scheme === scheme && own.code === known)) fail(`${known} is not a code of your own; code.list marks these with own.`);
    store().removeCustomCode(scheme, known);
  },

  'library.list': async () => {
    const { countryLibrary, builtInCountries, libraries } = await desktop('libraries.list');
    return { ...libraryChoice(), builtInLibrary: countryLibrary, builtInCountries, libraries };
  },

  'library.search': async ({ search, limit, offset }: { search?: string; limit?: number; offset?: number }) => {
    if (!ownLibrariesLoaded()) await loadOwnLibraries();
    await loadOwnPrices();
    const { resourceLibrary, schedule } = store();
    const { entries, ...page } = pageOf(resourceLibrary.filter(article => matches(search, article.code, article.description, article.category)), { limit, offset });
    const missing = missingOwnLibraries(schedule);
    return {
      ...page,
      articles: entries.map(article => filled({
        id: article.id, code: article.code, description: article.description, unit: article.unitSupported === false ? article.originalUnit : article.unit,
        price: article.defaultUnitPrice, currency: article.currency, resourceKind: RESOURCE_KIND[article.resourceType], category: article.category,
        priceDate: article.priceDate, source: article.source,
        ...(article.libraryPrice ? { ownPrice: true, libraryPrice: article.libraryPrice.price } : {}),
      })),
      ...(missing.length ? { note: `This estimate also uses libraries that are not on this computer: ${missing.join(', ')}.` } : {}),
    };
  },

  'library.import': async ({ libraryId, columnMapping, ...file }: { libraryId?: string; columnMapping?: string[] }) => {
    if (libraryId !== undefined) await ownLibrary(libraryId);
    return desktop('libraries.import', { ...file, updateId: libraryId, columnMapping: columnMapping?.map(column => COLUMN[column] ?? column) });
  },

  'library.select': async ({ libraryIds, priceCountry }: { libraryIds?: string[]; priceCountry?: string }) => {
    if (!libraryIds && priceCountry === undefined) fail('give libraryIds, priceCountry or both.');
    const { libraries } = await desktop<{ libraries: OwnLibraryInfo[] }>('libraries.list');
    if (!store().activeDocumentId) fail('no estimate is open. file.new opens one.');
    const country = priceCountry?.toUpperCase();
    if (country !== undefined && ![...COUNTRY_CODES, ENGLISH_LIBRARY].includes(country)) fail(`${priceCountry} is not a country code; use the ISO code of two letters, such as NL, or ${ENGLISH_LIBRARY} for the English library.`);
    // A library that the estimate uses and that is not on this computer may stay in the choice.
    const known = [COUNTRY_LIBRARY, ...libraries.map(library => library.id), ...libraryChoice().libraryIds];
    const unknown = libraryIds?.find(id => !known.includes(id));
    if (unknown !== undefined) fail(`there is no library ${unknown}; library.list has the ids.`);
    chooseLibraries(country, libraryIds?.map(id => id === COUNTRY_LIBRARY ? id : ownLibraryKey(id)));
    return libraryChoice();
  },

  'library.rename': async (params: { id: string; name: string }) => {
    await ownLibrary(params.id);
    await desktop('libraries.rename', { id: params.id, name: params.name.trim() });
  },

  'library.remove': async ({ id }: { id: string }) => {
    await ownLibrary(id);
    await desktop('libraries.remove', { id });
  },

  'library.setPrice': async ({ articleId, price }: { articleId: string; price?: number }) => {
    // A null never gets here (checkParams): no price is back to the price of the library.
    if (!store().activeDocumentId) fail('no estimate is open. file.new opens one.');
    if (!ownLibrariesLoaded()) await loadOwnLibraries();
    if (!store().resourceLibrary.some(article => article.id === articleId)) fail(`there is no article ${articleId} in the libraries of this estimate; library.search has the ids.`);
    const { itemId, ...now } = await desktop('libraries.setPrice', { itemId: articleId, price: price ?? null });
    return filled({ articleId: itemId, ...now });
  },

  'library.addArticle': async ({ resourceKind, ...article }: { resourceKind: string; code?: string; description: string; unit: string; price?: number }) => {
    if (!store().activeDocumentId) fail('no estimate is open. file.new opens one.');
    const [resourceType] = Object.entries(RESOURCE_KIND).find(([, kind]) => kind === resourceKind)!;
    const { itemId } = await desktop('libraries.addArticle', { ...article, resourceType });
    return { articleId: itemId };
  },

  'priceUpdate.preview': async ({ catalogue, limit, offset }: { catalogue?: Catalogue; limit?: number; offset?: number }) => {
    if (!catalogue && !ownLibrariesLoaded()) await loadOwnLibraries();
    if (!catalogue) await loadOwnPrices();
    if (!(catalogue ? catalogue.articles : store().resourceLibrary).length) fail('there are no articles to compare with; give a catalogue, or choose a library with library.select.');
    const { proposalId, rows, beforeTotal, afterTotal, chapters } = await desktop<PriceUpdatePlan & { proposalId: string }>('pricing.preview', catalogue ? { catalogue: catalogueFile(catalogue) } : {});
    const counts: Record<string, number> = {};
    for (const { status } of rows) counts[STATUS[status]] = (counts[STATUS[status]] ?? 0) + 1;
    const { entries, ...page } = pageOf(rows.filter(row => row.status !== 'unchanged'), { limit, offset });
    return {
      proposalId, counts,
      totalWithVat: { before: beforeTotal, after: afterTotal },
      chapters: chapters.filter(chapter => chapter.before !== chapter.after),
      ...page,
      rows: entries.map(({ status, itemId, description, before, after, article }) =>
        filled({ rowId: itemId, description, status: STATUS[status], before, after, priceDate: article?.priceDate, source: article?.source })),
      ...(rows.length ? {} : { note: 'No row has a price from an article; row.setArticle gives a resource one.' }),
    };
  },

  'priceUpdate.apply': async ({ proposalId, rowIds }: { proposalId: string; rowIds: string[] }) => {
    const itemIds = [...new Set(rowIds)];
    await desktop('pricing.apply', { proposalId, itemIds });
    return { changed: itemIds.length };
  },

  'priceUpdate.discard': async ({ proposalId }: { proposalId: string }) => { await desktop('pricing.discard', { proposalId }); },

  'resourcePrice.list': ({ search, limit, offset }: { search?: string; limit?: number; offset?: number }) => {
    const { items, schedule } = store();
    const { resources, wageLines } = pricedResources(items, schedule);
    const { entries, ...page } = pageOf(resources.filter(resource => matches(search, resource.code, resource.description)), { limit, offset });
    return {
      ...page,
      resources: entries.map(({ id, resourceType, code, description, unit, price, quantity, rowIds }) => ({
        id, ...filled({ resourceKind: resourceType && RESOURCE_KIND[resourceType], code, description }), unit, price, quantity, rowCount: rowIds.length,
      })),
      ...(wageLines ? { note: `${wageLines} rows with only a wage and no price are not here; project.setLabourRates changes the rates of the groups, row.set a rate or price on a row.` } : {}),
    };
  },

  'resourcePrice.set': ({ changes = [], otherPricesFactor = 1, wages = true }: { changes?: ResourcePriceChange[]; otherPricesFactor?: number; wages?: boolean }) => {
    if (!changes.length && otherPricesFactor === 1) fail('give changes, otherPricesFactor or both.');
    if (new Set(changes.map(({ id }) => id)).size < changes.length) fail('the same id is in changes twice.');
    const { items, schedule } = store();
    const { patches, skippedRowIds, unknownIds } = planResourcePrices(items, schedule, changes);
    if (changes.length && unknownIds.length === changes.length) fail('no row has this resource with this price any more; resourcePrice.list has the ids as they are now.');
    const before = total();
    const scope = outsideList(items, schedule, wages);
    store().updateItems(patches);
    if (otherPricesFactor !== 1) store().scaleAllPrices(otherPricesFactor, scope);
    return {
      changed: patches.length, ...(skippedRowIds.length ? { skippedRowIds } : {}), ...(unknownIds.length ? { unknownIds } : {}),
      totalWithoutVat: { before, after: total() },
    };
  },
};
