/**
 * FIEBDC-3 (.bc3) exporter — schrijft de begroting als Spaans
 * uitwisselbestand (fiebdc.es): ~V-kop, ~C-concepten, ~D-decomposities,
 * ~M-metingen en ~T-teksten, gecodeerd als Windows-1252 ("ANSI") of — als
 * de tekst daar niet in past — als UTF-8 met die tekenset in de kop.
 *
 * Mapping vanuit OCS: hoofdstukken → concepten met `#`-suffix, posten →
 * partida's (hoeveelheid via ~M, met positiepad), rekenregels →
 * basisconcepten met rendement = hoeveelheid middel per posteenheid en
 * prijs = prijs/middel (+ loon). Staartregels worden niet geëxporteerd — BC3
 * kent geen opslagen-cascade; de ontvanger rekent met zijn eigen indirecte
 * kosten.
 *
 * Een concept is in BC3 één ~C-record dat vanuit meerdere decomposities
 * wordt aangehaald. Rekenregels, kale posten en samengestelde posten die
 * inhoudelijk identiek zijn (zelfde code, omschrijving, eenheid, prijs,
 * tekst en — voor samengestelde posten — dezelfde samenstelling) delen
 * daarom één concept; alleen als dezelfde code voor iets anders wordt
 * gebruikt krijgt de tweede een `_n`-suffix. Hoofdstukken blijven altijd
 * uniek.
 */
import { regelParts } from '@/services/calculation/regelParts';
import type { CostItem, CostSchedule, MeasurementLine, PriceRounding } from '@/types/costModel';
import { encodeWindows1252, fitsWindows1252 } from '@/services/importers/windows1252';
import { normalizePriceRounding, roundHalfUp } from '@/services/calculation/priceRounding';
import { evaluateLineExpression, normalizeLineExpression } from '@/services/measurement/lineExpression';
import { foldMeasurementColumns, measurementDecimalsOf } from '@/services/measurement/measurementLines';
import { looseLinesAsItems } from '@/services/exporters/looseLines';

/**
 * Getal als BC3-tekst: punt als decimaalteken, geen exponentnotatie, geen
 * overbodige nullen en geen drijvende-kommaruis. Ten hoogste 6 decimalen
 * zodra die het getal reproduceren (relatief binnen 1e-9): een opgetelde
 * kostprijs `434687.42649000004` wordt `434687.42649`. Een getal dat echt
 * meer decimalen heeft (TCQ-rendement `0.119760479041916`, ppl-prijs
 * `282.6300019752`) houdt ze — afronden op 6 decimalen verschuift bij
 * pesetabedragen in de miljoenen de rijtotalen met meer dan 0,01 — maar op
 * 15 significante cijfers, zodat de ruis van de 16e/17e digit wegvalt.
 */
const num = (n: number | null | undefined): string => {
  const v = n ?? 0;
  if (!Number.isFinite(v) || v === 0) return '0';
  const six = Math.round(v * 1e6) / 1e6;
  const clean = Math.abs(six - v) <= 1e-9 * Math.abs(v) ? six : Number(v.toPrecision(15));
  const s = String(clean);
  if (!/e/i.test(s)) return s === '-0' ? '0' : s;
  const fixed = clean.toFixed(20).replace(/\.?0+$/, '');
  return fixed === '' || fixed === '-0' ? '0' : fixed;
};

/** Veldtekst veiligmaken: |, ~ en \ zijn structuurtekens in BC3. */
const esc = (s: string | null | undefined): string =>
  (s ?? '').replace(/[|~\\]/g, ' ').replace(/\r?\n/g, ' ').trim();

/**
 * Tekst voor een ~T-record: regeleinden mogen (en horen) blijven — het
 * record loopt gewoon door tot de volgende `~`. Genormaliseerd naar CRLF.
 */
const escText = (s: string | null | undefined): string =>
  (s ?? '').replace(/[|~\\]/g, ' ').replace(/\r?\n/g, '\r\n').trim();

/**
 * Detailregels van een ~M-record (#96): per meetregel
 * `TIPO\COMENTARIO\UNIDADES\LONGITUD\LATITUD\ALTURA\`. Een leeg vak blijft
 * leeg. Tussentotalen krijgen type 1 (sinds het vorige) of 2 (vanaf het begin).
 *
 * Regelformules (#45) worden type 3, met de formule als commentaar. In BC3
 * geldt een formule ook voor de regels eronder, tot de volgende: alleen
 * waar de formule wisselt komt een type-3-regel. Een gewone regel ná een
 * formule krijgt daarom zijn eigen product als formule ("a*b"), anders
 * rekende het andere programma hem met de formule erboven.
 *
 * Eigen kolommen (#139) kent BC3 niet: ze worden eerst verrekend in de vier
 * vakken of de formule (`foldMeasurementColumns`), zodat de uitkomst klopt.
 */
const measurementDetail = (it: CostItem): string => {
  const row = (tipo: string, comment: string, dims: string[]): string => [tipo, comment, ...dims].join('\\') + '\\';
  const dim = (v: number | null): string => (v == null ? '' : num(v));
  const values = (l: MeasurementLine) => [l.count, l.length, l.width, l.height];
  /** Het product van de ingevulde vakken als formule; geen vak ingevuld: 0. */
  const productExpression = (l: MeasurementLine): string =>
    values(l).map((v, i) => (v == null ? '' : 'abcd'[i])).filter(Boolean).join('*') || '0';
  /** Of een tekstregel zonder getallen onder deze formule 0 oplevert. */
  const emptyLineIsZero = (expr: string | undefined): boolean =>
    !expr || !evaluateLineExpression(expr, { a: null, b: null, c: null, d: null });
  let active: string | undefined;
  const out: string[] = [];
  for (const l of (it.measurementLines ?? []).map(foldMeasurementColumns)) {
    if (l.subtotal) {
      out.push(row(l.subtotal === 'partial' ? '1' : '2', esc(l.description), ['', '', '', '']));
      continue;
    }
    const dims = values(l).map(dim);
    // Alleen een leesbare formule; een lege of kapotte (handmatig bewerkt bestand) telt als geen.
    const own = l.expression ? normalizeLineExpression(l.expression) ?? undefined : undefined;
    // Een tekstregel zonder getallen en zonder formule: gewoon een tekstregel,
    // zolang de formule erboven daar 0 oplevert. Geen "0"-formule, die kwam
    // bij de import terug als ƒ 0 op een notitie.
    if (!own && active !== undefined && values(l).every((v) => v == null) && emptyLineIsZero(active)) {
      out.push(row('', esc(l.description), dims));
      continue;
    }
    const wanted = own ?? (active !== undefined ? productExpression(l) : undefined);
    if (wanted === undefined || wanted === active) {
      out.push(row('', esc(l.description), dims));
      continue;
    }
    // Een formuleregel heeft geen plek voor een omschrijving: die komt op
    // een tekstregel erboven, als die niets oplevert. De import zet hem
    // weer op de formuleregel. Levert de formule erboven op lege vakken
    // niet 0 op ("a+1"), dan kan dat niet en valt de omschrijving weg; de
    // getallen blijven kloppen.
    if (l.description.trim() && emptyLineIsZero(active)) out.push(row('', esc(l.description), ['', '', '', '']));
    out.push(row('3', esc(wanted), dims));
    active = wanted;
  }
  return out.join('');
};

const TYPE_BY_RESOURCE: Record<string, string> = {
  arbeid: '1',
  materieel: '2',
  materiaal: '3',
};

/** Afgeronde prijs zoals hij in het bestand komt — de basis voor gelijkheid. */
const money = (n: number): number => Math.round(n * 1e6) / 1e6;

/** Scheidingsteken in handtekeningen van concepten (komt in geen veld voor). */
const SEP = String.fromCharCode(1);

export type Bc3Charset = 'ANSI' | 'UTF-8';

/**
 * ~K-record voor een begroting met een afrondingsregel (#83), in de oude
 * indeling van veld 1 (DN\DD\DS\DR\DI\DP\DC\DM\DIVISA): die lezen alle
 * programma's, en zonder veld 3 vallen nieuwere lezers erop terug.
 *
 * DI = regel, DP en DC = eenheidsprijs (zonder CI zijn die gelijk), DM =
 * posttotaal. DN, DD, DS en DR gaan over hoeveelheden en rendementen; die
 * mogen nooit worden afgerond. De standaard (2/2/2/3) of een vast getal zou
 * een lezer 93,732 laten afronden tot 93,73, of een rendement 0,0125 tot
 * 0,013. Een negatief getal betekent volgens de specificatie "ten hoogste
 * zoveel decimalen"; -9 is wat CYPE zelf voor DN schrijft.
 *
 * DS (decimalen van een meetregel en de som van de meting) is de
 * uitzondering: met een eigen instelling voor de afmetingenstaat (#139) komt
 * die erin, zodat Presto en CYPE de meetregels net zo afronden als wij.
 * Zonder instelling blijft het -9, zoals voorheen.
 */
const kRecordFor = (r: PriceRounding, currency: string, ds: number | undefined): string =>
  `~K|-9\\-9\\${ds ?? -9}\\-9\\${r.line}\\${r.unitPrice}\\${r.unitPrice}\\${r.total}\\${currency}\\|`;

/**
 * ~K veld 2 (`CI\GG\BI\BAJA\IVA`) uit de opslagregels, zoals de BC3-import
 * ze maakt: GG = staart_ak en BI = staart_wr, allebei vlak over de directe
 * kosten (staartBasis 'kostprijs'), IVA = staart_btw. Alleen als elke opslag
 * met een percentage daarin past; een Nederlandse staart (ABK, AK over
 * onderaanneming, risico, winst, een opslag die op een andere opslag
 * rekent, …) laat zich zo niet schrijven en krijgt geen veld 2.
 * CI blijft 0: die staat als %-regel in de posten.
 */
function kCoefficientsOf(items: CostItem[]): string | null {
  const pct = new Map<string, number>();
  for (const it of items) {
    if (!it.rowType.startsWith('staart_') || it.rowType === 'staart_afronding') continue;
    const p = it.staartPercentage ?? 0;
    const flat = it.staartBasis === 'kostprijs';
    const fits = it.rowType === 'staart_btw'
      || ((it.rowType === 'staart_ak' || it.rowType === 'staart_wr') && (flat || p === 0));
    if (fits) {
      // A second markup of the same kind with a percentage (#189) has no field of its own.
      if (p !== 0 && pct.get(it.rowType)) return null;
      pct.set(it.rowType, pct.get(it.rowType) || p);
    } else if (p !== 0) return null;
  }
  if (pct.size === 0) return null;
  return ['0', num(pct.get('staart_ak')), num(pct.get('staart_wr')), '', num(pct.get('staart_btw'))].join('\\');
}

/**
 * True when the estimate has markups the way BC3 writes them (a GG or BI row on
 * the direct costs), but they do not all fit ~K field 2, for instance because of
 * an own markup next to them (#189). The file then has no markups at all, and the
 * person exporting should hear that.
 */
export function bc3MarkupsLeftOut(items: CostItem[]): boolean {
  const spanishStyle = items.some((it) =>
    (it.rowType === 'staart_ak' || it.rowType === 'staart_wr') && it.staartBasis === 'kostprijs' && (it.staartPercentage ?? 0) !== 0);
  return spanishStyle && kCoefficientsOf(items) === null;
}

export function buildBc3(schedule: CostSchedule, items: CostItem[], charset: Bc3Charset = 'ANSI'): string {
  /**
   * Afrondingsregel van de begroting (#83). Is hij er, dan rekent de
   * calculator een post met alleen regels per regel en per eenheidsprijs
   * afgerond; dat moet het bestand ook doen (~K, rendementen, ~C-prijs).
   */
  const rounding = normalizePriceRounding(schedule.priceRounding);
  const cLines: string[] = [];
  const dRecords: string[] = [];
  const mRecords: string[] = [];
  const tRecords: string[] = [];

  const byParent = new Map<string | null, CostItem[]>();
  /** Alle kinderen behalve staartregels, zoals de calculator ze ziet. */
  const kindsOf = new Map<string | null, string[]>();
  for (const it of looseLinesAsItems(items)) {
    if (it.rowType.startsWith('staart_')) continue;
    const kinds = kindsOf.get(it.parentId) ?? [];
    kinds.push(it.rowType);
    kindsOf.set(it.parentId, kinds);
    if (it.rowType === 'witregel') continue;
    const list = byParent.get(it.parentId) ?? [];
    list.push(it);
    byParent.set(it.parentId, list);
  }
  const isContainer = (it: CostItem): boolean =>
    it.rowType === 'chapter' || it.rowType === 'begrotingspost' || it.rowType === 'bewakingspost';

  // ── Codes en gedeelde concepten ──────────────────────────────────────────
  // `used` bewaakt uniciteit (hoofdletterongevoelig, zoals lezers de codes
  // opzoeken); `bySignature` deelt één code uit aan inhoudelijk gelijke
  // concepten zodat een middel dat in 200 posten zit ook één ~C-record is.
  const used = new Set<string>();
  const bySignature = new Map<string, string>();
  const lineOf = new Map<string, number>();   // code → index in cLines
  const typeOf = new Map<string, string>();   // code → TIPO in dat ~C
  let auto = 0;
  const allocate = (rawCode: string): string => {
    // Spaties binnen een code komen in echte bestanden voor en blijven staan;
    // alleen '#' is gereserveerd (hoofdstuk-/wortelmarkering).
    const base = esc(rawCode).replace(/#/g, '').trim() || `C${String(++auto).padStart(4, '0')}`;
    let code = base;
    let n = 1;
    while (used.has(code.toUpperCase())) code = `${base}_${n++}`;
    used.add(code.toUpperCase());
    return code;
  };

  const conceptLine = (code: string, unit: string, summary: string, price: number, type: string): string =>
    `~C|${code}|${esc(unit)}|${esc(summary)}|${num(price)}||${type}|`;
  const textRecord = (code: string, text: string | null | undefined): void => {
    const t = escText(text);
    if (t) tRecords.push(`~T|${code}|${t}|`);
  };

  /**
   * Concept opzoeken of aanmaken. Een kale post en een rekenregel met
   * dezelfde code, omschrijving, eenheid, prijs en tekst zijn hetzelfde
   * concept (een prijzenbank noemt zijn middelen ook als posten). Het type
   * (arbeid/materieel/materiaal) komt van de regel; een kale post heeft er
   * geen ('0') en neemt het over van de regel als die er later bij komt.
   *
   * Een rekenregel kent geen samenstelling. Verwijst hij naar een concept
   * dat elders wél samengesteld is (een hulpprijs uit een prijzenbank), dan
   * deelt hij dat concept — ook als zijn prijs afwijkt van wat de
   * samenstelling oplevert: prijzenbanken (BCCA, Arquímedes) gebruiken de
   * op 2 decimalen afgeronde catalogusprijs als middel terwijl de
   * samenstelling meer decimalen geeft. De ~C-prijs is dan die van het
   * middel (zoals in het origineel), de ~D levert de post-prijs; bij
   * herimport komen beide bedragen ongewijzigd terug. Andersom krijgt een
   * concept dat als middel begon alsnog zijn ~D als dezelfde kop later mét
   * samenstelling langskomt.
   *
   * Een kale post (zonder samenstelling) deelt nooit een concept waarvan de
   * ~C-prijs van zijn eigen prijs afwijkt: bij herimport zou hij anders
   * een ander bedrag krijgen.
   */
  const withParts = new Set<string>();
  const fromRegel = new Set<string>();   // concepten aangemaakt door een rekenregel
  const fromPost = new Set<string>();    // concepten (ook) gebruikt door een kale post
  const catalog = new Map<string, number>(); // ~C-prijs als die van een middel komt
  const byBase = new Map<string, string[]>(); // kop zonder prijs → codes
  const concept = (it: CostItem, unit: string, price: number, type: string, parts: string[]): string => {
    const isRegel = it.rowType === 'regel';
    const base = [it.code, unit, esc(it.description), escText(it.notes)].join(SEP);
    const head = [base, num(price)].join(SEP);
    const sig = parts.length > 0 ? [head, ...parts].join(SEP) : head;
    let known = bySignature.get(sig);
    if (known && parts.length === 0 && !isRegel && catalog.has(known) && catalog.get(known) !== price) {
      known = undefined; // kale post: eigen prijs moet de ~C-prijs blijven
    }
    if (!known) {
      const byHead = bySignature.get(head);
      if (byHead && parts.length === 0) {
        known = byHead;
      } else if (parts.length > 0) {
        // Samengestelde post: een concept met dezelfde kop dat nog geen ~D
        // heeft (zelfde prijs, of als middel met catalogusprijs).
        // Nooit een concept dat zelf in deze ~D staat: dat gaf een ~D die
        // naar zichzelf verwijst (post met één regel met dezelfde kop).
        const own = new Set(parts.map((p) => p.split('\\')[0].toUpperCase()));
        const free = (c: string): boolean => !withParts.has(c) && !own.has(c.toUpperCase());
        const candidate = byHead && free(byHead) ? byHead
          : (byBase.get(base) ?? []).find((c) => free(c) && fromRegel.has(c) && !fromPost.has(c));
        if (candidate) {
          dRecords.push(`~D|${candidate}|${parts.join('\\')}\\|`);
          withParts.add(candidate);
          if (candidate !== byHead) catalog.set(candidate, Number(cLines[lineOf.get(candidate)!].split('|')[4]));
          bySignature.set(sig, candidate);
          known = candidate;
        }
      } else if (isRegel) {
        // Rekenregel: een samengesteld concept met dezelfde kop dat nog
        // geen middelprijs heeft, krijgt die van deze regel in zijn ~C.
        const candidate = (byBase.get(base) ?? []).find((c) => withParts.has(c) && !catalog.has(c) && !fromPost.has(c));
        if (candidate) {
          cLines[lineOf.get(candidate)!] = conceptLine(candidate, unit, it.description, price, type !== '0' ? type : typeOf.get(candidate) ?? '0');
          catalog.set(candidate, price);
          bySignature.set(head, candidate);
          known = candidate;
        }
      }
    }
    if (known) {
      if (isRegel) fromRegel.add(known); else if (parts.length === 0) fromPost.add(known);
      if (type !== '0' && typeOf.get(known) === '0') {
        cLines[lineOf.get(known)!] = conceptLine(known, unit, it.description, catalog.get(known) ?? price, type);
        typeOf.set(known, type);
      }
      return known;
    }
    const code = allocate(it.code);
    bySignature.set(sig, code);
    bySignature.set(head, code);
    byBase.set(base, [...(byBase.get(base) ?? []), code]);
    if (isRegel) fromRegel.add(code); else if (parts.length === 0) fromPost.add(code);
    lineOf.set(code, cLines.length);
    typeOf.set(code, type);
    cLines.push(conceptLine(code, unit, it.description, price, type));
    textRecord(code, it.notes);
    if (parts.length > 0) {
      dRecords.push(`~D|${code}|${parts.join('\\')}\\|`);
      withParts.add(code);
    }
    return code;
  };

  // ── Rekenregels ──────────────────────────────────────────────────────────

  /**
   * Prijs per eenheid van het middel, zoals de calculator hem rekent:
   * norm-model → prijs/middel; direct-model (loon of geen norm) → prijs + loon.
   */
  const regelPrice = (k: CostItem): number => money(regelParts(k).resourcePrice);

  /**
   * Rendement (hoeveelheid middel per eenheid van de post). De norm zelf
   * als die het berekende bedrag reproduceert (verreweg het meest, en
   * zonder afrondingsruis); anders afgeleid van het bedrag, zodat het
   * direct-model van de calculator en een afwijkend aantal op de regel ook
   * goed in het bestand komen.
   *
   * Met een afrondingsregel (#83) is het bedrag van de regel aantal × het
   * afgeronde bedrag per eenheid, plus op de grootste regel het restje van
   * de post. Een daarvan afgeleid rendement (0,70003) zou de lezer opnieuw
   * afronden en verkeerd uitkomen. Dan komt het rendement uit de velden zelf:
   * de norm, maal aantal van de regel ÷ aantal van de post als die afwijken
   * (0 bij een regel met aantal 0, zoals een rendement 0 uit een BC3).
   */
  const regelYield = (k: CostItem, postQty: number, price: number, rounded: boolean): number => {
    const own = regelParts(k).yieldPerUnit;
    if (postQty === 0) return own;
    if (rounded) {
      const qty = k.quantity ?? 0;
      return qty === postQty ? own : own * (qty / postQty);
    }
    const expected = own * price * postQty;
    if (Math.abs(expected - k.total) <= 1e-9 * Math.max(1, Math.abs(k.total))) return own;
    return price !== 0 ? (k.total / postQty) / price : 0;
  };

  /**
   * Opslagregel zoals de BC3-importer hem aanmaakt: eenheid '%', norm = het
   * percentage als fractie en prijs/middel = de grondslag (de som van de
   * voorgaande regels, of — TCQ-conventie — alleen de arbeid daarin). Die
   * laatste eigenschap is de toets — een gewone regel die toevallig '%' als
   * eenheid heeft rekent norm × prijs en blijft een gewone regel. Geeft de
   * grondslag terug, of null.
   */
  const percentageBase = (k: CostItem, running: number, labour: number): number | null => {
    // Gemarkeerde opslagregel (sinds de calculator de grondslag zelf rekent).
    if (k.percentageBase === 'labour') return labour;
    // 'subtotal' (indirecte kosten) wordt een gewone %-regel: FIEBDC kent
    // geen aparte grondslag; bij de standaarddecimalen is het bedrag gelijk.
    if (k.percentageBase === 'running' || k.percentageBase === 'subtotal') return running;
    // Oudere begrotingen: herkennen aan eenheid en grondslag.
    if (k.unit !== '%' || (k.laborPrice ?? 0) !== 0) return null;
    const nup = k.normUnitPrice ?? 0;
    const near = (b: number): boolean => Math.abs(nup - b) <= 0.005 * Math.max(1, Math.abs(b));
    if (near(running)) return running;
    if (near(labour)) return labour;
    return null;
  };

  // ── Samengestelde concepten (posten, geneste bewakingsposten) ────────────

  interface Composition { parts: string[]; unitCost: number; }

  /**
   * Decompositie van een post: rekenregels en geneste bewakingsposten, elk
   * met rendement per eenheid van de post. Een geneste bewakingspost wordt
   * een hulpconcept (prijs per eenheid van de ouder, rendement 1).
   */
  const compose = (post: CostItem, postQty: number, nested = false): Composition => {
    const parts: string[] = [];
    let unitCost = 0;
    let labour = 0;
    // Rondt de calculator deze post af? Alleen een begrotingspost met een
    // regel, een aantal en rekenregels (eventueel met tekstregels) eronder (zie
    // `applyRounding` in de calculator). Dan is de ~C-prijs de afgeronde
    // eenheidsprijs (47,28, niet 47,2665), gaat een percentage over de
    // afgeronde som, en rekent de lezer met de ~K precies hetzelfde. Een
    // geneste post rekent hier per eenheid van de ouder en blijft zoals hij was.
    const kinds = kindsOf.get(post.id) ?? [];
    // Tekst- en witregels hebben geen bedrag; de calculator rondt zo'n post
    // gewoon af, dus de export ook.
    const r = rounding && !nested && post.rowType === 'begrotingspost' && postQty !== 0
      && kinds.includes('regel') && kinds.every((t) => t === 'regel' || t === 'tekstregel' || t === 'witregel')
      ? rounding : null;
    const line = (n: number): number => (r ? roundHalfUp(n, r.line) : n);
    for (const k of byParent.get(post.id) ?? []) {
      if (k.rowType === 'regel') {
        const base = percentageBase(k, unitCost, labour);
        if (base != null) {
          // Percentage-concept: prijs 0 in ~C (de grondslag is per partida
          // anders en hoort niet bij het concept), de fractie in ~D.
          const pct = k.normQuantity ?? 0;
          parts.push(`${concept(k, '%', 0, '0', [])}\\1\\${num(pct)}`);
          unitCost += line(base * pct);
          continue;
        }
        const price = regelPrice(k);
        const rend = regelYield(k, postQty, price, r != null);
        parts.push(`${concept(k, k.unit, price, TYPE_BY_RESOURCE[k.resourceType ?? ''] ?? '0', [])}\\1\\${num(rend)}`);
        unitCost += line(rend * price);
        if (k.resourceType === 'arbeid') labour += line(rend * price);
      } else if (k.rowType === 'bewakingspost' || k.rowType === 'begrotingspost') {
        const perUnit = postQty !== 0 ? k.total / postQty : k.total;
        const { parts: sub } = compose(k, postQty !== 0 ? postQty : 1, true);
        parts.push(`${concept(k, k.unit, money(perUnit), '0', sub)}\\1\\1`);
        unitCost += perUnit;
      }
    }
    return { parts, unitCost: r ? roundHalfUp(unitCost, r.unitPrice) : money(unitCost) };
  };

  /** Partida: concept (gedeeld bij gelijke inhoud) plus een eigen ~M per voorkomen. */
  const writePost = (it: CostItem, parentCode: string, path: number[]): string => {
    const qty = it.quantity ?? 0;
    const { parts, unitCost } = compose(it, qty);
    const price = parts.length > 0 ? unitCost : money(it.unitPrice);
    const code = concept(it, it.unit, price, '0', parts);
    mRecords.push(`~M|${parentCode}\\${code}|${path.join('\\')}\\|${num(qty)}|${measurementDetail(it)}|`);
    return code;
  };

  // ── Hoofdstukken ─────────────────────────────────────────────────────────

  const chapterCode = new Map<string, string>();
  const codeOfChapter = (it: CostItem): string => {
    let code = chapterCode.get(it.id);
    if (!code) {
      code = `${allocate(it.code)}#`;
      chapterCode.set(it.id, code);
    }
    return code;
  };

  /** Kinderen die in de decompositie van een hoofdstuk (of de wortel) komen. */
  const structural = (parentId: string | null): CostItem[] =>
    (byParent.get(parentId) ?? []).filter(isContainer);

  const writeChapter = (it: CostItem, path: number[]): void => {
    const code = codeOfChapter(it);
    cLines.push(conceptLine(code, '', it.description, it.total, '0'));
    textRecord(code, it.notes);
    writeBranch(code, structural(it.id), path);
  };

  /** Decompositie + kinderen van een hoofdstuk of de wortel. */
  const writeBranch = (parentCode: string, kids: CostItem[], path: number[]): void => {
    // Codes van posten zijn pas bekend na hun samenstelling; daarom eerst
    // de kinderen schrijven en de ~D daarna invoegen.
    const parts: string[] = [];
    const dIndex = dRecords.length;
    kids.forEach((k, i) => {
      const childPath = [...path, i + 1];
      if (k.rowType === 'chapter') {
        parts.push(`${codeOfChapter(k)}\\1\\1`);
        writeChapter(k, childPath);
      } else {
        parts.push(`${writePost(k, parentCode, childPath)}\\1\\1`);
      }
    });
    if (parts.length > 0) dRecords.splice(dIndex, 0, `~D|${parentCode}|${parts.join('\\')}\\|`);
  };

  // ── Wortel ───────────────────────────────────────────────────────────────

  const projectName = esc(schedule.projectName || schedule.name || 'Begroting');
  const rootCode = 'OCS##';
  used.add('OCS');
  const top = structural(null);
  const rootTotal = top.reduce((s, i) => s + i.total, 0);
  cLines.push(conceptLine(rootCode, '', projectName, rootTotal, '0'));
  textRecord(rootCode, schedule.description);
  writeBranch(rootCode, top, []);

  // ~V: | eigenschap | formaatversie | programma | kop | tekenset |
  const header = `~V||FIEBDC-3/2004|Open Calc Studio||${charset}|||||`;
  // ~K: decimalen + DIVISA. Met een afrondingsregel altijd (zie kRecordFor),
  // zodat CYPE/Presto dezelfde bedragen uitrekenen. Zonder regel geldt EUR
  // met de standaarddecimalen van de specificatie; die schrijven we hier
  // ook, zodat alleen de valuta verandert. Een begroting in euro's zonder
  // regel krijgt geen ~K (zelfde bestand als voorheen). Bedragen worden niet
  // omgerekend.
  //
  // Met een instelling voor de afmetingenstaat (#139) altijd een ~K, met die
  // decimalen als DS. Zonder afrondingsregel staan de prijsdecimalen dan op
  // de standaard van de specificatie (2), en dat is wat een lezer zonder ~K
  // ook al aanneemt; getypte aantallen, maten en rendementen (DN, DD, DR)
  // krijgen -9: die ronden wij niet af, dus een lezer ook niet.
  const currency = /^[A-Z]{3}$/.test(schedule.currency ?? '') ? schedule.currency! : 'EUR';
  const ds = schedule.measurementDecimals === undefined ? undefined : measurementDecimalsOf(schedule);
  // Opslagen die in ~K passen (GG, BI, IVA) gaan in veld 2, zodat ze een
  // BC3-rondreis overleven; dan is er altijd een ~K.
  const coefficients = kCoefficientsOf(items);
  const kRecord = rounding ? [kRecordFor(rounding, currency, ds)]
    : ds !== undefined ? [`~K|-9\\-9\\${ds}\\-9\\2\\2\\2\\2\\${currency}\\|`]
    : currency !== 'EUR' ? [`~K|2\\2\\2\\3\\2\\2\\2\\2\\${currency}\\|`]
    // Alleen voor de opslagen: DS -9, zodat de meetstaat niet op 2 decimalen terugkomt.
    : coefficients ? [`~K|2\\2\\-9\\3\\2\\2\\2\\2\\${currency}\\|`] : [];
  if (coefficients) kRecord[0] += `${coefficients}|`;
  return [header, ...kRecord, ...cLines, ...dRecords, ...mRecords, ...tRecords].join('\r\n') + '\r\n';
}

/**
 * Bytes van het bestand: Windows-1252 zolang alle tekens daarin passen,
 * anders UTF-8 (FIEBDC-3 kent die tekenset sinds 2012; oudere lezers
 * tonen dan hooguit de accenten verkeerd, maar er gaat niets verloren).
 */
export function buildBc3Bytes(schedule: CostSchedule, items: CostItem[]): { bytes: Uint8Array; charset: Bc3Charset } {
  const ansi = buildBc3(schedule, items, 'ANSI');
  if (fitsWindows1252(ansi)) return { bytes: encodeWindows1252(ansi), charset: 'ANSI' };
  return { bytes: new TextEncoder().encode(buildBc3(schedule, items, 'UTF-8')), charset: 'UTF-8' };
}

export { encodeWindows1252 } from '@/services/importers/windows1252';

export function exportBc3(schedule: CostSchedule, items: CostItem[]): void {
  const { bytes } = buildBc3Bytes(schedule, items);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${schedule.projectName || schedule.name || 'begroting'}.bc3`;
  a.click();
  URL.revokeObjectURL(url);
}
