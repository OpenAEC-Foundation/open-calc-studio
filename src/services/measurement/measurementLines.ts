import { hasQuantityPerParent, perUnitPostIds } from '../calculation/perUnitQuantity';
import type { CostItem, CostSchedule, MeasurementCell, MeasurementColumn, MeasurementColumnKey, MeasurementField, MeasurementLine } from '@/types/costModel';
import { isValidDecimals, roundHalfUp } from '@/services/calculation/priceRounding';
import { parseNumericInput } from '@/utils/numericInput';
import { parseLocaleNumber } from '@/utils/formatting';
import { evaluateLineExpression, inlineColumnVariables, usesColumnVariables } from './lineExpression';

/**
 * Meetregels (afmetingenstaat) onder een post, #96. De hoeveelheid van een
 * post met meetregels is de som van de regels; zie `setMeasurementLines` in
 * de store, die ook de middelen eronder laat meeschalen.
 */

export const MEASUREMENT_FIELDS: readonly MeasurementField[] = ['count', 'length', 'width', 'height'];

/**
 * Standaarddecimalen van een meetregel en van de som. FIEBDC-3 rondt elke
 * tussenstap half-up af en rekent met de afgeronde waarde verder; voor
 * meetregels is dat DS in ~K, en Presto en CYPE schrijven daar 3. Zo is de
 * som gelijk aan die in het bronprogramma, en verdwijnt float-ruis (0,1 + 0,2).
 *
 * Per begroting in te stellen (`schedule.measurementDecimals`, #139, 0 tot 6);
 * een begroting zonder instelling rekent met deze 3, zoals altijd. Elke
 * functie hieronder krijgt de decimalen mee, met 3 als standaard.
 */
export const MEASUREMENT_DECIMALS = 3;
/** Grootste instelbare aantal decimalen, net als bij de prijsafronding. */
export const MAX_MEASUREMENT_DECIMALS = 6;

/** Een bruikbaar aantal decimalen (geheel, 0 tot 6); anders de standaard 3. */
export function normalizeMeasurementDecimals(d: unknown): number {
  return isValidDecimals(d) && d <= MAX_MEASUREMENT_DECIMALS ? d : MEASUREMENT_DECIMALS;
}

/**
 * Hoeveel decimalen het tabelletje en de afdruk tonen: maten en uitkomsten
 * minstens 2 (of minder bij een instelling van 0 of 1), en hoogstens 3 of
 * het ingestelde aantal als dat meer is. Een getypt getal kan fijner zijn dan
 * de afronding, daarom niet minder dan 3. Een aantal heeft geen minimum.
 */
export function measurementDisplayDecimals(decimals: number): { min: number; max: number } {
  return { min: Math.min(2, decimals), max: Math.max(MEASUREMENT_DECIMALS, decimals) };
}

/** De decimalen waarmee de afmetingenstaat van deze begroting rekent. */
export function measurementDecimalsOf(schedule: Pick<CostSchedule, 'measurementDecimals'> | null | undefined): number {
  return normalizeMeasurementDecimals(schedule?.measurementDecimals);
}

/** Aantal decimalen van een getal zoals het is ingevoerd (hoogstens 9). */
function decimalsOf(n: number): number {
  for (let d = 0; d < 9; d++) {
    const scaled = n * 10 ** d;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-9 * Math.max(1, Math.abs(scaled))) return d;
  }
  return 9;
}

/** Rijen die meetregels kunnen hebben. */
export function canHaveMeasurementLines(item: Pick<CostItem, 'rowType' | 'id'>): boolean {
  return (item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost') && !item.id.startsWith('footer:');
}

/** De post zonder meetregels (en hun inklapstand en eigen kolommen): voor wegen die een koppeling zetten buiten updateItem om. */
export function withoutMeasurementLines<T extends Pick<CostItem, 'measurementLines' | 'measurementLinesCollapsed' | 'measurementColumns'>>(item: T): T {
  if (!item.measurementLines && !item.measurementColumns) return item;
  const { measurementLines: _lines, measurementLinesCollapsed: _collapsed, measurementColumns: _columns, ...rest } = item;
  return rest as T;
}

export function hasMeasurementLines(item: Pick<CostItem, 'measurementLines'>): boolean {
  return (item.measurementLines?.length ?? 0) > 0;
}

/** Sleutels van de eigen kolommen (#139), ook de letters in een regelformule. */
export const MEASUREMENT_COLUMN_KEYS: readonly MeasurementColumnKey[] = ['e', 'f', 'g', 'h'];
/** Hoeveel eigen kolommen een post kan hebben. */
export const MAX_MEASUREMENT_COLUMNS = MEASUREMENT_COLUMN_KEYS.length;

export function isMeasurementColumnKey(cell: unknown): cell is MeasurementColumnKey {
  return typeof cell === 'string' && (MEASUREMENT_COLUMN_KEYS as readonly string[]).includes(cell);
}

/** De getalvakken van een post in volgorde: de vaste maten en dan de eigen kolommen. */
export function measurementCells(item: Pick<CostItem, 'measurementColumns'> | null | undefined): MeasurementCell[] {
  const columns = item?.measurementColumns ?? [];
  return columns.length === 0 ? [...MEASUREMENT_FIELDS] : [...MEASUREMENT_FIELDS, ...columns.map((c) => c.key)];
}

/** Het getal in een vak, ook van een eigen kolom; leeg is `null`. */
export function cellValue(line: MeasurementLine, cell: MeasurementCell): number | null {
  return isMeasurementColumnKey(cell) ? line.extra?.[cell] ?? null : line[cell] ?? null;
}

/** De regel met dit getal in dit vak (een kopie). Een leeg vak van een eigen kolom gaat uit `extra`. */
export function withCellValue(line: MeasurementLine, cell: MeasurementCell, value: number | null): MeasurementLine {
  if (!isMeasurementColumnKey(cell)) return { ...line, [cell]: value };
  const extra = { ...(line.extra ?? {}) };
  if (value == null) delete extra[cell]; else extra[cell] = value;
  const { extra: _old, ...rest } = line;
  return Object.keys(extra).length > 0 ? { ...rest, extra } : rest;
}

/** De ingevulde getallen in de eigen kolommen van een regel, in sleutelvolgorde. */
function columnFactors(line: MeasurementLine): number[] {
  if (!line.extra) return [];
  return MEASUREMENT_COLUMN_KEYS.map((k) => line.extra![k]).filter((v): v is number => v != null && Number.isFinite(v));
}

/**
 * Uitkomst van één regel: het product van de ingevulde vakken, ook die van
 * de eigen kolommen (#139). Lege vakken tellen niet mee; zijn ze allemaal
 * leeg, dan is de regel 0 (een regel met alleen een omschrijving is een
 * opmerking). Een tussentotaal telt niet mee.
 *
 * Met een regelformule: gebruikt die een eigen kolom (`a*b*c+e`), dan
 * bepaalt de formule alles; anders (ook bij een standaardvorm) vermenigvuldigen
 * de ingevulde eigen kolommen de uitkomst van de formule.
 */
export function lineValue(line: MeasurementLine, decimals: number = MEASUREMENT_DECIMALS): number {
  const round = (n: number): number => roundHalfUp(n, decimals);
  if (line.subtotal) return 0;
  if (line.expression) {
    // Regelformule: lege vakken tellen als 0; een formule die niets oplevert telt als 0.
    const v = evaluateLineExpression(line.expression, {
      a: line.count, b: line.length, c: line.width, d: line.height,
      e: line.extra?.e, f: line.extra?.f, g: line.extra?.g, h: line.extra?.h,
    });
    if (v === null) return 0;
    const extra = usesColumnVariables(line.expression) ? [] : columnFactors(line);
    // Eén kale letter ("a"): dat vak zelf, zoals getypt, net als een regel met één ingevuld vak.
    if (extra.length === 0) return /^[a-h]$/.test(line.expression) ? v : round(v);
    return round(extra.reduce((p, f) => p * f, v));
  }
  const factors = [...MEASUREMENT_FIELDS.map((f) => line[f]), ...columnFactors(line)]
    .filter((v): v is number => v != null && Number.isFinite(v));
  if (factors.length === 0) return 0;
  // Eén ingevuld vak: dat getal zelf, zoals getypt. Anders zou een post met
  // aantal 10,12345 bij de eerste meetregel stil naar 10,123 springen.
  if (factors.length === 1) return factors[0];
  return round(factors.reduce((p, v) => p * v, 1));
}

/**
 * Som van regelwaarden, afgerond op de decimalen van de fijnste regel (en
 * minstens `decimals`): dat haalt float-ruis weg zonder getypte precisie te
 * verliezen. Een getypt 1,255 blijft ook bij 2 decimalen 1,255.
 */
function sumOf(values: number[], decimals: number): number {
  const d = values.reduce((max, v) => Math.max(max, decimalsOf(v)), decimals);
  return roundHalfUp(values.reduce((s, v) => s + v, 0), d);
}

/** Som van regeluitkomsten, zoals de som van de post (zie `sumOf`). */
export function sumMeasurementValues(values: number[], decimals: number = MEASUREMENT_DECIMALS): number {
  return sumOf(values, decimals);
}

// --- Toeslagregels (#198) ---

/** Percentage van een nieuwe toeslagregel. */
export const DEFAULT_SURCHARGE = 10;

/** Of een regel een toeslagregel is (zie `MeasurementLine.surcharge`). */
export function isSurchargeLine(line: Pick<MeasurementLine, 'surcharge' | 'subtotal'>): boolean {
  return !line.subtotal && line.surcharge != null && Number.isFinite(line.surcharge);
}

/** Of een post toeslagregels heeft. */
export function hasSurchargeLines(item: Pick<CostItem, 'measurementLines'>): boolean {
  return !!item.measurementLines?.some(isSurchargeLine);
}

/**
 * Waar een toeslagregel over gaat: de som van de gewone regels erboven,
 * aftrek (negatief) inbegrepen. Tussentotalen en andere toeslagregels tellen
 * niet mee, zodat toeslagen niet op elkaar stapelen.
 */
export function surchargeBase(lines: readonly MeasurementLine[], index: number, decimals: number = MEASUREMENT_DECIMALS): number {
  const values: number[] = [];
  for (let i = 0; i < index && i < lines.length; i++) {
    const line = lines[i];
    if (line.subtotal || isSurchargeLine(line)) continue;
    values.push(lineValue(line, decimals));
  }
  return sumOf(values, decimals);
}

/** Het percentage als factor, zonder float-ruis (15 % → 0,15). */
const surchargeFactor = (percent: number): number => Number((percent / 100).toFixed(10));

/**
 * Een toeslagregel met zijn getallen: aantal = het percentage als factor,
 * lengte = `base`. Breedte, hoogte, eigen kolommen, vakformules en een
 * regelformule horen er niet bij. Dezelfde regel als er niets verandert.
 */
export function withSurchargeBase(line: MeasurementLine, base: number): MeasurementLine {
  const count = surchargeFactor(line.surcharge ?? 0);
  const clean = line.width == null && line.height == null && !line.extra && !line.formulas && !line.expression;
  if (clean && line.count === count && line.length === base) return line;
  const { extra: _extra, formulas: _formulas, expression: _expression, ...rest } = line;
  return { ...rest, count, length: base, width: null, height: null };
}

/**
 * Alle toeslagregels bijwerken naar de regels erboven. Zonder toeslagregel,
 * of als alles al klopt, komt dezelfde lijst terug.
 */
export function applySurcharges(lines: MeasurementLine[], decimals: number = MEASUREMENT_DECIMALS): MeasurementLine[] {
  if (!lines.some(isSurchargeLine)) return lines;
  let changed = false;
  const next = [...lines];
  for (let i = 0; i < next.length; i++) {
    if (!isSurchargeLine(next[i])) continue;
    const updated = withSurchargeBase(next[i], surchargeBase(next, i, decimals));
    if (updated !== next[i]) { next[i] = updated; changed = true; }
  }
  return changed ? next : lines;
}

/** Een regel tot toeslagregel maken, of (`undefined`) weer tot gewone regel met dezelfde getallen. */
export function setSurcharge(line: MeasurementLine, percent: number | undefined): MeasurementLine {
  const { surcharge: _old, ...rest } = line;
  if (percent === undefined) return rest;
  return { ...rest, surcharge: percent };
}

/** De hoeveelheid die de regels samen opleveren. */
export function measurementSum(lines: readonly MeasurementLine[] | undefined, decimals: number = MEASUREMENT_DECIMALS): number {
  return sumOf((lines ?? []).map((line) => lineValue(line, decimals)), decimals);
}

/**
 * Wat een tussentotaalregel toont: de som van de gewone regels sinds het
 * vorige tussentotaal ('partial') of vanaf het begin ('cumulative').
 */
export function subtotalValue(lines: readonly MeasurementLine[], index: number, decimals: number = MEASUREMENT_DECIMALS): number {
  const line = lines[index];
  if (!line?.subtotal) return lineValue(line, decimals);
  const values: number[] = [];
  for (let i = index - 1; i >= 0; i--) {
    if (lines[i].subtotal && line.subtotal === 'partial') break;
    values.push(lineValue(lines[i], decimals));
  }
  return sumOf(values, decimals);
}

export function newMeasurementLine(partial: Partial<MeasurementLine> = {}): MeasurementLine {
  return {
    id: crypto.randomUUID(),
    description: '',
    count: null,
    length: null,
    width: null,
    height: null,
    ...partial,
  };
}

// --- Eigen kolommen (#139) ---

/** Langste naam van een eigen kolom. */
export const MAX_COLUMN_NAME_LENGTH = 24;

/** Naam zoals hij bewaard wordt: zonder spaties eromheen, enkele spaties, geen haken (die horen bij een verwijzing). */
export function cleanColumnName(name: string): string {
  return name.replace(/[[\]{}]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_COLUMN_NAME_LENGTH);
}

/** Vergelijkbare vorm van een naam: hoofdletters en spaties tellen niet. */
export const columnNameKey = (name: string): string => name.replace(/\s+/g, '').toLocaleUpperCase();

export type ColumnNameProblem = 'empty' | 'duplicate' | 'reserved';

/**
 * Wat er mis is met een naam voor een eigen kolom, of `undefined`. Een naam
 * mag niet leeg zijn, niet twee keer voorkomen in de post, en niet gelijk
 * zijn aan een code van een vaste maat (`reserved`, bv. "L"): dan zou
 * `[R1.L]` twee dingen kunnen betekenen. `except` is de kolom die hernoemd wordt.
 */
export function columnNameProblem(
  name: string,
  columns: readonly MeasurementColumn[],
  reserved: readonly string[],
  except?: MeasurementColumnKey,
): ColumnNameProblem | undefined {
  const clean = cleanColumnName(name);
  if (!clean) return 'empty';
  const key = columnNameKey(clean);
  if (reserved.some((r) => columnNameKey(r) === key)) return 'reserved';
  if (columns.some((c) => c.key !== except && columnNameKey(c.name) === key)) return 'duplicate';
  return undefined;
}

/**
 * Of de kolom ergens gebruikt wordt: een getal of formule erin, een
 * verwijzing ernaar, of zijn letter in een regelformule. Weghalen vraagt dan
 * eerst, en een nieuwe kolom neemt deze letter niet.
 */
export function columnInUse(lines: readonly MeasurementLine[], key: MeasurementColumnKey): boolean {
  const ref = new RegExp(`\\{r:[^{}]+:${key}\\}`);
  return lines.some((l) => (l.extra?.[key] != null) || l.formulas?.[key] !== undefined
    || Object.values(l.formulas ?? {}).some((f) => !!f && ref.test(f))
    || (!!l.expression && new RegExp(`(^|[^A-Za-z])${key}([^A-Za-z0-9]|$)`, 'i').test(l.expression)));
}

/**
 * Een nieuwe eigen kolom achteraan, met de eerste vrije letter. Een letter
 * die een formule nog noemt (van een weggehaalde kolom) wordt overgeslagen,
 * zodat zo'n formule niet ineens naar de nieuwe kolom wijst. `undefined` als
 * de post al het maximum heeft of geen letter vrij is.
 */
export function addMeasurementColumn(
  columns: readonly MeasurementColumn[] | undefined,
  lines: readonly MeasurementLine[],
  name: string,
): { columns: MeasurementColumn[]; key: MeasurementColumnKey } | undefined {
  const current = columns ?? [];
  if (current.length >= MAX_MEASUREMENT_COLUMNS) return undefined;
  const used = new Set(current.map((c) => c.key));
  const key = MEASUREMENT_COLUMN_KEYS.find((k) => !used.has(k) && !columnInUse(lines, k))
    ?? MEASUREMENT_COLUMN_KEYS.find((k) => !used.has(k));
  if (!key) return undefined;
  return { columns: [...current, { key, name: cleanColumnName(name) }], key };
}

/** Een eigen kolom weg: ook de getallen en formules in die kolom. Een verwijzing ernaar wordt een ontbrekende bron. */
export function removeMeasurementColumn(
  columns: readonly MeasurementColumn[] | undefined,
  lines: readonly MeasurementLine[],
  key: MeasurementColumnKey,
): { columns: MeasurementColumn[]; lines: MeasurementLine[] } {
  const next = lines.map((line) => {
    let out = line;
    if (line.extra?.[key] != null) out = withCellValue(out, key, null);
    if (line.formulas?.[key] !== undefined) {
      const { [key]: _gone, ...formulas } = line.formulas;
      const { formulas: _f, ...rest } = out;
      out = Object.keys(formulas).length > 0 ? { ...rest, formulas } : rest;
    }
    return out;
  });
  return { columns: (columns ?? []).filter((c) => c.key !== key), lines: next };
}

/**
 * Een regel zoals hij naar BC3 gaat, dat maar vier vaste vakken kent (#139):
 * de eigen kolommen worden verrekend, zodat de uitkomst gelijk blijft. Zonder
 * formule gaat hun product in het aantal; een regelformule krijgt hun getal
 * op de plek van de letter, of wordt ermee vermenigvuldigd. De naam van de
 * kolom gaat verloren. Een regel zonder eigen kolommen komt ongewijzigd terug.
 */
export function foldMeasurementColumns(line: MeasurementLine): MeasurementLine {
  if (!line.extra) return line;
  const { extra, ...rest } = line;
  const factors = columnFactors(line);
  if (line.subtotal || factors.length === 0) return rest;
  if (line.expression) {
    if (usesColumnVariables(line.expression)) {
      const inlined = inlineColumnVariables(line.expression, extra);
      return inlined ? { ...rest, expression: inlined } : rest;
    }
    const factor = factors.map((f) => (f < 0 ? `(${f})` : String(f))).join('*');
    return { ...rest, expression: `(${line.expression})*${factor}` };
  }
  const product = factors.reduce((p, f) => p * f, 1);
  // Het aantal krijgt de factor erbij; een formule in het aantal klopt dan niet meer.
  const { count: _formula, ...formulas } = rest.formulas ?? {};
  const out: MeasurementLine = { ...rest, count: line.count == null ? product : line.count * product };
  if (Object.keys(formulas).length > 0) out.formulas = formulas; else delete out.formulas;
  return out;
}

/** Kolommen van het tabelletje in volgorde, zoals een geplakt blok ze vult. */
export const MEASUREMENT_PASTE_COLUMNS: readonly ('description' | MeasurementField)[] = ['description', ...MEASUREMENT_FIELDS];

/**
 * Tekst van het klembord als blok cellen: regels op \r\n of \n, cellen op
 * tab. Excel zet een cel met een tab, regeleinde of aanhalingsteken tussen
 * "…" (met "" voor een aanhalingsteken); dat wordt hier teruggedraaid. Het
 * laatste regeleinde (Excel sluit elke kopie ermee af) telt niet als regel.
 */
export function parseClipboardBlock(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let i = 0;
  let atCellStart = true;
  while (i < text.length) {
    const ch = text[i];
    if (atCellStart && ch === '"') {
      // Aanhalingstekens tot het sluitende "; "" is een " in de cel.
      let j = i + 1;
      let quoted = '';
      while (j < text.length) {
        if (text[j] === '"') {
          if (text[j + 1] === '"') { quoted += '"'; j += 2; continue; }
          break;
        }
        quoted += text[j++];
      }
      // Alleen een nette cel ("…" gevolgd door tab, regeleinde of einde);
      // anders is het gewoon tekst die met een " begint.
      const after = text[j + 1];
      if (j < text.length && (after === undefined || after === '\t' || after === '\n' || after === '\r')) {
        cell = quoted;
        i = j + 1;
        atCellStart = false;
        continue;
      }
    }
    atCellStart = false;
    if (ch === '\t') {
      row.push(cell); cell = ''; atCellStart = true; i++;
    } else if (ch === '\r' || ch === '\n') {
      row.push(cell); rows.push(row); row = []; cell = ''; atCellStart = true;
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
    } else {
      cell += ch; i++;
    }
  }
  if (!atCellStart || cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

/** Of geplakte tekst meer is dan één cel (een tab of een tweede regel). */
export function isClipboardBlock(text: string): boolean {
  const rows = parseClipboardBlock(text);
  return rows.length > 1 || (rows[0]?.length ?? 0) > 1;
}

/** Tekens die in een geplakt getal mogen staan (zonder `=`): cijfers, scheidingstekens, teken, rekenen. */
const NUMBER_CELL = /^[\d\s.,'\u00A0\u202F+\-\u2212*/()]+$/;
/** Eén getal (cijfers met scheidingstekens, eventueel een teken ervoor). */
const PLAIN_NUMBER = /^[-+\u2212]?[\d\s.,'\u00A0\u202F]*\d$/;
/** Negatief getal tussen haakjes, zoals Excel het in boekhoudnotatie kopieert: "(12)", "(1,50)". */
const BRACKET_NEGATIVE = /^\(\s*([\d\s.,'\u00A0\u202F]*\d)\s*\)$/;
/**
 * Een echte rekensom zonder `=`: met * / of haakjes, of met + / - tussen
 * spaties ("10 - 2"). Zo worden een datum ("1-2-2024") of een code ("12-3")
 * niet stil uitgerekend.
 */
const CALCULATION = /[*/()]|\s[+\-\u2212]\s/;
/**
 * Getal met een eenheid erachter, zoals Excel een cel met getalnotatie
 * "0 m" of "0,00 m²" kopieert: "12 m", "8,5m2", "3 st". De eenheid is 1 tot
 * 5 letters, eventueel met 2/3 of ²/³ en een punt.
 */
const NUMBER_WITH_UNIT = /^([-+\u2212]?[\d\s.,'\u00A0\u202F]*\d)(\s*)([A-Za-z\u00B5]{1,5}[23\u00B2\u00B3]?\.?)$/;
/** Spaties en apostrof (duizendtal in Zwitserland) weg, voor het tellen van scheidingstekens. */
const stripGrouping = (raw: string) => raw.replace(/[\s\u00A0\u202F']/g, '');

/** Wat er in een geplakte getalcel staat, vóór het lezen. */
interface PastedNumberText {
  /** Lege cel. */
  empty?: boolean;
  /** Tekst met `=`: een formule. */
  formula?: string;
  /** Eén getal, zonder eenheid. */
  number?: string;
  /** Een rekensom zonder `=` ("2*3"). */
  calculation?: string;
  /** Er stond een eenheid achter die is weggelaten. */
  unit?: boolean;
}

function splitPastedNumber(raw: string): PastedNumberText | undefined {
  const text = raw.trim();
  if (text === '') return { empty: true };
  if (text.startsWith('=')) return { formula: text };
  const negative = BRACKET_NEGATIVE.exec(text);
  if (negative) return { number: `-${negative[1].trim()}` };
  if (PLAIN_NUMBER.test(text)) return { number: text };
  if (NUMBER_CELL.test(text)) return CALCULATION.test(text) ? { calculation: text } : undefined;
  const m = NUMBER_WITH_UNIT.exec(text);
  // "1e3" is geen 1 met eenheid "e3": zonder spatie mag de eenheid niet met e beginnen.
  if (m && !(m[2] === '' && /^[eE]/.test(m[3]))) return { number: m[1], unit: true };
  return undefined;
}

/** Getallen in een cel waaruit het decimaalteken van het blok kan blijken (ook die in een formule of rekensom). */
function numberTokens(split: PastedNumberText | undefined): string[] {
  if (!split) return [];
  if (split.number) return [split.number];
  const expr = split.formula ?? split.calculation;
  return expr ? expr.match(/\d[\d.,]*\d|\d/g) ?? [] : [];
}

/**
 * Welk decimaalteken een geplakt blok gebruikt, uit de getallen zelf:
 * - komma en punt allebei in een getal: de laatste is het decimaalteken;
 * - een teken dat twee keer voorkomt is een duizendtal ("1.234.567");
 * - één teken met geen 3 cijfers erachter ("2,5"), of met 0 of meer dan 3
 *   cijfers ervoor ("0,250", "1234,500"), is een decimaalteken.
 * Zo leest "2,5" en "0,250" uit een Spaans werkboek goed, ook als de app in
 * het Engels staat. Geven de getallen geen uitsluitsel (alleen
 * "1,250"-achtige getallen) of spreken ze elkaar tegen, dan `undefined`.
 */
export function detectPasteDecimal(numbers: readonly string[]): ',' | '.' | undefined {
  let comma = 0;
  let dot = 0;
  for (const raw of numbers) {
    const s = stripGrouping(raw).replace(/^[-+\u2212]/, '');
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma >= 0 && lastDot >= 0) {
      if (lastComma > lastDot) comma++; else dot++;
      continue;
    }
    for (const sep of [',', '.'] as const) {
      const count = s.split(sep).length - 1;
      if (count === 0) continue;
      const vote = (decimal: ',' | '.') => { if (decimal === ',') comma++; else dot++; };
      if (count > 1) { vote(sep === ',' ? '.' : ','); continue; } // meerdere keren: duizendtal
      const whole = s.slice(0, s.indexOf(sep));
      const decimals = s.length - s.indexOf(sep) - 1;
      if (decimals !== 3 || /^0*$/.test(whole) || whole.length > 3) vote(sep);
    }
  }
  if (comma > 0 && dot === 0) return ',';
  if (dot > 0 && comma === 0) return '.';
  return undefined;
}

/** Of een getal dubbelzinnig is: 1 tot 3 cijfers (niet 0), één scheidingsteken, precies 3 cijfers ("1,250"). */
function isAmbiguousNumber(raw: string): boolean {
  return /^[-+\u2212]?[1-9]\d{0,2}[.,]\d{3}$/.test(stripGrouping(raw));
}

export interface MeasurementPasteResult {
  lines: MeasurementLine[];
  /** Regelnummers (vanaf 1, in het tabelletje) met een getal dat niet te lezen was; dat vak is leeg. */
  invalidLines: number[];
  /** Regelnummers waar een eenheid achter een getal is weggelaten ("12 m" → 12). */
  unitLines: number[];
  /** Er stonden gevulde kolommen rechts van de laatste kolom; die zijn niet geplakt. */
  droppedColumns: boolean;
  /**
   * Een dubbelzinnig getal ("1,250") dat volgens de taal van de app is
   * gelezen, omdat het blok zelf geen uitsluitsel gaf: de tekst en de waarde.
   */
  decimalGuess?: { text: string; value: number };
  /** De regel waar de eerste geplakte rij in kwam (na overgeslagen tussentotalen). */
  firstLineId?: string;
}

/**
 * Plakt een blok cellen in de meetregels vanaf regel `startIndex`, kolom
 * `startField`. De kolommen volgen het tabelletje (omschrijving, aantal,
 * lengte, breedte, hoogte) vanaf het startvak; wat daar rechts buiten valt
 * wordt niet geplakt. Bestaande regels worden overschreven, alleen in de
 * geplakte kolommen; tussentotaalregels worden overgeslagen. Komen er meer
 * regels dan er zijn, dan komen ze erbij: vóór de tussentotalen onderaan,
 * zodat een eindtotaal het eindtotaal blijft.
 *
 * `appDecimal` is het decimaalteken van de app-taal: alleen gebruikt als de
 * getallen in het blok zelf geen uitsluitsel geven.
 */
export function pasteIntoMeasurementLines(
  lines: readonly MeasurementLine[],
  startIndex: number,
  startField: 'description' | MeasurementCell,
  rows: readonly (readonly string[])[],
  appDecimal: ',' | '.' = '.',
  columnKeys: readonly MeasurementColumnKey[] = [],
): MeasurementPasteResult {
  // Na Hoogte de eigen kolommen van de post (#139), in hun volgorde.
  const pasteColumns: readonly ('description' | MeasurementCell)[] = [...MEASUREMENT_PASTE_COLUMNS, ...columnKeys];
  const firstColumn = Math.max(0, pasteColumns.indexOf(startField));
  const columnAt = (c: number) => pasteColumns[firstColumn + c];

  // Eerst alle getallen van het blok: daaruit volgt het decimaalteken.
  const plainNumbers: string[] = [];
  let droppedColumns = false;
  for (const cells of rows) {
    cells.forEach((raw, c) => {
      const column = columnAt(c);
      if (!column) { if (raw.trim() !== '') droppedColumns = true; return; }
      if (column === 'description') return;
      plainNumbers.push(...numberTokens(splitPastedNumber(raw)));
    });
  }
  const detected = detectPasteDecimal(plainNumbers);
  const decimal = detected ?? appDecimal;
  let decimalGuess: MeasurementPasteResult['decimalGuess'];

  const read = (raw: string): { value: number | null; formula?: string; unit?: boolean } | undefined => {
    const split = splitPastedNumber(raw);
    if (!split) return undefined;
    if (split.empty) return { value: null };
    if (split.formula) {
      const value = parseNumericInput(split.formula, decimal);
      return value === null || !Number.isFinite(value) ? undefined : { value, formula: split.formula };
    }
    if (split.calculation) {
      const value = parseNumericInput(split.calculation, decimal);
      return value === null || !Number.isFinite(value) ? undefined : { value };
    }
    const text = split.number!;
    // Het decimaalteken twee keer in één getal ("1.234.567" bij een punt) is niet te lezen.
    if (stripGrouping(text).split(decimal).length > 2) return undefined;
    const value = parseLocaleNumber(text, decimal);
    if (value === null || !Number.isFinite(value)) return undefined;
    if (!detected && !decimalGuess && isAmbiguousNumber(text)) decimalGuess = { text: text.trim(), value };
    return { value, unit: split.unit };
  };

  const next = [...lines];
  let firstLineId: string | undefined;
  const invalid = new Set<number>();
  const units = new Set<number>();
  // Tussentotalen onderaan: nieuwe regels komen ervóór, tenzij het plakken daar zelf begon.
  let tail = next.length;
  while (tail > 0 && next[tail - 1].subtotal) tail--;
  const start = Math.min(Math.max(0, startIndex), next.length);
  const insertBeforeTail = start < tail;
  let target = start;
  for (const cells of rows) {
    while (target < tail && next[target].subtotal) target++;
    let position: number;
    let line: MeasurementLine;
    if (target < tail) {
      position = target++;
      line = { ...next[position] };
    } else {
      position = insertBeforeTail ? tail : next.length;
      line = newMeasurementLine();
    }
    const formulas = { ...(line.formulas ?? {}) };
    cells.forEach((raw, c) => {
      const column = columnAt(c);
      if (!column) return;
      if (column === 'description') { line.description = raw.trim(); return; }
      const value = read(raw);
      if (!value) invalid.add(position + 1);
      if (value?.unit) units.add(position + 1);
      line = withCellValue(line, column, value?.value ?? null);
      if (value?.formula) formulas[column] = value.formula; else delete formulas[column];
    });
    if (Object.keys(formulas).length > 0) line.formulas = formulas; else delete line.formulas;
    firstLineId ??= line.id;
    if (position < next.length && next[position].id === line.id) {
      next[position] = line;
    } else {
      next.splice(position, 0, line);
      if (insertBeforeTail) { tail++; target = tail; } else target = next.length;
    }
  }
  const sorted = (set: Set<number>) => [...set].sort((a, b) => a - b);
  return { lines: next, invalidLines: sorted(invalid), unitLines: sorted(units), droppedColumns, decimalGuess, firstLineId };
}

/**
 * Of de hoeveelheid van de post de som van de regels is. Wijkt hij af (een
 * bestand van buiten, een oudere versie), dan toont het tabelletje dat; de
 * hoeveelheid blijft staan tot de gebruiker kiest.
 *
 * De marge is een halve eenheid van de 3e decimaal, of fijner bij meer
 * decimalen. Niet grover bij minder: bij 0 decimalen zou een hoeveelheid van
 * 10,4 anders nog als de som 10 gelden.
 */
export function quantityMatchesLines(item: Pick<CostItem, 'quantity' | 'measurementLines'>, decimals: number = MEASUREMENT_DECIMALS): boolean {
  if (!item.measurementLines?.length) return true;
  const tolerance = 0.5 * 10 ** -Math.max(decimals, MEASUREMENT_DECIMALS);
  return Math.abs((item.quantity ?? 0) - measurementSum(item.measurementLines, decimals)) < tolerance;
}

/**
 * Andere decimalen voor de afmetingenstaat (#139): elke post waarvan de
 * hoeveelheid de som van zijn regels was, krijgt de som op de nieuwe
 * decimalen. Middelen die het aantal van de post volgden, volgen mee (zoals
 * bij `setMeasurementLines`). Een post die al afweek (een bestand van
 * buiten) blijft staan. Posten met een verwijzing rekent `recalculateItems`
 * daarna verder door. Zonder wijziging komt dezelfde lijst terug.
 */
export function applyMeasurementDecimals(items: CostItem[], from: number, to: number): CostItem[] {
  if (from === to) return items;
  const changed = new Map<string, { oldQty: number | null; newQty: number }>();
  for (const item of items) {
    if (!item.measurementLines?.length || !canHaveMeasurementLines(item)) continue;
    if (!quantityMatchesLines(item, from)) continue;
    const newQty = measurementSum(item.measurementLines, to);
    if (!sameQuantity(item.quantity, newQty)) changed.set(item.id, { oldQty: item.quantity, newQty });
  }
  if (changed.size === 0) return items;
  const perUnit = perUnitPostIds(items);
  return items.map((item) => {
    const own = changed.get(item.id);
    if (own) return { ...item, quantity: own.newQty };
    // Middelen die het aantal van de post volgden; niet vanaf leeg of 0 (zie setMeasurementLines).
    const parent = item.parentId ? changed.get(item.parentId) : undefined;
    if (parent && !perUnit.has(item.parentId!) && item.rowType === 'regel' && parent.oldQty != null && parent.oldQty !== 0 && sameQuantity(item.quantity, parent.oldQty)) {
      return { ...item, quantity: parent.newQty };
    }
    return item;
  });
}

/**
 * Of een rekenregel het aantal van zijn post volgt (#165). Er is geen
 * opgeslagen verwijzing: een regel met precies het aantal van een post met
 * meetregels gaat mee als die meetregels veranderen (setMeasurementLines,
 * applyMeasurementDecimals, verwijzingen). Dit maakt die afspraak zichtbaar;
 * het is dezelfde voorwaarde, dus wat het teken toont, gaat ook echt mee.
 *
 * Een regel met een vaste verhouding (#233) volgt altijd. Heeft de post zulke
 * regels (`perUnitPost`), dan staat elke andere regel vast.
 */
export function followsPostQuantity(
  item: Pick<CostItem, 'rowType' | 'quantity' | 'quantityLink' | 'excelLink' | 'quantityPerParent'>,
  parent: Pick<CostItem, 'rowType' | 'id' | 'quantity' | 'measurementLines'> | undefined,
  perUnitPost = false,
): boolean {
  if (parent && hasQuantityPerParent(item)) return true;
  if (perUnitPost || item.rowType !== 'regel' || !parent || !canHaveMeasurementLines(parent) || !parent.measurementLines?.length) return false;
  if (item.quantityLink || item.excelLink) return false;
  if (parent.quantity == null || parent.quantity === 0) return false;
  return sameQuantity(item.quantity, parent.quantity);
}

/** Of twee hoeveelheden gelijk genoeg zijn om als dezelfde te gelden (float-ruis). */
export function sameQuantity(a: number | null | undefined, b: number | null | undefined): boolean {
  const x = a ?? 0;
  const y = b ?? 0;
  return Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y));
}
