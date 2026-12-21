import type { CompanyInfo } from '@/types/costModel';
import type { AppSettings } from '@/utils/settings';

/**
 * Your own company (the one that makes the estimate). Kept per estimate in
 * CompanyInfo, and once in the preferences as the start of every new estimate.
 *
 * Postcode and city: files from before the separate postcode field hold both
 * in `postalCity` ("1234 AB Delft"). Since then `postalCode` is set (also
 * '') and `postalCity` holds only the city.
 */

/** The fields the preferences remember (no logos: those belong to a report). */
export const COMPANY_DEFAULT_FIELDS = ['name', 'postalAddress', 'postalCode', 'postalCity', 'phone', 'email'] as const;
export type CompanyDefaults = Partial<Pick<CompanyInfo, typeof COMPANY_DEFAULT_FIELDS[number]>>;

/** "1234 AB Plaats", "70327 Stuttgart", "D-70327 Stuttgart", "Stuttgart" → postcode and city. */
export function splitPostalCity(raw: string): { postalCode: string; city: string } {
  const s = raw.trim();
  const m = s.match(/^((?:[A-Z]{1,2}-)?\d{4,5}(?:\s?[A-Z]{2})?)\s+(.+)$/i);
  return m ? { postalCode: m[1].trim(), city: m[2].trim() } : { postalCode: '', city: s };
}

/** Postcode and city as two fields, also for a file from before the postcode field. */
export function companyPostal(c: Partial<CompanyInfo> | null | undefined): { postalCode: string; city: string } {
  if (!c) return { postalCode: '', city: '' };
  if (c.postalCode !== undefined) return { postalCode: c.postalCode.trim(), city: (c.postalCity ?? '').trim() };
  return splitPostalCity(c.postalCity ?? '');
}

/** Postcode and city on one line, for formats that have one field for both. */
export function companyPostalLine(c: Partial<CompanyInfo> | null | undefined): string {
  const { postalCode, city } = companyPostal(c);
  return [postalCode, city].filter(Boolean).join(' ');
}

/** The remembered fields of a company, trimmed; empty fields left out. */
export function companyDefaultsOf(c: Partial<CompanyInfo> | null | undefined): CompanyDefaults {
  const out: CompanyDefaults = {};
  if (!c) return out;
  const { postalCode, city } = companyPostal(c);
  const values: Required<CompanyDefaults> = {
    name: (c.name ?? '').trim(), postalAddress: (c.postalAddress ?? '').trim(), postalCode, postalCity: city,
    phone: (c.phone ?? '').trim(), email: (c.email ?? '').trim(),
  };
  for (const key of COMPANY_DEFAULT_FIELDS) if (values[key]) out[key] = values[key];
  return out;
}

export function hasCompanyDetails(c: Partial<CompanyInfo> | null | undefined): boolean {
  return !!c?.name?.trim();
}

export function sameCompanyDetails(a: Partial<CompanyInfo> | null | undefined, b: Partial<CompanyInfo> | null | undefined): boolean {
  const x = companyDefaultsOf(a), y = companyDefaultsOf(b);
  return COMPANY_DEFAULT_FIELDS.every((key) => (x[key] ?? '') === (y[key] ?? ''));
}

/**
 * The company of an estimate, filled from the preferences when the estimate
 * names none. Logos and other fields of the estimate stay.
 */
export function withCompanyDefaults(info: CompanyInfo, defaults: CompanyDefaults | undefined): CompanyInfo {
  if (hasCompanyDetails(info) || !defaults?.name) return info;
  const filled: CompanyInfo = { ...info };
  for (const key of COMPANY_DEFAULT_FIELDS) filled[key] = defaults[key] ?? '';
  return filled;
}

/** The report logos for a new estimate, when remembered (#192, see rememberLogos.ts). */
export function withLogoDefaults(info: CompanyInfo, settings: Partial<AppSettings> | undefined): CompanyInfo {
  const logos = settings?.reportLogoRemember ? settings.reportLogoDefaults : undefined;
  if (!logos) return info;
  return { ...info, logoLeft: logos.logoLeft ?? '', logoRight: logos.logoRight ?? '' };
}
