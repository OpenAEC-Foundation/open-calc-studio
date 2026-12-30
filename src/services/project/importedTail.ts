// The markup, tax and rounding rows for an estimate that comes from a file
// without them (#197, #330): a tender document or a planning says nothing about
// your markups, but there has to be a place to fill them in.
import { createDefaultItems } from '@/data/defaultBudget';
import { taxDefaultsOf } from '@/data/country-defaults';
import { uiText } from '@/i18n/uiText';
import { isMarkupRow, isOverheadRow, markupBlocks } from '@/services/calculation/markupBlocks';
import { newEstimatePriceCountry } from '@/services/pricing/priceLibraries';
import type { ImportResult } from '@/services/importers/types';
import { isStagartRowType, type CostItem, type CostSchedule } from '@/types/costModel';
import { formatDecimals } from '@/utils/formatting';
import { withCountryMarkups } from './countryMarkups';
import { planCountryChange, projectCountryOf } from './countryPlan';

/** The mirror fields of the markups on the schedule, for a tail at 0 %. */
export const NO_MARKUPS = { uitvoeringskosten: 0, algemeneKosten: 0, winstRisico: 0 } as const;

/** File formats that belong to one country: their estimate follows its tax, whoever opens it. */
const FORMAT_COUNTRY: Record<string, string> = {
  gaeb: 'DE', onlv: 'AT', xc4: 'CZ', xpwe: 'IT',
  bascalc: 'NL', wpcalc: 'NL', inschrijfstaat: 'NL', rsx: 'NL', rsu: 'NL', xtb: 'NL', dnc: 'NL', cuf: 'NL', tradxml: 'NL', s01: 'NL', sufx: 'NL',
};

/**
 * The tail of a new estimate in `country` (null: the app defaults), with every
 * markup at 0 %, so the total without tax stays the total of the file.
 */
export function importedTail(country: string | null, language?: string): CostItem[] {
  const standard = createDefaultItems();
  const taxed = (country && planCountryChange(undefined, standard, country, language).items) || standard;
  return withCountryMarkups(taxed, country)
    .map(item => (isMarkupRow(item) ? { ...item, staartPercentage: 0, quantity: 0 } : item));
}

/**
 * The overheads at 0 % that give an estimate a cost price (#383). None when it has no markups yet,
 * when it has overheads of its own (these, or those of BasCalc, BC3 and other countries), or when
 * its country does not work with these.
 */
export function costPriceRowsToAdd(items: CostItem[], country: string | null, language?: string): CostItem[] {
  const { markups } = markupBlocks(items);
  if (markups.length === 0 || markups.some(item => isOverheadRow(item) || item.rowType === 'staart_ukk' || item.rowType === 'staart_ak')) return [];
  return importedTail(country, language).filter(isOverheadRow);
}

/**
 * An import that holds no estimate settings (`isNewEstimate`), with those of a new
 * estimate in `country`: country, currency, price library, and the tail above.
 */
export function withImportCountry(result: ImportResult, country: string | null, language: string | undefined): ImportResult {
  const schedule: Partial<CostSchedule> = { priceCountry: newEstimatePriceCountry(language), ...result.schedule };
  return {
    ...result,
    schedule: country ? { ...schedule, ...planCountryChange(schedule as CostSchedule, [], country, language).patch } : schedule,
    items: [...result.items.filter(item => !item.rowType.startsWith('staart_')), ...importedTail(country, language)],
  };
}

/** The file's own settings, with country and price library, and a currency only when the file names none. */
function scheduleIn(file: Partial<CostSchedule>, country: string | null, language: string | undefined): Partial<CostSchedule> {
  const schedule: Partial<CostSchedule> = { priceCountry: newEstimatePriceCountry(language), ...file };
  if (!country) return schedule;
  const { patch } = planCountryChange({ ...schedule, country: undefined } as CostSchedule, [], country, language);
  return { ...schedule, ...patch, ...(file.currency ? { currency: file.currency } : {}), ...(file.priceCountry ? { priceCountry: file.priceCountry } : {}) };
}

/** One notice about what was added: markups, and the tax rate (null: no tax row was added). */
function tailNotice(markups: boolean, rate: number | null, country: string | null): string {
  const said: string[] = [];
  if (markups) said.push(uiText('import.tailMarkups', 'This file has no markups. They are added at 0 %.'));
  if (rate !== null) {
    const tax = country && !taxDefaultsOf(country)
      ? uiText('import.tailTaxUnknown', 'Tax: 0 %. No standard rate is known for this country.', { taxName: country })
      : uiText('import.tailTax', 'Tax: {{rate}} % added. Set it to 0 if the prices already include it.', { taxName: country ?? '__none__', rate: formatDecimals(rate, 0, 2) || '0' });
    // "btw" and "moms" are written small, but start the sentence here.
    said.push(tax.charAt(0).toLocaleUpperCase() + tax.slice(1));
  }
  return said.join(' ');
}

const withNotice = (result: ImportResult, notice: string): ImportResult =>
  notice ? { ...result, warnings: [...(result.warnings ?? []), notice] } : result;

/**
 * An import as it opens: with markups, tax and rounding. What the file has stays, in its
 * own order and on its own base; only what is missing is added, markups at 0 %, so the
 * total without tax is that of the file. The currency of the file stays too. An estimate of
 * Calc itself (`ownEstimate`) does not change: rows someone removed do not come back.
 *
 * `userCountry` counts when neither the file nor its format says which country it is from.
 * Doing this twice adds nothing the second time.
 */
export function completeTail(result: ImportResult, userCountry: string | null, language: string | undefined): ImportResult {
  if (result.ownEstimate) return result;
  const { isNewEstimate, tailAdded, ...rest } = result;
  if (isNewEstimate) {
    const planned = withImportCountry(rest, userCountry, language);
    return withNotice(planned, tailNotice(true, rateOf(planned.items), userCountry));
  }

  const country = projectCountryOf(result.schedule) ?? FORMAT_COUNTRY[result.format ?? ''] ?? userCountry;
  const schedule = scheduleIn(result.schedule, country, language);
  if (tailAdded) return withNotice({ ...rest, schedule }, tailNotice(true, rateOf(result.items), country));

  const lines = result.items.filter(item => !isStagartRowType(item.rowType));
  const tail = result.items.filter(item => isStagartRowType(item.rowType));
  const standard = importedTail(country, language);
  const row = (rowType: string) => standard.filter(item => item.rowType === rowType);
  const at = (rowType: string) => tail.findIndex(item => item.rowType === rowType);

  const noMarkups = !tail.some(isMarkupRow);
  const noTax = at('staart_btw') < 0 && at('staart_btw_laag') < 0;
  let added = false;
  const insert = (index: number, rows: CostItem[]) => { tail.splice(index, 0, ...rows); added = true; };

  if (noMarkups) insert(0, standard.filter(isMarkupRow));
  if (noTax) {
    let below = tail.length;
    while (!isMarkupRow(tail[below - 1])) below--;
    insert(below, [...row('staart_btw_laag'), ...row('staart_btw')]);
  } else if (at('staart_btw_laag') < 0 && lines.some(item => item.btwTarief === 'laag')) {
    // Lines marked low leave the high base; without a low row they would not be taxed at all.
    const high = tail[at('staart_btw')].staartPercentage ?? 0;
    const pct = country && taxDefaultsOf(country)?.reduced == null ? high : row('staart_btw_laag')[0].staartPercentage;
    insert(at('staart_btw'), row('staart_btw_laag').map(item => ({ ...item, staartPercentage: pct, quantity: pct })));
  }
  if (at('staart_afronding') < 0) insert(tail.length, row('staart_afronding'));

  if (!added) return { ...rest, schedule };
  const first = Math.max(9000, ...lines.filter(item => item.parentId === null).map(item => (item.sortOrder ?? 0) + 1));
  return withNotice({
    ...rest,
    schedule: noMarkups ? { ...schedule, ...NO_MARKUPS } : schedule,
    items: [...lines, ...tail.map((item, n) => ({ ...item, sortOrder: first + n }))],
  }, tailNotice(noMarkups, noTax ? rateOf(standard) : null, country));
}

const rateOf = (items: CostItem[]) => items.find(item => item.rowType === 'staart_btw')?.staartPercentage ?? 0;
