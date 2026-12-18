/**
 * DOM-helpers voor de XML-importers. De CostItem-fabriek, eenheid- en
 * getalnormalisatie staan in `core.ts` (gedeeld met de binaire importers);
 * ze worden hier her-geëxporteerd zodat de XML-importers één bron hebben.
 */
import { parseAmount, readNumber } from './core';

export { makeCostItem, normalizeUnit, genId, genIfcGuid } from './core';

export function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const err = doc.getElementsByTagName('parsererror')[0];
  if (err) throw new Error(`XML parse error: ${err.textContent?.trim() ?? 'unknown'}`);
  return doc;
}

/**
 * Tekst van het eerste directe kind met deze tagnaam. Alleen directe kinderen:
 * met de hele subboom nam een post zonder eigen <Hoeveelheid> die van zijn
 * <Middel> over (knownbug 97). Zie `getDescendantText` voor de subboom.
 */
export function getText(el: Element | null | undefined, tag: string): string {
  if (!el) return '';
  const direct = Array.from(el.children).find((c) => c.tagName === tag || c.localName === tag);
  return direct?.textContent?.trim() ?? '';
}

/** Als `getText`, maar zonder direct kind wordt de hele subboom doorzocht. */
export function getDescendantText(el: Element | null | undefined, tag: string): string {
  if (!el) return '';
  const direct = Array.from(el.children).find((c) => c.tagName === tag || c.localName === tag);
  const found = direct ?? el.getElementsByTagName(tag)[0] ?? el.getElementsByTagNameNS('*', tag)[0];
  return found?.textContent?.trim() ?? '';
}

/** Getal uit een tag; onleesbare tekst wordt 0 en telt mee voor `withUnreadableNumbers`. */
export function getNumber(el: Element | null | undefined, tag: string): number {
  return readNumber(getText(el, tag));
}

/** Like getNumber but returns a fallback when the tag is missing or unparseable. */
export function getNumberOrDefault(
  el: Element | null | undefined,
  tag: string,
  def: number,
): number {
  const raw = getText(el, tag);
  if (!raw) return def;
  const parsed = parseAmount(raw);
  return parsed.invalid ? def : parsed.value;
}

export function children(el: Element, tag: string): Element[] {
  return Array.from(el.children).filter(
    (c) => c.tagName === tag || c.localName === tag,
  ) as Element[];
}

export function descendants(el: Element | Document, tag: string): Element[] {
  return Array.from(el.getElementsByTagNameNS('*', tag)) as Element[];
}
