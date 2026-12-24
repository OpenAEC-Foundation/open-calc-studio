/**
 * Verwijzingen in meetregels (#45): een vak (aantal, lengte, breedte,
 * hoogte) kan naar een ander vak van dezelfde post verwijzen, of naar de
 * hoeveelheid van een andere post: `=[R1.L]*2`, `=[21.01.003]`. Verandert de
 * bron, dan rekent het vak mee, en daarmee de hoeveelheid van de post.
 *
 * Bewaard op de vaste id van de regel of post, niet op de plek: zo blijft
 * een verwijzing kloppen als regels of posten verschuiven of anders
 * genummerd worden. In de formule van het vak (`formulas`) staat dan
 * `{r:<regel-id>:<vak>}` of `{p:<post-id>}`, met een punt als
 * decimaalteken; wat de gebruiker ziet en typt (`[R1.L]`, `[21.01.003]`,
 * komma of punt volgens de taal) wordt daarvan gemaakt en ernaar terug
 * vertaald.
 *
 * Een verwijzing naar een regel geldt binnen de post zelf. Een gekopieerde
 * post houdt dezelfde regel-ids, dus zijn verwijzingen wijzen naar de eigen
 * regels van de kopie.
 *
 * Reeksen en functies (#139): `=SUM([R1.L]:[R3.L])`, ook `MIN` en `MAX`.
 * Een reeks wordt bewaard als begin en eind (`{r:a:length}:{r:c:length}`),
 * zoals in Excel: alles wat er tussen staat telt mee, ook een regel die er
 * later tussen komt. Tussentotaalregels en lege vakken tellen niet mee.
 * Verdwijnt het begin of het eind, dan krimpt de reeks naar de regel ernaast
 * (`shrinkRanges`). De functienamen zijn in elke taal Engels; tussen de
 * delen staat een `;` (een `,` mag ook getypt worden).
 *
 * De uitkomst van een hele regel (#198): `[R3]`, bewaard als
 * `{r:<regel-id>:result}`, en een reeks daarvan `=SUM([R1]:[R4])`. Zo telt
 * een regel "Zaagverlies 10%" met aantal 0,1 de regels erboven op.
 */
import { perUnitPostIds } from '../calculation/perUnitQuantity';
import type { CostItem, MeasurementCell, MeasurementColumn, MeasurementLine } from '@/types/costModel';
import { parseFormulaNumber } from '@/utils/numericInput';
import { appendHistory } from '@/services/history/itemHistory';
import {
  MEASUREMENT_COLUMN_KEYS,
  MEASUREMENT_DECIMALS,
  MEASUREMENT_FIELDS,
  applySurcharges,
  cellValue,
  hasSurchargeLines,
  isSurchargeLine,
  lineValue,
  sumMeasurementValues,
  withSurchargeBase,
  columnNameKey,
  measurementCells,
  measurementSum,
  sameQuantity,
  withCellValue,
} from './measurementLines';

/**
 * Waar een verwijzing naar een regel naar wijst: een vak (een vaste maat of
 * een eigen kolom, #139) of de uitkomst van de hele regel (`result`, #198).
 */
export type ReferenceField = MeasurementCell | 'result';

/** De uitkomst van een hele regel (#198): `[R3]`. */
export const LINE_RESULT = 'result' as const;

/**
 * Een vak is een vaste maat of een eigen kolom van de post (#139, `e`–`h`).
 * Naar een eigen kolom wordt verwezen met zijn naam: `[R1.Verlies]`; naar de
 * uitkomst van een regel zonder vak: `[R3]` (#198).
 */
export type ReferenceTarget =
  | { kind: 'line'; lineId: string; field: ReferenceField }
  | { kind: 'post'; itemId: string };

/** Eén vak van een meetregel, of de uitkomst van de regel. */
export interface LineCell {
  lineId: string;
  field: ReferenceField;
}

/** Alle vakken in volgorde, voor een post waarvan de kolommen niet bekend zijn. */
const ALL_CELLS: readonly MeasurementCell[] = [...MEASUREMENT_FIELDS, ...MEASUREMENT_COLUMN_KEYS];

/** Of een regel ergens een formule met verwijzing heeft (ook in een eigen kolom). */
const lineHasReferences = (line: MeasurementLine): boolean =>
  !!line.formulas && Object.values(line.formulas).some((f) => hasReferences(f));

/** Een reeks vakken van dezelfde post: van `from` tot en met `to`. */
export interface ReferenceRange {
  from: LineCell;
  to: LineCell;
}

/** Functies in een vakformule; de naam is in elke taal dezelfde. */
export const MEASUREMENT_FUNCTIONS = ['SUM', 'MIN', 'MAX'] as const;
type MeasurementFunction = typeof MEASUREMENT_FUNCTIONS[number];
const isFunction = (name: string): name is MeasurementFunction => (MEASUREMENT_FUNCTIONS as readonly string[]).includes(name);

/** Korte codes in de weergave: `R1.L` = regel 1, lengte. Per taal (grid:measurement.refCodes). */
export interface ReferenceCodes {
  line: string;
  count: string;
  length: string;
  width: string;
  height: string;
}

export const DEFAULT_REFERENCE_CODES: ReferenceCodes = { line: 'R', count: 'C', length: 'L', width: 'W', height: 'H' };

const TOKEN = /\{(?:r:([^{}]+):(count|length|width|height|result|[efgh])|p:([^{}]+))\}/g;

function targetOf(match: RegExpExecArray | string[]): ReferenceTarget {
  return match[3] !== undefined
    ? { kind: 'post', itemId: match[3] }
    : { kind: 'line', lineId: match[1], field: match[2] as ReferenceField };
}

/** Of een vakformule verwijzingen bevat. */
export function hasReferences(formula: string | undefined): boolean {
  return !!formula && /\{[rp]:/.test(formula);
}

/** De verwijzingen in een vakformule, in volgorde; van een reeks het begin en het eind. */
export function formulaReferences(formula: string | undefined): ReferenceTarget[] {
  if (!hasReferences(formula)) return [];
  return [...formula!.matchAll(TOKEN)].map(targetOf);
}

const RANGE = /\{r:([^{}]+):(count|length|width|height|result|[efgh])\}\s*:\s*\{r:([^{}]+):(count|length|width|height|result|[efgh])\}/g;
/** Of er een reeks in een formule staat (snelle toets vóór RANGE). */
const hasRange = (formula: string | undefined): boolean => !!formula && /\}\s*:\s*\{/.test(formula);

/**
 * Tekens uit andere talen of uit geplakte tekst die de rekenaar niet kent:
 * harde spaties en richtingstekens weg, het wiskundige minteken (U+2212)
 * wordt een gewoon minteken. Zoals bij een gewone formule (parseNumericInput).
 */
function cleanFormulaText(text: string): string {
  return text.replace(/[\u00A0\u202F\u200E\u200F]/g, '').replace(/\u2212/g, '-');
}

/** De reeksen in een vakformule, in volgorde. */
export function formulaRanges(formula: string | undefined): ReferenceRange[] {
  if (!hasReferences(formula) || !hasRange(formula)) return [];
  return [...formula!.matchAll(RANGE)].map((m) => ({
    from: { lineId: m[1], field: m[2] as ReferenceField },
    to: { lineId: m[3], field: m[4] as ReferenceField },
  }));
}

/** Wat een vakformule aanwijst, in volgorde: losse verwijzingen en reeksen. */
export type FormulaPart = { kind: 'single'; target: ReferenceTarget } | { kind: 'range'; range: ReferenceRange };

export function formulaParts(formula: string | undefined): FormulaPart[] {
  if (!hasReferences(formula)) return [];
  const parts: FormulaPart[] = [];
  const ranges = [...formula!.matchAll(RANGE)];
  let r = 0;
  for (const m of formula!.matchAll(TOKEN)) {
    const range = ranges[r];
    if (range && m.index! >= range.index! && m.index! < range.index! + range[0].length) {
      // Het begin van de reeks levert de reeks op, het eind slaan we over.
      if (m.index === range.index) {
        parts.push({ kind: 'range', range: {
          from: { lineId: range[1], field: range[2] as ReferenceField },
          to: { lineId: range[3], field: range[4] as ReferenceField },
        } });
      } else r++;
      continue;
    }
    parts.push({ kind: 'single', target: targetOf(m) });
  }
  return parts;
}

/**
 * De vakken van een reeks in de huidige volgorde van de regels: alle regels
 * van begin tot en met eind (ook omgekeerd), en de kolommen daartussen.
 * Tussentotaalregels tellen niet mee. `undefined` als het begin of het eind
 * er niet is. `order` is de volgorde van de kolommen van de post, met de
 * eigen kolommen (#139) na Hoogte (zie `measurementCells`).
 */
export function rangeCells(
  lines: readonly Pick<MeasurementLine, 'id' | 'subtotal'>[] | undefined,
  range: ReferenceRange,
  order: readonly MeasurementCell[] = ALL_CELLS,
): LineCell[] | undefined {
  const all = lines ?? [];
  const i = all.findIndex((l) => l.id === range.from.lineId);
  const j = all.findIndex((l) => l.id === range.to.lineId);
  if (i < 0 || j < 0) return undefined;
  // Uitkomsten van regels (#198): `[R1]:[R4]`. Een uitkomst en een vak door elkaar is geen reeks.
  const fromResult = range.from.field === LINE_RESULT;
  if (fromResult !== (range.to.field === LINE_RESULT)) return undefined;
  if (fromResult) {
    const results: LineCell[] = [];
    for (let k = Math.min(i, j); k <= Math.max(i, j); k++) if (!all[k].subtotal) results.push({ lineId: all[k].id, field: LINE_RESULT });
    return results;
  }
  const fi = order.indexOf(range.from.field as MeasurementCell);
  const fj = order.indexOf(range.to.field as MeasurementCell);
  // Een kolom die er niet (meer) is: de reeks mist zijn begin of eind.
  if (fi < 0 || fj < 0) return undefined;
  const fields = order.slice(Math.min(fi, fj), Math.max(fi, fj) + 1);
  const cells: LineCell[] = [];
  for (let k = Math.min(i, j); k <= Math.max(i, j); k++) {
    if (all[k].subtotal) continue;
    for (const field of fields) cells.push({ lineId: all[k].id, field });
  }
  return cells;
}

/** Alle vakken van deze post waar een formule van afhangt: losse verwijzingen en de vakken van reeksen. */
function lineDependencies(formula: string | undefined, post: Pick<CostItem, 'measurementLines' | 'measurementColumns'> | undefined): ReferenceTarget[] {
  const deps = formulaReferences(formula);
  for (const range of formulaRanges(formula)) {
    for (const cell of rangeCells(post?.measurementLines, range, measurementCells(post)) ?? []) deps.push({ kind: 'line', ...cell });
  }
  return deps;
}

/** Of een post meetregels met verwijzingen heeft. */
export function postHasReferences(item: Pick<CostItem, 'measurementLines'>): boolean {
  return !!item.measurementLines?.some((l) => !l.subtotal && lineHasReferences(l));
}

/**
 * Of een post doorgerekend moet worden: verwijzingen, of toeslagregels (#198)
 * die de regels erboven volgen.
 */
const needsResolve = (item: Pick<CostItem, 'measurementLines'>): boolean => postHasReferences(item) || hasSurchargeLines(item);

const isPost = (item: CostItem | undefined): item is CostItem =>
  !!item && (item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost');

/** Of de post dit vak heeft: een vaste maat en de uitkomst altijd, een eigen kolom alleen als hij er (nog) is. */
const hasCell = (post: Pick<CostItem, 'measurementColumns'>, field: ReferenceField): boolean =>
  field === LINE_RESULT || MEASUREMENT_FIELDS.includes(field as never) || !!post.measurementColumns?.some((c) => c.key === field);

/**
 * Een regel zonder enig getal en zonder regelformule: een opmerking. Zijn
 * uitkomst telt in een reeks niet mee (voor MIN en MAX), net als een leeg vak.
 */
const isBlankLine = (line: MeasurementLine): boolean =>
  !line.expression && ALL_CELLS.every((f) => cellValue(line, f) == null && !line.formulas?.[f]);

/** Getal zonder exponent ("1e-7" leest de rekenaar niet). */
function plainNumber(n: number): string {
  const s = String(n);
  return /e/i.test(s) ? n.toFixed(15).replace(/\.?0+$/, '') : s;
}

type FormulaToken =
  | { t: 'num'; value: number }
  | { t: 'ref'; target: ReferenceTarget }
  | { t: 'fn'; name: MeasurementFunction }
  | { t: 'op'; op: string };

/** De bewaarde formule (punt als decimaalteken) in stukjes; `null` bij iets onbekends. */
function tokenizeFormula(body: string): FormulaToken[] | null {
  const ref = /\{(?:r:([^{}]+):(count|length|width|height|result|[efgh])|p:([^{}]+))\}/y;
  const num = /\d+(?:\.\d*)?|\.\d+/y;
  const word = /[A-Za-z]+/y;
  const tokens: FormulaToken[] = [];
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (/\s/.test(ch)) { i++; continue; }
    let m: RegExpExecArray | null;
    ref.lastIndex = i;
    if ((m = ref.exec(body))) { tokens.push({ t: 'ref', target: targetOf(m) }); i = ref.lastIndex; continue; }
    num.lastIndex = i;
    if ((m = num.exec(body))) { tokens.push({ t: 'num', value: parseFloat(m[0]) }); i = num.lastIndex; continue; }
    word.lastIndex = i;
    if ((m = word.exec(body))) {
      const name = m[0].toUpperCase();
      if (!isFunction(name)) return null;
      tokens.push({ t: 'fn', name });
      i = word.lastIndex;
      continue;
    }
    if ('+-*/();:'.includes(ch)) { tokens.push({ t: 'op', op: ch }); i++; continue; }
    return null;
  }
  return tokens;
}

/**
 * Uitkomst van een vakformule, met `valueOf` voor de waarde van elke
 * verwijzing (`undefined` = bron bestaat niet) en `rangeValues` voor de
 * getallen van een reeks (`undefined` = begin of eind bestaat niet; zonder
 * `rangeValues` tellen begin en eind). `null` als de formule niet klopt,
 * niets oplevert of een bron mist.
 *
 * Rekenregels: + - * / en haakjes, en `SUM`, `MIN` en `MAX` met delen
 * gescheiden door `;`. Een deel is een reeks (`{r:a:length}:{r:c:length}`)
 * of een gewone formule. Een reeks staat alleen in een functie.
 */
export function evaluateReferenceFormula(
  formula: string,
  valueOf: (target: ReferenceTarget) => number | undefined,
  rangeValues?: (range: ReferenceRange) => number[] | undefined,
): number | null {
  const tokens = tokenizeFormula(cleanFormulaText(formula).trim().replace(/^=/, ''));
  if (!tokens || tokens.length === 0) return null;
  let pos = 0;
  let missing = false;
  const isOp = (op: string, at = pos) => { const t = tokens[at]; return t?.t === 'op' && t.op === op; };
  const lineCell = (t: FormulaToken | undefined): LineCell | undefined =>
    t?.t === 'ref' && t.target.kind === 'line' ? { lineId: t.target.lineId, field: t.target.field } : undefined;
  const known = (v: number | undefined): number => {
    if (v === undefined || !Number.isFinite(v)) { missing = true; return 0; }
    return v;
  };

  const expr = (): number | null => {
    let left = term();
    while (left !== null && (isOp('+') || isOp('-'))) {
      const op = (tokens[pos++] as { op: string }).op;
      const right = term();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };
  const term = (): number | null => {
    let left = factor();
    while (left !== null && (isOp('*') || isOp('/'))) {
      const op = (tokens[pos++] as { op: string }).op;
      const right = factor();
      if (right === null) return null;
      left = op === '*' ? left * right : left / right;
    }
    return left;
  };
  const factor = (): number | null => {
    let sign = 1;
    while (isOp('+') || isOp('-')) if ((tokens[pos++] as { op: string }).op === '-') sign = -sign;
    const t = tokens[pos];
    if (!t) return null;
    if (t.t === 'num') { pos++; return sign * t.value; }
    if (t.t === 'ref') {
      pos++;
      if (isOp(':')) return null; // een reeks hoort in een functie
      return sign * known(valueOf(t.target));
    }
    if (t.t === 'op' && t.op === '(') {
      pos++;
      const inner = expr();
      if (inner === null || !isOp(')')) return null;
      pos++;
      return sign * inner;
    }
    if (t.t === 'fn') {
      pos++;
      const v = call(t.name);
      return v === null ? null : sign * v;
    }
    return null;
  };
  const call = (name: MeasurementFunction): number | null => {
    if (!isOp('(')) return null;
    pos++;
    const values: number[] = [];
    for (;;) {
      const from = lineCell(tokens[pos]);
      const to = from && isOp(':', pos + 1) ? lineCell(tokens[pos + 2]) : undefined;
      if (from && isOp(':', pos + 1)) {
        if (!to) return null;
        pos += 3;
        const range = { from, to };
        const got = rangeValues ? rangeValues(range) : [valueOf({ kind: 'line', ...from }), valueOf({ kind: 'line', ...to })];
        if (!got) missing = true;
        else values.push(...got.map((v) => known(v)));
      } else {
        const v = expr();
        if (v === null) return null;
        // Delen door 0 in een deel: geen uitkomst (MIN en MAX zouden het anders wegpoetsen).
        if (!Number.isFinite(v)) return null;
        values.push(v);
      }
      if (isOp(';')) { pos++; continue; }
      if (isOp(')')) { pos++; break; }
      return null;
    }
    if (name === 'SUM') return values.reduce((s, v) => s + v, 0);
    // Zonder getallen (alleen lege vakken) is het 0, zoals in Excel.
    if (values.length === 0) return 0;
    return name === 'MIN' ? Math.min(...values) : Math.max(...values);
  };

  const result = expr();
  if (result === null || pos !== tokens.length || missing) return null;
  return Number.isFinite(result) ? result : null;
}

export interface ReferenceContext {
  /** De post waar het vak in staat. */
  post: Pick<CostItem, 'id' | 'measurementLines' | 'measurementColumns'>;
  /** Alle regels van de begroting (voor posten en hun nummer). */
  items: readonly CostItem[];
  codes: ReferenceCodes;
  /** Decimaalteken van de app-taal. */
  decimal: ',' | '.';
}

/** De code van een vak in een verwijzing: die van de maat ("L"), of de naam van de eigen kolom (#139). */
function cellCode(field: ReferenceField, codes: ReferenceCodes, columns: readonly MeasurementColumn[] | undefined): string | undefined {
  if (field === LINE_RESULT) return undefined;
  if (MEASUREMENT_FIELDS.includes(field as never)) return codes[field as keyof ReferenceCodes];
  return columns?.find((c) => c.key === field)?.name;
}

/** Het vak bij een code: eerst de vaste maten, dan de namen van de eigen kolommen. */
function cellByCode(code: string, codes: ReferenceCodes, columns: readonly MeasurementColumn[] | undefined): MeasurementCell | undefined {
  const key = columnNameKey(code);
  return MEASUREMENT_FIELDS.find((f) => columnNameKey(codes[f]) === key)
    ?? columns?.find((c) => columnNameKey(c.name) === key)?.key;
}

/**
 * De code van een regelverwijzing zoals de gebruiker hem ziet ("[R1.L]",
 * "[R1.Verlies]", of "[R1]" voor de uitkomst van de regel), of undefined als
 * de regel of de eigen kolom er niet is.
 */
export function lineReferenceLabel(
  lines: readonly Pick<MeasurementLine, 'id'>[] | undefined,
  lineId: string,
  field: ReferenceField,
  codes: ReferenceCodes,
  columns?: readonly MeasurementColumn[],
): string | undefined {
  const index = (lines ?? []).findIndex((l) => l.id === lineId);
  if (field === LINE_RESULT) return index < 0 ? undefined : `[${codes.line}${index + 1}]`;
  const code = cellCode(field, codes, columns);
  return index < 0 || !code ? undefined : `[${codes.line}${index + 1}.${code}]`;
}

/** De code van een postverwijzing ("[21.01.003]"): het nummer, anders de code. */
export function postReferenceLabel(item: Pick<CostItem, 'nr' | 'code'>): string {
  return `[${item.nr || item.code || '?'}]`;
}

/** Getallen buiten de verwijzingen naar het decimaalteken van de taal. */
function localizeNumbers(text: string, decimal: ',' | '.'): string {
  return decimal === ',' ? text.replace(/(\d)\.(\d)/g, '$1,$2') : text;
}

/** De bewaarde formule zoals de gebruiker hem ziet: `=[R1.L]*2,5`. Een bron die er niet meer is wordt `[?]`. */
export function formulaToDisplay(formula: string, ctx: ReferenceContext): string {
  if (!hasReferences(formula)) return formula;
  let out = '';
  let last = 0;
  for (const m of formula.matchAll(TOKEN)) {
    out += localizeNumbers(formula.slice(last, m.index), ctx.decimal);
    const target = targetOf(m);
    if (target.kind === 'line') {
      out += lineReferenceLabel(ctx.post.measurementLines, target.lineId, target.field, ctx.codes, ctx.post.measurementColumns) ?? '[?]';
    } else {
      const item = ctx.items.find((i) => i.id === target.itemId);
      out += isPost(item) ? postReferenceLabel(item) : '[?]';
    }
    last = m.index! + m[0].length;
  }
  return out + localizeNumbers(formula.slice(last), ctx.decimal);
}

export type ParsedReferenceFormula =
  | { formula: string }
  | { error: 'unknown' | 'self' | 'invalid'; ref?: string };

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Wat de gebruiker typte (`=[R1.L]*2,5`) naar de bewaarde vorm. `null` als
 * er geen verwijzing in staat: dan is het een gewone formule. `cell` is het
 * vak zelf; een verwijzing ernaar, of naar de eigen post, kan niet.
 */
export function displayToFormula(
  text: string,
  ctx: ReferenceContext,
  cell: { lineId: string; field: MeasurementCell },
  previous?: string,
): ParsedReferenceFormula | null {
  let trimmed = cleanFormulaText(text).trim();
  if (!trimmed.startsWith('=') || !/\[[^\]]*\]/.test(trimmed)) return null;
  // Met een punt als decimaalteken is een komma in een functie altijd een scheidingsteken: `MAX([R1.L],0,5)`.
  if (ctx.decimal === '.') trimmed = functionCommasToSemicolons(trimmed);
  // Wat er al stond blijft wijzen waar het wees: ook bij twee posten met
  // hetzelfde nummer, of een bron die weg is ([?]), kan de rest van de
  // formule dan nog bewerkt worden.
  const kept = new Map<string, string>();
  for (const m of (previous ?? '').matchAll(TOKEN)) kept.set(formulaToDisplay(m[0], ctx).replace(/\s+/g, ''), m[0]);
  const lines = ctx.post.measurementLines ?? [];
  // Na het regelnummer de code van de maat, of de naam van een eigen kolom (#139, mag spaties hebben).
  const linePattern = new RegExp(`^${escapeRegExp(ctx.codes.line)}\\s*(\\d+)\\s*[.:]\\s*(.+)$`, 'iu');
  // Alleen de regel (#198): de uitkomst van de hele regel, `[R3]`.
  const resultPattern = new RegExp(`^${escapeRegExp(ctx.codes.line)}\\s*(\\d+)$`, 'iu');
  const posts = ctx.items.filter(isPost);

  let out = '';
  let last = 0;
  for (const m of trimmed.matchAll(/\[([^\]]*)\]/g)) {
    const plain = canonicalSegment(trimmed.slice(last, m.index), ctx.decimal);
    if (plain === null) return { error: 'invalid' };
    out += plain;
    last = m.index! + m[0].length;
    const ref = m[1].trim();
    const keptToken = kept.get(`[${ref.replace(/\s+/g, '')}]`);
    if (keptToken) { out += keptToken; continue; }
    const resultMatch = resultPattern.exec(ref);
    if (resultMatch) {
      const line = lines[Number(resultMatch[1]) - 1];
      if (!line || line.subtotal) return { error: 'unknown', ref: m[0] };
      // De eigen regel: zijn uitkomst hangt van dit vak af.
      if (line.id === cell.lineId) return { error: 'self', ref: m[0] };
      out += `{r:${line.id}:${LINE_RESULT}}`;
      continue;
    }
    const lineMatch = linePattern.exec(ref);
    const field = lineMatch ? cellByCode(lineMatch[2], ctx.codes, ctx.post.measurementColumns) : undefined;
    if (lineMatch && field) {
      const line = lines[Number(lineMatch[1]) - 1];
      if (!line || line.subtotal) return { error: 'unknown', ref: m[0] };
      if (line.id === cell.lineId && field === cell.field) return { error: 'self', ref: m[0] };
      out += `{r:${line.id}:${field}}`;
      continue;
    }
    const byNr = posts.filter((p) => p.nr === ref);
    const matches = byNr.length > 0 ? byNr : posts.filter((p) => p.code && p.code === ref);
    if (matches.length !== 1) return { error: 'unknown', ref: m[0] };
    if (matches[0].id === ctx.post.id) return { error: 'self', ref: m[0] };
    out += `{p:${matches[0].id}}`;
  }
  const rest = canonicalSegment(trimmed.slice(last), ctx.decimal);
  if (rest === null) return { error: 'invalid' };
  out += rest;
  // Een reeks van een uitkomst (`[R1]`) naar een vak (`[R2.L]`) of andersom betekent niets (#198).
  if (formulaRanges(out).some((r) => (r.from.field === LINE_RESULT) !== (r.to.field === LINE_RESULT))) return { error: 'invalid' };
  // Klopt de vorm? Elke verwijzing als 1 (of 2, voor een deling door een verschil).
  if (evaluateReferenceFormula(out, () => 1, () => [1]) === null && evaluateReferenceFormula(out, () => 2, () => [2]) === null) {
    return { error: 'invalid' };
  }
  return { formula: out };
}

/**
 * Een stuk formule tussen de verwijzingen naar de bewaarde vorm: getallen
 * met een punt als decimaalteken, functienamen in hoofdletters, en een
 * komma tussen de delen van een functie wordt een `;`. `null` bij een
 * onleesbaar getal.
 */
function canonicalSegment(text: string, decimal: ',' | '.'): string | null {
  let bad = false;
  // Een getal, ook ",5" of ".5" (0,5), zoals bij een gewone formule.
  const out = text.replace(/(?:\d|[.,](?=\d))[\d.,]*/g, (whole) => {
    // Een komma of punt direct na een getal hoort er niet bij ("2;" of "SUM(2,[R1.L])").
    const tok = whole.replace(/[.,]+$/, '');
    const tail = whole.slice(tok.length);
    // Zoals in een gewone formule: "2.125" is ook met een komma als decimaalteken 2,125.
    const n = parseFormulaNumber(tok, decimal);
    if (n === null || !Number.isFinite(n)) { bad = true; return whole; }
    return plainNumber(n) + tail;
  });
  if (bad) return null;
  return out
    .replace(/[A-Za-z]+/g, (name) => (isFunction(name.toUpperCase()) ? name.toUpperCase() : name))
    .replace(/,/g, ';')
    // "[R1.L] : [R3.L]" wordt een reeks zonder spaties, zoals hij overal herkend wordt.
    .replace(/\s*:\s*/g, ':');
}

/**
 * Komma's tussen de delen van een functie naar `;`, buiten de verwijzingen
 * (`[...]`) en buiten gewone haakjes: `MAX([R1.L],0,5)` → `MAX([R1.L];0;5)`.
 * Alleen voor talen met een punt als decimaalteken; daar is een komma in een
 * getal hooguit een duizendtal, en dat typt niemand in een functie.
 */
function functionCommasToSemicolons(text: string): string {
  const stack: boolean[] = [];
  let inRef = false;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inRef) { if (ch === ']') inRef = false; out += ch; continue; }
    if (ch === '[') inRef = true;
    else if (ch === '(') stack.push(/[A-Za-z]\s*$/.test(text.slice(0, i)));
    else if (ch === ')') stack.pop();
    else if (ch === ',' && stack[stack.length - 1]) { out += ';'; continue; }
    out += ch;
  }
  return out;
}

// Sleutels voor de rekengraaf; het teken U+0001 komt niet in een id voor, zodat een post-id als "p" niet botst.
const SEP = '\u0001';
const fieldKey = (postId: string, lineId: string, field: ReferenceField) => `F${SEP}${postId}${SEP}${lineId}${SEP}${field}`;
const postKey = (postId: string) => `P${SEP}${postId}`;

/**
 * Rekent alle vakken met een verwijzing opnieuw uit, en daarmee de
 * hoeveelheid van hun post. Middelen onder zo'n post die zijn aantal
 * volgden, volgen het nieuwe (zoals bij `setMeasurementLines`). Ontbreekt
 * een bron, of verwijst een vak via een kring naar zichzelf (een bestand van
 * buiten), dan houdt het vak zijn laatste waarde. Zonder verwijzingen komt
 * dezelfde lijst terug.
 */
export function resolveMeasurementReferences(items: CostItem[], decimals: number = MEASUREMENT_DECIMALS): CostItem[] {
  if (!items.some(needsResolve)) return items;
  const byId = new Map(items.map((i) => [i.id, i]));
  const fieldValues = new Map<string, number>();
  const postQuantities = new Map<string, number>();
  const visiting = new Set<string>();
  // Vakken in een kring (alleen uit een bestand van buiten) staan vast op hun
  // laatste waarde; anders liep de waarde bij elke herberekening verder op.
  const cyclic = new Set<string>();
  for (const post of items) {
    if (!isPost(post) || !needsResolve(post)) continue;
    for (const line of post.measurementLines!) {
      if (line.subtotal) continue;
      for (const field of measurementCells(post)) {
        if (hasReferences(line.formulas?.[field]) && reachesItself(byId, post.id, line.id, field)) cyclic.add(fieldKey(post.id, line.id, field));
      }
    }
  }

  const quantityOf = (postId: string): number | undefined => {
    const post = byId.get(postId);
    if (!isPost(post)) return undefined;
    if (!needsResolve(post)) return post.quantity ?? 0;
    const memo = postQuantities.get(postId);
    if (memo !== undefined) return memo;
    const key = postKey(postId);
    // Kring: de laatste waarde.
    if (visiting.has(key)) return post.quantity ?? 0;
    visiting.add(key);
    const q = measurementSum(linesOf(post), decimals);
    visiting.delete(key);
    postQuantities.set(postId, q);
    return q;
  };

  const fieldOf = (post: CostItem, lineId: string, field: ReferenceField): number | undefined => {
    const line = post.measurementLines?.find((l) => l.id === lineId);
    if (!line || line.subtotal) return undefined;
    // Een eigen kolom die weggehaald is (#139): een ontbrekende bron.
    if (!hasCell(post, field)) return undefined;
    if (field === LINE_RESULT) return resultOf(post, line);
    const formula = line.formulas?.[field];
    if (!hasReferences(formula)) return cellValue(line, field) ?? 0;
    const key = fieldKey(post.id, lineId, field);
    const memo = fieldValues.get(key);
    if (memo !== undefined) return memo;
    if (cyclic.has(key) || visiting.has(key)) return cellValue(line, field) ?? 0;
    visiting.add(key);
    const v = evaluateReferenceFormula(
      formula!,
      (t) => (t.kind === 'post' ? (t.itemId === post.id ? undefined : quantityOf(t.itemId)) : fieldOf(post, t.lineId, t.field)),
      (range) => {
        const cells = rangeCells(post.measurementLines, range, measurementCells(post));
        if (!cells) return undefined;
        const values: number[] = [];
        for (const cell of cells) {
          const source = post.measurementLines!.find((l) => l.id === cell.lineId)!;
          // Een leeg vak telt niet mee (voor MIN en MAX), zoals in Excel; een opmerkingsregel ook niet (#198).
          if (cell.field === LINE_RESULT ? isBlankLine(source)
            : cellValue(source, cell.field) == null && !hasReferences(source.formulas?.[cell.field])) continue;
          const cv = fieldOf(post, cell.lineId, cell.field);
          if (cv === undefined) return undefined;
          values.push(cv);
        }
        return values;
      },
    );
    visiting.delete(key);
    // Bron weg of formule zonder uitkomst: de laatste waarde.
    const value = v ?? cellValue(line, field) ?? 0;
    fieldValues.set(key, value);
    return value;
  };

  /** Een regel met de vakken met verwijzing opnieuw uitgerekend. */
  const resolvedLine = (post: CostItem, line: MeasurementLine): MeasurementLine => {
    if (line.subtotal) return line;
    let next = line;
    for (const field of measurementCells(post)) {
      if (!hasReferences(line.formulas?.[field])) continue;
      const v = fieldOf(post, line.id, field);
      const old = cellValue(line, field);
      if (v !== undefined && (old == null || !sameQuantity(v, old))) next = withCellValue(next, field, v);
    }
    return next;
  };

  /**
   * De uitkomst van een hele regel (#198), met zijn vakken doorgerekend.
   * Hangt de regel via een kring van zichzelf af (alleen uit een bestand van
   * buiten), dan telt zijn laatste uitkomst.
   */
  const resultOf = (post: CostItem, line: MeasurementLine): number => {
    const key = fieldKey(post.id, line.id, LINE_RESULT);
    const memo = fieldValues.get(key);
    if (memo !== undefined) return memo;
    if (visiting.has(key)) return lineValue(line, decimals);
    visiting.add(key);
    let value: number;
    if (isSurchargeLine(line)) {
      // Een toeslagregel (#198): zijn percentage van de gewone regels erboven.
      const lines = post.measurementLines!;
      const above = lines.slice(0, lines.indexOf(line)).filter((l) => !l.subtotal && !isSurchargeLine(l));
      value = lineValue(withSurchargeBase(line, sumMeasurementValues(above.map((l) => resultOf(post, l)), decimals)), decimals);
    } else {
      value = lineValue(resolvedLine(post, line), decimals);
    }
    visiting.delete(key);
    fieldValues.set(key, value);
    return value;
  };

  /** De regels van een post met de vakken met verwijzing opnieuw uitgerekend. */
  const linesOf = (post: CostItem): MeasurementLine[] =>
    applySurcharges((post.measurementLines ?? []).map((line) => resolvedLine(post, line)), decimals);

  const changed = new Map<string, { lines: MeasurementLine[]; oldQty: number | null; newQty: number }>();
  for (const post of items) {
    if (!isPost(post) || !needsResolve(post)) continue;
    const lines = linesOf(post);
    const newQty = quantityOf(post.id) ?? measurementSum(lines, decimals);
    const linesChanged = lines.some((l, i) => l !== post.measurementLines![i]);
    if (linesChanged || !sameQuantity(post.quantity, newQty)) changed.set(post.id, { lines, oldQty: post.quantity, newQty });
  }
  if (changed.size === 0) return items;

  const perUnit = perUnitPostIds(items);
  return items.map((item) => {
    const own = changed.get(item.id);
    if (own) {
      return sameQuantity(item.quantity, own.newQty)
        ? { ...item, measurementLines: own.lines }
        : { ...item, measurementLines: own.lines, quantity: own.newQty };
    }
    // Middelen die het aantal van de post volgden, volgen het nieuwe.
    const parent = item.parentId ? changed.get(item.parentId) : undefined;
    if (parent && !perUnit.has(item.parentId!) && item.rowType === 'regel' && parent.oldQty != null && parent.oldQty !== 0
      && !sameQuantity(parent.oldQty, parent.newQty) && sameQuantity(item.quantity, parent.oldQty)) {
      return { ...item, quantity: parent.newQty };
    }
    return item;
  });
}

/**
 * Wijzigingshistorie voor posten die via een verwijzing een andere
 * hoeveelheid kregen (#139): een bewerking van de bron legt bij elke post die
 * meeverandert ook "hoeveelheid van … naar …" vast, met dezelfde gebruiker
 * en tijd. Zo kleuren ze mee bij "Wijzigingen bijhouden". `editedId` is de
 * post die de gebruiker zelf bewerkte; die heeft zijn regel al (`null`: geen).
 * `which` kiest de posten die meedoen: standaard die met een verwijzing; bij
 * andere decimalen voor de afmetingenstaat elke post met meetregels. Zonder
 * gewijzigde post komt `after` zelf terug.
 */
export function withReferenceHistory(
  before: readonly CostItem[],
  after: CostItem[],
  editedId: string | null,
  user: string,
  nowMs: number,
  which: (item: CostItem) => boolean = postHasReferences,
): CostItem[] {
  if (!after.some(which)) return after;
  const oldQuantity = new Map(before.map((i) => [i.id, i.quantity]));
  let changed = false;
  const out = after.map((item) => {
    if (item.id === editedId || !isPost(item) || !which(item) || !oldQuantity.has(item.id)) return item;
    const old = oldQuantity.get(item.id) ?? null;
    if (sameQuantity(old, item.quantity)) return item;
    changed = true;
    return { ...item, history: appendHistory(item, 'quantity', old, item.quantity, user, nowMs) };
  });
  return changed ? out : after;
}

/**
 * De regels van één post zoals ze na het doorrekenen worden: voor een
 * wijziging in het tabelletje, vóór die in de store komt.
 */
export function resolveLinesForPost(
  items: readonly CostItem[],
  postId: string,
  lines: MeasurementLine[],
  decimals: number = MEASUREMENT_DECIMALS,
): MeasurementLine[] {
  lines = shrinkRanges(items.find((i) => i.id === postId)?.measurementLines, lines);
  const next = items.map((i) => (i.id === postId ? { ...i, measurementLines: lines } : i));
  return resolveMeasurementReferences(next, decimals).find((i) => i.id === postId)?.measurementLines ?? lines;
}

export type ReferenceProblem = 'missing' | 'cycle';

/**
 * Wat er mis is met de verwijzingen van een post, per vak (`regel-id:vak`):
 * een bron die er niet meer is, of een kring. Een kring komt alleen uit een
 * bestand van buiten; bij het typen wordt hij geweigerd.
 */
export function referenceProblems(post: CostItem, items: readonly CostItem[]): Map<string, ReferenceProblem> {
  const problems = new Map<string, ReferenceProblem>();
  if (!postHasReferences(post)) return problems;
  const byId = new Map(items.map((i) => [i.id, i]));
  byId.set(post.id, post);
  for (const line of post.measurementLines ?? []) {
    if (line.subtotal) continue;
    for (const field of measurementCells(post)) {
      const formula = line.formulas?.[field];
      if (!hasReferences(formula)) continue;
      const key = `${line.id}:${field}`;
      const missing = formulaReferences(formula).some((t) => t.kind === 'post'
        ? !isPost(byId.get(t.itemId))
        : !hasCell(post, t.field) || !post.measurementLines!.some((l) => l.id === t.lineId && !l.subtotal));
      if (missing) problems.set(key, 'missing');
      else if (reachesItself(byId, post.id, line.id, field)) problems.set(key, 'cycle');
    }
  }
  return problems;
}

/** Of dit vak via zijn verwijzingen weer bij zichzelf uitkomt. */
function reachesItself(byId: Map<string, CostItem>, postId: string, lineId: string, field: MeasurementCell): boolean {
  const start = fieldKey(postId, lineId, field);
  const seen = new Set<string>();
  const stack: string[] = [];
  const depsOf = (key: string): string[] => {
    if (key.startsWith(`P${SEP}`)) {
      // Een post hangt af van de vakken met verwijzing in zijn regels.
      const post = byId.get(key.slice(2));
      if (!post || !postHasReferences(post)) return [];
      return post.measurementLines!.flatMap((l) => (l.subtotal ? [] : measurementCells(post)
        .filter((f) => hasReferences(l.formulas?.[f]))
        .map((f) => fieldKey(post.id, l.id, f))));
    }
    const [, pId, lId, f] = key.split(SEP) as [string, string, string, ReferenceField];
    const post = byId.get(pId);
    // De uitkomst van een regel (#198) hangt af van de vakken met verwijzing in die regel.
    if (f === LINE_RESULT) {
      const lines = post?.measurementLines ?? [];
      const index = lines.findIndex((l) => l.id === lId);
      const line = lines[index];
      if (!post || !line || line.subtotal) return [];
      // Een toeslagregel hangt af van de uitkomsten van de gewone regels erboven.
      if (isSurchargeLine(line)) {
        return lines.slice(0, index).filter((l) => !l.subtotal && !isSurchargeLine(l)).map((l) => fieldKey(pId, l.id, LINE_RESULT));
      }
      return measurementCells(post).filter((c) => hasReferences(line.formulas?.[c])).map((c) => fieldKey(pId, lId, c));
    }
    const formula = post?.measurementLines?.find((l) => l.id === lId)?.formulas?.[f];
    return lineDependencies(formula, post)
      .map((t) => (t.kind === 'post' ? postKey(t.itemId) : fieldKey(pId, t.lineId, t.field)));
  };
  stack.push(...depsOf(start));
  while (stack.length > 0) {
    const key = stack.pop()!;
    if (key === start) return true;
    if (seen.has(key)) continue;
    seen.add(key);
    stack.push(...depsOf(key));
  }
  return false;
}

/**
 * Of een nieuwe formule in dit vak een kring zou geven: het vak hangt dan
 * via zijn verwijzingen van zichzelf af.
 */
export function wouldCreateCycle(
  items: readonly CostItem[],
  postId: string,
  lines: MeasurementLine[],
  lineId: string,
  field: MeasurementCell,
): boolean {
  const byId = new Map(items.map((i) => [i.id, i]));
  const post = byId.get(postId);
  if (!post) return false;
  byId.set(postId, { ...post, measurementLines: lines });
  return reachesItself(byId, postId, lineId, field);
}

/**
 * Verwijzingen naar posten die mee gekopieerd zijn, naar hun kopie laten
 * wijzen: twee posten samen kopiëren geeft een kopie die naar de andere
 * kopie verwijst, niet naar het origineel. Regelverwijzingen blijven goed,
 * want een kopie houdt de regel-ids.
 */
export function remapPostReferences(lines: MeasurementLine[] | undefined, idMap: ReadonlyMap<string, string>): MeasurementLine[] | undefined {
  if (!lines?.some(lineHasReferences)) return lines;
  return lines.map((line) => {
    if (!line.formulas) return line;
    const formulas = Object.fromEntries(Object.entries(line.formulas).map(([field, formula]) => [
      field,
      formula?.replace(/\{p:([^{}]+)\}/g, (token, id: string) => (idMap.has(id) ? `{p:${idMap.get(id)}}` : token)),
    ])) as MeasurementLine['formulas'];
    return { ...line, formulas };
  });
}

/**
 * Reeksen bijwerken na het weghalen van regels (#139): is het begin of het
 * eind van een reeks weg, dan krimpt de reeks naar de eerste regel die er
 * binnen de oude reeks nog is, zoals in Excel. Is de hele reeks weg, dan
 * blijft hij staan; het vak houdt dan zijn laatste waarde, met een melding.
 * Zonder weggehaalde regels komt dezelfde lijst terug.
 */
export function shrinkRanges(oldLines: readonly MeasurementLine[] | undefined, lines: MeasurementLine[]): MeasurementLine[] {
  if (!oldLines?.length) return lines;
  const kept = new Set(lines.filter((l) => !l.subtotal).map((l) => l.id));
  if (oldLines.every((l) => l.subtotal || kept.has(l.id))) return lines;
  const oldIndex = new Map(oldLines.map((l, i) => [l.id, i]));
  let changed = false;
  const next = lines.map((line) => {
    if (!line.formulas || !Object.values(line.formulas).some((f) => hasRange(f))) return line;
    const formulas = { ...line.formulas };
    let lineChanged = false;
    for (const field of Object.keys(formulas) as MeasurementCell[]) {
      const formula = formulas[field];
      if (!formula || !hasRange(formula)) continue;
      const updated = formula.replace(RANGE, (whole, fromId: string, fromField: string, toId: string, toField: string) => {
        if (kept.has(fromId) && kept.has(toId)) return whole;
        const i = oldIndex.get(fromId);
        const j = oldIndex.get(toId);
        if (i === undefined || j === undefined) return whole;
        const survivors = oldLines.slice(Math.min(i, j), Math.max(i, j) + 1).filter((l) => kept.has(l.id));
        if (survivors.length === 0) return whole;
        // De volgorde van begin en eind blijft zoals hij was.
        const first = i <= j ? survivors[0] : survivors[survivors.length - 1];
        const lastLine = i <= j ? survivors[survivors.length - 1] : survivors[0];
        const from = kept.has(fromId) ? fromId : first.id;
        const to = kept.has(toId) ? toId : lastLine.id;
        return `{r:${from}:${fromField}}:{r:${to}:${toField}}`;
      });
      if (updated !== formula) { formulas[field] = updated; lineChanged = true; }
    }
    if (!lineChanged) return line;
    changed = true;
    return { ...line, formulas };
  });
  return changed ? next : lines;
}

/**
 * De vakken van deze post (`regel-id:vak`) waar een getypte formule naar
 * verwijst, ook alle vakken van een reeks (`[R1.L]:[R3.L]`): om ze tijdens
 * het typen te omlijnen, zoals in Excel.
 */
export function referencedCellsInText(
  text: string,
  lines: readonly Pick<MeasurementLine, 'id' | 'subtotal'>[],
  codes: ReferenceCodes,
  columns?: readonly MeasurementColumn[],
): Set<string> {
  const cells = new Set<string>();
  // De code van een maat, of de naam van een eigen kolom (#139); zonder code de uitkomst van de regel (#198).
  const ref = String.raw`\[\s*${escapeRegExp(codes.line)}\s*(\d+)\s*(?:[.:]\s*([^\]]+?))?\s*\]`;
  const pattern = new RegExp(String.raw`${ref}(?:\s*:\s*${ref})?`, 'giu');
  const cellOf = (nr: string, code: string | undefined): LineCell | undefined => {
    const line = lines[Number(nr) - 1];
    const field = code === undefined ? LINE_RESULT : cellByCode(code, codes, columns);
    return line && field ? { lineId: line.id, field } : undefined;
  };
  for (const m of text.matchAll(pattern)) {
    const from = cellOf(m[1], m[2]);
    if (!from) continue;
    const to = m[3] !== undefined ? cellOf(m[3], m[4]) : undefined;
    const range = to ? rangeCells(lines, { from, to }, measurementCells({ measurementColumns: columns ? [...columns] : undefined })) : undefined;
    for (const cell of range ?? [from]) cells.add(`${cell.lineId}:${cell.field}`);
  }
  return cells;
}

/**
 * Of de cursor (aan het eind van `before`) binnen de haakjes van een functie
 * staat, zoals `=SUM(` of `=2*MAX([R1.L];`. Verwijzingen (`[...]`) en
 * gewone haakjes tellen niet als functie.
 */
function insideFunctionCall(before: string): boolean {
  const stack: boolean[] = [];
  let inRef = false;
  for (let i = 0; i < before.length; i++) {
    const ch = before[i];
    if (inRef) { if (ch === ']') inRef = false; continue; }
    if (ch === '[') inRef = true;
    else if (ch === '(') stack.push(/[A-Za-z]\s*$/.test(before.slice(0, i)));
    else if (ch === ')') stack.pop();
  }
  return stack[stack.length - 1] === true;
}

/**
 * Een reeks die met slepen of shift-klik ontstaat (`[R1.L]:[R3.L]`) is op
 * zichzelf geen getal. Staat hij niet al binnen een functie, dan komt hij
 * in `SUM(…)`: `=` typen en slepen telt op (#139). `before` is de tekst
 * vóór de plek waar de verwijzing komt. Een losse verwijzing blijft zoals
 * hij is.
 */
export function wrapRangeForInsert(before: string, label: string): string {
  if (!/\]\s*:\s*\[/.test(label) || insideFunctionCall(before)) return label;
  return `SUM(${label})`;
}

/**
 * Enter of verlaten met alleen nog sluithaakjes te gaan, zoals in Excel:
 * `=SUM([R1.L]:[R3.L]` wordt `=SUM([R1.L]:[R3.L])`. Haakjes in
 * verwijzingen tellen niet mee. Klopt er iets anders niet (een `)` te
 * veel), dan blijft de tekst zoals hij is.
 */
export function closeOpenBrackets(text: string): string {
  if (!text.trimStart().startsWith('=')) return text;
  let depth = 0;
  let inRef = false;
  for (const ch of text) {
    if (inRef) { if (ch === ']') inRef = false; continue; }
    if (ch === '[') inRef = true;
    else if (ch === '(') depth++;
    else if (ch === ')') { depth--; if (depth < 0) return text; }
  }
  return depth > 0 && !inRef ? text.trimEnd() + ')'.repeat(depth) : text;
}
