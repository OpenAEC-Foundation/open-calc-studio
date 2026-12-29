import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyGaebX84, importGaeb } from '@/services/importers/gaebImporter';
import { bidderFromCompany, exportGaebX84, splitPostalCity, type GaebBidder } from '@/services/export/gaebX84Exporter';
import { childElement, childElements, parseLiteXml, textContent, type XElement } from '@/services/importers/liteXml';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import type { CostItem, CostSchedule } from '@/types/costModel';

// Eigen, schema-geldig X83 (GAEB DA XML 3.3) met meerdere niveaus, umlauts,
// een OZ-index, een Pauschalposition, alternatieven, Bedarfspositionen met en
// zonder GB, een freie Menge en een toeslagpost (#197).
const X83 = readFileSync(join(process.cwd(), 'src/test/fixtures/imports/gaeb-schulhaus.x83'), 'utf8');
const NOW = new Date(2026, 11, 21, 9, 30, 0);
const BIDDER: GaebBidder = { name: 'Bau Müller GmbH & Co. KG', street: 'Hauptstraße 5', postalCode: '70327', city: 'Stuttgart', email: 'angebot@example.org' };

const PRICES: Record<string, { price: number; quantity?: number }> = {
  '01.01.0010': { price: 2500 },
  '01.01.0020': { price: 18.4 },
  '01.01.0030A': { price: 12.345 },
  '01.02.0010': { price: 55 },
  '01.02.0020': { price: 60 },   // alternatief: niet in het totaal
  '01.02.0030': { price: 48 },   // Bedarfsposition ohne GB: niet in het totaal
  '01.02.0040': { price: 4.5, quantity: 30 }, // freie Menge: de inschrijver geeft de hoeveelheid
  '01.02.0050': { price: 20 },   // Bedarfsposition mit GB: telt mee
  // 02.0010 blijft zonder prijs
};

function priced(items: CostItem[]): CostItem[] {
  return recalculateItems(items.map((i) => {
    const p = PRICES[i.code];
    return p && i.rowType === 'begrotingspost'
      ? { ...i, materialPrice: p.price, unitPrice: p.price, quantity: p.quantity ?? i.quantity }
      : i;
  }));
}

function imported() {
  const result = importGaeb(X83, 'LV300.x83');
  const schedule = { currency: 'EUR', ...result.schedule } as CostSchedule;
  return { schedule, items: priced(result.items) };
}

/** Alle Item/MarkupItem-elementen met hun OZ, in documentvolgorde. */
function positions(xml: string): { oz: string; el: XElement }[] {
  const out: { oz: string; el: XElement }[] = [];
  const walk = (body: XElement, path: string[]) => {
    for (const c of body.children) {
      if (typeof c === 'string') continue;
      if (c.name === 'BoQCtgy') { const b = childElement(c, 'BoQBody'); if (b) walk(b, [...path, c.attrs.RNoPart]); }
      if (c.name === 'Itemlist') for (const i of c.children) {
        if (typeof i !== 'string' && (i.name === 'Item' || i.name === 'MarkupItem')) out.push({ oz: [...path, i.attrs.RNoPart].join('.') + (i.attrs.RNoIndex ?? ''), el: i });
      }
    }
  };
  walk(childElement(childElement(childElement(parseLiteXml(xml), 'Award'), 'BoQ'), 'BoQBody')!, []);
  return out;
}
const field = (el: XElement, name: string) => textContent(childElement(el, name)).trim();

describe('GAEB X83 import keeps what the X84 needs (#197)', () => {
  it('embeds the X83 and links every item to its OZ, index included', () => {
    const result = importGaeb(X83, 'LV300.x83');
    const posts = result.items.filter((i) => i.rowType === 'begrotingspost');
    expect(posts.map((i) => i.code)).toEqual(['01.01.0010', '01.01.0020', '01.01.0030A', '01.02.0010', '01.02.0020', '01.02.0030', '01.02.0040', '01.02.0050', '02.0010']);
    expect(result.schedule.gaebSource?.source).toBe(X83);
    expect(result.schedule.gaebSource?.fileName).toBe('LV300.x83');
    expect(Object.values(result.schedule.gaebSource!.references)).toEqual(posts.map((i) => i.code));
    expect(result.items.find((i) => i.code === '01.01')?.description).toBe('Erdarbeiten & Gründung');
    expect(posts[0].notes).toBe('Baustelle einrichten und räumen,\neinschließlich Bauzaun.');
  });

  it('says which items count in the estimate total but not in a bid total (knownbug 77)', () => {
    const warning = importGaeb(X83).warnings.find((w) => w.includes('alternatives'));
    expect(warning).toContain('01.02.0020, 01.02.0030');
  });

  it('adds the markup rows of a new estimate at 0 %, with German VAT, so markups can be entered', () => {
    const result = importGaeb(X83);
    const staart = result.items.filter((i) => i.rowType.startsWith('staart_'));
    expect(staart.map((i) => i.rowType)).toContain('staart_wr'); // Wagnis und Gewinn, from the German set
    expect(staart.filter((i) => !i.rowType.startsWith('staart_btw') && i.staartPercentage !== null).every((i) => i.staartPercentage === 0)).toBe(true);
    expect(staart.find((i) => i.rowType === 'staart_btw')?.staartPercentage).toBe(19);
    expect(result.schedule.country).toBe('DE');
    expect(result.schedule.currency).toBe('EUR');
  });

  it('does not embed a source for other phases', () => {
    expect(importGaeb(X83.replace('<DP>83</DP>', '<DP>86</DP>')).schedule.gaebSource).toBeUndefined();
  });
});

describe('GAEB X84 export (#197)', () => {
  it('writes a DA84 bid with the X83 structure, IDs and item numbers', () => {
    const { schedule, items } = imported();
    const result = exportGaebX84({ schedule, items, bidder: BIDDER, now: NOW, appVersion: '2026.52.0' });
    const root = parseLiteXml(result.xml);
    expect(root.attrs.xmlns).toBe('http://www.gaeb.de/GAEB_DA_XML/DA84/3.3');
    const award = childElement(root, 'Award')!;
    expect(field(award, 'DP')).toBe('84');
    expect(field(childElement(root, 'GAEBInfo')!, 'Date')).toBe('2026-12-21');
    expect(field(childElement(root, 'PrjInfo')!, 'NamePrj')).toBe('Sanierung Grundschule Süd');
    expect(childElement(award, 'OWN')).toBeNull();
    const address = childElement(childElement(award, 'CTR'), 'Address')!;
    expect(field(address, 'Name1')).toBe('Bau Müller GmbH & Co. KG');
    expect(field(address, 'PCode')).toBe('70327');
    expect(childElement(award, 'BoQ')!.attrs.ID).toBe('BOQ1');
    expect(childElements(childElement(childElement(award, 'BoQ'), 'BoQInfo'), 'BoQBkdn')).toHaveLength(4);

    const pos = positions(result.xml);
    expect(pos.map((p) => p.oz)).toEqual(['01.01.0010', '01.01.0020', '01.01.0030A', '01.01.0040', '01.02.0010', '01.02.0020', '01.02.0030', '01.02.0040', '01.02.0050', '02.0010']);
    expect(pos.map((p) => p.el.attrs.ID)).toEqual(['I010', 'I020', 'I030', 'M040', 'I110', 'I120', 'I130', 'I140', 'I150', 'I210']);
    // Geen teksten, geen eenheden of kenmerken uit het bestek.
    expect(result.xml).not.toMatch(/<Description|<QU>|<LblTx|<Remark|<Provis|<ALNSerNo|<LumpSumItem/);
  });

  it('prices every item, keeps alternatives and contingencies out of the totals', () => {
    const { schedule, items } = imported();
    const result = exportGaebX84({ schedule, items, bidder: BIDDER, now: NOW });
    const pos = Object.fromEntries(positions(result.xml).map((p) => [p.oz, p.el]));
    expect(field(pos['01.01.0030A'], 'UP')).toBe('12.345');
    expect(field(pos['01.01.0030A'], 'IT')).toBe('493.80');
    expect(field(pos['01.02.0020'], 'IT')).toBe('4800.00');
    expect(field(pos['01.02.0030'], 'IT')).toBe('480.00');
    // Freie Menge: alleen hier staat een hoeveelheid in de X84.
    expect(field(pos['01.02.0040'], 'Qty')).toBe('30.000');
    expect(childElement(pos['01.02.0010'], 'Qty')).toBeNull();
    // Toeslagpost: de grondslag (alle posten van de titel), zonder toeslagsatz.
    expect(field(pos['01.01.0040'], 'ITMarkup')).toBe('5303.00');
    expect(childElement(pos['01.01.0040'], 'IT')).toBeNull();
    // Zonder prijs: de post staat erin, zonder UP en IT.
    expect(pos['02.0010'].children.filter((c) => typeof c !== 'string')).toHaveLength(0);

    const ctgy = (oz: string) => {
      const totals: Record<string, string> = {};
      const walk = (n: XElement, path: string[]) => {
        for (const c of n.children) {
          if (typeof c === 'string') continue;
          if (c.name === 'BoQCtgy') {
            const p = [...path, c.attrs.RNoPart];
            totals[p.join('.')] = field(childElement(c, 'Totals')!, 'Total');
            const b = childElement(c, 'BoQBody'); if (b) walk(b, p);
          }
        }
      };
      walk(childElement(childElement(childElement(parseLiteXml(result.xml), 'Award'), 'BoQ'), 'BoQBody')!, []);
      return totals[oz];
    };
    expect(ctgy('01.01')).toBe('5303.00');
    expect(ctgy('01.02')).toBe('4635.00');  // 4400 + 135 + 100
    expect(ctgy('01')).toBe('9938.00');
    expect(ctgy('02')).toBe('0.00');
    expect(result.total).toBe(9938);
    expect(result.xml).toContain('<Total>9938.00</Total>');
    expect(result.pricedCount).toBe(8);
    expect(result.unpricedCodes).toEqual(['02.0010']);
    expect(result.warnings.join('\n')).toMatch(/1 items have no unit price.*02\.0010/);
    expect(result.warnings.join('\n')).toMatch(/1 markup items/);
  });

  it('leaves omitted items (NotAppl, GAEB 3.1 style) out of the total', () => {
    const { schedule, items } = imported();
    const x83 = X83.replace('<Provis>WithTotal</Provis>', '<NotAppl>Yes</NotAppl>');
    const result = exportGaebX84({ schedule, items, x83, bidder: BIDDER, now: NOW });
    expect(result.total).toBe(9838);
  });

  it('spreads the markups of the estimate over the unit prices', () => {
    const { schedule, items } = imported();
    const ak = makeCostItem({ id: 'ak', rowType: 'staart_ak', parentId: null, sortOrder: 9999, description: 'AK', staartPercentage: 10 });
    const result = exportGaebX84({ schedule, items: recalculateItems([...items, ak]), bidder: BIDDER, now: NOW });
    const pos = Object.fromEntries(positions(result.xml).map((p) => [p.oz, p.el]));
    expect(field(pos['01.02.0010'], 'UP')).toBe('60.500');
    expect(result.warnings[0]).toMatch(/Markups and rounding \(10\.00%\)/);
  });

  it('follows an item whose code was changed after the import', () => {
    const { schedule, items } = imported();
    const renamed = items.map((i) => i.code === '01.02.0010' ? { ...i, code: 'MW-1' } : i);
    const pos = Object.fromEntries(positions(exportGaebX84({ schedule, items: renamed, bidder: BIDDER, now: NOW }).xml).map((p) => [p.oz, p.el]));
    expect(field(pos['01.02.0010'], 'UP')).toBe('55.000');
  });

  it('works for an estimate without embedded X83 when the X83 is given, matching on item number', () => {
    const { schedule, items } = imported();
    const { gaebSource: _dropped, ...plain } = schedule;
    const result = exportGaebX84({ schedule: plain as CostSchedule, items, x83: X83, bidder: BIDDER, now: NOW });
    expect(result.total).toBe(9938);
  });

  it('reports a changed quantity and an item that is not in the X83', () => {
    const { schedule, items } = imported();
    const changed = items.map((i) => i.code === '01.02.0010' ? { ...i, quantity: 81 } : i);
    const extra = makeCostItem({ id: 'extra', rowType: 'begrotingspost', parentId: null, sortOrder: 5000, code: '99.0010', description: 'Extra', quantity: 1, materialPrice: 10, unitPrice: 10 });
    const result = exportGaebX84({ schedule, items: recalculateItems([...changed, extra]), bidder: BIDDER, now: NOW });
    const text = result.warnings.join('\n');
    expect(text).toMatch(/quantity differs from the X83 at 01\.02\.0010/);
    expect(text).toMatch(/Item 99\.0010 is not in the X83/);
    // De aanbieding rekent met de hoeveelheid uit het bestek.
    expect(result.total).toBe(9938);
  });

  it('round-trips: the X84 applied to a fresh X83 import gives the same prices', () => {
    const { schedule, items } = imported();
    const xml = exportGaebX84({ schedule, items, bidder: BIDDER, now: NOW }).xml;
    const fresh = importGaeb(X83).items;
    const applied = applyGaebX84(xml, fresh);
    expect(applied.pricedCount).toBe(8);
    const byCode = Object.fromEntries(applied.items.filter((i) => i.rowType === 'begrotingspost').map((i) => [i.code, i.unitPrice]));
    for (const [code, { price }] of Object.entries(PRICES)) expect(byCode[code]).toBe(price);
  });

  it('refuses what it cannot write correctly', () => {
    const { schedule, items } = imported();
    const go = (over: Partial<Parameters<typeof exportGaebX84>[0]>) => () => exportGaebX84({ schedule, items, bidder: BIDDER, now: NOW, ...over });
    expect(go({ bidder: { ...BIDDER, name: '' } })).toThrow(/must name the bidder/);
    expect(go({ schedule: { ...schedule, currency: 'CHF' } })).toThrow(/X83 is in EUR and the estimate in CHF/);
    expect(go({ x83: X83.replace('<DP>83</DP>', '<DP>81</DP>') })).toThrow(/phase 81/);
    expect(go({ x83: X83.replace('<Version>3.3</Version>', '<Version>3.0</Version>') })).toThrow(/version 3\.0/);
    expect(go({ schedule: { ...schedule, gaebSource: undefined } })).toThrow(/needs the GAEB X83/);
  });

  it('takes the version from the namespace when the X83 has no GAEBInfo (as the MCP check file)', () => {
    const minimal = '<?xml version="1.0"?><GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3"><PrjInfo><NamePrj>Bridge</NamePrj><Cur>EUR</Cur></PrjInfo><Award><DP>83</DP><BoQ><BoQBody><BoQCtgy RNoPart="01"><LblTx>Concrete</LblTx><BoQBody><Itemlist><Item RNoPart="0010"><Qty>12.5</Qty><QU>m3</QU><Description><CompleteText><OutlineText><OutlTxt><TextOutlTxt><p>Concrete C30</p></TextOutlTxt></OutlTxt></OutlineText></CompleteText></Description></Item></Itemlist></BoQBody></BoQCtgy></BoQBody></BoQ></Award></GAEB>';
    const { schedule, items } = importGaeb(minimal, 'bridge.x83');
    const withPrice = recalculateItems(items.map((i) => i.code === '01.0010' ? { ...i, materialPrice: 145.5, unitPrice: 145.5 } : i));
    const { xml } = exportGaebX84({ schedule: schedule as CostSchedule, items: withPrice, bidder: BIDDER, now: NOW });
    expect(xml).toContain('xmlns="http://www.gaeb.de/GAEB_DA_XML/DA84/3.3"');
    expect(xml).toMatch(/<Version>3\.3<\/Version>\s*<VersDate>2021-05<\/VersDate>/);
    expect(xml).toMatch(/<DP>84<\/DP>[\s\S]*<UP>145\.500<\/UP>/);
  });

  it('takes the bidder from the company details of the report', () => {
    expect(splitPostalCity('1234 AB Amsterdam')).toEqual({ postalCode: '1234 AB', city: 'Amsterdam' });
    expect(splitPostalCity('70327 Stuttgart')).toEqual({ postalCode: '70327', city: 'Stuttgart' });
    expect(splitPostalCity('Stuttgart')).toEqual({ postalCode: '', city: 'Stuttgart' });
    expect(bidderFromCompany({ name: 'Bouw BV', postalAddress: 'Dorpsstraat 1', postalCity: '1234 AB Ergens', phone: '' }))
      .toEqual({ name: 'Bouw BV', street: 'Dorpsstraat 1', postalCode: '1234 AB', city: 'Ergens', phone: undefined, fax: undefined, email: undefined });
  });

  // Schemacontrole met de officiële XSD's; die staan niet in de repo. Zet
  // GAEB_XSD_DIR op de uitgepakte map "Leistungsverzeichnis" (zie scripts/validate-gaeb.py).
  it.skipIf(!process.env.GAEB_XSD_DIR)('passes the GAEB DA XML 3.3 X84 schema', () => {
    const { schedule, items } = imported();
    const dir = mkdtempSync(join(tmpdir(), 'gaeb-x84-'));
    const file = join(dir, 'bid.x84');
    writeFileSync(file, exportGaebX84({ schedule, items, bidder: BIDDER, now: NOW }).xml);
    expect(() => execFileSync('python', ['scripts/validate-gaeb.py', file], { encoding: 'utf8' })).not.toThrow();
  });
});
