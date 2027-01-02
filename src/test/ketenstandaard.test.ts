// The Dutch builders' merchants' price list (SALES005, INSBOU003). All articles here are invented.
import { describe, expect, it, vi } from 'vitest';
import { importKetenstandaard } from '@/services/importers/ketenstandaardImporter';
import { installOwnLibrary } from '@/services/pricing/installOwnLibrary';
import { getOwnLibrary, loadOwnLibraries, memoryBackend, saveOwnLibrary, setOwnLibraryBackend } from '@/services/pricing/ownLibraries';
import { prepareOwnLibrary, readOwnLibraryTable } from '@/services/pricing/ownLibraryImport';

interface Price { net?: string; gross?: string; per?: string; unit?: string; start?: string; onRequest?: boolean }
const price5 = ({ net, gross, per = '1.00', unit = 'PCE', start = '2026-12-21', onRequest }: Price) => `<PriceInformation>
  <StartDatePriceInformation>${start}</StartDatePriceInformation>
  ${gross ? `<GrossPrice>${gross}</GrossPrice>` : ''}${net ? `<NetPrice>${net}</NetPrice>` : ''}
  ${onRequest ? '<PriceOnRequestIndicator>true</PriceOnRequestIndicator>' : ''}
  <PriceBase><NumberOfUnitsInPriceBasis>${per}</NumberOfUnitsInPriceBasis><PriceBasisUoM>${unit}</PriceBasisUoM></PriceBase>
</PriceInformation>`;
const line5 = (code: string, prices: Price[], extra = '') => `<TradeItemLine>
  <TradeItemIdentification><GTIN>00000000000000</GTIN><SuppliersTradeItemId>${code}</SuppliersTradeItemId></TradeItemIdentification>
  <MultiLanguageTradeItemDescription><TradeItemDescription><Description>Artikel ${code}</Description><LongDescription>Artikel ${code} 22x100</LongDescription><LanguageCode>NL</LanguageCode></TradeItemDescription></MultiLanguageTradeItemDescription>
  <TradeItemGrouping><BuyingGroup>Hout</BuyingGroup></TradeItemGrouping>
  <OrderConditions><OrderUoM>PCE</OrderUoM></OrderConditions>
  <UseUnitInformation><UseUnitDescription><Description>Een veel langere tekst over de verpakking van dit artikel</Description></UseUnitDescription></UseUnitInformation>
  ${prices.map(price5).join('')}${extra}
</TradeItemLine>`;
const sales005 = (...lines: string[]) => `<?xml version="1.0"?><PriceCatalogue xmlns="http://www.ketenstandaard.nl/artikelbericht/SALES/005"><Currency>EUR</Currency>
  <Buyer><Name>Klant</Name></Buyer><Grouping><Supplier><Name>Houthandel Test</Name></Supplier>${lines.join('')}</Grouping></PriceCatalogue>`;
const now = new Date(2027, 0, 2);
const read = (...lines: string[]) => importKetenstandaard(sales005(...lines), now);

describe('SALES005', () => {
  it('takes the net price, else the gross price, per unit', () => {
    const r = read(line5('A', [{ net: '1.73', gross: '2.00', unit: 'MTR' }]), line5('B', [{ gross: '3.50', unit: 'MTK' }]), line5('C', [{ net: '145.00', per: '1000.00' }]));
    expect(r.resources.map(a => [a.code, a.description, a.unit, a.defaultUnitPrice, a.resourceType, a.category, a.priceDate])).toEqual([
      ['A', 'Artikel A 22x100', 'm', 1.73, 'materiaal', 'Hout', '2026-12-21'],
      ['B', 'Artikel B 22x100', 'm²', 3.5, 'materiaal', 'Hout', '2026-12-21'],
      ['C', 'Artikel C 22x100', 'st', 0.145, 'materiaal', 'Hout', '2026-12-21'],
    ]);
    expect(r).toMatchObject({ currency: 'EUR', supplier: 'Houthandel Test' });
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('1 ');
  });

  it('a price of 0, on request or unreadable stays empty', () => {
    const r = read(line5('A', [{ net: '0.00' }]), line5('B', [{ net: '5.00', onRequest: true }]), line5('C', [{ net: 'bellen' }]), line5('D', []));
    expect(r.resources.map(a => a.defaultUnitPrice)).toEqual([null, null, null, null]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('bellen');
  });

  it('takes the price of today when a later one is in the file too, in any order', () => {
    const today = { net: '4', start: '2027-01-01' }, old = { net: '3', start: '2026-06-01' }, next = { net: '6', start: '2027-02-01' };
    const r = read(line5('A', [next, today, old]), line5('B', [next]));
    expect(r.resources.map(a => [a.defaultUnitPrice, a.priceDate])).toEqual([[4, '2027-01-01'], [6, '2027-02-01']]);
    expect(r.warnings).toHaveLength(1);
  });

  it('says that discounts are not in the price, and keeps a unit it does not know', () => {
    const allowance = (amount: string) => `<Allowance><AllowanceTypeCode>QD</AllowanceTypeCode><AllowanceAmount>${amount}</AllowanceAmount></Allowance>`;
    const r = read(line5('A', [{ net: '4' }], allowance('0') + allowance('3.60')), line5('B', [{ net: '4' }], allowance('0')), line5('Z', [{ net: '1.10', unit: 'MIN' }]));
    expect(r.resources[2]).toMatchObject({ unit: 'MIN', resourceType: 'overig' });
    expect(r.warnings).toHaveLength(2);
    expect(r.warnings[0]).toContain('MIN');
    expect(r.warnings[1]).toContain('1');
  });
});

describe('what the supplier says about the file', () => {
  it('a file with changes only is marked as such, a full one is not', () => {
    const code = (n: string) => sales005(line5('A', [{ net: '4' }])).replace('<Currency>', `<MutationCode>${n}</MutationCode><Currency>`);
    expect(prepareOwnLibrary('a.xml', code('4'), { now })).toMatchObject({ partial: true, warnings: [expect.stringContaining('changed articles only')] });
    expect(prepareOwnLibrary('a.xml', code('9'), { now })).toMatchObject({ warnings: [] });
    expect(prepareOwnLibrary('a.xml', code('9'), { now }).partial).toBeUndefined();
  });

  it('names discontinued articles and keeps them', () => {
    const r = read(line5('A', [{ net: '4' }]), line5('OUD', [{ net: '4' }], '<StatusCode>130</StatusCode>'));
    expect(r.resources).toHaveLength(2);
    expect(r.warnings).toEqual([expect.stringMatching(/^1 .*discontinued.*OUD/)]);
  });

  it('a net price of 0 is not filled in; the order unit counts without a price basis; the first of two prices on one day', () => {
    const noBase = line5('B', [{ net: '1.73' }]).replace(/<PriceBase>.*<\/PriceBase>/, '').replace('<OrderUoM>PCE', '<OrderUoM>MTR');
    const r = read(line5('A', [{ net: '0.00', gross: '12.50' }]), noBase, line5('C', [{ net: '10' }, { net: '7' }]));
    expect(r.resources.map(a => [a.defaultUnitPrice, a.unit])).toEqual([[12.5, 'st'], [1.73, 'm'], [10, 'st']]);
  });

  it('a second list of one supplier gets the file name behind it', async () => {
    setOwnLibraryBackend(memoryBackend());
    await loadOwnLibraries();
    const xml = sales005(line5('A', [{ net: '4' }]));
    await saveOwnLibrary(prepareOwnLibrary('hout.xml', xml, { now }).library);
    expect(prepareOwnLibrary('hout.xml', xml, { now }).library.name).toBe('Houthandel Test');
    expect(prepareOwnLibrary('platen.xml', xml, { now }).library.name).toBe('Houthandel Test (platen)');
    setOwnLibraryBackend(null);
  });

  it('asks before changes only replace a full list, and names what goes', async () => {
    setOwnLibraryBackend(memoryBackend());
    await loadOwnLibraries();
    const full = prepareOwnLibrary('hout.xml', sales005(line5('A', [{ net: '4' }]), line5('B', [{ net: '5' }])), { now }).library;
    await saveOwnLibrary(full);
    const update = (...lines: string[]) => prepareOwnLibrary('nieuw.xml', sales005(...lines).replace('<Currency>', '<MutationCode>4</MutationCode><Currency>'), { now, updateId: full.id });
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(await installOwnLibrary(update(line5('A', [{ net: '6' }])), { askReplace: false })).toBe(false);
    expect(ask.mock.calls[0][0]).toMatch(/changed articles only.*\(1\): B/);
    expect(getOwnLibrary(full.id)?.count).toBe(2);
    // Nothing goes: nothing to ask.
    expect(await installOwnLibrary(update(line5('A', [{ net: '6' }]), line5('B', [{ net: '5' }])), { askReplace: false })).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    ask.mockRestore();
    setOwnLibraryBackend(null);
  });
});

describe('INSBOU003', () => {
  const xml = `<?xml version="1.0"?><PriceCatalogue><MessageFunctionCode>9</MessageFunctionCode><CurrencyCode>EUR</CurrencyCode><Supplier><Name>Bouwstoffen Test</Name></Supplier><Buyer><Name>Klant</Name></Buyer><Grouping>${['7', '8'].map(code => `<TradeItemLine>
    <TradeItemIdentification><GTIN>00000000000000</GTIN><SuppliersTradeItemIdentification>${code}</SuppliersTradeItemIdentification></TradeItemIdentification>
    <TradeItemDescription>VUREN 22X100\\LENGTE 300</TradeItemDescription><OrderConditions><MeasureUnitCode>PCE</MeasureUnitCode></OrderConditions>
    <PriceInformation><StartDatePriceInformation>2026-12-21</StartDatePriceInformation><GrossPrice>50</GrossPrice><PriceBase><NumberOfUnitsInPriceBasis>100</NumberOfUnitsInPriceBasis><MeasureUnitPriceBasis>KGM</MeasureUnitPriceBasis></PriceBase></PriceInformation>
  </TradeItemLine>`).join('')}</Grouping></PriceCatalogue>`;

  it('becomes a library with the name of the supplier, without the column dialog', async () => {
    expect(await readOwnLibraryTable('lijst.xml', xml)).toBeNull();
    const { library, items } = prepareOwnLibrary('lijst.xml', xml, { now });
    expect(library).toMatchObject({ name: 'Bouwstoffen Test', currency: 'EUR', count: 2 });
    expect(items[0]).toMatchObject({ code: '7', description: 'VUREN 22X100 LENGTE 300', unit: 'kg', defaultUnitPrice: 0.5, priceDate: '2026-12-21' });
  });
});
