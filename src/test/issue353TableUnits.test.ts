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

  it('follows the other units when the headings do not say, with a notice', () => {
    const headers = ['Code', 'Description', 'Unit', 'Quantity', 'Unit price', 'Material', 'Total'];
    expect(readBareU(headers, ['u']).sure).toBe(false);
    expect(readBareU(headers, ['u', 'ml', 'forf.'])).toEqual({ unit: 'st', sure: false });
    expect(readBareU(headers, ['u', 'stuks'])).toEqual({ unit: 'uur', sure: false });
    expect(readBareU(['Omschrijving / Désignation', 'Code'], ['u']).sure).toBe(false);
    expect(readBareU(['Omschrijving', 'Eenheid', 'Montant'], ['u'])).toEqual({ unit: 'uur', sure: false });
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

  it('knows the headings of a real DPGF, with "U" for the unit', () => {
    expect(autoDetectMapping(['N°', 'Désignation des ouvrages', 'U', 'Quantité estimée', 'Prix unitaire en € HT', 'Montant total HT']))
      .toEqual(['nr', 'description', 'unit', 'quantity', 'unitPrice', 'total']);
    expect(autoDetectMapping(['Omschrijving', 'U', 'Aantal'])).toEqual(['description', 'ignore', 'quantity']);
  });

  it('leaves out the rows that only add up other rows, and says so', () => {
    const { items, warnings } = load('N°;Désignation;U;Quantité;Prix unitaire;Montant', '1;Lot 1;;;;', '1.1;Module;u;10;100;1000', ';Sous-total Lot 1;;;;1000', ';TOTAL HT;;;;1000', ';TVA 20 %;;;;200', ';TOTAL TTC;;;;1200', ';Totalisateur, pose;;;;50');
    expect(items.map((i) => i.description)).toEqual(['Lot 1', 'Module', 'Totalisateur, pose']);
    expect(warnings.join()).toContain('TVA 20 %');
  });

  it('keeps a row with a unit but no quantity as an item (BPU)', () => {
    const { items } = load('N°;Désignation;U;Prix unitaire', '1;Câbles;;', '1.1;Câble 6 mm²;ml;', '1.2;Coffret;u;');
    expect(items.map((i) => [i.rowType, i.unit])).toEqual([['chapter', 'st'], ['begrotingspost', 'm'], ['begrotingspost', 'st']]);
  });

  it('never turns an unknown unit into pieces without a notice', () => {
    const { items, warnings } = load('Description;Unit;Qty;Price', 'Paint;bucket;4;30', 'Tile;MTK;4;30', 'No unit;;4;30');
    expect(items.map((i) => i.unit)).toEqual(['bucket', 'm²', 'st']);
    expect(warnings.join()).toContain('bucket');
  });
});
