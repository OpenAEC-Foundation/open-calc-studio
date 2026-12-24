// The country of an estimate (issue #115): what choosing a country changes,
// as pure functions (no store), so new documents can use them too.
import { uiText } from '@/i18n/uiText';
import { defaultCurrencyOf, taxDefaultsOf, taxNameOf, type TaxDefaults } from '@/data/country-defaults';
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

/**
 * The currency and rates an estimate has when it follows a country, or the app
 * defaults when it has none. null where the country set nothing: choosing a
 * country without tax data (or currency) leaves the previous values, so they
 * do not count as changed by hand (otherwise BE → BF → BG would ask, also
 * while arrowing through the list).
 */
function baselineOf(country: string | null): { currency: string | null; high: number | null; low: number | null } {
  if (country === null) return { ...APP_DEFAULTS };
  const tax = taxDefaultsOf(country);
  return {
    currency: defaultCurrencyOf(country),
    high: tax ? tax.standard : null,
    low: tax ? (tax.reduced ?? tax.standard) : null,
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

/** The tax rows at 0 % in a country whose rate is not known: never the Dutch rate of a new estimate. */
export function withoutUnknownTax(items: CostItem[], country: string | null): CostItem[] {
  if (!country || taxDefaultsOf(country)) return items;
  return items.map(item => (item.rowType === 'staart_btw' || item.rowType === 'staart_btw_laag' ? { ...item, staartPercentage: 0, quantity: 0 } : item));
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
  const ownRates = base.high !== null && ((!!high && pctOf(high) !== base.high) || (!!low && pctOf(low) !== base.low));

  const newCurrency = defaultCurrencyOf(next);
  const tax = taxDefaultsOf(next);
  const currencyChanges = !!newCurrency && newCurrency !== currency;
  const target = tax ? { high: tax.standard, low: tax.reduced ?? tax.standard } : null;
  const ratesChange = !!target && ((!!high && pctOf(high) !== target.high) || (!!low && pctOf(low) !== target.low));
  const replacesOwnValues = (ownCurrency && currencyChanges) || (ownRates && ratesChange);
  if (keepOwnValues && replacesOwnValues) return { patch, items: null, replacesOwnValues, ownCaptions: [] };

  if (currencyChanges) patch.currency = newCurrency!;
  const nameOnly = !tax ? taxNameOf(next, language) : null;
  const renamed = nameOnly && (high || low) ? items.map(item =>
    item.rowType === 'staart_btw' || item.rowType === 'staart_btw_laag'
      ? { ...item, description: captionOf(item, uiText(item.rowType === 'staart_btw' ? 'defaults.taxHigh' : 'defaults.taxLow', '{{name}}:', { name: nameOnly }), replaceOwnCaptions) }
      : item) : null;
  const newItems = tax && (high || low) ? withTaxDefaults(items, tax, language, next, replaceOwnCaptions) : renamed;
  // Own captions that stay while the country renames the rows: worth a question.
  const ownCaptions = newItems && !replaceOwnCaptions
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
