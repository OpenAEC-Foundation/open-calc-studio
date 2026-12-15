import { taxNameOf } from '@/data/country-defaults';

let countryGetter: () => string | null = () => null;
/** Late binding keeps the translator usable without importing the UI store. */
export function setTaxCountryGetter(getter: () => string | null): void { countryGetter = getter; }
export function currentTaxCountry(): string | null { return countryGetter(); }

export function taxLabel(fallback: string, language?: string, country: string | null = currentTaxCountry()): string {
  const name = taxNameOf(country, language);
  if (fallback === '__optional__') return name ? ` (${name})` : '';
  if (!name) return fallback;
  // Hungarian's inclusive label inflects the tax word; preserve that grammar.
  if (language?.split('-')[0] === 'hu' && fallback.toLowerCase() === 'áfával') {
    if (name.toLowerCase() === 'áfa') return fallback;
    const vowels = name.toLowerCase().match(/[aáeéiíoóöőuúüű]/g);
    const back = /[aáoóuú]/.test(vowels?.[vowels.length - 1] ?? '');
    return `${name}-${back ? 'val' : 'vel'}`;
  }
  return name;
}

/** Resolve only the authored tax placeholder, leaving all other PDF placeholders intact. */
export function resolveTaxLabels(text: string, language: string, country: string | null): string {
  return text.replace(/{{\s*taxName,\s*tax:([^}]+)}}/g, (_match, fallback: string) => taxLabel(fallback.trim(), language, country));
}

/** The locale stores its original tax word as the format fallback. */
export function formatTaxName(value: unknown, format?: string, language?: string): string {
  if (format?.startsWith('tax:')) {
    const country = typeof value === 'string' && value ? value : currentTaxCountry();
    return taxLabel(format.slice(4), language, country);
  }
  return String(value ?? '');
}
