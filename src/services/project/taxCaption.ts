// Issue #178: choosing a country renames the two tax rows ("Btw hoog:" →
// "TVA normale :"), but only while their caption is one the app wrote itself.
// A caption the user typed stays. Files carry no marker for this, so the
// caption is recognised by its text: a known template of a loaded UI language
// (or the English fallback) filled with a known tax name. Anything else counts
// as the user's own text, also in old files, so it is never overwritten.
import i18next from 'i18next';
import { COUNTRY_DEFAULT_CODES, taxDefaultsOf } from '@/data/country-defaults';
import type { CostItem } from '@/types/costModel';

/** The English fallbacks of the caption templates, as passed to uiText. */
const FALLBACKS = ['High VAT:', 'Low VAT:', '{{name}} high:', '{{name}} low:', '{{name}}:'];
const KEYS = ['vatHigh', 'vatLow', 'taxHigh', 'taxLow', 'taxSingle'];

const fold = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

let taxNames: Set<string> | null = null;
/** Every tax name the app can write: per country, per language, plus Mexico's name-only IVA. */
function knownTaxNames(): Set<string> {
  if (taxNames) return taxNames;
  const names = new Set<string>(['iva']);
  for (const code of COUNTRY_DEFAULT_CODES) {
    const tax = taxDefaultsOf(code);
    if (!tax) continue;
    for (const name of [tax.name, tax.nameEn, ...Object.values(tax.names ?? {})]) names.add(fold(name));
  }
  return (taxNames = names);
}

/** The caption templates of the English fallback and of every UI language loaded now. */
function templates(): string[] {
  const out = new Set(FALLBACKS);
  const languages = i18next.isInitialized ? Object.keys(i18next.store?.data ?? {}) : [];
  for (const language of languages) {
    for (const key of KEYS) {
      const text = i18next.getResource(language, 'common', `workspace.defaults.${key}`);
      if (typeof text === 'string' && text) out.add(text);
    }
  }
  return [...out];
}

/** A template as a pattern: each placeholder ("{{name}}", "{{taxName, tax:Btw}}") captures one name. */
function patternOf(template: string): { regex: RegExp; fallbacks: string[] } {
  const fallbacks: string[] = [];
  let source = '';
  let last = 0;
  for (const match of template.matchAll(/{{\s*(\w+)\s*(?:,\s*tax:([^}]+))?}}/g)) {
    source += escape(fold(template.slice(last, match.index)));
    source += '(.+?)';
    if (match[2]) fallbacks.push(fold(match[2]));
    last = match.index! + match[0].length;
  }
  source += escape(fold(template.slice(last)));
  return { regex: new RegExp(`^${source.replace(/ /g, '\\s*')}$`, 'u'), fallbacks };
}

/**
 * True when `description` is a tax-row caption the app wrote itself, so a new
 * country may replace it. An empty caption counts too: there is nothing to keep.
 */
export function isAutomaticTaxCaption(description: string | null | undefined): boolean {
  const text = fold(description ?? '');
  if (!text) return true;
  const names = knownTaxNames();
  return templates().some((template) => {
    const { regex, fallbacks } = patternOf(template);
    const match = regex.exec(text);
    return !!match && match.slice(1).every(name => names.has(name.trim()) || fallbacks.includes(name.trim()));
  });
}

/** The tax rows whose caption the user wrote: a country change leaves those captions alone. */
export function ownTaxCaptions(items: CostItem[]): CostItem[] {
  return items.filter(item => (item.rowType === 'staart_btw' || item.rowType === 'staart_btw_laag') && !isAutomaticTaxCaption(item.description));
}
