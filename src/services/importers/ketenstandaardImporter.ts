import { uiText } from '../../i18n/uiText';
import { genId, matchUnit, parseAmount, REC20_UNITS, unknownUnitsWarning } from './core';
import { children, descendants, getText, parseXml } from './xmlHelpers';
import type { PriceImportResult } from './bmecatImporter';
import type { CostUnit, ResourceLibraryItem } from '@/types/costModel';

/**
 * The article message of Ketenstandaard Bouw en Techniek, in which Dutch builders' merchants
 * give a customer their price list: SALES005, and the older INSBOU003. Read as a table it goes
 * wrong: a list can hold net prices for some articles and gross ones for others, and prices per
 * 100 or 1,000.
 */
export const looksLikeKetenstandaard = (xml: string): boolean =>
  /<(?:[\w-]+:)?PriceCatalogue[\s>]/.test(xml) && /<(?:[\w-]+:)?TradeItemLine[\s>]/.test(xml);

export interface KetenstandaardResult extends PriceImportResult {
  /** The supplier the file names. */
  supplier?: string;
  /** The supplier marked the file as changes only (code 4), not the whole list (code 9). */
  partial: boolean;
}

const first = (el: Element | undefined, ...tags: string[]): string => {
  for (const tag of tags) {
    const text = getText(el, tag);
    if (text) return text;
  }
  return '';
};

/** Work, not material: a merchant's list also holds sawing per minute or a rental day. */
const TIME_UNITS = new Set(['HUR', 'DAY', 'MIN', 'WEE', 'MON']);

/** INSBOU003 has the text itself, SALES005 a short and a long one per language; the short one is often cut off. */
function descriptionOf(line: Element): string {
  const plain = children(line, 'TradeItemDescription')[0];
  if (plain && plain.children.length === 0) return clean(plain.textContent ?? '');
  const blocks = children(line, 'MultiLanguageTradeItemDescription').flatMap(multi => Array.from(multi.children));
  const dutch = blocks.filter(block => getText(block, 'LanguageCode').toUpperCase() === 'NL');
  const texts = (dutch.length > 0 ? dutch : blocks).flatMap(block => [getText(block, 'Description'), getText(block, 'LongDescription')]);
  return clean(texts.reduce((longest, text) => (text.length > longest.length ? text : longest), ''));
}

/** INSBOU003 writes two lines of text as one, with a backslash between them. */
const clean = (text: string) => text.replace(/\\/g, ' ').replace(/\s+/g, ' ').trim();

/** The price that holds on `today`; when all of them start later, the first that will. */
function priceOn(line: Element, today: string): { info: Element | undefined; start: string; later: boolean } {
  const prices = children(line, 'PriceInformation').map(info => ({ info, start: getText(info, 'StartDatePriceInformation').slice(0, 10) }))
    .sort((a, b) => a.start.localeCompare(b.start));
  const started = prices.filter(price => price.start <= today);
  // Of two with the same date the first: a later one is for a larger quantity.
  const chosen = started.find(price => price.start === started[started.length - 1].start) ?? prices[0];
  return { info: chosen?.info, start: chosen?.start ?? '', later: prices.length > 0 && started.length === 0 };
}

const isoDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function importKetenstandaard(xml: string, now: Date = new Date()): KetenstandaardResult {
  const root = parseXml(xml).documentElement;
  const today = isoDay(now);
  const resources: ResourceLibraryItem[] = [];
  const unknownUnits = new Set<string>();
  const unreadable: string[] = [];
  const discontinued: string[] = [];
  let gross = 0, conditions = 0, later = 0;

  for (const line of descendants(root, 'TradeItemLine')) {
    const ids = children(line, 'TradeItemIdentification')[0];
    const gtin = getText(ids, 'GTIN');
    const code = first(ids, 'SuppliersTradeItemId', 'SuppliersTradeItemIdentification') || (/[1-9]/.test(gtin) ? gtin : '');
    const description = descriptionOf(line);
    if (!code && !description) continue;

    const { info, start, later: startsLater } = priceOn(line, today);
    const base = info && children(info, 'PriceBase')[0];
    const rawUnit = first(base, 'PriceBasisUoM', 'MeasureUnitPriceBasis')
      || first(children(line, 'OrderConditions')[0], 'OrderUoM', 'MeasureUnitCode');
    const known = rawUnit === '' ? 'st' : REC20_UNITS[rawUnit.toUpperCase()] ?? matchUnit(rawUnit);
    if (!known) unknownUnits.add(rawUnit);

    // A net price of 0 next to a gross price is a field the supplier did not fill in.
    const netText = getText(info, 'NetPrice');
    const netPrice = parseAmount(netText);
    const net = netPrice.invalid || netPrice.value !== 0 ? netText : '';
    const priceText = net || getText(info, 'GrossPrice');
    const price = parseAmount(priceText);
    const quantityText = getText(base, 'NumberOfUnitsInPriceBasis');
    const quantity = parseAmount(quantityText);
    const bad = price.invalid || price.value < 0 ? priceText : quantity.invalid ? quantityText : '';
    if (priceText && bad) unreadable.push(bad);
    // A price of 0 is "on request" in these lists; as a price it would be a free article.
    const none = !priceText || !!bad || price.value === 0 || ['true', '1'].includes(getText(info, 'PriceOnRequestIndicator'));
    if (children(line, 'StatusCode')[0]?.textContent?.trim() === '130') discontinued.push(code || description);
    if (!none) {
      if (!net) gross++;
      if (startsLater) later++;
      if (children(line, 'Allowance').some(a => ['AllowanceAmount', 'AllowancePercentage'].some(tag => parseAmount(getText(a, tag)).value !== 0))) conditions++;
    }

    resources.push({
      id: genId(),
      code,
      description,
      unit: known ?? rawUnit as CostUnit,
      resourceType: TIME_UNITS.has(rawUnit.toUpperCase()) ? 'overig' : 'materiaal',
      // Without the digits a division invents.
      defaultUnitPrice: none ? null : Math.round(price.value / (quantity.value > 0 ? quantity.value : 1) * 1e6) / 1e6,
      priceDate: /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : null,
      category: getText(children(line, 'TradeItemGrouping')[0], 'BuyingGroup'),
    });
  }

  // INSBOU003 calls it MessageFunctionCode.
  const partial = first(root, 'MutationCode', 'MessageFunctionCode') === '4';
  const warnings: string[] = [];
  if (partial) warnings.push(uiText('diagnostics.ketenstandaardPartial', 'The supplier marked this file as changed articles only. Articles that are not in it are not in this library.'));
  const unitWarning = unknownUnitsWarning(unknownUnits);
  if (unitWarning) warnings.push(unitWarning);
  if (unreadable.length > 0) {
    warnings.push(uiText('diagnostics.bmecatUnreadablePrices', 'Prices that could not be read were left empty: {{p0}} (for example "{{p1}}").', { p0: unreadable.length, p1: unreadable[0] }));
  }
  if (gross > 0) warnings.push(uiText('diagnostics.ketenstandaardGross', 'No net price in the file for {{n}} articles: the gross price is used.', { n: gross }));
  if (conditions > 0) warnings.push(uiText('diagnostics.ketenstandaardConditions', 'Discounts and surcharges for quantity or delivery are not in the prices ({{n}} articles).', { n: conditions }));
  if (later > 0) warnings.push(uiText('diagnostics.ketenstandaardLater', 'The price of {{n}} articles starts at a later date.', { n: later }));

  if (discontinued.length > 0) warnings.push(uiText('diagnostics.ketenstandaardDiscontinued', '{{n}} articles are marked as discontinued in the file, for example {{code}}. Ask the supplier whether they are still available.', { n: discontinued.length, code: discontinued.slice(0, 10).join(', ') + (discontinued.length > 10 ? ', …' : '') }));

  const currency = first(root, 'Currency', 'CurrencyCode').toUpperCase();
  const supplier = getText(descendants(root, 'Supplier')[0], 'Name');
  return { resources, warnings, format: 'ketenstandaard', partial, ...(/^[A-Z]{3}$/.test(currency) ? { currency } : {}), ...(supplier ? { supplier } : {}) };
}
