// The settlement mark of a chapter (V, A, N or F: the "Verr." column, issue
// #161). Dutch contracts set it per chapter. In Spain and Mexico the contract
// sets it once for all items, so the column says nothing there: an estimate
// of those countries hides it, in the grid and in the reports, until the user
// shows it again.
import type { CostSchedule } from '@/types/costModel';

const WITHOUT_MARKS = new Set(['ES', 'MX']);

/** True when estimates of `country` normally carry no settlement marks. */
export function countryHidesSettlementMarks(country: string | null | undefined): boolean {
  return !!country && WITHOUT_MARKS.has(country.toUpperCase());
}

/** The settlement column is hidden only because of the estimate's country, not by the user. */
export function hiddenByCountry(colKey: string, country: string | null | undefined): boolean {
  return colKey === 'verrekenbaar' && countryHidesSettlementMarks(country);
}

/** Whether the reports show the settlement column: the user's choice, else the country's default. */
export function reportShowsSettlementMarks(schedule: Pick<CostSchedule, 'reportShowVerrekenbaar' | 'country'>): boolean {
  return schedule.reportShowVerrekenbaar ?? !countryHidesSettlementMarks(schedule.country);
}
