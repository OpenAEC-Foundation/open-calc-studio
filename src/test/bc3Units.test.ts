import { describe, it, expect } from 'vitest';
import { importBc3, bc3PriceList } from '@/services/importers/bc3Importer';

// Eenheden uit een echte Spaanse prijzenbank (BCEXTGREM 2026, Presto): huur
// van materieel per dag ("día", "dia", "jor") en werk per duizend ("mil").
const PROJECT = [
  '~V||FIEBDC-3/2020|TestSoft||ANSI|||||',
  '~C|PROY##||Proyecto|0||0|',
  '~C|CAP01#||Medios auxiliares|0||0|',
  '~C|AND|día|Alquiler andamio motorizado|41||2|',
  '~C|VEH|jor|Vehículo todoterreno con remolque|73.64||2|',
  '~C|HOY|mil|Apertura de hoyo manual|3488.09||0|',
  '~C|MAT|mata|Apostado de mata|0.69||0|',
  '~D|PROY##|CAP01#\\1\\1\\|',
  '~D|CAP01#|AND\\1\\1\\VEH\\1\\1\\HOY\\1\\1\\MAT\\1\\1\\|',
  '~M|CAP01#\\AND||3.00||',
  '~M|CAP01#\\VEH||2.00||',
  '~M|CAP01#\\HOY||1.50||',
  '~M|CAP01#\\MAT||10.00||',
].join('\r\n');

describe('BC3-eenheden', () => {
  it('leest día, dia en jor als dagen', () => {
    const { items } = importBc3(PROJECT);
    expect(items.find((i) => i.code === 'AND')?.unit).toBe('dgn');
    expect(items.find((i) => i.code === 'VEH')?.unit).toBe('dgn');
  });

  it('houdt een onbekende eenheid zoals hij is en meldt dat één keer', () => {
    const result = importBc3(PROJECT);
    expect(result.items.find((i) => i.code === 'HOY')?.unit).toBe('mil');
    expect(result.items.find((i) => i.code === 'MAT')?.unit).toBe('mata');
    const index = result.warningCodes?.findIndex((c) => c.code === 'unknownUnits') ?? -1;
    expect(index).toBeGreaterThanOrEqual(0);
    expect(result.warningCodes?.[index].params).toEqual({ count: 2, examples: 'mil, mata' });
    expect(result.warnings[index]).toContain('mil, mata');
  });

  it('meldt niets als alle eenheden bekend zijn', () => {
    const known = PROJECT.replace('|mil|', '|ud|').replace('|mata|', '|m2|');
    expect(importBc3(known).warningCodes?.some((c) => c.code === 'unknownUnits')).toBe(false);
  });

  it('rekent "mil" in een prijzenbank om naar een prijs per stuk', () => {
    const list = bc3PriceList(PROJECT);
    const hoy = list.entries.find((e) => e.code === 'HOY');
    expect(hoy?.unit).toBe('st');
    expect(hoy?.defaultUnitPrice).toBeCloseTo(3.48809, 5);
    expect(list.entries.find((e) => e.code === 'AND')?.unit).toBe('dgn');
  });
});
