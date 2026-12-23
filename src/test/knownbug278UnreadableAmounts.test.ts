import { describe, expect, it } from 'vitest';
import { importCuf } from '@/services/importers/cufImporter';
import { importBmecat } from '@/services/importers/bmecatImporter';
import { importBc3 } from '@/services/importers/bc3Importer';
import { buildXtbImport } from '@/services/importers/xtbImporter';
import { buildDncImport } from '@/services/importers/dncImporter';

// Knownbug 278: an amount that is not a number must not become 0 without a message.
const unreadable = (warnings: string[]) => warnings.filter((w) => w.includes('could not be read as a number'));

describe('standard CUF', () => {
  const cuf = (attrs: string) => `<?xml version="1.0"?><CUF><PROJECTGEGEVENS PROJECTNAAM="T"/><BEGROTING>
    <BUNDELING CODE="1" OMSCHRIJVING="Wand" EENHEID="m2" TERUGDEEL_HOEVEELHEID="1.250,50">
      <BEGROTINGSREGEL CODE="a" OMSCHRIJVING="Steen" HOEVEELHEID_EENHEID="st" ${attrs}/>
    </BUNDELING></BEGROTING></CUF>`;
  const line = (attrs: string) => {
    const result = importCuf(cuf(attrs));
    return { item: result.items.find((i) => i.rowType === 'regel')!, messages: unreadable(result.warnings) };
  };

  it('reads good numbers as before, without a message', () => {
    const { item, messages } = line('HOEVEELHEID="4" INZET="" HOEVEELHEID_FACTOR="0" MATERIAALPRIJS="2,50"');
    expect([item.quantity, item.normUnitPrice]).toEqual([4, 2.5]);
    expect(messages).toEqual([]);
  });

  it('reports a price that is not a number', () => {
    const { messages } = line('HOEVEELHEID="4" MATERIAALPRIJS="n.v.t."');
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('n.v.t.');
  });

  it('reads an unreadable multiplier as 0, as the message says', () => {
    const { item, messages } = line('HOEVEELHEID="4" INZET="?" MATERIAALPRIJS="2,50"');
    expect(item.quantity).toBeNull();
    expect(messages).toHaveLength(1);
  });
});

describe('BMEcat', () => {
  const catalogue = (price: string, quantity = '') => importBmecat(`<BMECAT><T_NEW_CATALOG><ARTICLE><SUPPLIER_AID>A</SUPPLIER_AID>
    <ARTICLE_DETAILS><DESCRIPTION_SHORT>Buis</DESCRIPTION_SHORT></ARTICLE_DETAILS>
    <ARTICLE_ORDER_DETAILS><ORDER_UNIT>MTR</ORDER_UNIT><PRICE_QUANTITY>${quantity}</PRICE_QUANTITY></ARTICLE_ORDER_DETAILS>
    <ARTICLE_PRICE_DETAILS><ARTICLE_PRICE><PRICE_AMOUNT>${price}</PRICE_AMOUNT></ARTICLE_PRICE></ARTICLE_PRICE_DETAILS>
  </ARTICLE></T_NEW_CATALOG></BMECAT>`);

  it('leaves a price on request empty and says so', () => {
    const { resources, warnings } = catalogue('op aanvraag');
    expect(resources[0].defaultUnitPrice).toBeNull();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('op aanvraag');
  });

  it('does not take the price of 100 pieces for the price of one', () => {
    const { resources, warnings } = catalogue('145.00', 'honderd');
    expect(resources[0].defaultUnitPrice).toBeNull();
    expect(warnings[0]).toContain('honderd');
  });

  it('stays silent about a missing price and reads both decimal notations', () => {
    expect(catalogue('')).toMatchObject({ resources: [{ defaultUnitPrice: null }], warnings: [] });
    expect(catalogue('1.250,50').resources[0].defaultUnitPrice).toBeCloseTo(1250.5);
    expect(catalogue('12.50', '10').resources[0].defaultUnitPrice).toBeCloseTo(1.25);
  });
});

describe('IBIS-TRAD (.xtb)', () => {
  /** The six tables as sql.js returns them: one item with labour and material. */
  const db = (quantity: unknown, labour: unknown) => ({
    exec: (sql: string) => {
      const table = /FROM (\w+)/.exec(sql)![1];
      const values: Record<string, unknown[][]> = {
        Begrotingen: [['T', '', null, 0, 0, 0]],
        BegrotingsRegels: [[1, null, 1, 0, '01', 'Hoofdstuk', 1], [2, 1, 2, 2, '01.01', 'Post', 1]],
        Kostenposten: [[2, null, quantity, 0, labour, 100, 0, 0, 100, 1, 0]],
        Middelen: [], Elementen: [],
      };
      return [{ columns: [], values: values[table] }];
    },
    close: () => {},
  });

  it('reads a number stored as text', () => {
    const { items, warnings } = buildXtbImport(db('12,5', '50,00'));
    expect(items.find((i) => i.rowType === 'begrotingspost')?.quantity).toBe(12.5);
    expect(warnings).toEqual([]);
  });

  it('reports text that is not a number instead of keeping NaN', () => {
    const { items, warnings } = buildXtbImport(db(10, 'onbekend'));
    expect(items.every((i) => !Number.isNaN(i.normUnitPrice ?? 0))).toBe(true);
    expect(unreadable(warnings)[0]).toContain('onbekend');
  });
});

describe('BC3', () => {
  const bc3 = (k: string, lines: string) => [
    '~V|SOFT|FIEBDC-3/2016|T||ANSI|', `~K|\\2\\2\\2\\2\\2\\2\\2\\EUR\\|${k}|`,
    '~C|R##||Obra|0||0|', '~C|C1#||Cap|0||0|', '~C|P1|m2|Muro|10||0|',
    '~D|R##|C1#\\1\\1\\|', '~D|C1#|P1\\1\\1\\|', `~M|C1#\\P1|1\\1|12|${lines}|`, '',
  ].join('\r\n');

  it('reports an unreadable dimension in a measurement line', () => {
    expect(unreadable(importBc3(bc3('0\\0\\0\\0\\21', '\\Muro\\1\\3\\4\\\\')).warnings)).toEqual([]);
    expect(unreadable(importBc3(bc3('0\\0\\0\\0\\21', '\\Muro\\1\\tres\\4\\\\')).warnings)[0]).toContain('tres');
  });

  it('reports an unreadable percentage in ~K', () => {
    expect(unreadable(importBc3(bc3('0\\trece\\6\\0\\21', '')).warnings)[0]).toContain('trece');
    expect(unreadable(importBc3(bc3('ci\\13\\6\\0\\21', '')).warnings)[0]).toContain('ci');
  });
});

describe('DNC', () => {
  const KK = [{ CODE2: '21.10', TITEL: 'Beton', HOEV1: '1', EENH: 'm3', TOT1: '10', TOT2: '0', TOT3: '0', TOT4: '0', TOTAAL: '10' }];
  const VU = [{ OMSCHRIJF: '0e uurtarief', WAARDE: '48,50' }];

  it('stays silent when everything can be read', () => {
    const { schedule, warnings } = buildDncImport({ KK, VU, VT: [{ OMSCHRIJF: 'Algemene kosten', WAARDE: '6' }], VD: [{ OMSCHRIJF: 'Bruto m2', WAARDE: '120' }, { OMSCHRIJF: 'Bruto m3', WAARDE: '' }] });
    expect(schedule.tarieven).toEqual({ A: 48.5 });
    expect(schedule.projectProperties).toHaveLength(1);
    expect(warnings).toEqual([]);
  });

  it('reports an unreadable percentage and an unreadable project figure', () => {
    const { schedule, warnings } = buildDncImport({ KK, VU, VT: [{ OMSCHRIJF: 'Algemene kosten', WAARDE: 'zes' }], VD: [{ OMSCHRIJF: 'Bruto m2', WAARDE: 'volgt' }] });
    expect(schedule.algemeneKosten).toBe(0);
    expect(schedule.projectProperties?.[0].value).toBe(0);
    expect(unreadable(warnings)[0]).toMatch(/^2 .*zes/);
  });

  it.each([[[]], [[{ OMSCHRIJF: '0e uurtarief', WAARDE: 'volgt' }]]])('says that a standard hourly rate was used', (rates) => {
    const { schedule, warnings } = buildDncImport({ KK, VU: rates });
    expect(schedule.tarieven).toEqual({ A: 55 });
    expect(warnings.some((w) => w.includes('hourly rate') && w.includes('55'))).toBe(true);
  });
});
