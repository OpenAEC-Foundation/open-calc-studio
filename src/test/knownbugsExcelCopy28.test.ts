import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyItemsToExcel } from '@/services/clipboard/excelClipboard';
import { makeCostItem } from '@/services/importers/core';
import { setNumberFormatPreference, setNumberLocale } from '@/utils/formatting';

let written = '';
beforeEach(() => {
  written = '';
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn(async (text: string) => { written = text; }) },
  });
});
afterEach(() => { setNumberFormatPreference('auto'); setNumberLocale('nl'); });

const row = async (partial: Parameters<typeof makeCostItem>[0]) => {
  await copyItemsToExcel([makeCostItem(partial)]);
  return written.split('\n')[1].split('\t');
};

describe('knownbug 28: kopiëren naar Excel volgt de getalnotatie', () => {
  it('schrijft een decimale komma in de Nederlandse notatie', async () => {
    setNumberLocale('nl');
    const cells = await row({ rowType: 'regel', quantity: 12.5, unitPrice: 3.25, total: 40.63 });
    expect(cells.slice(4)).toEqual(['12,5', '3,25', '40,63']);
  });

  it('schrijft een decimale punt in de Engelse notatie', async () => {
    setNumberLocale('en');
    const cells = await row({ rowType: 'regel', quantity: 12.5, unitPrice: 3.25, total: 40.63 });
    expect(cells.slice(4)).toEqual(['12.5', '3.25', '40.63']);
  });

  it('geen scheidingsteken voor duizendtallen en geen float-ruis', async () => {
    setNumberLocale('nl');
    const cells = await row({ rowType: 'regel', quantity: 0.1 + 0.2, unitPrice: 1234.5, total: 1234567.89 });
    expect(cells.slice(4)).toEqual(['0,3', '1234,5', '1234567,89']);
  });

  it('houdt de precisie van een hoeveelheid (geen afronding op twee decimalen)', async () => {
    setNumberLocale('nl');
    expect((await row({ rowType: 'regel', quantity: 1.2345 }))[4]).toBe('1,2345');
  });

  it('een bedrag van 0 blijft 0 en wordt niet leeg', async () => {
    setNumberLocale('nl');
    const cells = await row({ rowType: 'begrotingspost', quantity: 0, unitPrice: 0, total: 0 });
    expect(cells.slice(4)).toEqual(['0', '0', '0']);
  });

  it('een negatief bedrag krijgt een gewoon minteken', async () => {
    setNumberLocale('sv');
    expect((await row({ rowType: 'regel', quantity: 1, unitPrice: -2.5, total: -2.5 }))[6]).toBe('-2,5');
  });

  it('een lege hoeveelheid blijft leeg, en een witregel heeft geen bedragen', async () => {
    expect((await row({ rowType: 'regel', quantity: null, total: 5 }))[4]).toBe('');
    expect((await row({ rowType: 'witregel' })).slice(4)).toEqual(['', '', '']);
  });
});
