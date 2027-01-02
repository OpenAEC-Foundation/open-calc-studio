import { useAppStore } from '@/state/appStore';
import type { ResourceType } from '@/types/costModel';
import { uiText } from '@/i18n/uiText';
import { COUNTRY_CODES } from '@/utils/countries';
import { loadOwnLibraries, listOwnLibraries, ownLibrariesLoaded, ownLibraryLoadError, getOwnLibrary, saveOwnLibrary, removeOwnLibrary, renameOwnLibrary } from './ownLibraries';
import { addOwnArticle, clearOwnPrice, loadOwnPrices, OWN_ARTICLES_ID, ownPricesLoadError, setOwnPrice } from './ownPrices';
import { prepareOwnLibraryFile, type LibraryColumnMapping } from './ownLibraryImport';
import { partialLoss } from './installOwnLibrary';
import { activeLibrariesOf, ENGLISH_LIBRARY, libraryOfCountry, priceCountryOf, PRICE_LIBRARY_COUNTRIES, ownLibraryKey } from './priceLibraries';
import { activateOwnLibrary, choosePriceCountry, setActiveLibraries, toggleLibrary } from './choosePriceCountry';

/** Same persistent library operations as the UI, exposed through app_command / calc_run_action. */
export async function libraryCommand(action: string, params: Record<string, unknown>) {
  const allowed: Record<string, string[]> = {
    list: [], import: ['fileName', 'content', 'dataBase64', 'columnMapping', 'updateId', 'replace'],
    select: ['keys', 'country'], rename: ['id', 'name'], remove: ['id'],
    setPrice: ['itemId', 'price'], addArticle: ['code', 'description', 'resourceType', 'unit', 'price'],
  };
  if (!Object.prototype.hasOwnProperty.call(allowed, action) || Object.keys(params).some(k => !allowed[action].includes(k))) throw Error('Unknown library action or parameter.');
  if (!ownLibrariesLoaded() || ownLibraryLoadError() !== null) await loadOwnLibraries();
  if (ownLibraryLoadError() !== null) throw Error('Own library storage could not be read.');
  const state = useAppStore.getState();
  if (action === 'list') {
    const country = priceCountryOf(state.schedule);
    // countryLibrary INT: the English library (English names, no prices), chosen or because the country has none.
    return { country, countryLibrary: libraryOfCountry(country), builtInCountries: PRICE_LIBRARY_COUNTRIES, active: activeLibrariesOf(state.schedule), libraries: listOwnLibraries() };
  }
  if (action === 'import') {
    if (typeof params.fileName !== 'string' || params.fileName.length === 0) throw Error('fileName is required.');
    if ((params.content !== undefined && typeof params.content !== 'string') || (params.dataBase64 !== undefined && typeof params.dataBase64 !== 'string')) throw Error('File content must be a string.');
    if ((typeof params.content === 'string') === (typeof params.dataBase64 === 'string')) throw Error('Provide either content (text) or dataBase64 (Excel, or BC3 in its own character set).');
    if (params.updateId !== undefined && typeof params.updateId !== 'string') throw Error('updateId must be a string.');
    if (params.replace !== undefined && typeof params.replace !== 'boolean') throw Error('replace must be a boolean.');
    if (params.columnMapping !== undefined && (!Array.isArray(params.columnMapping) || params.columnMapping.some(f => typeof f !== 'string'))) throw Error('columnMapping must be an array of field names.');
    const text = (params.content ?? params.dataBase64) as string;
    if (text.length > 64 * 1024 * 1024) throw Error('Library file is too large.');
    const content = typeof params.content === 'string' ? params.content : Uint8Array.from(atob(text), c => c.charCodeAt(0));
    const prepared = await prepareOwnLibraryFile(params.fileName, content, { updateId: params.updateId as string | undefined, columnMapping: params.columnMapping as LibraryColumnMapping | undefined, currency: getOwnLibrary((params.updateId as string | undefined) ?? '')?.currency ?? (state.activeDocumentId ? state.schedule.currency : undefined) });
    if (prepared.replaces && params.replace !== true) throw Error(`Library already exists. Review the update, then explicitly pass replace: true. ${partialLoss(prepared)}`.trim());
    await saveOwnLibrary(prepared.library);
    return { library: listOwnLibraries().find(l => l.id === prepared.library.id), dropped: prepared.dropped, duplicates: prepared.duplicates, warnings: prepared.warnings };
  }
  if (action === 'select') {
    if (!state.activeDocumentId) throw Error('Open an estimate first.');
    if (params.country !== undefined && (typeof params.country !== 'string' || ![...COUNTRY_CODES, ENGLISH_LIBRARY].includes(params.country.toUpperCase()))) throw Error('Unknown country code (ISO 3166-1 alpha-2, or INT for the English library).');
    const known = new Set(['country', ...listOwnLibraries().map(l => ownLibraryKey(l.id))]);
    if (params.keys !== undefined && (!Array.isArray(params.keys) || params.keys.some(k => typeof k !== 'string' || !known.has(k)))) throw Error('keys must contain loaded library keys (country or own:<id>).');
    if (params.country !== undefined) choosePriceCountry((params.country as string).toUpperCase());
    if (params.keys !== undefined) setActiveLibraries(params.keys as string[]);
    return { country: priceCountryOf(useAppStore.getState().schedule), active: activeLibrariesOf(useAppStore.getState().schedule) };
  }
  if (action === 'setPrice' || action === 'addArticle') {
    if (!state.activeDocumentId) throw Error('Open an estimate first.');
    const { price = null } = params, { currency } = state.schedule;
    if (price !== null && (typeof price !== 'number' || !Number.isFinite(price) || price < 0)) throw Error('price must be a number of 0 or more, or null.');
    await loadOwnPrices();
    if (ownPricesLoadError() !== null) throw Error('Own price storage could not be read.');
    if (action === 'setPrice') {
      const { itemId } = params;
      // Leaving the price out must not wipe it.
      if (params.price === undefined) throw Error('price is required; null goes back to the library price.');
      if (typeof itemId !== 'string' || !useAppStore.getState().resourceLibrary.some(item => item.id === itemId)) throw Error('Unknown article id in the libraries of this estimate.');
      try {
        await (price === null ? clearOwnPrice(itemId, currency) : setOwnPrice(itemId, currency, price));
      } catch (e) {
        throw Error(uiText('pricing.ownPriceFailed', 'The price could not be saved on this computer: {{error}}', { error: e instanceof Error ? e.message : String(e) }));
      }
      const article = useAppStore.getState().resourceLibrary.find(item => item.id === itemId);
      return { itemId, price: article?.defaultUnitPrice ?? null, currency: article?.currency, libraryPrice: article?.libraryPrice?.price };
    }
    const { code = '', description, resourceType, unit } = params;
    if (typeof code !== 'string' || typeof description !== 'string' || description.trim() === '' || typeof unit !== 'string' || unit.trim() === '') throw Error('description and unit are required; code is text.');
    if (!['arbeid', 'materiaal', 'materieel', 'onderaannemer', 'overig'].includes(resourceType as string)) throw Error('Unknown resourceType.');
    const itemId = await addOwnArticle({ code, description, resourceType: resourceType as ResourceType, unit, price }, currency);
    activateOwnLibrary(OWN_ARTICLES_ID);
    return { itemId };
  }
  if (typeof params.id !== 'string' || !getOwnLibrary(params.id)) throw Error('Unknown own library id.');
  if (action === 'rename') {
    if (typeof params.name !== 'string' || params.name.trim() === '') throw Error('name is required.');
    await renameOwnLibrary(params.id, params.name);
    return { renamed: true };
  }
  await removeOwnLibrary(params.id);
  if (state.activeDocumentId) toggleLibrary(ownLibraryKey(params.id), false);
  return { removed: true };
}
