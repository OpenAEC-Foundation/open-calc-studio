// Built-in price library per country (issue #93). The country is stored per
// estimate in `schedule.priceCountry`; an estimate without one uses the Dutch
// library, as before.
//
// Issue #86: the English library (key `INT`, not a country) has the same
// resources with English names and no prices. New estimates in another UI
// language than Dutch start with it, and a country without its own library
// gets it. Never fall back to another country's prices.
//
// Issue #104: an estimate can use several libraries at once, in
// `schedule.priceLibraries`: `country` (the library of `priceCountry`) and own
// libraries as `own:<catalogue ID>`. Unset means only the country library, as
// with #93.
//
// Issue #161: for a country without a built-in library, the user can make one
// of their own libraries the country library. The `country` key then gives
// that library instead of the English one.
import type { CostSchedule, PriceOrigin, ResourceLibraryItem } from '@/types/costModel';
import { ENGLISH_LIBRARY, PRICE_LIBRARY_FILES } from '@/data/price-libraries';
import { catalogueIdOf, parseLibraryJson } from './libraryJson';
import { countryOwnLibraryId, isOwnLibraryId, ownLibraryItems, wasOwnLibraryId } from './ownLibraries';
import { withoutOwnPrices, withOwnPrices } from './ownPrices';

export { ENGLISH_LIBRARY };
export const DEFAULT_PRICE_COUNTRY = 'NL';

/** Built-in libraries in registry order: NL, then the English library (INT). */
export const PRICE_LIBRARY_COUNTRIES: readonly string[] = Object.keys(PRICE_LIBRARY_FILES);

/** Catalogue ID of the English library. */
export const ENGLISH_CATALOGUE_ID = catalogueIdOf(PRICE_LIBRARY_FILES[ENGLISH_LIBRARY]);

/** Catalogue IDs of all built-in libraries; their articles are swapped when the country changes. */
const BUILT_IN_CATALOGUES = new Set(Object.values(PRICE_LIBRARY_FILES).map(catalogueIdOf));

/** The price-library country of an estimate (upper-case ISO code, or INT), NL when unset or invalid. */
export function priceCountryOf(schedule: Pick<CostSchedule, 'priceCountry'> | null | undefined): string {
  const code = schedule?.priceCountry;
  return typeof code === 'string' && (/^[a-z]{2}$/i.test(code) || code.toUpperCase() === ENGLISH_LIBRARY) ? code.toUpperCase() : DEFAULT_PRICE_COUNTRY;
}

/** True when the country has a library of its own (INT counts: it is the English library itself). */
export function hasPriceLibrary(country: string): boolean {
  return Object.prototype.hasOwnProperty.call(PRICE_LIBRARY_FILES, country);
}

/** The built-in library a country uses: its own, or the English library. */
export function libraryOfCountry(country: string): string {
  return hasPriceLibrary(country) ? country : ENGLISH_LIBRARY;
}

/**
 * The own library that is the country library of `country` (#161), or null.
 * Only a country without a built-in library can have one.
 */
export function assignedCountryLibrary(country: string): string | null {
  return hasPriceLibrary(country) ? null : countryOwnLibraryId(country);
}

/** The library country for a new estimate: NL for a Dutch UI, else the English library (#86). */
export function newEstimatePriceCountry(language: string | undefined): string {
  return (language || '').toLowerCase().split('-')[0] === 'nl' ? DEFAULT_PRICE_COUNTRY : ENGLISH_LIBRARY;
}

const parsed = new Map<string, ResourceLibraryItem[]>();

/** The built-in articles for a country; the English library (no prices) when it has no library of its own. */
export function builtInLibraryItems(country: string): ResourceLibraryItem[] {
  const key = libraryOfCountry(country);
  let items = parsed.get(key);
  if (!items) {
    items = parseLibraryJson(PRICE_LIBRARY_FILES[key]);
    parsed.set(key, items);
  }
  // A copy, so edits through the store (MCP update_resource) never reach the cache.
  return items.map(item => ({ ...item }));
}

/** True for the catalogue ID of a built-in country library: an own library never gets one. */
export function isBuiltInCatalogueId(id: string): boolean {
  return BUILT_IN_CATALOGUES.has(id);
}

/**
 * True for an article of the English library. Never write these into a
 * project file: 2026.48.0 and older do not know the library and would keep
 * its 98 articles as the user's own resources.
 */
export function isEnglishLibraryItem(item: Pick<ResourceLibraryItem, 'catalogueId'>): boolean {
  return item.catalogueId === ENGLISH_CATALOGUE_ID;
}

/** The resource library as it goes into a project file: without the English library and with the prices of the libraries themselves. */
export function libraryForFile(library: ResourceLibraryItem[]): ResourceLibraryItem[] {
  return withoutOwnPrices(library).filter(item => !isEnglishLibraryItem(item));
}

export function isBuiltInLibraryItem(item: Pick<ResourceLibraryItem, 'catalogueId'>): boolean {
  return item.catalogueId !== undefined && BUILT_IN_CATALOGUES.has(item.catalogueId);
}

/**
 * The library list for another country: the built-in articles of `country`
 * first, then everything the user imported or added, unchanged.
 */
export function withBuiltInLibrary(current: ResourceLibraryItem[], country: string): ResourceLibraryItem[] {
  return [...builtInLibraryItems(country), ...current.filter(item => !isBuiltInLibraryItem(item))];
}

/** Key of the country library in `schedule.priceLibraries`. */
export const COUNTRY_LIBRARY = 'country';
const OWN_PREFIX = 'own:';

export const ownLibraryKey = (id: string): string => OWN_PREFIX + id;

/** The own library ID of a key, or null for the country library. */
export function ownLibraryIdOfKey(key: string): string | null {
  return key.startsWith(OWN_PREFIX) ? key.slice(OWN_PREFIX.length) : null;
}

type LibrarySchedule = Pick<CostSchedule, 'priceCountry' | 'priceLibraries'> | null | undefined;

/** The libraries an estimate uses, in order, without doubles. Unset: only the country library. */
export function activeLibrariesOf(schedule: LibrarySchedule): string[] {
  const list = schedule?.priceLibraries;
  if (!Array.isArray(list)) return [COUNTRY_LIBRARY];
  const keys = list.filter((key): key is string => typeof key === 'string' && (key === COUNTRY_LIBRARY || (key.startsWith(OWN_PREFIX) && key.length > OWN_PREFIX.length)));
  return [...new Set(keys)];
}

/** One string for the library choice of an estimate: changes exactly when its library list must change. */
export function libraryChoiceKeyOf(schedule: LibrarySchedule): string {
  return [priceCountryOf(schedule), ...activeLibrariesOf(schedule)].join('|');
}

/** Own libraries the estimate uses that are not on this computer. */
export function missingOwnLibraries(schedule: LibrarySchedule): string[] {
  return activeLibrariesOf(schedule).map(ownLibraryIdOfKey).filter((id): id is string => id !== null && !isOwnLibraryId(id));
}

/** Articles that come from a library (built-in or own) and are swapped with the choice of the estimate. */
export function isLibraryArticle(item: Pick<ResourceLibraryItem, 'catalogueId'>): boolean {
  return isBuiltInLibraryItem(item) || wasOwnLibraryId(item.catalogueId);
}

/**
 * The library list for an estimate: the articles of its active libraries in
 * order, then everything the user imported or added loose, unchanged. A
 * library that is not on this computer gives no articles; never another
 * library's prices instead. The own prices in the currency of the estimate
 * lie over all of them.
 */
export function withActiveLibraries(current: ResourceLibraryItem[], schedule: LibrarySchedule & { currency?: string } | null | undefined): ResourceLibraryItem[] {
  const assigned = assignedCountryLibrary(priceCountryOf(schedule));
  // An own library that is also the country library comes once.
  const used = new Set<string>();
  const chosen = activeLibrariesOf(schedule).flatMap(key => {
    const own = ownLibraryIdOfKey(key) ?? (key === COUNTRY_LIBRARY ? assigned : null);
    if (own === null) return builtInLibraryItems(priceCountryOf(schedule));
    if (used.has(own)) return [];
    used.add(own);
    return ownLibraryItems(own) ?? [];
  });
  // Copies of articles of a library that is not on this computer (embedded in
  // an opened file) leave too: the estimate must say the library is missing.
  const missing = new Set(missingOwnLibraries(schedule));
  const list = [...chosen, ...current.filter(item => !isLibraryArticle(item) && !(item.catalogueId !== undefined && missing.has(item.catalogueId)))];
  return schedule?.currency ? withOwnPrices(list, schedule.currency) : withoutOwnPrices(list);
}

/**
 * True when a row's price came from a library article (`<catalogue>:<article>`)
 * and that library is not in the library list of the estimate: switched off,
 * or not on this computer. The row keeps its price; only price updates need
 * the library. Loose and legacy articles never count as missing.
 */
export function isPriceOriginLibraryMissing(origin: Pick<PriceOrigin, 'itemId' | 'catalogueId'>, library: ResourceLibraryItem[]): boolean {
  if (!origin.itemId.startsWith(`${encodeURIComponent(origin.catalogueId)}:`)) return false;
  return !library.some(item => item.catalogueId === origin.catalogueId);
}
