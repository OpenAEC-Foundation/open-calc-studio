import { describe, expect, it } from 'vitest';
import { buildExportRequest, wpcalcCurrencyWarning } from '@/services/export/wpcalcExporter';
import { wpcalcCurrency } from '@/services/importers/wpcalcImporter';
import type { CostSchedule } from '@/types/costModel';

const valuta = (currency?: string) => buildExportRequest({ name: 'T', currency } as CostSchedule, []).schedule.valuta;

describe('export naar het externe databaseformaat: valuta (knownbug 273)', () => {
  it('schrijft het teken dat de import weer als dezelfde valuta leest', () => {
    expect(valuta('EUR')).toBe('€');
    expect(valuta('NLG')).toBe('fl');
    expect(wpcalcCurrency(valuta('EUR'))).toBe('EUR');
    expect(wpcalcCurrency(valuta('NLG'))).toBe('NLG');
  });

  it('laat het veld leeg voor een valuta die niet in twee tekens past', () => {
    expect(valuta('USD')).toBe('');
    expect(valuta(undefined)).toBe('');
  });

  it('meldt vóór het exporteren dat zo een valuta niet meegaat', () => {
    expect(wpcalcCurrencyWarning('USD')).toContain('USD');
    expect(wpcalcCurrencyWarning('usd')).toContain('USD');
    for (const currency of ['EUR', 'NLG', undefined]) expect(wpcalcCurrencyWarning(currency)).toBeNull();
  });
});
