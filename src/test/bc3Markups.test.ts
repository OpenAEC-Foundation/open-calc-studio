import { describe, it, expect } from 'vitest';
import { importBc3 } from '@/services/importers/bc3Importer';
import { recalculateItems } from '@/services/calculation/calculator';

/**
 * Opslagen uit een BC3 (#161): GG, BI en IVA uit ~K veld 2 worden de
 * opslagregels onder de begroting, zodat ze zichtbaar en aan te passen zijn.
 */

const body = String.raw`~C|TEST##||TEST|100|260113|0|
~D|TEST##|P01\\1\|
~C|P01|m2|PARTIDA|100|260113|0|
~M|TEST##\P01|1\1\|1|`;

const withK = (k: string) => `~V|RIB Spain|FIEBDC-3/2020|Presto 25.01||ANSI||2||||\n${k}\n${body}`;

const staart = (src: string) => importBc3(src).items.filter((i) => i.rowType.startsWith('staart_'));
const pctOf = (src: string, rowType: string) => staart(src).find((i) => i.rowType === rowType)?.staartPercentage;

describe('BC3: opslagen uit ~K', () => {
  it('neemt GG, BI en IVA over als opslagregels', () => {
    const src = withK(String.raw`~K|\2\2\4\2\2\2\2\EUR\|0\13\6\\10|3\2\\3\4\\2\2\2\2\2\2\2\2\EUR\|`);
    expect(staart(src).map((i) => i.rowType)).toEqual(['staart_abk', 'staart_winst', 'staart_btw', 'staart_afronding']);
    expect(pctOf(src, 'staart_abk')).toBe(13);
    expect(pctOf(src, 'staart_winst')).toBe(6);
    expect(pctOf(src, 'staart_btw')).toBe(10);
  });

  it('zet GG, BI en IVA op 0 % als het bestand ze niet noemt', () => {
    const src = withK('');
    expect(pctOf(src, 'staart_abk')).toBe(0);
    expect(pctOf(src, 'staart_winst')).toBe(0);
    expect(pctOf(src, 'staart_btw')).toBe(0);
  });

  it('laat het bedrag zonder btw gelijk bij GG en BI van 0 %', () => {
    const src = withK(String.raw`~K|\2\2\4\2\2\2\2\EUR\|0\0\0\0\10|`);
    const items = recalculateItems(importBc3(src).items);
    expect(items.find((i) => i.rowType === 'staart_abk')!.total).toBe(0);
    expect(items.find((i) => i.rowType === 'staart_winst')!.total).toBe(0);
    expect(items.find((i) => i.rowType === 'staart_btw')!.total).toBeCloseTo(10, 2);
  });

  it('rekent GG en BI allebei over de PEM, niet over elkaar', () => {
    const src = withK(String.raw`~K|\2\2\4\2\2\2\2\EUR\|0\13\6\\21|`);
    const items = recalculateItems(importBc3(src).items);
    expect(items.find((i) => i.rowType === 'staart_winst')!.total).toBeCloseTo(6, 2);
    expect(items.find((i) => i.rowType === 'staart_btw')!.total).toBeCloseTo(119 * 0.21, 2);
  });

  it('rekent GG over de uitvoeringskosten', () => {
    const src = withK(String.raw`~K|\2\2\4\2\2\2\2\EUR\|0\13\6\\21|`);
    const items = recalculateItems(importBc3(src).items);
    expect(items.find((i) => i.rowType === 'staart_abk')!.total).toBeCloseTo(13, 2);
  });
});
