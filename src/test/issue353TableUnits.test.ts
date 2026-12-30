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

  const table = ['N°;Désignation;U;Quantité;Prix unitaire;Montant', '1;Lot 1;;;;', '1.1;Module;u;10;100;1000'];

  it('leaves out a tax row whose rate stands in a column of its own (#356)', () => {
    for (const tax of [';TVA;20%;;;200', ';TVA;;;20%;200', ';TVA;;20 %;;200', ';TVA;;;0,2;200', ';TVA :;%;20;;200', ';Montant TVA;20 %;;;200',
      ';TVA\u00a0à\u00a05,5 %;%;;;55', ';T.V.A.;20%;;;200', ';VAT;20%;;;200', ';VAT;;;0.2;200', ';USt. 19%;;1;190;190']) {
      const { items, warnings } = load(...table, tax);
      expect(items.map((i) => i.description), tax).toEqual(['Lot 1', 'Module']);
      expect(warnings.join(), tax).toContain(tax.split(';')[1]);
    }
  });

  it('knows the usual ways to write a tax row', () => {
    for (const label of ['TVA à taux réduit', 'TVA au taux réduit', 'TVA taux intermédiaire', 'TVA (taux normal)', 'TVA 20 % (taux normal)', 'TVA - 20 %', 'Dont TVA', 'Montant de TVA', '20 % TVA',
      'B.T.W.', 'B.T.W. 21%', 'BTW bedrag', 'BTW hoog tarief', 'BTW laag tarief 9%', '21% BTW', 'Totaal btw', 'I.V.A.', 'IVA general', 'IVA reducido 10%', 'Importe IVA',
      'zzgl. 19% MwSt.', 'Mehrwertsteuer', 'Umsatzsteuer 19%', 'VAT @ 20%', 'Plus VAT']) {
      expect(load(...table, `;${label};20%;;;200`).items, label).toHaveLength(2);
    }
  });

  it('keeps work that looks like a tax row', () => {
    for (const work of ['Vat;st;3;45;135', 'Vat 200;st;2;60;120', 'vat 60;st;2;60;120', 'Vat (200);st;2;60;120', 'Vat 200 l;st;2;60;120', 'Vat;;3;45;135', 'Vat;;;45;45', 'Vaten;st;2;60;120', 'UST 5000;st;1;900;900',
      'UST;st;1;900;900', 'TVA 100;u;2;50;100', 'TVA 20 mm buis;m;2;5;10', 'TVA sur location de grue;ens;1;200;200', 'Btw-advies;uur;2;90;180', '20 %;u;1;10;10', 'Montant;u;1;10;10']) {
      expect(load(...table, `;${work}`).items.slice(-1)[0]?.description, work).toBe(work.split(';')[0]);
    }
    expect(load(...table, '4.1;TVA;ens;1;200;200').items).toHaveLength(3);
  });

  it('knows a total or tax row by its label in the first column', () => {
    const { items, warnings } = load(...table, 'TOTAL HT;;;;;1000', 'TVA 20 %;;;;;200', 'TVA;;20%;;;200');
    expect(items).toHaveLength(2);
    expect(warnings.join()).toContain('TOTAL HT, TVA 20 %, TVA');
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
