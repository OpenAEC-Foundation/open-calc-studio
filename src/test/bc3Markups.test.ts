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
    expect(staart(src).map((i) => i.rowType)).toEqual(['staart_ak', 'staart_wr', 'staart_btw', 'staart_afronding']);
    expect(pctOf(src, 'staart_ak')).toBe(13);
    expect(pctOf(src, 'staart_wr')).toBe(6);
    expect(pctOf(src, 'staart_btw')).toBe(10);
  });

  it('zet GG, BI en IVA op 0 % als het bestand ze niet noemt', () => {
    const src = withK('');
    expect(pctOf(src, 'staart_ak')).toBe(0);
    expect(pctOf(src, 'staart_wr')).toBe(0);
    expect(pctOf(src, 'staart_btw')).toBe(0);
  });

  it('laat het bedrag zonder btw gelijk bij GG en BI van 0 %', () => {
    const src = withK(String.raw`~K|\2\2\4\2\2\2\2\EUR\|0\0\0\0\10|`);
    const items = recalculateItems(importBc3(src).items);
    expect(items.find((i) => i.rowType === 'staart_ak')!.total).toBe(0);
    expect(items.find((i) => i.rowType === 'staart_wr')!.total).toBe(0);
    expect(items.find((i) => i.rowType === 'staart_btw')!.total).toBeCloseTo(10, 2);
  });

  it('rekent GG en BI allebei over de PEM, niet over elkaar', () => {
    const src = withK(String.raw`~K|\2\2\4\2\2\2\2\EUR\|0\13\6\\21|`);
    const items = recalculateItems(importBc3(src).items);
    expect(items.find((i) => i.rowType === 'staart_wr')!.total).toBeCloseTo(6, 2);
    expect(items.find((i) => i.rowType === 'staart_btw')!.total).toBeCloseTo(119 * 0.21, 2);
  });

  it('rekent GG over de uitvoeringskosten', () => {
    const src = withK(String.raw`~K|\2\2\4\2\2\2\2\EUR\|0\13\6\\21|`);
    const items = recalculateItems(importBc3(src).items);
    expect(items.find((i) => i.rowType === 'staart_ak')!.total).toBeCloseTo(13, 2);
  });

  it('rekent GG en BI ook over de %-regels in de PEM (costes indirectos)', () => {
    // CI 3 %: de partida van 100 kost 103; GG 13 % daarvan is 13,39.
    const src = withK(String.raw`~K|\2\2\4\2\2\2\2\EUR\|3\13\6\\21|`);
    const items = recalculateItems(importBc3(src).items);
    const pem = items.filter((i) => i.parentId == null && !i.rowType.startsWith('staart_')).reduce((s, i) => s + i.total, 0);
    expect(pem).toBeCloseTo(103, 2);
    expect(items.find((i) => i.rowType === 'staart_ak')!.total).toBeCloseTo(13.39, 2);
    expect(items.find((i) => i.rowType === 'staart_wr')!.total).toBeCloseTo(6.18, 2);
  });

  it('leest de percentages ook als CYPE ze in veld 1 zet', () => {
    const src = withK(String.raw`~K|0\13\6\\21|`);
    expect(pctOf(src, 'staart_ak')).toBe(13);
    expect(pctOf(src, 'staart_wr')).toBe(6);
    expect(pctOf(src, 'staart_btw')).toBe(21);
  });
});
