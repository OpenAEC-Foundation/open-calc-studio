// The markup, tax and rounding rows for an estimate that comes from a file
// without them (#197, #330): a tender document or a planning says nothing about
// your markups, but there has to be a place to fill them in.
import { createDefaultItems } from '@/data/defaultBudget';
import { isMarkupRow } from '@/services/calculation/markupBlocks';
import { newEstimatePriceCountry } from '@/services/pricing/priceLibraries';
import type { ImportResult } from '@/services/importers/types';
import type { CostItem, CostSchedule } from '@/types/costModel';
import { withCountryMarkups } from './countryMarkups';
import { planCountryChange } from './countryPlan';

/** The mirror fields of the markups on the schedule, for a tail at 0 %. */
export const NO_MARKUPS = { uitvoeringskosten: 0, algemeneKosten: 0, winstRisico: 0 } as const;

/**
 * The tail of a new estimate in `country` (null: the app defaults), with every
 * markup at 0 %, so the total without tax stays the total of the file.
 */
export function importedTail(country: string | null, language?: string): CostItem[] {
  const standard = createDefaultItems();
  const taxed = (country && planCountryChange(undefined, standard, country, language).items) || standard;
  return withCountryMarkups(taxed, country).map(item => (isMarkupRow(item) ? { ...item, staartPercentage: 0, quantity: 0 } : item));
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
