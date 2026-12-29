import { uiText } from '../../i18n/uiText';
import { parseXml, getText, getDescendantText } from './xmlHelpers';
import { genId, matchUnit, parseAmount, REC20_UNITS, unknownUnitsWarning } from './core';
import type { CostUnit, ResourceLibraryItem, ResourceType } from '@/types/costModel';

/**
 * BMEcat 2005 / DICO (Ketenstandaard Bouw en Techniek) prijzencatalogus →
 * resourcebibliotheek (middelen). Dit zijn groothandels-/leveranciers-
 * prijslijsten (ETIM-geclassificeerd); ze vullen de middelenbibliotheek, niet
 * een begroting. Spiegelt de ZSX-import (zie [[zsxImporter]]).
 *
 * Ondersteunt zowel `<ARTICLE>` (BMEcat 1.2/2005) als `<PRODUCT>` (2005.2) en
 * valt terug op alternatieve tagnamen waar de standaard varieert.
 */
export interface PriceImportResult {
  resources: ResourceLibraryItem[];
  warnings: string[];
  format: string;
  /** Currency the catalogue states, if any. */
  currency?: string;
}

/** BMEcat = productcatalogus, dus default materiaal; hint op tekst/keywords. */
function guessType(text: string): ResourceType {
  const t = text.toLowerCase();
  if (/\b(arbeid|loon|montage|manuur|mankracht)\b/.test(t)) return 'arbeid';
  if (/\b(huur|verhuur|machine|materieel|kraan|steiger)\b/.test(t)) return 'materieel';
  if (/\b(onderaannem|uitbested)/.test(t)) return 'onderaannemer';
  return 'materiaal';
}

/** Rec 20-code of vrije tekst → eenheid; `known` = er is een tegenhanger. */
function bmecatUnit(raw: string): { unit: CostUnit; known: boolean } {
  const s = raw.trim();
  if (!s) return { unit: 'st', known: true };
  const mapped = REC20_UNITS[s.toUpperCase()] ?? matchUnit(s);
  if (mapped) return { unit: mapped, known: true };
  // Onbekend: ongewijzigd overnemen (zoals de ÖNORM-import), niet stil "st".
  return { unit: s as CostUnit, known: false };
}

function firstChildText(node: Element, ...tags: string[]): string {
  for (const tag of tags) {
    const t = getDescendantText(node, tag);
    if (t) return t;
  }
  return '';
}

export function importBmecat(xml: string): PriceImportResult {
  const doc = parseXml(xml);
  const warnings: string[] = [];
  const resources: ResourceLibraryItem[] = [];

  const nodes: Element[] = [
    ...Array.from(doc.getElementsByTagName('ARTICLE')),
    ...Array.from(doc.getElementsByTagName('PRODUCT')),
  ];
  if (nodes.length === 0) {
    warnings.push(uiText("diagnostics.bmecatImporter.noARTICLEPRODUCTElementsFoundIsThis", "No <ARTICLE>/<PRODUCT> elements found. Is this a BMEcat/DICO catalogue?"));
    return { resources, warnings, format: 'bmecat' };
  }

  const seen = new Set<string>();
  const unknownUnits = new Set<string>();
  // Een prijs die niet te lezen is blijft leeg, met een melding (knownbug 278). Een 0 zou een gratis artikel zijn.
  const unreadable: string[] = [];
  for (const node of nodes) {
    // Sla de mime/feature-subknopen over die per ongeluk ARTICLE kunnen heten.
    const code =
      firstChildText(node, 'SUPPLIER_AID', 'SUPPLIER_PID', 'INTERNATIONAL_PID') ||
      node.getAttribute('id') ||
      '';

    const details =
      (node.getElementsByTagName('ARTICLE_DETAILS')[0] as Element | undefined) ??
      (node.getElementsByTagName('PRODUCT_DETAILS')[0] as Element | undefined) ??
      node;
    const description =
      firstChildText(details, 'DESCRIPTION_SHORT', 'DESCRIPTION_LONG') || '';

    if (!code && !description) continue;
    // Ontdubbel op code (catalogi herhalen artikelen soms per prijslijst).
    const key = code || description;
    if (seen.has(key)) continue;
    seen.add(key);

    const order =
      (node.getElementsByTagName('ARTICLE_ORDER_DETAILS')[0] as Element | undefined) ??
      (node.getElementsByTagName('PRODUCT_ORDER_DETAILS')[0] as Element | undefined);
    const { unit, known } = bmecatUnit(order ? firstChildText(order, 'ORDER_UNIT', 'CONTENT_UNIT') : '');
    if (!known) unknownUnits.add(unit);

    // Eerste prijs uit de eerste ARTICLE_PRICE.
    const priceEl = node.getElementsByTagName('PRICE_AMOUNT')[0];
    const priceText = priceEl?.textContent?.trim() ?? '';
    const price = parseAmount(priceText);
    // PRICE_AMOUNT geldt voor PRICE_QUANTITY bestel-eenheden (€ 145 per 100 m);
    // de middelenbibliotheek wil de prijs per eenheid (knownbug 72).
    const quantityText = order ? getText(order, 'PRICE_QUANTITY').trim() : '';
    const priceQuantity = parseAmount(quantityText);
    const bad = price.invalid ? priceText : priceText && priceQuantity.invalid ? quantityText : '';
    if (bad) unreadable.push(bad);
    const unitPrice = !priceText || bad ? null : price.value / (priceQuantity.value > 0 ? priceQuantity.value : 1);

    const featSys = getDescendantText(node, 'REFERENCE_FEATURE_SYSTEM_NAME');
    const keywords = Array.from(node.getElementsByTagName('KEYWORD'))
      .map((k) => k.textContent ?? '')
      .join(' ');

    resources.push({
      id: genId(),
      code,
      description,
      unit,
      resourceType: guessType(`${description} ${keywords}`),
      defaultUnitPrice: unitPrice,
      category: featSys || 'BMEcat',
    });
  }

  const unitWarning = unknownUnitsWarning(unknownUnits);
  if (unitWarning) warnings.push(unitWarning);
  if (unreadable.length > 0) {
    warnings.push(uiText('diagnostics.bmecatUnreadablePrices', 'Prices that could not be read were left empty: {{p0}} (for example "{{p1}}").', { p0: unreadable.length, p1: unreadable[0] }));
  }
  if (resources.length === 0) warnings.push(uiText("diagnostics.bmecatImporter.noUsableArticlesWithACodeOr", "No usable articles with a code or description found."));

  // The currency of the prices, else the one the header gives for the whole catalogue.
  const stated = ['PRICE_CURRENCY', 'CURRENCY'].map(tag => doc.getElementsByTagName(tag)[0]?.textContent?.trim().toUpperCase() ?? '').find(code => /^[A-Z]{3}$/.test(code));
  return { resources, warnings, format: 'bmecat', ...(stated ? { currency: stated } : {}) };
}
