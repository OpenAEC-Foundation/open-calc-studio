import { describe, expect, it } from 'vitest';
import {
  COUNTRY_DEFAULT_CODES, countryDefaultsOf, CURRENCY_BY_COUNTRY, defaultCurrencyOf, taxDefaultsOf, taxNameOf,
} from '@/data/country-defaults';
import { COUNTRY_CODES } from '@/utils/countries';
import { ENGLISH_LIBRARY } from '@/data/price-libraries';

// Issue #115: currency and tax defaults per country.

const EU = [
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU',
  'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(s));

describe('country defaults table', () => {
  it('has every EU country, the UK, Australia and New Zealand', () => {
    for (const code of [...EU, 'GB', 'AU', 'NZ']) expect(taxDefaultsOf(code), code).not.toBeNull();
  });

  it('uses ISO country codes only', () => {
    for (const code of COUNTRY_DEFAULT_CODES) expect(COUNTRY_CODES as readonly string[]).toContain(code);
  });

  it.each(COUNTRY_DEFAULT_CODES)('%s: valid currency and tax entry', (code) => {
    const entry = countryDefaultsOf(code)!;
    expect(entry.currency).toMatch(/^[A-Z]{3}$/);
    // The runtime must be able to format amounts in it.
    expect(() => new Intl.NumberFormat('en', { style: 'currency', currency: entry.currency })).not.toThrow();
    const tax = entry.tax;
    if (tax === null) {
      expect(entry.taxNote?.trim(), 'a country without tax defaults says why').toBeTruthy();
      return;
    }
    expect(entry.taxNote).toBeUndefined();
    expect(tax.name.trim()).not.toBe('');
    expect(['VAT', 'GST']).toContain(tax.nameEn);
    expect(tax.standard).toBeGreaterThan(0);
    expect(tax.standard).toBeLessThan(30);
    if (tax.reduced === null) {
      expect(tax.reducedScope).toBeNull();
    } else {
      expect(tax.reduced).toBeGreaterThanOrEqual(0);
      expect(tax.reduced).toBeLessThan(tax.standard);
      expect(tax.reducedScope?.trim()).toBeTruthy();
    }
    if (tax.note !== null) expect(tax.note.trim()).not.toBe('');
    for (const [lang, name] of Object.entries(tax.names ?? {})) {
      expect(lang).toMatch(/^[a-z]{2}$/);
      expect(name.trim()).not.toBe('');
    }
    expect(tax.source).toMatch(/^https:\/\//);
    expect(isDate(tax.checkedOn)).toBe(true);
    if (tax.validFrom !== null) {
      expect(isDate(tax.validFrom)).toBe(true);
      expect(tax.validFrom <= tax.checkedOn).toBe(true);
    }
  });

  it('EU countries use the euro or their own currency, never another country\'s', () => {
    const own: Record<string, string> = { BG: 'EUR', CZ: 'CZK', DK: 'DKK', HU: 'HUF', PL: 'PLN', RO: 'RON', SE: 'SEK' };
    for (const code of EU) expect(defaultCurrencyOf(code), code).toBe(own[code] ?? 'EUR');
  });

  it('knows the rates the app started with and a country with a single rate', () => {
    expect(taxDefaultsOf('NL')).toMatchObject({ name: 'btw', standard: 21, reduced: 9 });
    expect(taxDefaultsOf('AU')).toMatchObject({ name: 'GST', standard: 10, reduced: null });
    expect(defaultCurrencyOf('AU')).toBe('AUD');
  });

  it('names the tax in the UI language where a country has more than one', () => {
    expect(taxNameOf('BE', 'nl')).toBe('btw');
    expect(taxNameOf('BE', 'fr-BE')).toBe('TVA');
    expect(taxNameOf('BE', 'de')).toBe('MwSt.');
    expect(taxNameOf('BE', 'ja')).toBe('btw');
    expect(taxNameOf('FR', 'nl')).toBe('TVA');
    expect(taxNameOf('US', 'en')).toBeNull();
  });

  it('accepts any case, and knows nothing about the English library or unknown codes', () => {
    expect(countryDefaultsOf('nl')).toBe(countryDefaultsOf('NL'));
    expect(countryDefaultsOf(ENGLISH_LIBRARY)).toBeNull();
    expect(countryDefaultsOf('XX')).toBeNull();
    expect(countryDefaultsOf(undefined)).toBeNull();
    expect(defaultCurrencyOf('XX')).toBeNull();
  });

  it('knows the currency of every country but Antarctica, and agrees with the tax table', () => {
    for (const code of COUNTRY_CODES) {
      if (code === 'AQ') continue;
      expect(defaultCurrencyOf(code), code).toMatch(/^[A-Z]{3}$/);
    }
    expect(defaultCurrencyOf('AQ')).toBeNull();
    for (const code of Object.keys(CURRENCY_BY_COUNTRY)) expect(COUNTRY_CODES as readonly string[]).toContain(code);
    for (const code of COUNTRY_DEFAULT_CODES) expect(defaultCurrencyOf(code), code).toBe(countryDefaultsOf(code)!.currency);
  });

  it('has no tax default, but a currency, where there is no single national rate', () => {
    for (const [code, currency] of [['US', 'USD'], ['CA', 'CAD'], ['IN', 'INR']] as const) {
      expect(taxDefaultsOf(code), code).toBeNull();
      expect(defaultCurrencyOf(code)).toBe(currency);
    }
  });
});
