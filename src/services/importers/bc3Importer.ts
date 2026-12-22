/**
 * FIEBDC-3 (.bc3) importer — het Spaanse uitwisselformaat voor
 * bouwbegrotingen en prijzenboeken (fiebdc.es).
 *
 * Tekstformaat: records beginnen met `~X|` (X = recordtype), velden worden
 * gescheiden door `|`, subvelden door `\`. Relevante records:
 *
 *   ~V  bestandskop (o.a. tekenset: ANSI / 850 / 437 / UTF-8)
 *   ~C  concept: code(s) | eenheid | omschrijving | prijs(zen) | datum | type
 *   ~D  decompositie: ouder | kind\factor\rendement\kind\factor\rendement…
 *   ~Y  idem, aanvullend (wordt samengevoegd met ~D)
 *   ~M  meting: pad-naar-kind | positie | totaal | detailregels | etiket
 *   ~N  idem, aanvullend
 *   ~T  omschrijvende tekst bij een concept
 *
 * Hiërarchie via code-suffix: `##` = wortel (project), `#` = hoofdstuk.
 * Mapping naar OCS: hoofdstuk → chapter, partida → begrotingspost (aantal uit
 * ~M), basisconcepten in de decompositie → rekenregels met
 * aantal = partida-meting, norm = factor × rendement en prijs/middel = de
 * conceptprijs. Type 1 → arbeid, 2 → materieel, 3 → materiaal.
 *
 * De praktijk wijkt op een aantal punten af van de specificatie; zie de
 * opmerkingen bij `keyOf`, `isContainer`, `decodeBc3` en de variantafhandeling.
 */
import { makeCostItem, parseNumber, readNumber, withUnreadableNumbers, knownUnit, normalizeCurrencyCode, genId, unknownUnitsWarning } from './core';
import { decodeCp850 } from './cp850';
import { decodeWindows1252 } from './windows1252';
import type { ImportResult, ImportWarningCode } from './types';
import type { CostItem, CostUnit, MeasurementLine, PriceRounding, ResourceType } from '@/types/costModel';
import { MAX_MEASUREMENT_DECIMALS, MEASUREMENT_DECIMALS, lineValue, measurementSum, newMeasurementLine, normalizeMeasurementDecimals } from '@/services/measurement/measurementLines';
import { evaluateLineExpression, normalizeLineExpression } from '@/services/measurement/lineExpression';
import { FIEBDC_DEFAULT_ROUNDING, isValidDecimals, roundHalfUp } from '@/services/calculation/priceRounding';

// ── Recordmodel ─────────────────────────────────────────────────────────────

interface Bc3Child {
  key: string;
  factor: number;
  yield_: number;
}

interface Bc3Concept {
  code: string;          // canonieke code (eerste uit ~C, incl. eventuele #'s)
  key: string;           // lookup-key: zonder #-suffix, uppercase
  unit: string;
  summary: string;
  price: number;
  date?: string;         // ~C veld 5, DDMMAAAA of DDMMAA (prijsdatum)
  type: string;          // '0'..'5', '%' of leeg
  isRoot: boolean;
  isChapter: boolean;
  isPercentage: boolean;       // code bevat % (mogelijk een opslag)
  explicitPercentage: boolean; // TIPO = % of UNIDAD = % — dan staat het vast
  text?: string;         // ~T
  children: Bc3Child[];  // ~D + ~Y
  stub: boolean;         // aangemaakt door een vooruitverwijzing uit ~D/~Y/~T
}

interface Bc3Data {
  /**
   * Per code alle concepten met die code, in declaratievolgorde. Meestal één,
   * maar sommige exporteurs (o.a. oudere FIEBDC-3/95-schrijvers) hergebruiken
   * een hoofdstukcode voor twee verschillende hoofdstukken en onderscheiden ze
   * uitsluitend op volgorde binnen de decompositie van de ouder.
   */
  variants: Map<string, Bc3Concept[]>;
  order: Bc3Concept[];                 // alle concepten in declaratievolgorde
  measurements: Map<string, number>;   // "#pad", "ouder::kind::positie", "ouder::kind" of "*::kind" → totaal
  measured: Set<string>;               // kind-keys waarvoor een ~M/~N bestaat
  /** Meetregels per sleutel (zelfde sleutels als `measurements`), #96. `null` = niet over te nemen. */
  measurementLines: Map<string, MeasurementLine[] | null>;
  currency?: string;                   // DIVISA uit ~K (ISO 4217), als aanwezig
  rounding: PriceRounding;             // decimalen uit ~K, anders de FIEBDC-standaard (#83)
  indirectCosts: number;               // CI uit ~K veld 2, in procenten (0 = geen)
  markups: Bc3Markups;                 // GG, BI en IVA uit ~K veld 2
  measurementDecimals?: number;        // DS uit ~K (#139), alleen als die afwijkt van de standaard 3
}

/**
 * Indirecte kosten (CI, costes indirectos) uit ~K veld 2: `CI\GG\BI\BAJA\IVA`,
 * in procenten. Leeg, onleesbaar, negatief of 100 en meer → 0 (geen).
 */
function parseKIndirectCosts(fields: string[]): number {
  const raw = ((fields[1] ?? '').split('\\')[0] ?? '').trim();
  if (!raw) return 0;
  const ci = parseNumber(raw);
  return Number.isFinite(ci) && ci > 0 && ci < 100 ? ci : 0;
}

/** Opslagen van een Spaanse begroting uit ~K veld 2, in procenten. */
interface Bc3Markups {
  /** GG, gastos generales: over de uitvoeringskosten (PEM). 0 = geen. */
  generalExpenses: number;
  /** BI, beneficio industrial: winst. 0 = geen. */
  profit: number;
  /** IVA; null als het bestand er geen noemt. */
  vat: number | null;
}

/**
 * GG, BI en IVA uit ~K veld 2 (`CI\GG\BI\BAJA\IVA`). Leeg, onleesbaar,
 * negatief of 100 en meer telt als niet genoemd: GG en BI worden 0, IVA null.
 */
function parseKMarkups(fields: string[]): Bc3Markups {
  // CYPE schrijft het blok soms in veld 1 (`~K|0\13\6\\21|`): vijf
  // subvelden en verder niets, waar een echt veld 1 er minstens acht heeft.
  const field1 = (fields[0] ?? '').split('\\');
  const shifted = !(fields[1] ?? '').trim() && field1.length === 5;
  const parts = shifted ? field1 : (fields[1] ?? '').split('\\');
  const pct = (raw: string | undefined): number | null => {
    const s = (raw ?? '').trim();
    if (!s) return null;
    const n = parseNumber(s);
    return Number.isFinite(n) && n >= 0 && n < 100 ? n : null;
  };
  return { generalExpenses: pct(parts[1]) ?? 0, profit: pct(parts[2]) ?? 0, vat: pct(parts[4]) };
}

/** Code van de regel die de indirecte kosten in een post draagt. */
const INDIRECT_COSTS_CODE = '%CI';

/**
 * Aantal decimalen uit één subveld van ~K. Leeg of onleesbaar → undefined.
 * Een negatief getal betekent volgens de specificatie "ten hoogste zoveel
 * decimalen" (CYPE schrijft -9); voor afronden is dat hetzelfde als op
 * zoveel decimalen, en meer dan 6 is bij ons gelijk aan onafgerond.
 * Positief en buiten 0..6 is onzin (een verschoven coëfficiëntenblok, zoals
 * `~K|0\13\6\\21|` uit #83) en valt af via `isValidDecimals`.
 */
function kDecimals(raw: string | undefined): number | undefined {
  const s = (raw ?? '').trim();
  if (!/^[+-]?\d+$/.test(s)) return undefined;
  const n = Number.parseInt(s, 10);
  const d = n < 0 ? Math.min(-n, 6) : n;
  return isValidDecimals(d) ? d : undefined;
}

/**
 * Afrondingsregel uit ~K (#83), volgens FIEBDC-3/2024, "~K. Registro tipo
 * COEFICIENTES" (https://www.fiebdc.es/fiebdc-32024/, Formato-FIEBDC-3-2024.pdf):
 *
 *   ~K | DN\DD\DS\DR\DI\DP\DC\DM\DIVISA\ | CI\GG\BI\BAJA\IVA |
 *        DRC\DC\\DFS\DRS\\DUO\DI\DES\DN\DD\DS\DSP\DEC\DIVISA\ | n |
 *
 * Veld 1 (oud) staat er "por compatibilidad"; de specificatie zegt letterlijk
 * dat programma's veld 3 moeten lezen "por ser más completo y en su defecto
 * el campo 1". Dus per waarde: veld 3 als die geldig is, anders veld 1,
 * anders de standaard (2). Dat wijkt af van "eerste groep" uit het issue,
 * maar volgt de specificatie; in alle voorbeeldbestanden die beide hebben
 * (Presto 22, CYPE 2016, pyCost) zeggen ze voor deze drie waarden hetzelfde.
 *
 * De twee lege plekken in veld 3 zijn de in 2016 geschrapte DRO en DFO; ze
 * blijven staan, zodat de posities gelijk zijn aan die van 2004 (CYPE
 * Arquímedes schrijft `\2\\\3\\2\2\2\-9\2\3\EUR\`, zonder DSP/DEC).
 *
 * Toewijzing:
 *   line      = DI  (veld 1 pos. 4, veld 3 pos. 7): rendement × prijs, en ook
 *               de sommen waarover een percentage gaat.
 *   unitPrice = DUO (veld 3 pos. 6): kosten van een unidad de obra. In veld 1
 *               is dat DP (som van de directe kosten) gevolgd door DC (totaal
 *               incl. CI); twee keer afronden komt neer op de grofste van de
 *               twee, dus min(DP, DC).
 *   total     = DC  (veld 3 pos. 1): meting × prijs van de posten in een
 *               hoofdstuk (unidades de obra uitgezonderd in de rest van die
 *               definitie); in veld 1 is dat DM (pos. 7).
 *
 * Hoeveelheden (DN, DD, DS, DSP) en rendementen (DR, DRC, DFS, DRS) worden
 * nooit afgerond: wij lezen ze niet.
 */
function parseKRounding(fields: string[]): PriceRounding {
  const oud = (fields[0] ?? '').split('\\');
  const nieuw = (fields[2] ?? '').split('\\');
  const dp = kDecimals(oud[5]);
  const dc = kDecimals(oud[6]);
  const oudUnit = dp != null && dc != null ? Math.min(dp, dc) : dp ?? dc;
  return {
    line: kDecimals(nieuw[7]) ?? kDecimals(oud[4]) ?? FIEBDC_DEFAULT_ROUNDING.line,
    unitPrice: kDecimals(nieuw[6]) ?? oudUnit ?? FIEBDC_DEFAULT_ROUNDING.unitPrice,
    total: kDecimals(nieuw[1]) ?? kDecimals(oud[7]) ?? FIEBDC_DEFAULT_ROUNDING.total,
  };
}

/**
 * Decimalen van de afmetingenstaat uit ~K (#139): DS, de decimalen van
 * meetregel en subtotaal. Net als bij de afronding veld 3 (pos. 12) vóór
 * veld 1 (pos. 3). Geen instelling bij 3 (onze standaard), een negatief
 * getal (-9 = "hoogstens 9", dus niet afronden) of iets buiten 0–6; zo
 * blijft een bestaand bestand rekenen zoals voorheen.
 *
 * Alleen een veld met de volledige opbouw telt (veld 1 tot en met DM, veld 3
 * tot en met DS). Sommige schrijvers zetten in veld 1 de percentages van
 * veld 2 (CYPE: `~K|0\13\6\\21|`); de 6 daar is BI, geen DS.
 */
function parseKMeasurementDecimals(fields: string[]): number | undefined {
  const nieuwDelen = (fields[2] ?? '').split('\\');
  const oudDelen = (fields[0] ?? '').split('\\');
  const nieuw = nieuwDelen.length >= 12 ? nieuwDelen[11] : undefined;
  const oud = oudDelen.length >= 8 ? oudDelen[2] : undefined;
  const raw = [nieuw, oud].map((v) => (v ?? '').trim()).find((v) => /^[+-]?\d+$/.test(v));
  if (raw === undefined) return undefined;
  const n = Number.parseInt(raw, 10);
  return n >= 0 && n <= MAX_MEASUREMENT_DECIMALS && n !== MEASUREMENT_DECIMALS ? n : undefined;
}

/**
 * Lookup-key voor een concept-code. Let op de volgorde: eerst witruimte weg,
 * dán de #-suffix. Sommige exporteurs breken lange records af met CRLF vlak
 * vóór een scheidingsteken (`~D|WORTEL##\r\n|KIND#\1\1\|`), waardoor de code
 * met een newline eindigt en `#+$` anders niet zou aanslaan.
 */
const keyOf = (code: string): string => code.trim().replace(/#+$/, '').trim().toUpperCase();

/**
 * Code zoals hij in de begroting komt: zonder de #-markering. Die is in BC3
 * een structuurteken (## wortel, # hoofdstuk), geen deel van de code — en
 * sommige prijzenbanken zetten hem ook op een partida of middel (BCCA
 * `18CPI000301#`, eenheid `u`).
 */
const plainCode = (code: string): string => code.trim().replace(/#+$/, '').trim();

/** Lengte waarop een uit ~T afgeleide omschrijving wordt afgekapt (zie `conceptSummary`). */
const SUMMARY_MAX = 120;

/**
 * Omschrijving van een concept. Sommige schrijvers (Presto 11, ARPO) laten
 * de korte omschrijving in ~C leeg en zetten alles in ~T; in het raster zou
 * dan de code als omschrijving verschijnen. Dan is de eerste regel van die
 * tekst de omschrijving — afgekapt op een woordgrens rond SUMMARY_MAX
 * tekens — en blijft de volledige tekst in de notities. Zonder tekst: de
 * code. Een export schrijft die afgeleide omschrijving in ~C, zodat een
 * herimport dezelfde omschrijving oplevert.
 */
function conceptSummary(c: Bc3Concept): string {
  if (c.summary) return c.summary;
  const line = (c.text ?? '').split('\n').map((s) => s.trim()).find(Boolean) ?? '';
  if (!line) return c.code;
  if (line.length <= SUMMARY_MAX) return line;
  const cut = line.slice(0, SUMMARY_MAX);
  const space = cut.lastIndexOf(' ');
  return `${(space > SUMMARY_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * Spaanse eenheden die normalizeUnit niet kent (na verwijdering van een
 * slotpunt). `jor` (jornada) is een werkdag, zoals in prijzenbanken voor
 * huur van materieel per dag.
 */
const BC3_UNITS: Record<string, CostUnit> = {
  ud: 'st', u: 'st', un: 'st', ut: 'st', ml: 'm', pa: 'post', mes: 'mnd',
  h: 'uur', hr: 'uur', t: 'ton', tn: 'ton', tm: 'ton', d: 'dgn',
  'día': 'dgn', dia: 'dgn', jor: 'dgn', jornada: 'dgn', semana: 'week',
};

/**
 * Eenheid van een concept. Leeg wordt `st`. Een eenheid die de app niet kent
 * (`mil`, `mata`, `est`, …) blijft zoals in het bestand, net als bij GAEB, in
 * plaats van stilzwijgend `st` te worden: dan klopt de omschrijving bij de
 * hoeveelheid en ziet de gebruiker dat er iets te controleren valt.
 */
function bc3Unit(raw: string): { unit: CostUnit; known: boolean } {
  const kept = raw.trim();
  const s = kept.toLowerCase().replace(/\.+$/, '');
  if (!s) return { unit: 'st', known: true };
  const mapped = BC3_UNITS[s] ?? knownUnit(s);
  if (mapped) return { unit: mapped, known: true };
  return { unit: kept as CostUnit, known: false };
}

/** Millar: een prijs per duizend stuks. */
const MILLAR_UNITS = new Set(['mu', 'mud', 'millar', 'mil']);

const RESOURCE_BY_TYPE: Record<string, ResourceType> = {
  '1': 'arbeid',       // mano de obra
  '2': 'materieel',    // maquinaria y medios auxiliares
  '3': 'materiaal',    // materiales
};

/**
 * Detailregels van een ~M-record (veld 4), #96. Volgens FIEBDC-3 per regel
 * zes subvelden: `TIPO \ COMENTARIO \ UNIDADES \ LONGITUD \ LATITUD \ ALTURA \`.
 * TIPO leeg of 0 = gewone regel, 1 = tussentotaal sinds het vorige, 2 =
 * tussentotaal vanaf het begin, 3 = formule in het commentaar met a/b/c/d
 * (#45). Een formule geldt voor zijn eigen regel en de regels eronder, tot
 * de volgende formule; elke regel waarvoor hij geldt krijgt hem als
 * `expression`. Een formule die niet te lezen is geeft `null`: dan blijft
 * alleen het totaal over. Geen regels → lege lijst.
 */
function parseMeasurementLines(raw: string): MeasurementLine[] | null {
  const parts = raw.split('\\');
  const lines: MeasurementLine[] = [];
  // Een 0 blijft hier 0; of die "niet ingevuld" betekent, beslist
  // attachMeasurementLines aan de hand van het totaal (zie zerosAsEmpty).
  const num = (v: string | undefined): number | null => {
    const t = (v ?? '').trim();
    if (!t) return null;
    const n = parseNumber(t);
    return Number.isFinite(n) ? n : null;
  };
  let expression: string | undefined;
  for (let i = 0; i + 1 < parts.length; i += 6) {
    const chunk = parts.slice(i, i + 6);
    if (chunk.every((c) => c.trim() === '')) continue;
    const tipo = chunk[0].trim();
    // Commentaar kan op "#ID_BIM" (een IFC-GUID) eindigen; dat is geen omschrijving.
    const comment = (chunk[1] ?? '').replace(/\s*#[0-9A-Za-z_$-]{16,}$/, '').trim();
    if (tipo === '1' || tipo === '2') {
      lines.push(newMeasurementLine({ description: comment, subtotal: tipo === '1' ? 'partial' : 'cumulative' }));
      continue;
    }
    const values = { count: num(chunk[2]), length: num(chunk[3]), width: num(chunk[4]), height: num(chunk[5]) };
    if (tipo === '3') {
      const expr = normalizeLineExpression(comment);
      if (!expr) return null;
      expression = expr;
      // Het commentaar is de formule zelf. Een tekstregel er direct boven
      // die niets oplevert ("Ronde kolommen") wordt de omschrijving; zo
      // schrijft de export een formuleregel met omschrijving ook weg.
      const prev = lines[lines.length - 1];
      let description = '';
      if (prev && !prev.subtotal && prev.description && lineValue(prev) === 0
        && [prev.count, prev.length, prev.width, prev.height].every((v) => v === null || v === 0)) {
        description = prev.description;
        lines.pop();
      }
      lines.push(newMeasurementLine({ description, ...values, expression }));
      continue;
    }
    // Een tekstregel zonder getallen krijgt de formule alleen mee als die er
    // iets oplevert ("a+1"); anders werd een notitie een ƒ-regel.
    const noValues = Object.values(values).every((v) => v === null);
    const keepExpression = expression && (!noValues || evaluateLineExpression(expression, { a: null, b: null, c: null, d: null }));
    lines.push(newMeasurementLine({ description: comment, ...values, ...(keepExpression ? { expression } : {}) }));
  }
  return lines;
}

/**
 * Dezelfde regels met elke 0 als "niet ingevuld". pyCost en andere
 * schrijvers zetten 0 waar Presto het vak leeg laat (`\\1\14.5\14.5\0\`);
 * als vermenigvuldiger gelezen werd elke regel dan 0. Maar een echte 0 (een
 * regel die even niet meetelt, of onze eigen export) kan ook; het totaal van
 * de meting beslist welke lezing klopt.
 */
function zerosAsEmpty(lines: MeasurementLine[]): MeasurementLine[] {
  const empty = (v: number | null): number | null => (v === 0 ? null : v);
  return lines.map((l) => ({ ...l, count: empty(l.count), length: empty(l.length), width: empty(l.width), height: empty(l.height) }));
}

// ── Parser ──────────────────────────────────────────────────────────────────

function parseBc3(text: string): Bc3Data {
  const data: Bc3Data = {
    variants: new Map(),
    order: [],
    measurements: new Map(),
    measured: new Set(),
    measurementLines: new Map(),
    // Zonder ~K gelden de standaarddecimalen van FIEBDC-3: alles op centen.
    rounding: { ...FIEBDC_DEFAULT_ROUNDING },
    indirectCosts: 0,
    markups: { generalExpenses: 0, profit: 0, vat: null },
  };

  const variantsOf = (key: string): Bc3Concept[] => {
    const list = data.variants.get(key);
    if (list) return list;
    const fresh: Bc3Concept[] = [];
    data.variants.set(key, fresh);
    return fresh;
  };

  /**
   * Het concept waar een ~D/~Y/~T-record bij hoort: de laatst gedeclareerde
   * variant van die code. Zo blijven de twee decomposities van een dubbel
   * gebruikte hoofdstukcode netjes bij hun eigen ~C-record.
   */
  const targetFor = (key: string): Bc3Concept => {
    const list = variantsOf(key);
    const last = list[list.length - 1];
    if (last) return last;
    const stub: Bc3Concept = {
      code: key, key, unit: '', summary: '', price: 0, type: '',
      isRoot: false, isChapter: false, isPercentage: false, explicitPercentage: false,
      children: [], stub: true,
    };
    list.push(stub);
    data.order.push(stub);
    return stub;
  };

  // Records: alles tussen twee tildes. `~` is verboden binnen velden, dus een
  // platte split is veilig; regeleinden binnen een record horen bij de inhoud.
  const chunks = text.replace(/^﻿/, '').split('~');
  for (const chunk of chunks) {
    const type = chunk.charAt(0);
    if (!type || chunk.charAt(1) !== '|') continue;
    const fields = chunk.slice(2).split('|');

    switch (type) {
      case 'C': {
        const codes = (fields[0] ?? '').split('\\').map((c) => c.trim()).filter(Boolean);
        if (codes.length === 0) break;
        const code = codes[0];
        const key = keyOf(code);
        const priceRaw = (fields[3] ?? '').split('\\')[0] ?? '';
        const conceptType = (fields[5] ?? '').trim();
        const values = {
          code,
          key,
          unit: (fields[1] ?? '').trim(),
          // Sommige schrijvers laten een regeleinde in de korte omschrijving
          // staan; de omschrijving is bij ons één regel.
          summary: (fields[2] ?? '').replace(/\s*\r?\n\s*/g, ' ').trim(),
          price: readNumber(priceRaw),
          date: (fields[4] ?? '').split('\\')[0].trim(),
          type: conceptType,
          isRoot: /##\s*$/.test(code),
          isChapter: /(^|[^#])#\s*$/.test(code),
          isPercentage: code.includes('%') || conceptType === '%' || (fields[1] ?? '').trim() === '%',
          explicitPercentage: conceptType === '%' || (fields[1] ?? '').trim() === '%',
          stub: false,
        };
        const list = variantsOf(key);
        const pending = list.length === 1 && list[0].stub ? list[0] : undefined;
        let concept: Bc3Concept;
        if (pending) {
          // Vooruitverwijzing: de al verzamelde kinderen/tekst blijven staan.
          Object.assign(pending, values);
          concept = pending;
        } else {
          concept = { ...values, children: [] };
          list.push(concept);
          data.order.push(concept);
        }
        // Alle codes (aliassen) verwijzen naar hetzelfde concept.
        for (const alias of codes.slice(1)) {
          const aliasKey = keyOf(alias);
          const aliasList = variantsOf(aliasKey);
          if (aliasList.length === 0) {
            aliasList.push(concept);
          } else if (aliasList.length === 1 && aliasList[0].stub && aliasList[0] !== concept) {
            // Een ~D/~T op de aliascode vóór deze ~C maakte een stub: neem
            // zijn kinderen en tekst over, zodat verwijzingen naar de alias
            // dit concept krijgen in plaats van een lege stub.
            const aliasStub = aliasList[0];
            concept.children.push(...aliasStub.children);
            if (aliasStub.text) concept.text = concept.text ? `${concept.text}\n${aliasStub.text}` : aliasStub.text;
            aliasList[0] = concept;
            const at = data.order.indexOf(aliasStub);
            if (at >= 0) data.order.splice(at, 1);
          }
        }
        break;
      }
      case 'D':
      case 'Y': {
        const parentKey = keyOf(fields[0] ?? '');
        if (!parentKey) break;
        const parts = (fields[1] ?? '').split('\\');
        const parent = targetFor(parentKey);
        for (let i = 0; i < parts.length; i += 3) {
          const code = (parts[i] ?? '').trim();
          if (!code) continue;
          const factorRaw = (parts[i + 1] ?? '').trim();
          const yieldRaw = (parts[i + 2] ?? '').trim();
          parent.children.push({
            key: keyOf(code),
            factor: factorRaw ? readNumber(factorRaw) : 1,
            yield_: yieldRaw ? readNumber(yieldRaw) : 1,
          });
        }
        break;
      }
      case 'M':
      case 'N': {
        // Veld 1 is het volledige pad vanaf de wortel; alleen de laatste twee
        // schakels (ouder en kind) doen ertoe. Veld 2 is de positie in de
        // begroting: de laatste schakel daarvan is de 1-gebaseerde plek van
        // dit kind in de decompositie van de ouder. Dat onderscheid is nodig,
        // want dezelfde partida mag twee keer in hetzelfde hoofdstuk staan,
        // elke keer met een eigen meting.
        const ref = (fields[0] ?? '').split('\\').map((c) => keyOf(c)).filter(Boolean);
        const childKey = ref[ref.length - 1];
        if (!childKey) break;
        const total = readNumber(fields[2] ?? '');
        const parentKey = ref.length > 1 ? ref[ref.length - 2] : '';
        const pos = (fields[1] ?? '').split('\\').map((p) => p.trim()).filter(Boolean);
        const index = pos.length > 0 ? Number.parseInt(pos[pos.length - 1], 10) : Number.NaN;
        const lines = parseMeasurementLines(fields[3] ?? '');
        const bump = (k: string): void => {
          data.measurements.set(k, (data.measurements.get(k) ?? 0) + total);
          // Meerdere metingen op dezelfde sleutel: regels achter elkaar.
          // Eén meting zonder bruikbare regels maakt het geheel onbruikbaar.
          const prev = data.measurementLines.get(k);
          if (prev === null) return;
          if (lines === null) data.measurementLines.set(k, null);
          else if (lines.length > 0 || prev) data.measurementLines.set(k, [...(prev ?? []), ...lines]);
        };
        data.measured.add(childKey);
        if (!parentKey) {
          // Meting zonder pad: hoort bij elk voorkomen van dit concept.
          bump(`*::${childKey}`);
          break;
        }
        if (pos.length > 0) bump(`#${pos.join('.')}`);
        if (Number.isFinite(index)) bump(`${parentKey}::${childKey}::${index}`);
        bump(`${parentKey}::${childKey}`);
        // Géén terugval op alleen de kindcode: een partida die in twee
        // hoofdstukken staat en maar in één daarvan een ~M heeft, zou anders
        // in het andere hoofdstuk de meting van het eerste krijgen, terwijl
        // het bestand daar het rendement in de ~D als hoeveelheid bedoelt
        // (Arquímedes schrijft alleen ~M voor posten met meetregels).
        break;
      }
      case 'T': {
        const key = keyOf(fields[0] ?? '');
        if (!key) break;
        // Een ~T vóór zijn ~C maakt (net als ~D) een stub die de ~C later
        // invult; voorheen viel de tekst dan weg (knownbug 75).
        const concept = targetFor(key);
        // Regeleinden in de tekst blijven staan, maar als LF: zo komt het
        // in de notities zoals de rest van de app ze schrijft.
        const txt = (fields[1] ?? '').replace(/\r\n?/g, '\n').trim();
        concept.text = concept.text ? `${concept.text}\n${txt}` : txt;
        break;
      }
      case 'K': {
        // ~K | DN\DD\DS\DR\DI\DP\DC\DM\DIVISA\ | CI\GG\BI\BAJA\IVA | DRC\…\DIVISA\ | n |
        // De decimalen bepalen de afronding (zie parseKRounding). DIVISA: veld 1
        // (FIEBDC-3/95+) of veld 3 (sinds 2002); het enige alfabetische subveld
        // is de valuta.
        data.rounding = parseKRounding(fields);
        data.indirectCosts = parseKIndirectCosts(fields);
        data.markups = parseKMarkups(fields);
        data.measurementDecimals = parseKMeasurementDecimals(fields);
        for (const f of [fields[0], fields[2]]) {
          const code = (f ?? '').split('\\').map((v) => normalizeCurrencyCode(v)).find(Boolean);
          if (code) { data.currency = code; break; }
        }
        break;
      }
      default:
        break; // ~V/~P/~X en overige records hebben geen mapping nodig
    }
  }
  // Een ~T zonder ~C en zonder ~D laat een lege stub achter; die hoort niet
  // als (prijsloze) post in het prijzenboek te verschijnen. Zo voegde een
  // weesverwijzing ook vóór knownbug 75 niets toe.
  for (const [key, list] of data.variants) {
    const kept = list.filter((c) => !(c.stub && c.children.length === 0));
    if (kept.length === list.length) continue;
    if (kept.length === 0) data.variants.delete(key);
    else data.variants.set(key, kept);
  }
  data.order = data.order.filter((c) => !(c.stub && c.children.length === 0));
  return data;
}

// ── Mapping naar het OCS-kostenmodel ────────────────────────────────────────

/**
 * ~C-prijs en uitkomst van de samenstelling naast elkaar, in twee decimalen,
 * of meer als het verschil anders niet zichtbaar is (BCCA `15JWW90004`: 0,13
 * tegenover 0,1274).
 */
const priceExample = (code: string, declared: number, computed: number): string => {
  const [a, b] = [2, 4, 6].map((d) => [declared.toFixed(d), computed.toFixed(d)]).find(([x, y]) => x !== y)
    ?? [declared.toFixed(6), computed.toFixed(6)];
  return `${code} (~C ${a}, ~D ${b})`;
};

export function importBc3(text: string): ImportResult {
  // Onleesbare prijzen, factoren en meettotalen geven een melding (knownbug 278).
  return withUnreadableNumbers(() => buildBc3Import(text));
}

function buildBc3Import(text: string): ImportResult {
  const data = parseBc3(text);
  const { variants, order, measurements, measured, rounding, indirectCosts, markups, measurementLines, measurementDecimals } = data;
  const items: CostItem[] = [];

  /**
   * Meldingen komen in twee vormen: de Nederlandse tekst in `warnings` (die
   * blijft de terugval en wordt door bestaande tests gecontroleerd) en een
   * code met parameters in `codes`, zodat de UI hem in de taal van de
   * gebruiker kan tonen (`dialogs:importWarnings.bc3.<code>`). Beide lijsten
   * lopen index-voor-index gelijk.
   */
  const warnings: string[] = [];
  const codes: ImportWarningCode[] = [];
  const warn = (code: string, text: string, params?: ImportWarningCode['params']): void => {
    warnings.push(text);
    codes.push(params ? { code, params } : { code });
  };
  let sort = 0;

  /** Onbekende eenheden blijven staan; ze komen samen in één melding. */
  const unknownUnits = new Set<string>();
  const unitOf = (raw: string): CostUnit => {
    const { unit, known } = bc3Unit(raw);
    if (!known) unknownUnits.add(unit);
    return unit;
  };

  const add = (partial: Partial<CostItem> & { rowType: CostItem['rowType'] }): CostItem => {
    const item = makeCostItem({ sortOrder: sort++, ...partial });
    items.push(item);
    return item;
  };

  /**
   * Zoek het concept achter een verwijzing. Bij dubbel gebruikte codes worden
   * de varianten in volgorde van verschijnen uitgedeeld; bij unieke codes
   * (verreweg het meest) telt de teller niet mee.
   */
  const used = new Map<string, number>();
  const resolve = (key: string): Bc3Concept | undefined => {
    const list = variants.get(key);
    if (!list || list.length === 0) return undefined;
    if (list.length === 1) return list[0];
    const n = used.get(key) ?? 0;
    used.set(key, n + 1);
    return list[Math.min(n, list.length - 1)];
  };

  const childKeys = new Set<string>();
  for (const c of order) for (const ch of c.children) childKeys.add(ch.key);

  const firstOf = (key: string): Bc3Concept | undefined => variants.get(key)?.[0];

  const summaryOf = conceptSummary;

  /**
   * Percentage als fractie: sommige schrijvers noteren 3 in plaats van 0,03.
   */
  const asFraction = (rend: number): number => (Math.abs(rend) >= 1 ? rend / 100 : rend);

  /**
   * TCQ/BEDEC-conventie: een `A%…`-concept "despeses auxiliars" is een opslag
   * over de arbeid in de samenstelling, niet over alle voorgaande regels.
   * De ~C-prijzen van de partida's in zulke bestanden reproduceren alleen
   * met die lezing (op de indirecte kosten na, die TCQ buiten het bestand
   * houdt).
   */
  const labourOnly = (c: Bc3Concept): boolean => /^A%/i.test(c.code.trim()) && /auxiliar/i.test(c.summary);

  /**
   * Concepten met een code die met `%` begint zijn meestal opslagen: hun
   * rendement is een percentage over de som van de voorgaande regels. Maar
   * niet altijd — sommige exporteurs gebruiken `%…` gewoon als codeprefix en
   * rekenen rendement × prijs. `TIPO = %` is een harde markering, net als
   * `UNIDAD = %` zonder prijs; een concept met `UNIDAD = %` én een prijs
   * (Presto 7: `03.284|%|Pruebas|2.5` met rendement 0,025) rekende het
   * bronprogramma soms tóch als prijs × rendement. Daarom wordt per concept
   * uitgeprobeerd welke lezing de prijzen op de ~C-records van de gebruikende
   * partida's het beste reproduceert; andere opslagregels in dezelfde
   * samenstelling houden daarbij hun voor de hand liggende lezing.
   */
  const percentageKeys = new Set<string>();
  {
    const hard = (c: Bc3Concept): boolean => c.type === '%' || (c.explicitPercentage && Math.abs(c.price) < 0.005);
    const assumed = (c: Bc3Concept): boolean => hard(c) || c.explicitPercentage || c.code.startsWith('%');
    /** Prijs van een samenstelling waarin `subject` als percentage (of niet) wordt gelezen. */
    const priceWith = (parent: Bc3Concept, subject: Bc3Child, subjectAsPct: boolean): number => {
      let cumul = 0;
      let labour = 0;
      for (const ch of parent.children) {
        const sub = firstOf(ch.key);
        if (!sub) return NaN;
        const rend = ch.factor * ch.yield_;
        const pct = sub.isPercentage && (ch === subject ? subjectAsPct : assumed(sub));
        if (pct) {
          cumul += (labourOnly(sub) ? labour : cumul) * asFraction(rend);
        } else {
          const amount = rend * sub.price;
          cumul += amount;
          if (sub.type === '1') labour += amount;
        }
      }
      return cumul;
    };
    const votes = new Map<string, { pct: number; flat: number }>();
    for (const parent of order) {
      if (parent.children.length === 0) continue;
      if (!Number.isFinite(parent.price) || Math.abs(parent.price) < 0.005) continue;
      for (const ch of parent.children) {
        const c = firstOf(ch.key);
        if (!c || !c.isPercentage || hard(c)) continue;
        const pctPrice = priceWith(parent, ch, true);
        // Zonder grondslag (alle rendementen 0, zie zeroYieldDecomposition)
        // zegt de vergelijking niets.
        if (!Number.isFinite(pctPrice) || Math.abs(pctPrice) < 0.005) continue;
        const asPct = Math.abs(pctPrice - parent.price);
        const asFlat = Math.abs(priceWith(parent, ch, false) - parent.price);
        if (!Number.isFinite(asFlat)) continue;
        const v = votes.get(ch.key) ?? { pct: 0, flat: 0 };
        if (asPct < asFlat) v.pct++;
        else if (asFlat < asPct) v.flat++;
        votes.set(ch.key, v);
      }
    }
    for (const c of order) {
      if (!c.isPercentage) continue;
      if (hard(c)) { percentageKeys.add(c.key); continue; }
      const v = votes.get(c.key);
      const dflt = assumed(c);
      if (v ? v.pct > v.flat || (v.pct === v.flat && dflt) : dflt) percentageKeys.add(c.key);
    }
  }
  const isPercentageRow = (c: Bc3Concept): boolean => c.isPercentage && percentageKeys.has(c.key);

  /**
   * Is dit concept een (sub)hoofdstuk? De #-suffix is de officiële markering,
   * maar oudere exporteurs laten hem op subhoofdstukken weg. Een hoofdstuk
   * heeft dan geen eenheid en wél een decompositie; een partida of
   * basisconcept heeft altijd een eenheid.
   */
  const isContainer = (c: Bc3Concept): boolean => {
    if (c.isChapter) return true;
    if (c.unit || c.isPercentage || RESOURCE_BY_TYPE[c.type]) return false;
    if (c.children.length === 0) return false;
    // Een concept met een meting (~M) is een partida, ook zonder eenheid
    // (Presto 8: partida zonder eenheid met een samenstelling waarin alle
    // rendementen 0 zijn); hoofdstukken worden nooit gemeten. Rendement 0
    // alleen is geen kenmerk: prijzenbanken zetten ook onder subhoofdstukken
    // zonder #-suffix rendement 0 (BCCA `18ISS`).
    return !measured.has(c.key);
  };

  /** De sleutel van de meting die bij dit voorkomen hoort, of undefined. */
  const measurementKey = (path: number[], parentKey: string, childKey: string, index: number): string | undefined =>
    [`#${path.join('.')}`, `${parentKey}::${childKey}::${index}`, `${parentKey}::${childKey}`, `*::${childKey}`]
      .find((k) => measurements.has(k));
  const measurementFor = (path: number[], parentKey: string, childKey: string, index: number, fallback: number): number => {
    const key = measurementKey(path, parentKey, childKey, index);
    return key !== undefined ? measurements.get(key)! : fallback;
  };

  /**
   * Rekenregels onder een begrotingspost. Geeft de kostprijs per eenheid van
   * de partida terug: `unitCost` onafgerond (alleen om een samenstelling
   * zonder rendementen te herkennen) en `rounded` zoals FIEBDC-3 het
   * voorschrijft en de calculator het met `schedule.priceRounding` ook doet:
   * elke regel op `line` decimalen, de som op `unitPrice` (#83). Die laatste
   * is de prijs die de app na de import toont.
   */
  const addRegels = (post: CostItem, parent: Bc3Concept, postQty: number, depth: number): { unitCost: number; rounded: number } => {
    let unitCost = 0;
    let rounded = 0;
    let roundedLabour = 0;
    const roundLine = (n: number): number => roundHalfUp(n, rounding.line);
    for (const ch of parent.children) {
      const c = resolve(ch.key);
      if (!c) {
        warn(
          'unknownConceptInDecomposition',
          `Onbekend concept '${ch.key}' in decompositie van '${parent.code}' — overgeslagen.`,
          { concept: ch.key, parent: parent.code },
        );
        continue;
      }
      if (isPercentageRow(c)) {
        // Percentageregel: het rendement is een percentage over de som van de
        // voorgaande regels, niet een hoeveelheid maal een prijs. Sommige
        // schrijvers noteren 3 in plaats van 0,03.
        const pct = asFraction(ch.factor * ch.yield_);
        // Grondslag: de som van de voorgaande regels, of (TCQ) alleen de
        // arbeid daarin. Eenheid '%' is de markering die BC3 zelf gebruikt
        // (UNIDAD = %); zo blijft de regel ook na een export herkenbaar.
        // FIEBDC-3 rekent het percentage over de som van de áfgeronde regels
        // ("decimales de los sumatorios sobre los que se aplican los
        // porcentajes" = DI); de afronding hier haalt alleen float-ruis weg.
        const base = roundLine(labourOnly(c) ? roundedLabour : rounded);
        add({
          rowType: 'regel',
          parentId: post.id,
          depth,
          code: c.code,
          description: summaryOf(c),
          unit: '%',
          quantity: pct === 0 ? 0 : postQty, // 0 % telt niet mee (zie hieronder)
          normQuantity: pct,
          normFactor: 1,
          normUnitPrice: base,
          // De calculator rekent de grondslag opnieuw uit bij elke wijziging.
          percentageBase: labourOnly(c) ? 'labour' : 'running',
          resourceType: 'overig',
          notes: c.text ?? '',
        });
        unitCost += base * pct;
        rounded += roundLine(base * pct);
        continue;
      }
      const norm = ch.factor * ch.yield_;
      unitCost += norm * c.price;
      rounded += roundLine(norm * c.price);
      if (c.type === '1') roundedLabour += roundLine(norm * c.price);
      // Rendement 0 betekent in het bestand: dit middel telt niet mee. De
      // calculator leest norm 0 echter als "directe prijs" (aantal × prijs),
      // wat geld zou toevoegen dat er niet is. Aantal 0 houdt de regel
      // zichtbaar en het bedrag op nul.
      add({
        rowType: 'regel',
        parentId: post.id,
        depth,
        code: plainCode(c.code),
        description: summaryOf(c),
        unit: unitOf(c.unit),
        quantity: norm === 0 ? 0 : postQty,
        normQuantity: norm,
        normFactor: 1,
        normUnitPrice: c.price,
        resourceType: RESOURCE_BY_TYPE[c.type] ?? null,
        notes: c.text ?? '',
      });
    }
    return { unitCost, rounded: roundHalfUp(rounded, rounding.unitPrice) };
  };

  /**
   * Indirecte kosten (CI uit ~K veld 2). CYPE telt ze op bij de prijs van
   * elke partida — ook een partida zonder samenstelling, niet bij een
   * hoofdstuk — en rekent daarna pas aantal × prijs:
   *   prijs = afgerond(directe kosten × (1 + CI/100)).
   * De ~C-prijs van de partida is de prijs zónder CI; de hoofdstuktotalen
   * in het bestand zijn mét (CYPE Arquímedes, pycost_test_file_05: CI 2 %,
   * alle hoofdstukken kloppen op de cent).
   *
   * In de begroting wordt dat een zichtbare opslagregel "Costes indirectos"
   * onderaan elke post, zoals CYPE het in de prijsopbouw afdrukt. Omdat het
   * een gewone %-regel is, rekent de calculator hem zonder extra kennis mee
   * en schrijft de export hem als %-regel terug (met CI 0 in ~K), dus geen
   * dubbeltelling bij herimport. Heeft de samenstelling zelf al een regel
   * voor de indirecte kosten, dan komt er geen tweede bij.
   */
  const ciFraction = indirectCosts / 100;
  let ciPosts = 0;
  const hasOwnIndirectRow = (c: Bc3Concept): boolean => c.children.some((ch) => {
    const k = firstOf(ch.key);
    // Op omschrijving ("COSTE INDIRECTO", "Costes indirectos"; codes als
    // `%7` of `%PRC6` zeggen niets) of op de code `%CI`.
    return !!k && isPercentageRow(k) && (/indirect/i.test(k.summary) || /^%CI\b/i.test(k.code.trim()));
  });
  /** Voegt de CI-regel toe; geeft het bedrag per eenheid van de post terug. */
  const addIndirectCosts = (post: CostItem, base: number, postQty: number, depth: number): number => {
    add({
      rowType: 'regel',
      parentId: post.id,
      depth,
      code: INDIRECT_COSTS_CODE,
      description: `${indirectCosts} % Costes indirectos`,
      unit: '%',
      quantity: postQty,
      normQuantity: ciFraction,
      normFactor: 1,
      normUnitPrice: base,
      // Grondslag = de directe kosten afgerond als eenheidsprijs (DP), zoals
      // CYPE; de calculator rekent hem bij elke wijziging opnieuw uit.
      percentageBase: 'subtotal',
      resourceType: 'overig',
    });
    ciPosts++;
    return roundHalfUp(base * ciFraction, rounding.line);
  };
  /**
   * Partida zonder (bruikbare) samenstelling: de ~C-prijs. Met CI wordt dat
   * één rekenregel met die prijs plus de CI-regel; zonder CI blijft het een
   * kale post zoals voorheen (ook een partida zonder prijs, zoals een
   * notitie: daar valt niets op te tellen).
   *
   * De rekenregel krijgt de code met `.CD` (coste directo) erachter: met
   * dezelfde code, eenheid en omschrijving als de post zou de export er één
   * concept van maken.
   */
  const bareWith = (post: CostItem, c: Bc3Concept, qty: number, depth: number): void => {
    if (ciFraction <= 0 || Math.abs(c.price) < 0.005) {
      post.normUnitPrice = c.price;
      computedTotal += qty * c.price;
      return;
    }
    post.normUnitPrice = null;
    add({
      rowType: 'regel',
      parentId: post.id,
      depth: depth + 1,
      code: `${plainCode(c.code)}.CD`,
      description: summaryOf(c),
      unit: unitOf(c.unit),
      quantity: qty,
      normQuantity: 1,
      normFactor: 1,
      normUnitPrice: c.price,
      resourceType: RESOURCE_BY_TYPE[c.type] ?? null,
    });
    const base = roundHalfUp(roundHalfUp(c.price, rounding.line), rounding.unitPrice);
    const unit = roundHalfUp(base + addIndirectCosts(post, base, qty, depth + 1), rounding.unitPrice);
    computedTotal += qty === 0 ? 0 : roundHalfUp(qty * unit, rounding.total);
  };

  /** Partida's waarvan de samenstelling niet op de eigen eenheidsprijs uitkomt. */
  const mismatched: string[] = [];
  /** Boven zoveel meetregels staat een post na de import ingeklapt. */
  const MEASUREMENT_LINES_SHOWN = 8;
  /** Posten waarvan de meetregels niet op het totaal uitkomen (of een onleesbare formule hebben). */
  let droppedMeasurements = 0;
  /**
   * Meetregels onder de post zetten (#96), alleen als ze samen het totaal
   * van de meting opleveren: de hoeveelheid blijft dat totaal, zodat de
   * prijzen gelijk blijven aan het bronprogramma (#83). Komen ze er niet op
   * uit, dan blijft alleen het totaal over en volgt een melding.
   */
  const attachMeasurementLines = (post: CostItem, key: string | undefined, qty: number): void => {
    if (key === undefined || !measurementLines.has(key)) return;
    const raw = measurementLines.get(key);
    const decimals = normalizeMeasurementDecimals(measurementDecimals);
    const fits = (ls: MeasurementLine[]): boolean => Math.abs(measurementSum(ls, decimals) - qty) < Math.max(0.005, 1e-6 * Math.abs(qty));
    // Eerst 0 als "leeg" (zo schrijft pyCost), anders 0 als echte 0.
    const asEmpty = raw ? zerosAsEmpty(raw) : null;
    const lines = asEmpty && fits(asEmpty) ? asEmpty : raw && fits(raw) ? raw : null;
    if (!lines) {
      droppedMeasurements++;
      return;
    }
    // Eigen kopie per post: een meting zonder pad hoort bij elk voorkomen.
    post.measurementLines = lines.map((l) => ({ ...l, id: genId() }));
    // Lange metingen beginnen ingeklapt, anders wordt een grote begroting onleesbaar.
    if (lines.length > MEASUREMENT_LINES_SHOWN) post.measurementLinesCollapsed = true;
  };
  /**
   * Som van de posttotalen zoals de app ze na de import toont: bij een post
   * met samenstelling aantal × afgeronde eenheidsprijs, afgerond op `total`
   * decimalen (zie `applyRounding` in de calculator); een kale post rekent
   * de calculator onafgerond.
   */
  let computedTotal = 0;
  /** Bedrag per hoofdstuk en post zoals het bestand het noemt, voor het controlevenster (#161). */
  const sourceAmounts: Record<string, number | null> = {};

  /** Eén knoop: hoofdstuk (recursief) of begrotingspost met rekenregels. */
  const emit = (parentItem: CostItem | null, parentKey: string, c: Bc3Concept, ch: Bc3Child | null, path: number[], depth: number): void => {
    if (isContainer(c)) {
      const chapter = add({
        rowType: 'chapter',
        parentId: parentItem?.id ?? null,
        depth,
        code: plainCode(c.code),
        description: summaryOf(c),
        notes: c.text ?? '',
      });
      sourceAmounts[chapter.id] = Math.abs(c.price) >= 0.005 ? c.price : null;
      addBranch(chapter, c, path, depth + 1);
      return;
    }
    // Partida (begrotingspost): aantal uit ~M, anders het rendement.
    const fallbackQty = ch ? ch.factor * ch.yield_ || 1 : 1;
    const qty = measurementFor(path, parentKey, c.key, path[path.length - 1] ?? 1, fallbackQty);
    const post = add({
      rowType: 'begrotingspost',
      parentId: parentItem?.id ?? null,
      depth,
      code: plainCode(c.code),
      description: summaryOf(c),
      unit: unitOf(c.unit),
      quantity: qty,
      normUnitPrice: c.children.length > 0 ? null : c.price,
      notes: c.text ?? '',
    });
    attachMeasurementLines(post, measurementKey(path, parentKey, c.key, path[path.length - 1] ?? 1), qty);
    sourceAmounts[post.id] = Math.abs(c.price) >= 0.005 ? roundHalfUp(c.price * qty, rounding.total) : null;
    if (c.children.length === 0) {
      bareWith(post, c, qty, depth);
      return;
    }

    const first = items.length;
    const { unitCost, rounded } = addRegels(post, c, qty, depth + 1);
    // Sommige exporteurs schrijven wel de samenstelling maar laten alle
    // rendementen op 0 staan. Dan is de prijs op het ~C-record de enige
    // bruikbare bron en gaat de lege decompositie eruit.
    if (Math.abs(unitCost) < 0.005 && Math.abs(c.price) >= 0.005) {
      items.length = first;
      bareWith(post, c, qty, depth);
      warn(
        'zeroYieldDecomposition',
        'Eén of meer partida\'s hebben een samenstelling zonder rendementen — daar is de eenheidsprijs van het ~C-record aangehouden.',
      );
      return;
    }
    // Indirecte kosten over de afgeronde directe kosten (zie addIndirectCosts).
    const price = ciFraction > 0 && !hasOwnIndirectRow(c)
      ? roundHalfUp(rounded + addIndirectCosts(post, rounded, qty, depth + 1), rounding.unitPrice)
      : rounded;
    // Zonder aantal rondt de calculator niet af (en is het totaal toch 0).
    computedTotal += qty === 0 ? 0 : roundHalfUp(qty * price, rounding.total);
    // Prijs op het ~C-record en de afgeronde som van de samenstelling horen
    // gelijk te zijn; sinds #83 rekent de app zoals het bestand, dus een
    // afrondingsverschil is er niet meer. Wijkt hij meer dan 2% af, dan is
    // het bestand intern inconsistent (verouderde prijzen). Wij rekenen
    // bottom-up en melden het, met beide bedragen erbij: wat het
    // bronprogramma toonde (~C) en wat de samenstelling oplevert (~D).
    // De ~C-prijs is normaal zonder CI; een schrijver die hem mét CI noteert
    // (en de app dus exact volgt) is geen afwijking.
    const off = (p: number): boolean => Math.abs(p - c.price) / Math.abs(c.price) > 0.02;
    if (Math.abs(c.price) >= 0.005 && off(rounded) && off(price)) {
      mismatched.push(priceExample(c.code, c.price, rounded));
    }
  };

  function addBranch(parentItem: CostItem | null, parent: Bc3Concept, path: number[], depth: number): void {
    parent.children.forEach((ch, i) => {
      const c = resolve(ch.key);
      if (!c) {
        warn(
          'unknownConceptUnder',
          `Onbekend concept '${ch.key}' onder '${parent.code}' — overgeslagen.`,
          { concept: ch.key, parent: parent.code },
        );
        return;
      }
      emit(parentItem, parent.key, c, ch, [...path, i + 1], depth);
    });
  }

  // Wortel: concept met ##-suffix, mits het een decompositie heeft.
  const all = order;
  const root = all.find((c) => c.isRoot && c.children.length > 0)
    ?? all.find((c) => !childKeys.has(c.key) && c.children.length > 0 && isContainer(c));
  const titleConcept = all.find((c) => c.isRoot) ?? root;

  if (root) {
    addBranch(null, root, [], 0);
  } else {
    // Losse takken: geen wortel, maar wel concepten met een samenstelling die
    // nergens als kind voorkomen. Anders: een prijzenboek zonder structuur.
    const tops = all.filter((c) => !childKeys.has(c.key) && c.children.length > 0 && !c.isRoot);
    if (tops.length > 0) {
      warn(
        'noRootStructure',
        'Geen wortelstructuur (##) met samenstelling gevonden — losse takken op het hoogste niveau geïmporteerd.',
      );
      tops.forEach((c, i) => emit(null, '', c, null, [i + 1], 0));
    } else {
      warn(
        'noProjectStructure',
        'Geen projectstructuur (##/#) gevonden — concepten als prijzenboek onder één hoofdstuk geïmporteerd.',
      );
      const chapter = add({ rowType: 'chapter', parentId: null, depth: 0, code: '01', description: 'Prijzenboek', id: genId() });
      for (const c of all) {
        if (c.isRoot) continue;
        add({
          rowType: 'begrotingspost',
          parentId: chapter.id,
          depth: 1,
          code: c.code,
          description: summaryOf(c),
          unit: unitOf(c.unit),
          quantity: 1,
          normUnitPrice: c.price,
          notes: c.text ?? '',
        });
      }
    }
  }

  if (ciPosts > 0) {
    const percent = String(indirectCosts);
    warn(
      'indirectCosts',
      `Het bestand rekent ${percent}% indirecte kosten op elke post. Die staan als regel '${percent} % Costes indirectos' `
      + `in ${ciPosts} post(en), zodat de prijzen en het totaal gelijk zijn aan het bronprogramma.`,
      { percent, n: ciPosts },
    );
  }
  if (mismatched.length > 0) {
    const examples = mismatched.slice(0, 5).join(', ');
    warn(
      'priceMismatch',
      `Bij ${mismatched.length} partida('s) wijkt de som van de samenstelling meer dan 2% af van de eenheidsprijs op het ~C-record `
      + `(o.a. ${examples}). De samenstelling is aangehouden.`,
      { count: mismatched.length, examples },
    );
  }
  if (droppedMeasurements > 0) {
    warn(
      'measurementLinesDropped',
      `Bij ${droppedMeasurements} partida('s) komen de meetregels niet uit op de hoeveelheid in het bestand, `
      + 'of hebben ze een formule die niet te lezen is. Daar is alleen de hoeveelheid overgenomen.',
      { n: droppedMeasurements },
    );
  }
  // Totaal van het bestand (prijs op de wortel) tegenover het totaal dat de
  // app na de import toont. Zo ziet de gebruiker het netto-effect van de
  // meldingen hierboven in één getal, ook als elk verschil per post klein is.
  if (root && Math.abs(root.price) >= 0.005) {
    const calculated = roundHalfUp(computedTotal, 2);
    if (Math.abs(calculated - root.price) >= 0.01) {
      const file = root.price.toFixed(2);
      const calc = calculated.toFixed(2);
      const difference = (calculated - root.price).toFixed(2);
      warn(
        'totalMismatch',
        `Het totaal in het bestand (${file}) wijkt af van het hier berekende totaal (${calc}), verschil ${difference}.`,
        { file, calculated: calc, difference },
      );
    }
  }

  // Een prijsloze import (bv. een "biblioteca de mediciones": posten mét
  // hoeveelheden maar zónder prijzen) levert anders zwijgend € 0 op. Zeg dat
  // erbij, anders lijkt de import mislukt.
  if (items.length > 0 && items.every((i) => (i.normUnitPrice ?? 0) === 0 && (i.unitPrice ?? 0) === 0)) {
    warn(
      'noPrices',
      'Dit bestand bevat geen prijzen — alleen omschrijvingen en hoeveelheden '
      + '(zoals een mediciones-bibliotheek). Het totaal blijft daarom € 0,00.',
    );
  }

  const unitWarning = unknownUnitsWarning(unknownUnits);
  if (unitWarning) {
    warn('unknownUnits', unitWarning, { count: unknownUnits.size, examples: Array.from(unknownUnits).slice(0, 8).join(', ') });
  }

  // Opslagen onder de begroting. Zonder deze regels is het opslagenblok leeg
  // en valt er niets aan te passen. GG en BI komen uit ~K, net als de IVA;
  // wat het bestand niet noemt komt op 0 % (ook de IVA: Spanje en Mexico
  // verschillen), zodat het totaal gelijk blijft aan het bestand en de
  // gebruiker ze zelf kan invullen.
  // GG en BI gaan in Spanje allebei over de hele PEM, niet over elkaar.
  // Daarom staart_ak en staart_wr met staartBasis 'kostprijs', zoals bij
  // BasCalc: die rekenen vlak over het totaal van de kolommen, ook de
  // %-regels (medios auxiliares, costes indirectos) in de stelpostkolom.
  // staart_abk zou die overslaan: die gaat alleen over loon, materiaal en
  // materieel.
  const markup = (rowType: CostItem['rowType'], description: string, pct: number | null, flat = false): void => {
    add({
      rowType, description, unit: pct === null ? 'st' : '%', quantity: pct, staartPercentage: pct, depth: 0, parentId: null,
      ...(flat ? { staartBasis: 'kostprijs' as const } : {}),
    });
  };
  markup('staart_ak', 'Gastos generales:', markups.generalExpenses, true);
  markup('staart_wr', 'Beneficio industrial:', markups.profit, true);
  markup('staart_btw', 'IVA:', markups.vat ?? 0);
  markup('staart_afronding', 'Redondeo', null);

  // Waarschuwingen ontdubbelen: één regel per soort probleem is genoeg. De
  // codes gaan index-voor-index mee, zodat beide lijsten gelijk blijven lopen.
  const seen = new Set<string>();
  const unique: string[] = [];
  const uniqueCodes: ImportWarningCode[] = [];
  warnings.forEach((w, i) => {
    if (seen.has(w)) return;
    seen.add(w);
    unique.push(w);
    uniqueCodes.push(codes[i]);
  });
  const MAX_WARNINGS = 50;
  const rest = unique.length - MAX_WARNINGS;
  const capped = rest > 0
    ? [...unique.slice(0, MAX_WARNINGS), `… en nog ${rest} vergelijkbare meldingen.`]
    : unique;
  const cappedCodes: ImportWarningCode[] = rest > 0
    ? [...uniqueCodes.slice(0, MAX_WARNINGS), { code: 'moreWarnings', params: { count: rest } }]
    : uniqueCodes;

  return {
    schedule: {
      name: titleConcept?.summary || 'BC3-import',
      projectName: titleConcept?.summary || 'BC3-import',
      description: titleConcept?.text ?? '',
      // Valuta alleen als het bestand hem noemt; anders geldt de standaard (EUR).
      ...(data.currency ? { currency: data.currency } : {}),
      // Het oude 3-opslagmodel (rapporten, export) volgt de staartregels.
      uitvoeringskosten: markups.generalExpenses,
      algemeneKosten: 0,
      winstRisico: markups.profit,
      // Een BC3-bestand rekent volgens FIEBDC-3: altijd een afrondingsregel,
      // uit ~K of de standaard (#83).
      priceRounding: { ...rounding },
      // Decimalen van de afmetingenstaat (DS), alleen als het bestand er een
      // andere dan de standaard noemt (#139).
      ...(measurementDecimals !== undefined ? { measurementDecimals } : {}),
    },
    items,
    warnings: capped,
    warningCodes: cappedCodes,
    format: 'bc3',
    bc3Review: {
      sourceTotal: root && Math.abs(root.price) >= 0.005 ? root.price : null,
      sourceAmounts,
      indirectPercent: indirectCosts,
      embeddedIndirect: ciPosts > 0,
    },
  };
}

// ── Bestandsdecodering (tekenset uit ~V) ────────────────────────────────────

/**
 * Is dit een geldige UTF-8-stroom met minstens één multibyte-teken?
 * Zo ja, dan is de kans op toeval verwaarloosbaar en is het bestand UTF-8 —
 * ook als het ~V-record iets anders beweert (sommige exporteurs schrijven UTF-8 maar
 * zetten er "ANSI" boven).
 */
function looksLikeUtf8(bytes: Uint8Array): boolean {
  let multibyte = false;
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    if (b < 0x80) { i++; continue; }
    let n: number;
    if (b >= 0xc2 && b <= 0xdf) n = 1;
    else if (b >= 0xe0 && b <= 0xef) n = 2;
    else if (b >= 0xf0 && b <= 0xf4) n = 3;
    else return false;
    if (i + n > bytes.length - 1) return false;
    for (let k = 1; k <= n; k++) {
      const c = bytes[i + k];
      if (c < 0x80 || c > 0xbf) return false;
    }
    multibyte = true;
    i += n + 1;
  }
  return multibyte;
}

/**
 * Decodeer een .bc3-bestand met de tekenset uit het ~V-record:
 * "ANSI" → Windows-1252 (default), "850"/"437"/"OEM"/"DOS" → DOS-codepagina,
 * "UTF-8" → UTF-8. Een BOM of een sluitende UTF-8-analyse wint van de
 * declaratie, want die klopt in de praktijk lang niet altijd.
 */
export function decodeBc3(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  /**
   * UTF-8, met herstel van "dubbel gecodeerde" tekst: bestanden die eerst als
   * ISO-8859-1 zijn gelezen en daarna als UTF-8 weggeschreven bevatten de
   * stuurtekens U+0080–U+009F waar Windows-1252 “ ” – … bedoelde. Die
   * stuurtekens komen in echte tekst nooit voor, dus terugvertalen is veilig.
   */
  const utf8 = (b: Uint8Array): string => new TextDecoder('utf-8').decode(b)
    .replace(/[\u0080-\u009f]/g, (c) => decodeWindows1252(Uint8Array.of(c.charCodeAt(0))));
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return utf8(bytes.subarray(3));
  }
  const ansi = decodeWindows1252(bytes);
  // Tekenset staat in ~V veld 5 (1-based na het recordtype).
  const v = /~V\|([^~]*)/.exec(ansi);
  const charset = v ? (v[1].split('|')[4] ?? '').trim().toUpperCase().replace(/[\s-]/g, '') : '';
  if (charset === 'UTF8') return utf8(bytes);
  if (looksLikeUtf8(bytes)) return utf8(bytes);
  if (charset === '850' || charset === '437' || charset === 'OEM' || charset === 'DOS') {
    return decodeCp850(bytes, 0, bytes.length);
  }
  // FIEBDC-3/95 en /98 kennen het tekensetveld nog niet en zijn in de praktijk
  // DOS-gecodeerd. Zonder declaratie: tellen welke codepagina Spaanse
  // klinkers oplevert. In CP850 zitten á í ó ú ñ é op 0x80-0xA5, in
  // Windows-1252 op 0xC0-0xFF; die bereiken sluiten elkaar praktisch uit.
  if (!charset) {
    let dos = 0;
    let win = 0;
    for (const b of bytes) {
      if (b >= 0x80 && b <= 0xa5) dos++;
      else if (b >= 0xc0) win++;
    }
    if (dos > win) return decodeCp850(bytes, 0, bytes.length);
  }
  return ansi;
}

export function importBc3File(buffer: ArrayBuffer): ImportResult {
  return importBc3(decodeBc3(buffer));
}

// ── Prijzenbank als eigen prijsbibliotheek (#127) ───────────────────────────

/** Eén artikel van een BC3-prijzenbank, in de vorm van library-JSON. */
export interface Bc3PriceListEntry {
  code: string;
  description: string;
  /** Een bekende eenheid als CostUnit; een onbekende (l, kW, …) zoals in het bestand. */
  unit: CostUnit | string;
  resourceType: ResourceType;
  /** Het hoofdstuk waar het artikel onder staat (korte omschrijving), anders leeg. */
  category: string;
  /** De ~C-prijs; null bij prijs 0 (een prijzenbank zonder prijzen, of een lege partida). */
  defaultUnitPrice: number | null;
  /** ISO-datum uit ~C veld 5, als die te lezen is. */
  priceDate?: string;
}

export interface Bc3PriceList {
  entries: Bc3PriceListEntry[];
  /** DIVISA uit ~K. */
  currency?: string;
  /** Codes die zijn overgeslagen omdat hun prijs negatief is. */
  negative: string[];
  /** Codes met prijs 0: wel een artikel, maar zonder prijs. */
  unpriced: string[];
}

/**
 * Prijsdatum uit ~C: DDMMAAAA, of DDMMAA (jaar 80–99 → 19xx). Een voorloopnul
 * van de dag valt in de praktijk soms weg (5 of 7 cijfers). Dag 00 betekent
 * alleen maand en jaar, maand 00 alleen het jaar: dan de eerste van de maand
 * of van het jaar. Anders undefined.
 */
function bc3Date(raw: string | undefined): string | undefined {
  let s = (raw ?? '').trim();
  if (!/^\d{5,8}$/.test(s)) return undefined;
  if (s.length === 5 || s.length === 7) s = `0${s}`;
  const month = Number(s.slice(2, 4)) || 1;
  const day = Number(s.slice(0, 2)) || 1;
  let year = Number(s.slice(4));
  if (s.length === 6) year += year >= 80 ? 1900 : 2000;
  if (year < 1900 || month > 12 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return undefined;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${year}-${two(month)}-${two(day)}`;
}

/**
 * Een BC3-prijzenbank (BCCA, BEDEC, CYPE, Presto, …) als lijst artikelen
 * voor een eigen prijsbibliotheek (#127). Elk concept met een eenheid of
 * type wordt een artikel met zijn ~C-prijs: type 1 arbeid, 2 materieel,
 * 3 materiaal, en een partida (samengestelde eenheidsprijs) overig.
 * Hoofdstukken, de wortel en opslagen (%) zijn geen artikel; elke code met
 * een % geldt hier als opslag (importBc3 beslist dat per concept, maar een
 * %-code met een eigen prijs komt in prijzenbanken vrijwel niet voor). Een
 * code komt één keer voor; bij een dubbel gebruikte code telt de eerste.
 * Prijs 0 wordt een artikel zonder prijs, een negatieve prijs wordt
 * overgeslagen (een bibliotheek kent geen negatieve prijzen).
 */
export function bc3PriceList(text: string): Bc3PriceList {
  const { order, variants, measured, currency } = parseBc3(text);
  // Een prijzenbank heeft geen metingen. Daarin is een concept zonder #,
  // zonder eenheid maar mét samenstelling en een prijs een partida (BCCA
  // `18BTA00010`), geen hoofdstuk: hoofdstukken van een prijzenbank hebben
  // geen prijs.
  const priceDatabase = measured.size === 0;
  // Verder dezelfde regel als `isContainer` in importBc3.
  const isContainer = (c: Bc3Concept): boolean => {
    if (c.isChapter || c.isRoot) return true;
    if (c.unit || c.isPercentage || RESOURCE_BY_TYPE[c.type]) return false;
    if (c.children.length === 0) return false;
    if (priceDatabase && c.price > 0) return false;
    return !measured.has(c.key);
  };

  /**
   * Eenheid en prijs per die eenheid. `mu` (millar) is een prijs per duizend
   * stuks: per stuk gedeeld door 1000. Een eenheid die de app niet kent
   * blijft zoals in het bestand, zodat de bibliotheek hem als niet
   * ondersteund toont in plaats van stilzwijgend `st` te maken.
   */
  const unitAndPrice = (c: Bc3Concept): { unit: CostUnit | string; price: number } => {
    const s = c.unit.trim().toLowerCase().replace(/\.+$/, '');
    if (MILLAR_UNITS.has(s)) return { unit: 'st', price: c.price / 1000 };
    if (!s) return { unit: 'st', price: c.price };
    return { unit: BC3_UNITS[s] ?? knownUnit(s) ?? c.unit.trim(), price: c.price };
  };

  // Hoofdstuk per artikel: het dichtstbijzijnde hoofdstuk dat het noemt.
  const category = new Map<string, string>();
  for (const parent of order) {
    if (parent.stub || !isContainer(parent) || parent.isRoot) continue;
    const name = conceptSummary(parent);
    for (const ch of parent.children) {
      if (!category.has(ch.key)) category.set(ch.key, name === parent.code ? plainCode(parent.code) : name);
    }
  }

  const entries: Bc3PriceListEntry[] = [];
  const negative: string[] = [];
  const unpriced: string[] = [];
  const seen = new Set<string>();
  for (const c of order) {
    if (c.stub || c.isPercentage || isContainer(c) || seen.has(c.key)) continue;
    if (variants.get(c.key)?.[0] !== c) continue; // alias of tweede variant
    seen.add(c.key);
    const code = plainCode(c.code);
    if (!Number.isFinite(c.price)) continue;
    if (c.price < 0) { negative.push(code); continue; }
    const date = bc3Date(c.date);
    const { unit, price } = unitAndPrice(c);
    if (Math.abs(price) < 1e-9) unpriced.push(code);
    entries.push({
      code,
      description: conceptSummary(c),
      unit,
      resourceType: RESOURCE_BY_TYPE[c.type] ?? 'overig',
      category: category.get(c.key) ?? '',
      defaultUnitPrice: Math.abs(price) < 1e-9 ? null : price,
      ...(date ? { priceDate: date } : {}),
    });
  }
  return { entries, ...(currency ? { currency } : {}), negative, unpriced };
}
