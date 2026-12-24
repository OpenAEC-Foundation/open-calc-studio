// The country of an estimate (issue #115): what choosing a country changes,
// as pure functions (no store), so new documents can use them too.
import { uiText } from '@/i18n/uiText';
import { COUNTRY_DEFAULT_CODES, defaultCurrencyOf, taxDefaultsOf, taxNameOf, type TaxDefaults } from '@/data/country-defaults';
import { DEFAULT_PRICE_COUNTRY, newEstimatePriceCountry, priceCountryOf } from '@/services/pricing/priceLibraries';
import { safeCurrency } from '@/utils/formatting';
import type { CostItem, CostSchedule } from '@/types/costModel';
import { isAutomaticTaxCaption } from './taxCaption';

/** What a new estimate starts with (defaultBudget.ts): the baseline where no country says otherwise. */
const APP_DEFAULTS = { currency: 'EUR', high: 21, low: 9 } as const;

type CountrySchedule = Pick<CostSchedule, 'country' | 'currency' | 'priceCountry'> | null | undefined;

/** The project country of an estimate (upper-case ISO code), or null when none is set. */
export function projectCountryOf(schedule: Pick<CostSchedule, 'country'> | null | undefined): string | null {
  const code = schedule?.country;
  return typeof code === 'string' && /^[a-z]{2}$/i.test(code) ? code.toUpperCase() : null;
}

const pctOf = (item: CostItem | undefined) => item?.staartPercentage ?? 0;
const highRow = (items: CostItem[]) => items.find(i => i.rowType === 'staart_btw');
const lowRow = (items: CostItem[]) => items.find(i => i.rowType === 'staart_btw_laag');

/** The rates of the two tax rows; 0 % where no rate is known, never that of another country. */
const ratesOf = (tax: TaxDefaults | null) => ({ high: tax?.standard ?? 0, low: tax ? tax.reduced ?? tax.standard : 0 });

/**
 * Rates left behind by an earlier version: a country without a known rate kept those of the
 * country before it (21 % and 9 % after the Netherlands). They are not the person's own.
 */
function isLeftover(high: number, low: number | undefined): boolean {
  if (low === 0) return false; // a rate typed on the high row alone, over the 0 % of now
  const same = (rates: { high: number; low: number }) => rates.high === high && (low === undefined || rates.low === low);
  return same(APP_DEFAULTS) || COUNTRY_DEFAULT_CODES.some(code => !!taxDefaultsOf(code) && same(ratesOf(taxDefaultsOf(code))));
}

/**
 * The currency and rates an estimate has when it follows a country, or the app
 * defaults when it has none. A country without a known tax rate sets 0 %.
 * null currency: the country has none (Antarctica) and leaves the previous one,
 * which then does not count as changed by hand.
 */
function baselineOf(country: string | null): { currency: string | null; high: number; low: number } {
  if (country === null) return { ...APP_DEFAULTS };
  const tax = taxDefaultsOf(country);
  return {
    currency: defaultCurrencyOf(country),
    ...ratesOf(tax),
  };
}

/** "Btw hoog:", "GST:", "TVA bas :": the label of a tax row in the UI language. */
function taxRowLabel(kind: 'high' | 'low', tax: TaxDefaults, name: string): string {
  const label = kind === 'low'
    ? uiText('defaults.taxLow', '{{name}} low:', { name })
    : tax.reduced === null
      ? uiText('defaults.taxSingle', '{{name}}:', { name })
      : uiText('defaults.taxHigh', '{{name}} high:', { name });
  return label.charAt(0).toLocaleUpperCase() + label.slice(1);
}

/** The caption a tax row gets: the new one, unless the user wrote their own and keeps it (#178). */
const captionOf = (item: CostItem, automatic: string, replaceOwn: boolean): string =>
  replaceOwn || isAutomaticTaxCaption(item.description) ? automatic : item.description;

/**
 * The tax rows set to a country's defaults. A country without a reduced rate
 * gets the standard rate on the low row too, so rows marked low pay the
 * standard rate. A caption the user wrote stays, unless `replaceOwnCaptions` (#178).
 */
export function withTaxDefaults(items: CostItem[], tax: TaxDefaults, language: string | undefined, country: string, replaceOwnCaptions = false): CostItem[] {
  const name = taxNameOf(country, language) ?? tax.name;
  return items.map((item) => {
    if (item.rowType === 'staart_btw') {
      return { ...item, description: captionOf(item, taxRowLabel('high', tax, name), replaceOwnCaptions), staartPercentage: tax.standard, quantity: tax.standard };
    }
    if (item.rowType === 'staart_btw_laag') {
      const pct = tax.reduced ?? tax.standard;
      return {
        ...item, description: captionOf(item, taxRowLabel('low', tax, name), replaceOwnCaptions), staartPercentage: pct, quantity: pct,
        ...(tax.reduced === null ? { staartBtwBasis: null } : {}),
      };
    }
    return item;
  });
}

/** The tax rows of a country whose rate is not known: 0 %, for the user to fill in, under its own tax name when it has one. */
function withUnknownTax(items: CostItem[], name: string | null, replaceOwnCaptions: boolean): CostItem[] {
  return items.map((item) => {
    if (item.rowType !== 'staart_btw' && item.rowType !== 'staart_btw_laag') return item;
    const caption = name ? uiText(item.rowType === 'staart_btw' ? 'defaults.taxHigh' : 'defaults.taxLow', '{{name}}:', { name }) : item.description;
    return { ...item, description: captionOf(item, caption, replaceOwnCaptions), staartPercentage: 0, quantity: 0 };
  });
}

export interface CountryChange {
  /** The schedule fields to set. */
  patch: Partial<CostSchedule>;
  /** The tax rows with the new defaults, or null when they stay as they are. */
  items: CostItem[] | null;
  /** True when currency or tax rates differ from what the old country set, and the new ones would replace them. */
  replacesOwnValues: boolean;
  /** Captions the user wrote on tax rows that the new country would rename; they stay unless asked (#178). */
  ownCaptions: string[];
}

/**
 * What choosing `code` ('' = no country) changes, without changing anything.
 * `keepOwnValues`: leave currency and tax rows alone (the user said no to
 * replacing values that were changed by hand). `replaceOwnCaptions`: give tax
 * rows the country's caption also where the user wrote their own (#178).
 */
export function planCountryChange(schedule: CountrySchedule, items: CostItem[], code: string, language: string | undefined, keepOwnValues = false, replaceOwnCaptions = false): CountryChange {
  const next = /^[a-z]{2}$/i.test(code) ? code.toUpperCase() : null;
  const old = projectCountryOf(schedule);
  const patch: Partial<CostSchedule> = { country: next ?? undefined };
  if (!next) return { patch, items: null, replacesOwnValues: false, ownCaptions: [] };

  // The library follows the country while it still is the one the old country
  // proposed, or, without a country, the one a new estimate or an old file gets
  // (#86: UI language, or NL). A library chosen by hand stays.
  const library = priceCountryOf(schedule);
  const follows = old === null
    ? library === newEstimatePriceCountry(language) || library === DEFAULT_PRICE_COUNTRY
    : library === old;
  if (follows) patch.priceCountry = next;

  const base = baselineOf(old);
  const currency = safeCurrency(schedule?.currency);
  const high = highRow(items);
  const low = lowRow(items);
  const ownCurrency = base.currency !== null && currency !== base.currency;
  const ownRates = ((!!high && pctOf(high) !== base.high) || (!!low && pctOf(low) !== base.low))
    && !(old !== null && !taxDefaultsOf(old) && isLeftover(pctOf(high), low && pctOf(low)));

  const newCurrency = defaultCurrencyOf(next);
  const tax = taxDefaultsOf(next);
  const currencyChanges = !!newCurrency && newCurrency !== currency;
  const target = ratesOf(tax);
  const ratesChange = (!!high && pctOf(high) !== target.high) || (!!low && pctOf(low) !== target.low);
  const replacesOwnValues = (ownCurrency && currencyChanges) || (ownRates && ratesChange);
  if (keepOwnValues && replacesOwnValues) return { patch, items: null, replacesOwnValues, ownCaptions: [] };

  if (currencyChanges) patch.currency = newCurrency!;
  const taxName = taxNameOf(next, language);
  const newItems = !(high || low) ? null
    : tax ? withTaxDefaults(items, tax, language, next, replaceOwnCaptions)
      : withUnknownTax(items, taxName, replaceOwnCaptions);
  // Own captions that stay while the country renames the rows: worth a question.
  const ownCaptions = newItems && (tax || taxName) && !replaceOwnCaptions
    ? [high, low].filter((row): row is CostItem => !!row && !isAutomaticTaxCaption(row.description)).map(row => row.description)
    : [];
  return { patch, items: newItems, replacesOwnValues, ownCaptions };
}

/**
 * When the estimate's country has no reduced rate for construction and the low
 * tax row carries the standard rate (so it has no effect), the low row is not
 * available: the country, the rate rows marked low pay, and the tax name.
 * null when the low row works as usual.
 */
export function reducedRateUnavailable(schedule: Pick<CostSchedule, 'country'> | null | undefined, items: CostItem[], language: string | undefined): { country: string; rate: number; name: string } | null {
  const country = projectCountryOf(schedule);
  const tax = taxDefaultsOf(country);
  if (!country || !tax || tax.reduced !== null) return null;
  const high = highRow(items);
  const low = lowRow(items);
  if (!low || pctOf(low) !== pctOf(high)) return null;
  return { country, rate: pctOf(high), name: taxNameOf(country, language) ?? tax.name };
}
