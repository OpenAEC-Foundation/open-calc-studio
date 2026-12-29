import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changeLanguage } from '@/i18n/config';
import { importOwnLibraryFile } from '@/components/library/importOwnLibraryFile';
import { encodeWindows1252 } from '@/services/importers/windows1252';
import { loadOwnLibraries, memoryBackend, setOwnLibraryBackend } from '@/services/pricing/ownLibraries';
import type { TabularData } from '@/services/importers';

/** A price list that is not in UTF-8, through the function behind both import buttons. */

vi.mock('@/services/pricing/installOwnLibrary', () => ({ installOwnLibrary: async () => true }));
// The column dialog, confirmed without a change.
vi.mock('@/components/library/askLibraryColumnMapping', () => ({
  askLibraryColumnMapping: async (data: TabularData) => ({ columnMapping: (await import('@/services/pricing/ownLibraryImport')).detectLibraryMapping(data.headers) }),
  defaultListCurrency: () => 'EUR',
}));

const ansiFile = (text: string, name: string) => new File([encodeWindows1252(text) as BlobPart], name);

beforeEach(async () => {
  await changeLanguage('en');
  setOwnLibraryBackend(memoryBackend());
  await loadOwnLibraries();
});

describe('a price list in Windows-1252 or Latin-1', () => {
  it('reads the accents of an XML list that says it is ISO-8859-1', async () => {
    const xml = '<?xml version="1.0" encoding="ISO-8859-1"?>\n<Prijzen><Middel code="A1" type="materiaal"><Naam>Dämmplatte café</Naam><Eenheid>st</Eenheid><Prijs>12,50</Prijs></Middel></Prijzen>';
    const prepared = await importOwnLibraryFile(ansiFile(xml, 'lijst.xml'));
    expect(prepared!.items.map(i => i.description)).toEqual(['Dämmplatte café']);
  });

  it('reads the accents of a CSV that Excel saved, like the estimate import does', async () => {
    const prepared = await importOwnLibraryFile(ansiFile('Code;Omschrijving;Eenheid;Prijs\nA-1;Dämmplatte café;st;12,50\n', 'lijst.csv'));
    expect(prepared!.items.map(i => i.description)).toEqual(['Dämmplatte café']);
  });

  it('keeps reading a UTF-8 list that still declares another encoding', async () => {
    const xml = '<?xml version="1.0" encoding="ISO-8859-1"?>\n<Prijzen><Middel code="A1" type="materiaal"><Naam>Dämmplatte café</Naam><Eenheid>st</Eenheid><Prijs>12,50</Prijs></Middel></Prijzen>';
    const prepared = await importOwnLibraryFile(new File([xml], 'lijst.xml'));
    expect(prepared!.items.map(i => i.description)).toEqual(['Dämmplatte café']);
  });
});
