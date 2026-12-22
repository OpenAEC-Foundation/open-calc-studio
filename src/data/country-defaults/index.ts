// Defaults per country (issue #115): the currency and the two tax rows an
// estimate starts with when its country is chosen. The data is in
// countries.json; every tax entry names its source and the date it was
// checked, like the price libraries do. See docs/country-defaults.md.
import data from './countries.json';
import { CURRENCY_BY_COUNTRY } from './currencyByCountry';

export { CURRENCY_BY_COUNTRY };

/** The tax defaults of one country: the "high" and "low" rows at the bottom of an estimate. */
export interface TaxDefaults {
  /** The name on an invoice in that country: "btw", "TVA", "USt.", "GST". */
  name: string;
  /** In countries with more than one language: the name per UI language ({ nl: 'btw', fr: 'TVA' }). */
  names?: Record<string, string>;
  /** The same tax in English: "VAT" or "GST". */
  nameEn: string;
  /** Standard rate in percent: the "high" row. */
  standard: number;
  /**
   * The reduced rate that applies to construction work, in percent: the "low"
   * row. null when construction work never gets a reduced rate in that
   * country; the low row is then not available.
   */
  reduced: number | null;
  /** When the reduced rate applies to construction work, in English. */
  reducedScope: string | null;
  /** A short caveat for the user, in English (other rates, regions, conditions); null when none. */
  note: string | null;
  /** First day the current rates apply (YYYY-MM-DD), when known. */
  validFrom: string | null;
  /** Where the rates come from: the national tax authority where possible. */
  source: string;
  /** The day the rates were checked against the source (YYYY-MM-DD). */
  checkedOn: string;
}

export interface CountryDefaults {
  /** ISO 4217 currency code. */
  currency: string;
  /** null when the country has no single national rate (US, CA, IN): see taxNote. */
  tax: TaxDefaults | null;
  /** Why there is no tax default, in English. Only when `tax` is null. */
  taxNote?: string;
}

// Mexico (#161) presets only the general IVA rate of 16%. The 8% border-region
// rate and the 0% rate depend on the customer and the place of work, so the
// user sets those rows by hand; the low row stays unavailable.
const COUNTRIES = (data as { countries: Record<string, CountryDefaults> }).countries;

/** ISO codes of the countries with defaults, in file order. */
export const COUNTRY_DEFAULT_CODES: readonly string[] = Object.keys(COUNTRIES);

/** The defaults of a country (ISO 3166-1 alpha-2, any case); null when the table does not know it, or for INT. */
export function countryDefaultsOf(code: string | null | undefined): CountryDefaults | null {
  if (typeof code !== 'string') return null;
  return COUNTRIES[code.toUpperCase()] ?? null;
}

/** The tax defaults of a country; null when unknown or when it has no single national rate. */
export function taxDefaultsOf(code: string | null | undefined): TaxDefaults | null {
  return countryDefaultsOf(code)?.tax ?? null;
}

/**
 * The name of the tax in a country, in the UI language where the country has
 * more than one ("TVA" for a French UI in Belgium, "btw" for a Dutch one).
 * null when the table has no tax defaults for the country.
 */
export function taxNameOf(code: string | null | undefined, language: string | undefined): string | null {
  const tax = taxDefaultsOf(code);
  if (!tax) return null;
  const lang = (language || '').toLowerCase().split('-')[0];
  return tax.names?.[lang] ?? tax.name;
}

/** The currency of a country (every ISO country but Antarctica); null when unknown. */
export function defaultCurrencyOf(code: string | null | undefined): string | null {
  if (typeof code !== 'string') return null;
  return CURRENCY_BY_COUNTRY[code.toUpperCase()] ?? null;
}