/**
 * Gedeelde kern voor álle importers (XML, binair en tekst).
 *
 * Eén plek voor: getal-/eenheid-normalisatie, id/guid-generatie, de
 * CostItem-fabriek en een BudgetBuilder die hiërarchie (sortOrder/depth/
 * parentId) consistent bijhoudt. Elke importer bouwt hierop, zodat er geen
 * losse, net-iets-andere item-fabrieken meer rondzwerven.
 */
import type { CostItem, CostUnit, RowType } from '@/types/costModel';
import { CURRENCY_CODES } from '@/utils/currencies';
import { uiText } from '../../i18n/uiText';

// ── id / guid ───────────────────────────────────────────────────────────────

let _idCounter = 0;

/** Stabiele, uniek-genoeg id. Gebruikt crypto.randomUUID indien beschikbaar. */
export function genId(prefix = 'imp'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  _idCounter += 1;
  return `${prefix}-${_idCounter.toString(36)}`;
}

const GUID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
/**
 * 22-teken IFC GlobalId. 22 x 6 bits = 132 bits voor een GUID van 128 bits: het eerste teken
 * draagt maar 2 bits en is dus 0-3 (knownbug 153).
 */
export function genIfcGuid(): string {
  let out = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint8Array(22);
    crypto.getRandomValues(buf);
    for (let i = 0; i < 22; i++) out += GUID_CHARS[buf[i] % (i === 0 ? 4 : 64)];
    return out;
  }
  for (let i = 0; i < 22; i++) out += GUID_CHARS[(_idCounter * 31 + i * 7) % (i === 0 ? 4 : 64)];
  return out;
}

// ── getallen ──────────────────────────────────────────────────────────────

/**
 * Valutatekens die vóór of achter een bedrag kunnen staan. De waarde is de
 * ISO 4217-code als het teken eenduidig is; `null` bij tekens die meerdere
 * valuta's kunnen betekenen ($, C$ = CAD of NIO, ¥, kr). Langste eerst, zodat "US$" vóór "$" gaat.
 */
const CURRENCY_TOKENS: [string, string | null][] = [
  ['US$', 'USD'], ['NZ$', 'NZD'], ['HK$', 'HKD'], ['R$', 'BRL'], ['C$', null], ['A$', 'AUD'], ['S$', 'SGD'],
  ['€', 'EUR'], ['£', 'GBP'], ['₹', 'INR'], ['₽', 'RUB'], ['₺', 'TRY'], ['₩', 'KRW'], ['₪', 'ILS'],
  ['₫', 'VND'], ['₱', 'PHP'], ['฿', 'THB'], ['₦', 'NGN'], ['₴', 'UAH'], ['₡', 'CRC'], ['zł', 'PLN'], ['Kč', 'CZK'],
  ['kr.', null], ['kr', null], ['$', null], ['¥', null],
  ...CURRENCY_CODES.map((c): [string, string] => [c, c]),
];
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TOKEN_RE = [...CURRENCY_TOKENS].sort((a, b) => b[0].length - a[0].length).map(([t]) => escapeRe(t)).join('|');
const AMOUNT_RE = new RegExp(`^([+-]?)(${TOKEN_RE})?([+-]?)(.*?)(${TOKEN_RE})?$`, 'i');
const TOKEN_CODE = new Map<string, string | null>(CURRENCY_TOKENS.map(([t, c]): [string, string | null] => [t.toLowerCase(), c]));

/** Valutatekens en -codes waarbij de komma het duizendtal scheidt ("$1,234", "£1,000"). */
const COMMA_GROUP_TOKENS = new Set([
  '$', 'us$', 'nz$', 'hk$', 'c$', 'a$', 's$', '£', '¥', '₩', '₹', '₱', '฿',
  'usd', 'gbp', 'aud', 'nzd', 'cad', 'hkd', 'sgd', 'jpy', 'krw', 'cny', 'inr', 'php', 'thb', 'mxn',
]);

/** Geldige ISO 4217-code uit een bestand (hoofdletterongevoelig), anders null. */
export function normalizeCurrencyCode(raw: string | null | undefined): string | null {
  const code = (raw ?? '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

export interface ParsedAmount {
  /** Het getal; 0 bij lege of onleesbare tekst. */
  value: number;
  /** Niet-lege tekst die geen getal is (bv. "n.v.t."). Leeg telt niet als onleesbaar. */
  invalid: boolean;
  /** ISO-code van een eenduidig valutateken of -code bij het bedrag, anders null. */
  currency: string | null;
}

/**
 * Lees een getal of bedrag uit tekst. Valutatekens en -codes vóór of achter
 * het getal ("€ 1.234,56", "1.234,56 EUR", "USD 1,234.56") en spaties (ook
 * harde spaties) tellen niet mee. Er wordt nooit omgerekend.
 *
 * Decimaalteken: staan er zowel punten als komma's in, dan is het laatste
 * teken het decimaalteken ("1.234,56" en "1,234.56"). Alleen één komma →
 * NL-decimaal ("12,5"); meerdere komma's of meerdere punten → duizendtallen,
 * mits de groepen kloppen ("1.234.567", ook Indiaas "1,23,456"); "12.03.2024"
 * is dus geen getal. Een apostrof telt alleen als duizendtal vóór precies drie
 * cijfers ("1'234"); "6'2" is geen getal.
 *
 * Tekst achter het getal ("excl.", "/m", ",-") telt niet mee, en de punten
 * daarin ook niet als scheidingsteken: "EUR 1.250,00 excl." → 1250 (knownbug 279).
 */
export function parseAmount(raw: string | number | null | undefined): ParsedAmount {
  if (typeof raw === 'number') return { value: Number.isFinite(raw) ? raw : 0, invalid: !Number.isFinite(raw), currency: null };
  if (raw == null) return { value: 0, invalid: false, currency: null };
  // Een apostrof vooraan of achteraan is een tekstmarkering (CSV/Excel: "'12,50"), geen duizendtal.
  const s = String(raw).replace(/[\s\u00a0\u2007\u202f]/g, '').replace(/\u2212/g, '-').replace(/^['\u2019]+|['\u2019]+$/g, '');
  if (!s) return { value: 0, invalid: false, currency: null };
  const invalid: ParsedAmount = { value: 0, invalid: true, currency: null };
  const m = AMOUNT_RE.exec(s);
  const token = m?.[2] ?? m?.[5];
  const currency = token ? TOKEN_CODE.get(token.toLowerCase()) ?? null : null;
  // Alleen het getal zelf (teken, cijfers, scheidingstekens, exponent); wat
  // erachter staat telt niet mee, net als bij parseFloat.
  const source = m ? `${m[1] || m[3]}${m[4]}` : s;
  const core = /^[+-]?[\d.,'\u2019]*\d(?:e[+-]?\d+)?/i.exec(source)?.[0];
  if (!core || /['\u2019](?!\d{3}(?!\d))/.test(core)) return invalid;
  const exp = /e[+-]?\d+$/i.exec(core)?.[0] ?? '';
  let t = core.slice(0, core.length - exp.length).replace(/['\u2019]/g, '');
  const lastComma = t.lastIndexOf(',');
  const lastDot = t.lastIndexOf('.');
  const groupMatch = token ? /^[+-]?[1-9]\d{0,2}([.,])\d{3}$/.exec(t) : null;
  // Een scheidingsteken direct na het getal zonder decimalen ("1.250,-",
  // "1.250,=", "1,250.") is het decimaalteken van een rond bedrag; het teken
  // ín het getal is dan een duizendtal: "1.250,-" → 1250, niet 1,25.
  const wholeSep = !exp && /^[.,](?!\d)/.test(source.slice(core.length));
  const innerSeps = t.replace(/^[+-]/, '').match(/[.,]/g) ?? [];
  if (wholeSep && innerSeps.length > 0 && innerSeps.every((c) => c === innerSeps[0]) && groupsOk(t, innerSeps[0] as '.' | ',')) {
    t = t.replace(/[.,]/g, '');
  } else if (groupMatch && (groupMatch[1] === '.' || COMMA_GROUP_TOKENS.has(token!.toLowerCase()))) {
    // Bedrag met valutateken en één scheidingsteken voor precies drie cijfers
    // is een duizendtal: "€ 1.250" → 1250, "$1,234" → 1234, "₩1,000" → 1000.
    // Een komma alleen bij valuta's die de komma als duizendtal gebruiken;
    // "€ 1,500" blijft 1,5 (Nederlandse prijs met drie decimalen).
    t = t.replace(/[.,]/, '');
  } else if (lastComma >= 0 && lastDot >= 0) {
    const [dec, group]: ['.' | ',', '.' | ','] = lastComma > lastDot ? [',', '.'] : ['.', ','];
    const decAt = t.lastIndexOf(dec);
    if (!groupsOk(t.slice(0, decAt), group)) return invalid;
    t = `${t.slice(0, decAt).split(group).join('')}.${t.slice(decAt + 1)}`;
  } else if (lastComma >= 0) {
    if (t.indexOf(',') === lastComma) t = t.replace(',', '.');
    else if (groupsOk(t, ',')) t = t.replace(/,/g, '');
    else return invalid;
  } else if (lastDot >= 0 && t.indexOf('.') !== lastDot) {
    if (!groupsOk(t, '.')) return invalid;
    t = t.replace(/\./g, '');
  }
  const n = parseFloat(t + exp);
  return Number.isFinite(n) ? { value: n, invalid: false, currency } : invalid;
}

/** Geldige duizendtalgroepen per scheidingsteken: 1.234.567 en Indiaas 1,23,456. */
const GROUP_RES: Record<'.' | ',', RegExp[]> = {
  '.': [/^\d{1,3}(?:\.\d{3})+$/, /^\d{1,2}(?:\.\d{2})+\.\d{3}$/],
  ',': [/^\d{1,3}(?:,\d{3})+$/, /^\d{1,2}(?:,\d{2})+,\d{3}$/],
};

/** Klopt de groepering van een geheel getal met dit duizendtalteken? */
function groupsOk(intPart: string, sep: '.' | ','): boolean {
  const digits = intPart.replace(/^[+-]/, '');
  if (!digits.includes(sep)) return /^\d*$/.test(digits);
  return GROUP_RES[sep].some((re) => re.test(digits));
}

/**
 * Parse een getal uit tekst of number (zie `parseAmount`); leeg/onleesbaar → 0.
 * Importers met een meldingenkanaal gebruiken `parseAmount`, zodat onleesbare
 * tekst niet stil als 0 binnenkomt.
 */
export function parseNumber(raw: string | number | null | undefined): number {
  return parseAmount(raw).value;
}

/** Onleesbare getallen van de import die nu loopt; zie `withUnreadableNumbers`. */
let unreadableNumbers: { count: number; example: string } | null = null;

/**
 * Als `parseNumber`, voor een hoeveelheid of bedrag uit het bestand: tekst die
 * geen getal is wordt ook 0, maar telt mee voor de melding van
 * `withUnreadableNumbers` (knownbug 278). Niet voor aftasten ("is dit een getal?").
 */
export function readNumber(raw: string | number | null | undefined): number {
  const parsed = parseAmount(raw);
  if (parsed.invalid && unreadableNumbers && unreadableNumbers.count++ === 0) unreadableNumbers.example = String(raw).trim();
  return parsed.value;
}

/**
 * Voer een import uit en voeg één melding toe als `readNumber` daarbij tekst
 * tegenkwam die geen getal is. Alleen voor synchrone code: de telling geldt
 * voor de aanroep die nu loopt.
 */
export function withUnreadableNumbers<T extends { warnings: string[] }>(run: () => T): T {
  const outer = unreadableNumbers;
  const log = { count: 0, example: '' };
  unreadableNumbers = log;
  try {
    const result = run();
    if (log.count > 0) {
      result.warnings.push(uiText('diagnostics.unreadableNumbers', '{{count}} values could not be read as a number and were imported as 0 (for example "{{example}}").', { count: log.count, example: log.example }));
    }
    return result;
  } finally {
    unreadableNumbers = outer;
  }
}

// ── eenheden ────────────────────────────────────────────────────────────────

const UNIT_MAP: Record<string, CostUnit> = {
  st: 'st', stk: 'st', stl: 'st', stuk: 'st', stuks: 'st',
  m: 'm', m1: 'm', 'm¹': 'm', meter: 'm',
  m2: 'm²', 'm^2': 'm²', 'm²': 'm²',
  m3: 'm³', 'm^3': 'm³', 'm³': 'm³',
  kg: 'kg', ton: 'ton',
  uur: 'uur', uren: 'uur', u: 'uur', h: 'uur',
  dg: 'dgn', dgn: 'dgn', dag: 'dgn', dagen: 'dgn',
  km: 'km', keer: 'keer', ls: 'ls',
  week: 'week', weken: 'week', wk: 'week',
  mnd: 'mnd', maand: 'mnd', maanden: 'mnd',
  post: 'post', pst: 'post', eur: 'post',
  '%': '%', pm: 'pm',
};

/** Normaliseer een vrije eenheid-tekst ("m3", "M²", "stuks", "kg.") naar CostUnit. */
export function normalizeUnit(raw: string | null | undefined): CostUnit {
  return matchUnit(raw) ?? 'st';
}

/** Als `normalizeUnit`, maar `null` voor een eenheid die we niet kennen. */
export function matchUnit(raw: string | null | undefined): CostUnit | null {
  const s = (raw ?? '').trim().toLowerCase();
  // Een afkortingspunt aan het eind telt niet mee: "kg." = "kg" (knownbug 94).
  return UNIT_MAP[s] ?? UNIT_MAP[s.replace(/\.$/, '')] ?? null;
}

/**
 * UN/ECE Rec 20-codes, zoals leveranciers eenheden in BMEcat en andere XML
 * schrijven (MTR, MTK, C62 …). Zonder deze tabel werden ze allemaal "st"
 * (knownbug 71).
 */
export const REC20_UNITS: Readonly<Record<string, CostUnit>> = {
  MTR: 'm', MTK: 'm²', MTQ: 'm³', KMT: 'km',
  KGM: 'kg', TNE: 'ton',
  C62: 'st', PCE: 'st', H87: 'st', EA: 'st',
  HUR: 'uur', DAY: 'dgn', WEE: 'week', MON: 'mnd',
  LS: 'ls',
};

/** Like normalizeUnit, but undefined for a unit it does not know (instead of 'st'). */
export function knownUnit(raw: string | null | undefined): CostUnit | undefined {
  return matchUnit(raw) ?? undefined;
}

/**
 * Melding voor eenheden zonder tegenhanger die een importer ongewijzigd heeft
 * overgenomen (zoals ÖNORM doet); `null` als er geen waren.
 */
export function unknownUnitsWarning(units: Set<string>): string | null {
  if (units.size === 0) return null;
  const examples = Array.from(units).slice(0, 8).join(', ') + (units.size > 8 ? ', …' : '');
  return uiText(
    'diagnostics.importUnits.unknownUnitsKept',
    '{{count}} units without an equivalent here were kept unchanged: {{examples}}.',
    { count: units.size, examples },
  );
}

// ── CostItem-fabriek ──────────────────────────────────────────────────────

/**
 * Bouw een volledige CostItem met alle verplichte velden ingevuld. Geef alleen
 * de relevante velden mee; de rest krijgt zinnige defaults. `rowType` is altijd
 * vereist (bepaalt o.a. de default voor `verrekenbaar`).
 */
export function makeCostItem(partial: Partial<CostItem> & { rowType: RowType }): CostItem {
  const rowType = partial.rowType;
  return {
    id: genId(),
    parentId: null,
    sortOrder: 0,
    code: '',
    description: '',
    unit: 'st',
    quantity: null,
    materialPrice: null,
    laborPrice: null,
    unitPrice: 0,
    total: 0,
    isCollapsed: false,
    depth: 0,
    notes: '',
    ifcGuid: genIfcGuid(),
    staartPercentage: null,
    nr: '',
    normQuantity: null,
    normFactor: null,
    normDivisor: null,
    normUnitPrice: null,
    resourceType: null,
    resourceLibraryId: null,
    tariefGroep: null,
    verrekenbaar: rowType === 'chapter' ? 'V' : null,
    ...partial,
  };
}

// ── BudgetBuilder ─────────────────────────────────────────────────────────

/**
 * Houdt de items-lijst + oplopende sortOrder bij, zodat importers zich op de
 * mapping kunnen richten i.p.v. op boekhouding. `add` retourneert het item
 * (handig om de id als parentId voor kinderen te gebruiken).
 */
export class BudgetBuilder {
  readonly items: CostItem[] = [];
  private _sort = 0;

  add(partial: Partial<CostItem> & { rowType: RowType }): CostItem {
    const item = makeCostItem({ sortOrder: this._sort++, ...partial });
    this.items.push(item);
    return item;
  }

  get length(): number {
    return this.items.length;
  }
}
