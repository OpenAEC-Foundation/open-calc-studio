import { afterEach, describe, expect, it } from 'vitest';
import i18next from 'i18next';
import { autoDetectMapping, buildFromMapping, parseCsv } from '@/services/importers';
import { readBareU } from '@/services/importers/tableUnits';

const load = (...lines: string[]) => {
  const data = parseCsv(lines.join('\n'), 'devis');
  return buildFromMapping(data, autoDetectMapping(data.headers));
};
const language = i18next.language;
afterEach(() => { i18next.language = language; });

describe('units of an Excel/CSV table (#353)', () => {
  it('recognises French headings', () => {
    expect(autoDetectMapping(['Code', 'Désignation', 'Unité', 'Quantité', 'Fourniture', 'Pose', 'Matériel', 'Montant HT'])).toEqual([
      'code', 'description', 'unit', 'quantity', 'materialPrice', 'laborPrice', 'equipmentPrice', 'total',
    ]);
    expect(autoDetectMapping(['N°', 'Libellé', 'Qté', 'P.U. HT', "Main d'œuvre"])).toEqual(['nr', 'description', 'quantity', 'unitPrice', 'laborPrice']);
  });

  it('reads French units, and keeps the ones it does not know with a notice', () => {
    const { items, warnings } = load(
      'Code;Désignation;Unité;Quantité;Fourniture',
      '1;Module PV;u;556;95', '2;Câble;ml;1200;2,5', '3;Mise en service;j;2;650',
      '4;Étude;forf;1;900', '5;Coffret;ens;3;400', '6;Installation;kWc;250;120',
    );
    expect(items.map((i) => i.unit)).toEqual(['st', 'm', 'dgn', 'ls', 'ens', 'kWc']);
    expect(items[0].quantity).toBe(556);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('ens, kWc');
  });

  it('keeps "u" as hours in a Dutch table, whatever the language of the app', () => {
    i18next.language = 'fr';
    const { items, warnings } = load('Omschrijving;Eenheid;Hoeveelheid;Prijs', 'Timmerman;u;8;55', 'Deur;st;2;300');
    expect(items.map((i) => i.unit)).toEqual(['uur', 'st']);
    expect(warnings).toEqual([]);
  });

  it('lets the other units decide when the headings do not', () => {
    const headers = ['Code', 'Description', 'Unit', 'Quantity', 'Unit price', 'Material', 'Total'];
    expect(readBareU(headers, ['u']).sure).toBe(false);
    expect(readBareU(headers, ['u', 'ml', 'forf.'])).toEqual({ unit: 'st', sure: true });
    expect(readBareU(headers, ['u', 'stuks'])).toEqual({ unit: 'uur', sure: true });
  });

  it('says so when only the language of the app decided', () => {
    const lines = ['Code;Description;Unit;Qty;Price', '1;Panel;u;10;95'] as const;
    i18next.language = 'fr';
    const french = load(...lines);
    expect(french.items[0].unit).toBe('st');
    expect(french.warnings.join()).toMatch(/"u"|« u »|uReadAsPieces/);
    i18next.language = 'nl';
    const dutch = load(...lines);
    expect(dutch.items[0].unit).toBe('uur');
    expect(dutch.warnings).toHaveLength(1);
  });

  it('never turns an unknown unit into pieces without a notice', () => {
    const { items, warnings } = load('Description;Unit;Qty;Price', 'Paint;bucket;4;30', 'Tile;MTK;4;30', 'No unit;;4;30');
    expect(items.map((i) => i.unit)).toEqual(['bucket', 'm²', 'st']);
    expect(warnings.join()).toContain('bucket');
  });
});
