// The country of an estimate (issue #115). Choosing it proposes the price
// library, the currency and the two tax rows; each can still be changed on its
// own afterwards (the library in the library dialog, the currency in Project
// details, the rates in Hours & markups).
import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import { uiText } from '@/i18n/uiText';
import { defaultCurrencyOf, taxDefaultsOf, taxNameOf, type TaxDefaults } from '@/data/country-defaults';
import { priceCountryOf } from '@/services/pricing/priceLibraries';
import { safeCurrency } from '@/utils/formatting';
import { countryName } from '@/utils/countries';
import type { CostItem, CostSchedule } from '@/types/costModel';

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

/** The currency and rates an estimate has when it follows a country (or the app defaults). */
function baselineOf(country: string | null) {
  const tax = taxDefaultsOf(country);
  return {
    currency: defaultCurrencyOf(country) ?? APP_DEFAULTS.currency,
    high: tax ? tax.standard : APP_DEFAULTS.high,
    low: tax ? (tax.reduced ?? tax.standard) : APP_DEFAULTS.low,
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

/** The tax rows set to a country's defaults. A country without a reduced rate gets the standard rate on the low row too, so rows marked low pay the standard rate. */
export function withTaxDefaults(items: CostItem[], tax: TaxDefaults, language: string | undefined, country: string): CostItem[] {
  const name = taxNameOf(country, language) ?? tax.name;
  return items.map((item) => {
    if (item.rowType === 'staart_btw') {
      return { ...item, description: taxRowLabel('high', tax, name), staartPercentage: tax.standard, quantity: tax.standard };
    }
    if (item.rowType === 'staart_btw_laag') {
      const pct = tax.reduced ?? tax.standard;
      return {
        ...item, description: taxRowLabel('low', tax, name), staartPercentage: pct, quantity: pct,
        ...(tax.reduced === null ? { staartBtwBasis: null } : {}),
      };
    }
    return item;
  });
}

export interface CountryChange {
  /** The schedule fields to set. */
  patch: Partial<CostSchedule>;
  /** The tax rows with the new defaults, or null when they stay as they are. */
  items: CostItem[] | null;
  /** True when currency or tax rates differ from what the old country set, and the new ones would replace them. */
  replacesOwnValues: boolean;
}

/**
 * What choosing `code` ('' = no country) changes, without changing anything.
 * `keepOwnValues`: leave currency and tax rows alone (the user said no to
 * replacing values that were changed by hand).
 */
export function planCountryChange(schedule: CountrySchedule, items: CostItem[], code: string, language: string | undefined, keepOwnValues = false): CountryChange {
  const next = /^[a-z]{2}$/i.test(code) ? code.toUpperCase() : null;
  const old = projectCountryOf(schedule);
  const patch: Partial<CostSchedule> = { country: next ?? undefined };
  if (!next) return { patch, items: null, replacesOwnValues: false };

  // The library follows the country while it still is the one the old country
  // proposed (or there was no country yet); a library chosen by hand stays.
  if (old === null || priceCountryOf(schedule) === old) patch.priceCountry = next;

  const base = baselineOf(old);
  const currency = safeCurrency(schedule?.currency);
  const high = highRow(items);
  const low = lowRow(items);
  const ownCurrency = currency !== base.currency;
  const ownRates = (!!high && pctOf(high) !== base.high) || (!!low && pctOf(low) !== base.low);

  const newCurrency = defaultCurrencyOf(next);
  const tax = taxDefaultsOf(next);
  const currencyChanges = !!newCurrency && newCurrency !== currency;
  const target = tax ? { high: tax.standard, low: tax.reduced ?? tax.standard } : null;
  const ratesChange = !!target && ((!!high && pctOf(high) !== target.high) || (!!low && pctOf(low) !== target.low));
  const replacesOwnValues = (ownCurrency && currencyChanges) || (ownRates && ratesChange);
  if (keepOwnValues && replacesOwnValues) return { patch, items: null, replacesOwnValues };

  if (currencyChanges) patch.currency = newCurrency!;
  return { patch, items: tax && (high || low) ? withTaxDefaults(items, tax, language, next) : null, replacesOwnValues };
}

/**
 * Choose the country of the active estimate: one undo step that marks the
 * document modified. When currency or tax rates were changed by hand, `confirm`
 * asks before replacing them; no keeps them and changes only country and library.
 */
export function chooseProjectCountry(code: string, confirm: (message: string) => boolean = (m) => window.confirm(m)): void {
  const state = useAppStore.getState();
  const language = i18next.language;
  let change = planCountryChange(state.schedule, state.items, code, language);
  if (change.replacesOwnValues) {
    const ok = confirm(uiText('countryReplaceConfirm', 'This estimate has its own currency or tax rates. Replace them with those of {{country}}?\n\nCancel keeps them; only the country changes.', { country: countryName(code.toUpperCase(), language) }));
    if (!ok) change = planCountryChange(state.schedule, state.items, code, language, true);
  }
  const { patch } = change;
  const before = state.schedule;
  const countryChanges = (projectCountryOf(before) ?? '') !== (patch.country ?? '');
  if (!countryChanges && patch.currency === undefined && patch.priceCountry === undefined && !change.items) return;

  // On Windows a closed <select> fires change on every arrow key or typed
  // letter: consecutive country choices with nothing in between are one undo
  // step, which keeps what was there before the first one.
  const top = state.undoStack[state.undoStack.length - 1];
  const merge = !!lastStep && top === lastStep.entry && state.items === lastStep.items
    && state.schedule === lastStep.schedule && state.activeDocumentId === lastStep.documentId;
  if (merge) {
    // The step already holds country, currency and library from before the
    // first choice; add the fields this choice changes for the first time.
    if (patch.currency !== undefined && top.currency === undefined) top.currency = safeCurrency(before.currency);
    if (patch.priceCountry !== undefined && top.priceCountry === undefined) top.priceCountry = priceCountryOf(before);
  } else {
    state.pushHistory(state.items, uiText('countryChange', 'Country of the estimate'), undefined, {
      country: projectCountryOf(before) ?? '',
      ...(patch.currency !== undefined ? { currency: safeCurrency(before.currency) } : {}),
      ...(patch.priceCountry !== undefined ? { priceCountry: priceCountryOf(before) } : {}),
    });
  }
  state.setSchedule(patch);
  if (change.items) state.setItems(change.items);
  if (state.activeDocumentId) state.updateDocument(state.activeDocumentId, { isModified: true });
  const after = useAppStore.getState();
  lastStep = { entry: after.undoStack[after.undoStack.length - 1], items: after.items, schedule: after.schedule, documentId: after.activeDocumentId };
}

/** The undo step of the last country choice, to merge the next one into. */
let lastStep: { entry: { currency?: string; priceCountry?: string }; items: CostItem[]; schedule: unknown; documentId: string } | null = null;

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
