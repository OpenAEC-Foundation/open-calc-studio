// Own prices: a price the user typed over the price of a library article, or
// for an article without one. Kept on this computer for all estimates, apart
// from the libraries, so an update or a new version of a list keeps them. One
// price per article per currency: a EUR price never shows in a USD estimate.
//
// Own articles are in an own library with a fixed ID, stored like every other
// one (ownLibraries.ts).
import type { ResourceLibraryItem, ResourceType } from '@/types/costModel';
import { uiText } from '@/i18n/uiText';
import {
  changeOwnLibrary, indexedDbBackend, isOwnLibraryId, memoryBackend, ownLibraryItems, tauriFileBackend, type OwnLibrary, type RecordBackend,
} from './ownLibraries';

export interface OwnPrice {
  /** `<currency>|<itemId>` */
  id: string;
  itemId: string;
  currency: string;
  price: number;
  /** ISO time. */
  changedAt: string;
}

function defaultBackend(): RecordBackend<OwnPrice> {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) return tauriFileBackend<OwnPrice>('own-prices.json');
  if (typeof indexedDB !== 'undefined') return indexedDbBackend<OwnPrice>('ocs-own-prices');
  return memoryBackend<OwnPrice>();
}

let backend: RecordBackend<OwnPrice> | null = null;
let prices = new Map<string, OwnPrice>();
let snapshot: OwnPrice[] = [];
let loading: Promise<void> | null = null;
let loadError: string | null = null;
/** Writes run one after another, so two quick changes never overwrite each other. */
let writes: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

const keyOf = (itemId: string, currency: string): string => `${currency}|${itemId}`;
const validPrice = (price: unknown): price is number => typeof price === 'number' && Number.isFinite(price) && price >= 0;
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function isOwnPrice(value: unknown): value is OwnPrice {
  const v = (value ?? {}) as Partial<OwnPrice>;
  return typeof v.itemId === 'string' && typeof v.currency === 'string' && v.id === keyOf(v.itemId, v.currency)
    && validPrice(v.price) && typeof v.changedAt === 'string';
}

function publish(next: Map<string, OwnPrice>): void {
  prices = next;
  snapshot = [...next.values()];
  listeners.forEach(listener => listener());
}

/** Use another storage (tests); null for the usual one. Clears what is in memory; call `loadOwnPrices()` next. */
export function setOwnPriceBackend(next: RecordBackend<OwnPrice> | null): void {
  backend = next;
  loading = null;
  loadError = null;
  writes = Promise.resolve();
  publish(new Map());
}

/** Read the stored prices once; after a failure the next call tries again. A damaged store never stops the app. */
export function loadOwnPrices(): Promise<void> {
  backend ??= defaultBackend();
  const from = backend;
  loading ??= from.loadAll().then(data => {
    if (from !== backend) return;
    const records = Array.isArray(data) ? data : (data as { libraries?: unknown } | null)?.libraries;
    if (!Array.isArray(records)) throw Error('Unknown format.');
    loadError = null;
    publish(new Map(records.filter(isOwnPrice).map(own => [own.id, own])));
  }).catch(e => {
    if (from !== backend) return;
    loadError = messageOf(e);
    loading = null;
    console.warn('[Own prices] could not read the stored prices:', e);
    listeners.forEach(listener => listener());
  });
  return loading;
}

export function ownPricesLoadError(): string | null {
  return loadError;
}

export function subscribeOwnPrices(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** All own prices on this computer. Stable between changes (for useSyncExternalStore). */
export function listOwnPrices(): OwnPrice[] {
  return snapshot;
}

export function getOwnPrice(itemId: string, currency: string): OwnPrice | undefined {
  return prices.get(keyOf(itemId, currency));
}

/** Store one change, then show it. A store that cannot be read is never written over. Errors give only the reason. */
function persist(store: (to: RecordBackend<OwnPrice>) => Promise<void>, change: (next: Map<string, OwnPrice>) => void): Promise<void> {
  const run = writes.then(() => loadOwnPrices()).then(async () => {
    if (loadError !== null) throw Error(loadError);
    await store(backend ??= defaultBackend());
    const next = new Map(prices);
    change(next);
    publish(next);
  });
  writes = run.catch(() => undefined);
  return run;
}

/** Keep an own price for this article in this currency, exactly as typed. */
export async function setOwnPrice(itemId: string, currency: string, price: number): Promise<void> {
  if (!validPrice(price)) throw Error(uiText('pricing.ownPriceInvalid', 'Enter a number of 0 or more.'));
  const own: OwnPrice = { id: keyOf(itemId, currency), itemId, currency, price, changedAt: new Date().toISOString() };
  await persist(to => to.put(own), next => { next.set(own.id, own); });
}

/** Back to the price of the library. */
export async function clearOwnPrice(itemId: string, currency: string): Promise<void> {
  const id = keyOf(itemId, currency);
  await persist(to => to.remove(id), next => { next.delete(id); });
}

/** The day of a moment on this computer, YYYY-MM-DD like the price dates in a library. */
function dayOf(time: string): string {
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return time.slice(0, 10);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

/** The article as the library has it, without the own price laid over it. */
function withoutOwnPrice(item: ResourceLibraryItem): ResourceLibraryItem {
  if (!item.libraryPrice) return item;
  const { libraryPrice: { price, currency, priceDate, source }, ...rest } = item;
  return { ...rest, defaultUnitPrice: price, currency, priceDate, source };
}

/** The articles as their libraries have them: what goes into a file. The same list when no own price is in it. */
export function withoutOwnPrices(items: ResourceLibraryItem[]): ResourceLibraryItem[] {
  return items.some(item => item.libraryPrice) ? items.map(withoutOwnPrice) : items;
}

/**
 * Lay the own prices in this currency over the articles. An own price that was
 * already over an article goes off first, so this may run again on its own
 * result. Gives the same list when nothing changes.
 */
export function withOwnPrices(items: ResourceLibraryItem[], currency: string): ResourceLibraryItem[] {
  let changed = false;
  const next = items.map(item => {
    const own = prices.size ? getOwnPrice(item.id, currency) : undefined;
    if (!own && !item.libraryPrice) return item;
    if (!own) { changed = true; return withoutOwnPrice(item); }
    const priceDate = dayOf(own.changedAt), source = uiText('pricing.ownPrice', 'own price');
    if (item.libraryPrice && item.defaultUnitPrice === own.price && item.currency === own.currency && item.priceDate === priceDate && item.source === source) return item;
    changed = true;
    const library = withoutOwnPrice(item);
    return {
      ...library, defaultUnitPrice: own.price, currency: own.currency, priceDate, source,
      libraryPrice: { price: library.defaultUnitPrice, currency: library.currency, priceDate: library.priceDate, source: library.source },
    };
  });
  return changed ? next : items;
}

// ── Own articles ────────────────────────────────────────────────────────────

export const OWN_ARTICLES_ID = 'own-articles';

export interface NewOwnArticle {
  code: string;
  description: string;
  resourceType: ResourceType;
  unit: string;
  price: number | null;
}

export function isOwnArticle(item: Pick<ResourceLibraryItem, 'catalogueId'>): boolean {
  return item.catalogueId === OWN_ARTICLES_ID;
}

const articleIdOf = (id: string): string => `${encodeURIComponent(OWN_ARTICLES_ID)}:${encodeURIComponent(id)}`;
const rawId = (resource: unknown): string => String((resource as { id?: unknown } | null)?.id ?? '');

let lastNumber = 0;
/**
 * Numbers come from the clock, not from a count: a removed article, a removed
 * library and an estimate from another computer never meet the same number.
 */
function nextNumber(resources: unknown[]): number {
  const used = resources.map(resource => Number(rawId(resource))).filter(Number.isFinite);
  lastNumber = Math.max(Date.now(), lastNumber + 1, ...used.map(number => number + 1));
  return lastNumber;
}

/** Keep an article of the user's own; the first one makes the library for them. Returns the full article ID. */
export async function addOwnArticle(article: NewOwnArticle, currency: string): Promise<string> {
  const description = article.description.trim();
  if (description === '') throw Error(uiText('pricing.ownArticleNeedsDescription', 'Enter a description.'));
  if (article.price !== null && !validPrice(article.price)) throw Error(uiText('pricing.ownPriceInvalid', 'Enter a number of 0 or more.'));
  const now = new Date().toISOString(), name = uiText('pricing.ownArticles', 'Own resources');
  let id = '';
  await changeOwnLibrary(OWN_ARTICLES_ID, stored => {
    const library: OwnLibrary = stored ?? {
      id: OWN_ARTICLES_ID, name, version: '1', origin: 'json', count: 0, fileName: '', importedAt: now,
      library: { id: OWN_ARTICLES_ID, name, version: '1', resources: [] },
    };
    const { resources } = library.library;
    id = String(nextNumber(resources));
    // The currency is with the article: one library holds articles in several.
    const added = {
      id, code: article.code.trim(), description, unit: article.unit.trim() || 'st', resourceType: article.resourceType, category: name,
      defaultUnitPrice: article.price, currency, priceDate: article.price === null ? null : dayOf(now),
    };
    return { ...library, count: resources.length + 1, importedAt: now, library: { ...library.library, resources: [...resources, added] } };
  });
  return articleIdOf(id);
}

/** Remove an own article and the own prices for it. Rows in estimates keep their price. */
export async function removeOwnArticle(itemId: string): Promise<void> {
  if (!itemId.startsWith(articleIdOf(''))) return;
  if (isOwnLibraryId(OWN_ARTICLES_ID) && ownLibraryItems(OWN_ARTICLES_ID)?.some(item => item.id === itemId)) {
    await changeOwnLibrary(OWN_ARTICLES_ID, stored => {
      if (!stored) return null;
      const resources = stored.library.resources.filter(resource => articleIdOf(rawId(resource)) !== itemId);
      return { ...stored, count: resources.length, library: { ...stored.library, resources } };
    });
  }
  for (const own of snapshot.filter(price => price.itemId === itemId)) await clearOwnPrice(itemId, own.currency);
}
