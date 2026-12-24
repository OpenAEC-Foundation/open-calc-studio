// The country a new estimate starts with (issue #115): the one the user chose
// last, else a guess from this computer, else none. Nothing goes over the
// network: only the time zone and language settings of the system are read.
import { TIME_ZONE_COUNTRY } from '@/data/country-defaults/timeZoneCountry';
import { COUNTRY_CODES } from '@/utils/countries';
import { planCountryChange, withoutUnknownTax } from './countryPlan';
import { countryMarkupPct, hasCountryMarkups, withCountryMarkups } from './countryMarkups';
import type { CostItem, CostSchedule } from '@/types/costModel';

export interface CountryEnvironment {
  /** IANA time zone of the computer ("Europe/Brussels"). */
  timeZone?: string;
  /** Preferred languages, best first ("nl-BE", "en-AU"). */
  languages?: readonly string[];
}

const ISO = new Set<string>(COUNTRY_CODES);

/** The region of a language tag ("nl-BE" → BE), when it is a country. */
function regionOf(tag: string): string | null {
  let region: string | undefined;
  try {
    // Intl.Locale is in the ES2020 lib only partly typed; keep it loose.
    region = (new (Intl as unknown as { Locale: new (tag: string) => { region?: string } }).Locale(tag)).region;
  } catch {
    region = tag.match(/[-_]([A-Za-z]{2})(?:$|[-_])/)?.[1];
  }
  const code = region?.toUpperCase();
  return code && ISO.has(code) ? code : null;
}

/**
 * Guess the country of this computer: the time zone first (it follows where
 * the computer is, also with an English Windows elsewhere), then the region of
 * the preferred languages. null when neither says (e.g. time zone UTC, "en").
 */
export function detectCountry(env: CountryEnvironment): string | null {
  const byZone = env.timeZone ? TIME_ZONE_COUNTRY[env.timeZone] : undefined;
  if (byZone && ISO.has(byZone)) return byZone;
  for (const tag of env.languages ?? []) {
    const region = regionOf(tag);
    if (region) return region;
  }
  return null;
}

function systemEnvironment(): CountryEnvironment {
  let timeZone: string | undefined;
  try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* unknown */ }
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  return { timeZone, languages: nav?.languages?.length ? nav.languages : nav?.language ? [nav.language] : [] };
}

let detector: () => string | null = () => detectCountry(systemEnvironment());

/** Replace the guess (tests: a fixed country, or none). */
export function setCountryDetector(next: () => string | null): void {
  detector = next;
}

/**
 * The country of a new estimate: `lastCountry` from the settings when the user
 * chose one before ('' = chose "Not set"), else the guess.
 */
export function newEstimateCountry(lastCountry: string | undefined): string | null {
  if (typeof lastCountry === 'string') return /^[A-Z]{2}$/i.test(lastCountry) ? lastCountry.toUpperCase() : null;
  return detector();
}

/** A new estimate's schedule and items with the defaults of `country` (currency, tax rows, library, and markups in ES/MX). */
export function withCountryDefaults<S extends CostSchedule>(schedule: S, items: CostItem[], country: string | null, language: string | undefined): { schedule: S; items: CostItem[] } {
  if (!country) return { schedule, items };
  const change = planCountryChange(schedule, items, country, language);
  const next = { ...schedule, ...change.patch };
  const taxed = withoutUnknownTax(change.items ?? items, country);
  if (!hasCountryMarkups(country)) return { schedule: next, items: taxed };
  // Markups of the country (#161); the schedule's mirror fields follow the rows.
  // The preset has no separate overhead on subcontracting: that is in its
  // overhead row, which covers all cost columns.
  return {
    schedule: { ...next, uitvoeringskosten: countryMarkupPct(country, 'overhead'), algemeneKosten: 0, winstRisico: countryMarkupPct(country, 'profit') },
    items: withCountryMarkups(taxed, country),
  };
}
