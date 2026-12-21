import { uiText } from '../../i18n/uiText';
/**
 * GAEB DA XML X84 (Angebotsabgabe) — schrijft een geprijsde aanbieding op
 * het oorspronkelijke X83-bestek (#197).
 *
 * De X83 is de mal: structuur, OZ-nummers (RNoPart/RNoIndex), ID's,
 * volgorde, BoQBkdn, valuta en versie komen er ongewijzigd uit. Uit de
 * begroting komen alleen de eenheidsprijzen (en bij een "freie Menge" de
 * hoeveelheid). Teksten gaan niet mee: een X84 draagt alleen prijzen, de
 * aanbesteder legt hem naast zijn eigen X83.
 *
 * Regels (GAEB DA XML 3.1–3.3, "Regeln für DA84" en het X84-schema):
 * - Award: DP 84, CTR (de inschrijver) verplicht; geen OWN.
 * - BoQInfo en elke BoQCtgy krijgen verplicht Totals/Total.
 * - Item: alleen Qty (bij een freie Menge), UP en IT. ALNGroupNo, Provis,
 *   LumpSumItem, NotAppl, QU, … vervallen.
 * - MarkupItem: ITMarkup (de grondslag) is verplicht.
 * - Remarks en PerfDescr vervallen.
 *
 * Wat niet in het totaal telt (zoals het officiële GAEB-voorbeeld 2008-001
 * laat zien): alternatieve posten (ALNSerNo ≠ 0), Bedarfspositionen ohne GB
 * (Provis WithoutTotal) en vervallen posten (NotAppl). Ze krijgen wél hun
 * eenheidsprijs.
 *
 * Opslagen: de staart van de begroting (AK, W&R, afronding; geen btw) wordt
 * naar rato in de eenheidsprijzen verwerkt, want een GAEB-aanbieding kent
 * alleen eenheidsprijzen.
 */
import type { CompanyInfo, CostItem, CostSchedule } from '@/types/costModel';
import { buildXml, type XmlNode } from '@/services/exporters/xmlBuilder';
import { childElement, childElements, parseLiteXml, textContent, type XElement } from '@/services/importers/liteXml';
import { getStaartBreakdown } from '@/services/calculation/calculator';
import { gaebCode } from '@/services/importers/gaebImporter';

/** Het X83-bestek waaruit de begroting komt, bewaard in het project (#197). */
export interface GaebSource {
  version: 1;
  /** De X83 zoals ingelezen. */
  source: string;
  fileName?: string;
  /** Begrotingspost-id → OZ, zodat een gewijzigde code de koppeling niet breekt. */
  references: Record<string, string>;
}

/** De inschrijver (CTR/Address). Name1, Street, PCode en City zijn verplicht in het schema. */
export interface GaebBidder {
  name: string;
  street: string;
  postalCode: string;
  city: string;
  contact?: string;
  phone?: string;
  fax?: string;
  email?: string;
}

export interface GaebX84Input {
  schedule: CostSchedule;
  items: CostItem[];
  /** Het X83-bestek; zonder wordt `schedule.gaebSource` gebruikt. */
  x83?: string;
  bidder: GaebBidder;
  /** Voor tests: vaste datum en tijd in GAEBInfo. */
  now?: Date;
  appVersion?: string;
}

export interface GaebX84Result {
  xml: string;
  warnings: string[];
  /** Totaal van de aanbieding (BoQInfo/Totals/Total). */
  total: number;
  pricedCount: number;
  unpricedCodes: string[];
}

const SUPPORTED_VERSIONS = ['3.1', '3.2', '3.3'];
const NS_31 = 'http://www.gaeb.de/GAEB_DA_XML/200407';

const value = (el: XElement | null, name: string): string => textContent(childElement(el, name)).trim();
const round = (n: number, digits: number): number => {
  const f = 10 ** digits;
  return Math.round((n + Math.sign(n) * Number.EPSILON) * f) / f;
};
const fixed = (n: number, digits: number): string => round(n, digits).toFixed(digits);
const parseNumber = (raw: string): number | null => {
  if (!raw.trim()) return null;
  const n = Number(raw.trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const el = (tag: string, children: (XmlNode | string)[] = [], attrs?: XmlNode['attrs']): XmlNode => ({ tag, attrs, children });
const text = (tag: string, s: string): XmlNode => el(tag, [s]);

/** Een X83-element ongewijzigd overnemen (zonder witruimte tussen elementen). */
function copy(node: XElement): XmlNode {
  const elements = node.children.filter((c): c is XElement => typeof c !== 'string');
  const strings = node.children.filter((c): c is string => typeof c === 'string');
  const attrs = Object.fromEntries(Object.entries(node.attrs).filter(([k]) => !k.startsWith('xmlns') && !k.includes(':')));
  if (elements.length === 0) return el(node.name, strings.join('') ? [strings.join('')] : [], attrs);
  return el(node.name, elements.map(copy), attrs);
}

/** Schema-lengtes: Name1–4 max. 40 tekens; een langere naam loopt door in Name2…Name4. */
function nameLines(name: string): string[] {
  const words = name.trim().split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= 40) line = next;
    else { if (line) lines.push(line); line = word.slice(0, 40); }
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

/** "1234 AB Plaats", "70327 Stuttgart", "Stuttgart" → postcode en plaats. */
export function splitPostalCity(raw: string): { postalCode: string; city: string } {
  const s = raw.trim();
  const m = s.match(/^((?:[A-Z]{1,2}-)?\d{4,5}(?:\s?[A-Z]{2})?)\s+(.+)$/i);
  return m ? { postalCode: m[1].trim(), city: m[2].trim() } : { postalCode: '', city: s };
}

/** De inschrijver uit de bedrijfsgegevens van het rapport. */
export function bidderFromCompany(company: Partial<CompanyInfo> | null | undefined): GaebBidder {
  const c = company ?? {};
  const { postalCode, city } = splitPostalCity(c.postalCity || c.visitCity || '');
  return {
    name: (c.name ?? '').trim(),
    street: (c.postalAddress || c.visitAddress || '').trim(),
    postalCode, city,
    phone: c.phone?.trim() || undefined,
    fax: c.fax?.trim() || undefined,
    email: c.email?.trim() || undefined,
  };
}

interface Priced { up: number | null; it: number | null; qty: number | null; counted: boolean; id: string }

/** The VersDate of each supported version (the dates in the official XSD file names). */
const VERS_DATES: Record<string, string> = { '3.1': '2009-12', '3.2': '2013-10', '3.3': '2021-05' };

export function exportGaebX84(input: GaebX84Input): GaebX84Result {
  const { schedule, items, bidder } = input;
  const source = input.x83 ?? schedule.gaebSource?.source;
  if (!source) throw new Error(uiText('diagnostics.gaebX84.noSource', 'An X84 bid needs the GAEB X83 bill of quantities it answers. Import the X83 first, or choose it when exporting.'));
  const root = parseLiteXml(source);
  const award = childElement(root, 'Award');
  if (root.name !== 'GAEB' || !award) throw new Error(uiText('diagnostics.gaebImporter.notAGAEBDAXMLFile', 'Not a GAEB DA XML file.'));
  const phase = value(award, 'DP');
  if (phase !== '83') throw new Error(uiText('diagnostics.gaebX84.notX83', 'An X84 bid can only be written on a GAEB X83 bill of quantities (this file is phase {{p0}}).', { p0: phase || '?' }));
  const info = childElement(root, 'GAEBInfo');
  // Version from GAEBInfo, else from the namespace (DA83/3.3; 200407 = 3.1): GAEBInfo is optional.
  const nsVersion = (root.attrs.xmlns ?? '').match(/\/DA8\d\/(3\.\d)$/)?.[1] ?? ((root.attrs.xmlns ?? '').endsWith('/200407') ? '3.1' : '');
  const version = value(info, 'Version') || nsVersion;
  if (!SUPPORTED_VERSIONS.includes(version)) throw new Error(uiText('diagnostics.gaebX84.version', 'GAEB DA XML version {{p0}} is not supported for X84 export (supported: 3.1, 3.2, 3.3).', { p0: version || '?' }));
  const boq = childElement(award, 'BoQ');
  const body = childElement(boq, 'BoQBody');
  const boqInfo = childElement(boq, 'BoQInfo');
  if (!boq || !body) throw new Error(uiText('diagnostics.gaebImporter.theGAEBFileHasNoBoQBody', 'The GAEB file has no BoQBody.'));
  if (childElements(boq, 'LotGrp').length) throw new Error(uiText('diagnostics.gaebX84.lots', 'This X83 is split into lots (LotGrp); X84 export of lots is not supported yet.'));
  if (!bidder.name.trim() || !bidder.street.trim() || !bidder.city.trim()) {
    throw new Error(uiText('diagnostics.gaebX84.bidder', 'A GAEB bid must name the bidder. Fill in the company name, address and city in the report settings first.'));
  }

  const sourceCurrency = value(childElement(award, 'AwardInfo'), 'Cur') || value(childElement(root, 'PrjInfo'), 'Cur');
  if (sourceCurrency && schedule.currency && sourceCurrency.toUpperCase() !== schedule.currency.toUpperCase() && !(sourceCurrency === 'DM' && schedule.currency === 'EUR')) {
    throw new Error(uiText('diagnostics.gaebX84.currency', 'The X83 is in {{p0}} and the estimate in {{p1}}. Prices are not converted; set the estimate currency to {{p0}} first.', { p0: sourceCurrency, p1: schedule.currency }));
  }

  const warnings: string[] = [];
  // Opslagen naar rato in de eenheidsprijzen (zonder btw).
  const staart = getStaartBreakdown(items);
  const net = staart.aanneemsom + staart.afronding;
  const factor = staart.kostprijs > 0 && Math.abs(net - staart.kostprijs) > 0.005 ? net / staart.kostprijs : 1;
  if (factor !== 1) {
    warnings.push(uiText('diagnostics.gaebX84.markups', 'Markups and rounding ({{p0}}%) are spread over the unit prices; a GAEB bid has unit prices only.', { p0: ((factor - 1) * 100).toFixed(2) }));
  }

  // OZ → begrotingspost: eerst via de bij de import bewaarde koppeling, dan via de code.
  const posts = items.filter(i => i.rowType === 'begrotingspost');
  const byOz = new Map<string, CostItem>();
  const references = input.x83 ? {} : schedule.gaebSource?.references ?? {};
  const byId = new Map(posts.map(i => [i.id, i]));
  for (const [id, oz] of Object.entries(references)) {
    const item = byId.get(id);
    if (item) byOz.set(oz, item);
  }
  for (const item of posts) if (item.code && !byOz.has(item.code) && !Object.prototype.hasOwnProperty.call(references, item.id)) byOz.set(item.code, item);

  // Eerste ronde: alle posten prijzen, zodat toeslagposten en hoofdstukken hun grondslag hebben.
  const priced = new Map<XElement, Priced>();
  const usedPosts = new Set<CostItem>();
  const unpricedCodes: string[] = [];
  const quantityChanged: string[] = [];
  const freeQtyMissing: string[] = [];
  const priceAt = (item: XElement, code: string): Priced => {
    const post = byOz.get(code);
    if (post) usedPosts.add(post);
    const freeQty = value(item, 'QtyTBD') === 'Yes';
    const sourceQty = parseNumber(value(item, 'Qty'));
    const qty = freeQty ? (post?.quantity ?? null) : sourceQty;
    if (freeQty && qty === null) freeQtyMissing.push(code);
    if (!freeQty && post && sourceQty !== null && post.quantity !== null && Math.abs(post.quantity - sourceQty) > 0.0005) quantityChanged.push(code);
    const unit = post && Number.isFinite(post.unitPrice) && post.unitPrice !== 0 ? round(post.unitPrice * factor, 3) : null;
    if (unit === null) unpricedCodes.push(code);
    const alnSerNo = value(item, 'ALNSerNo');
    const counted = value(item, 'NotAppl') !== 'Yes' && value(item, 'Provis') !== 'WithoutTotal' && (!alnSerNo || Number(alnSerNo) === 0);
    const it = unit === null ? null : round((qty ?? 0) * unit, 2);
    return { up: unit, it, qty: freeQty ? qty : null, counted, id: item.attrs.ID };
  };
  // Hoofdstuktotalen al in deze ronde: een toeslagpost kan naar een later hoofdstuk verwijzen.
  const ctgyTotals = new Map<string, number>();
  const firstPass = (part: XElement, path: string[]): number => {
    let total = 0;
    for (const child of part.children) {
      if (typeof child === 'string') continue;
      if (child.name === 'BoQCtgy') {
        const nested = childElement(child, 'BoQBody');
        const sub = nested ? firstPass(nested, [...path, child.attrs.RNoPart || '']) : 0;
        ctgyTotals.set(child.attrs.ID, sub);
        total += sub;
      } else if (child.name === 'Itemlist') {
        for (const item of childElements(child, 'Item')) {
          const p = priceAt(item, gaebCode(path, item));
          priced.set(item, p);
          if (p.counted && p.it !== null) total += p.it;
        }
      }
    }
    return round(total, 2);
  };
  firstPass(body, []);

  // Grondslagen voor toeslagposten.
  const itById = new Map<string, number>();
  for (const p of priced.values()) if (p.counted && p.it !== null) itById.set(p.id, p.it);
  const markedTotal = [...priced.entries()]
    .filter(([item, p]) => value(item, 'MarkupIt') === 'Yes' && p.counted)
    .reduce((s, [, p]) => s + (p.it ?? 0), 0);
  let markupCount = 0;

  const writeItemlist = (list: XElement): { node: XmlNode; total: number } => {
    const out: XmlNode[] = [];
    let total = 0;
    let segment = 0;        // AllInCat: de posten sinds het vorige blok toeslagposten
    let lastWasMarkup = false;
    for (const child of list.children) {
      if (typeof child === 'string') continue;
      if (child.name === 'Item') {
        const p = priced.get(child)!;
        if (lastWasMarkup) { segment = 0; lastWasMarkup = false; }
        const kids: XmlNode[] = [];
        if (p.qty !== null) kids.push(text('Qty', fixed(p.qty, 3)));
        if (p.up !== null) kids.push(text('UP', fixed(p.up, 3)), text('IT', fixed(p.it ?? 0, 2)));
        out.push(el('Item', kids, { ID: child.attrs.ID, RNoPart: child.attrs.RNoPart, RNoIndex: child.attrs.RNoIndex }));
        if (p.counted && p.it !== null) { total += p.it; segment += p.it; }
      } else if (child.name === 'MarkupItem') {
        markupCount++;
        lastWasMarkup = true;
        const type = value(child, 'MarkupType');
        let base = segment;
        if (type === 'IdentAsMark') base = markedTotal;
        else if (type === 'ListInSubQty') {
          base = 0;
          for (const sub of childElements(child, 'MarkupSubQty')) {
            for (const ref of childElements(sub, 'RefItem')) base += itById.get(ref.attrs.IDRef) ?? ctgyTotals.get(ref.attrs.IDRef) ?? 0;
          }
        }
        out.push(el('MarkupItem', [text('ITMarkup', fixed(base, 2))], { ID: child.attrs.ID, RNoPart: child.attrs.RNoPart, RNoIndex: child.attrs.RNoIndex }));
      }
      // Remark en PerfDescr vervallen in DA 84.
    }
    return { node: el('Itemlist', out), total };
  };

  const writeBody = (part: XElement, path: string[]): { node: XmlNode; total: number } => {
    const out: XmlNode[] = [];
    let total = 0;
    for (const child of part.children) {
      if (typeof child === 'string') continue;
      if (child.name === 'BoQCtgy') {
        const nested = childElement(child, 'BoQBody');
        const inner = nested ? writeBody(nested, [...path, child.attrs.RNoPart || '']) : { node: el('BoQBody'), total: 0 };
        out.push(el('BoQCtgy', [...(nested ? [inner.node] : []), el('Totals', [text('Total', fixed(inner.total, 2))])], { ID: child.attrs.ID, RNoPart: child.attrs.RNoPart }));
        total += inner.total;
      } else if (child.name === 'Itemlist') {
        const list = writeItemlist(child);
        out.push(list.node);
        total += list.total;
      }
    }
    return { node: el('BoQBody', out), total: round(total, 2) };
  };
  const boqBody = writeBody(body, []);

  for (const post of posts) {
    if (!usedPosts.has(post) && post.unitPrice) {
      warnings.push(uiText('diagnostics.gaebX84.extraItem', 'Item {{p0}} is not in the X83 bill of quantities and is not in the bid.', { p0: post.code || post.description }));
    }
  }
  if (unpricedCodes.length) {
    warnings.push(uiText('diagnostics.gaebX84.unpriced', '{{p0}} items have no unit price and are in the bid without a price: {{p1}}', { p0: unpricedCodes.length, p1: listCodes(unpricedCodes) }));
  }
  if (quantityChanged.length) {
    warnings.push(uiText('diagnostics.gaebX84.quantity', 'The quantity differs from the X83 at {{p0}}. The bid uses the tender quantity.', { p0: listCodes(quantityChanged) }));
  }
  if (freeQtyMissing.length) {
    warnings.push(uiText('diagnostics.gaebX84.freeQuantity', 'The bidder chooses the quantity at {{p0}} (free quantity), but the estimate has none. Enter a quantity there.', { p0: listCodes(freeQtyMissing) }));
  }
  if (markupCount) {
    warnings.push(uiText('diagnostics.gaebX84.markupItems', '{{p0}} markup items are in the bid with their base amount but without a markup rate.', { p0: markupCount }));
  }

  const now = input.now ?? new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const progName = `Open Calc Studio${input.appVersion ? ` ${input.appVersion}` : ''}`.slice(0, 60);

  const gaebInfo = el('GAEBInfo', [
    text('Version', version),
    text('VersDate', value(info, 'VersDate') || VERS_DATES[version]),
    text('Date', date),
    text('Time', time),
    text('ProgSystem', 'Open Calc Studio'),
    text('ProgName', progName),
  ]);
  const prjInfo = childElement(root, 'PrjInfo');
  const namePrj = value(prjInfo, 'NamePrj');
  const prjId = value(prjInfo, 'PrjID');
  const awardInfo = childElement(award, 'AwardInfo');
  const awardInfoKids: XmlNode[] = [];
  const boqId = value(awardInfo, 'BoQID');
  if (boqId && version !== '3.1') awardInfoKids.push(text('BoQID', boqId));
  if (sourceCurrency) {
    awardInfoKids.push(text('Cur', sourceCurrency));
    const curLbl = value(awardInfo, 'CurLbl') || value(prjInfo, 'CurLbl');
    if (curLbl) awardInfoKids.push(text('CurLbl', curLbl));
  }
  awardInfoKids.push(text('BidDate', date));

  const names = nameLines(bidder.name);
  const address = el('Address', [
    ...names.map((n, i) => text(`Name${i + 1}`, n)),
    text('Street', bidder.street.trim().slice(0, 40)),
    text('PCode', bidder.postalCode.trim().slice(0, 20)),
    text('City', bidder.city.trim().slice(0, 40)),
    ...(bidder.contact ? [text('Contact', bidder.contact.slice(0, 40))] : []),
    ...(bidder.phone ? [text('Phone', bidder.phone.slice(0, 20))] : []),
    ...(bidder.fax ? [text('Fax', bidder.fax.slice(0, 20))] : []),
    ...(bidder.email ? [text('Email', bidder.email.slice(0, 256))] : []),
  ]);
  if (bidder.street.trim().length > 40 || bidder.city.trim().length > 40) warnings.push(uiText('diagnostics.gaebX84.addressShortened', 'The bidder address is longer than GAEB allows (40 characters) and was shortened.'));

  const boqInfoKids: XmlNode[] = [text('Name', value(boqInfo, 'Name') || (namePrj || 'LV').slice(0, 20))];
  for (const bkdn of childElements(boqInfo, 'BoQBkdn')) boqInfoKids.push(copy(bkdn));
  boqInfoKids.push(el('Totals', [text('Total', fixed(boqBody.total, 2))]));

  const sourceNs = root.attrs.xmlns ?? '';
  const xmlns = version === '3.1' ? (sourceNs || NS_31) : `http://www.gaeb.de/GAEB_DA_XML/DA84/${version}`;

  const doc = el('GAEB', [
    gaebInfo,
    ...(namePrj ? [el('PrjInfo', [text('NamePrj', namePrj.slice(0, 60)), ...(prjId && version !== '3.1' ? [text('PrjID', prjId)] : [])])] : []),
    el('Award', [
      text('DP', '84'),
      el('AwardInfo', awardInfoKids),
      el('CTR', [address]),
      el('BoQ', [el('BoQInfo', boqInfoKids), boqBody.node], { ID: boq.attrs.ID }),
    ]),
  ]);
  return {
    xml: buildXml(doc, { xmlns }),
    warnings,
    total: boqBody.total,
    pricedCount: [...priced.values()].filter(p => p.up !== null).length,
    unpricedCodes,
  };
}

function listCodes(codes: string[]): string {
  return codes.length > 8 ? `${codes.slice(0, 8).join(', ')}, …` : codes.join(', ');
}
