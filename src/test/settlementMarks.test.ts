// #161: Spain and Mexico do not mark chapters V/A/N/F (the contract settles all
// items the same way), so the settlement column is hidden there by default,
// in the grid and in the reports. The user can still show it.
import { describe, expect, it } from 'vitest';
import { hiddenByCountry, isColumnHidden } from '@/components/grid/gridConstants';
import { countryHidesSettlementMarks, reportShowsSettlementMarks } from '@/services/project/settlementMarks';
import { reportRequestSchedule } from '@/services/print/reportRequest';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { useAppStore } from '@/state/appStore';

describe('settlement column per country (#161)', () => {
  it('Spain and Mexico hide it, other countries and no country keep it', () => {
    expect(countryHidesSettlementMarks('ES')).toBe(true);
    expect(countryHidesSettlementMarks('mx')).toBe(true);
    expect(countryHidesSettlementMarks('NL')).toBe(false);
    expect(countryHidesSettlementMarks(undefined)).toBe(false);
  });

  it('grid: hidden by the country unless the user chose otherwise', () => {
    expect(isColumnHidden({}, 'wpcalc', 'verrekenbaar', 'ES')).toBe(true);
    expect(isColumnHidden({}, 'wpcalc', 'verrekenbaar', 'NL')).toBe(false);
    expect(isColumnHidden({}, 'wpcalc', 'verrekenbaar')).toBe(false);
    // Other columns do not follow the country.
    expect(isColumnHidden({}, 'wpcalc', 'quantity', 'ES')).toBe(false);
    // The user's choice wins, both ways.
    expect(isColumnHidden({ 'wpcalc:verrekenbaar': false }, 'wpcalc', 'verrekenbaar', 'ES')).toBe(false);
    expect(isColumnHidden({ 'wpcalc:verrekenbaar': true }, 'wpcalc', 'verrekenbaar', 'NL')).toBe(true);
    expect(hiddenByCountry('verrekenbaar', 'MX')).toBe(true);
  });

  it('showing a column is remembered, so it overrules the country', () => {
    useAppStore.setState({ hiddenColumns: {} });
    useAppStore.getState().setColumnHidden('wpcalc', 'verrekenbaar', false);
    const hidden = useAppStore.getState().hiddenColumns;
    expect(isColumnHidden(hidden, 'wpcalc', 'verrekenbaar', 'ES')).toBe(false);
  });

  it('reports: off by default in Spain, on elsewhere, the choice in Reports wins', () => {
    const base = createDefaultSchedule();
    expect(reportShowsSettlementMarks({ ...base, country: 'ES' })).toBe(false);
    expect(reportShowsSettlementMarks({ ...base, country: 'NL' })).toBe(true);
    expect(reportShowsSettlementMarks({ ...base, country: undefined })).toBe(true);
    expect(reportShowsSettlementMarks({ ...base, country: 'ES', reportShowVerrekenbaar: true })).toBe(true);
    expect(reportShowsSettlementMarks({ ...base, country: 'NL', reportShowVerrekenbaar: false })).toBe(false);
  });

  it('the PDF request always says it explicitly (Rust would show it when missing)', () => {
    const base = createDefaultSchedule();
    expect(reportRequestSchedule({ ...base, country: 'MX' }).reportShowVerrekenbaar).toBe(false);
    expect(reportRequestSchedule({ ...base, country: 'NL' }).reportShowVerrekenbaar).toBe(true);
  });
});
