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
 */
import type { CostItem, MeasurementField, MeasurementLine } from '@/types/costModel';
import { parseFormulaNumber, parseNumericInput } from '@/utils/numericInput';
import { MEASUREMENT_FIELDS, measurementSum, sameQuantity } from './measurementLines';

export type ReferenceTarget =
  | { kind: 'line'; lineId: string; field: MeasurementField }
  | { kind: 'post'; itemId: string };

/** Korte codes in de weergave: `R1.L` = regel 1, lengte. Per taal (grid:measurement.refCodes). */
export interface ReferenceCodes {
  line: string;
  count: string;
  length: string;
  width: string;
  height: string;
}

export const DEFAULT_REFERENCE_CODES: ReferenceCodes = { line: 'R', count: 'C', length: 'L', width: 'W', height: 'H' };

const TOKEN = /\{(?:r:([^{}]+):(count|length|width|height)|p:([^{}]+))\}/g;

function targetOf(match: RegExpExecArray | string[]): ReferenceTarget {
  return match[3] !== undefined
    ? { kind: 'post', itemId: match[3] }
    : { kind: 'line', lineId: match[1], field: match[2] as MeasurementField };
}

/** Of een vakformule verwijzingen bevat. */
export function hasReferences(formula: string | undefined): boolean {
  return !!formula && /\{[rp]:/.test(formula);
}

/** De verwijzingen in een vakformule, in volgorde. */
export function formulaReferences(formula: string | undefined): ReferenceTarget[] {
  if (!hasReferences(formula)) return [];
  return [...formula!.matchAll(TOKEN)].map(targetOf);
}

/** Of een post meetregels met verwijzingen heeft. */
export function postHasReferences(item: Pick<CostItem, 'measurementLines'>): boolean {
  return !!item.measurementLines?.some((l) => !l.subtotal && MEASUREMENT_FIELDS.some((f) => hasReferences(l.formulas?.[f])));
}

const isPost = (item: CostItem | undefined): item is CostItem =>
  !!item && (item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost');

/** Getal zonder exponent ("1e-7" leest de rekenaar niet). */
function plainNumber(n: number): string {
  const s = String(n);
  return /e/i.test(s) ? n.toFixed(15).replace(/\.?0+$/, '') : s;
}

/**
 * Uitkomst van een vakformule, met `valueOf` voor de waarde van elke
 * verwijzing (`undefined` = bron bestaat niet). `null` als de formule niet
 * klopt, niets oplevert of een bron mist.
 */
export function evaluateReferenceFormula(
  formula: string,
  valueOf: (target: ReferenceTarget) => number | undefined,
): number | null {
  let missing = false;
  const body = formula.trim().replace(/^=/, '').replace(TOKEN, (...m: string[]) => {
    const v = valueOf(targetOf(m));
    if (v === undefined || !Number.isFinite(v)) { missing = true; return '0'; }
    return `(${plainNumber(v)})`;
  });
  if (missing) return null;
  const v = parseNumericInput(`=${body}`, '.');
  return v !== null && Number.isFinite(v) ? v : null;
}

export interface ReferenceContext {
  /** De post waar het vak in staat. */
  post: Pick<CostItem, 'id' | 'measurementLines'>;
  /** Alle regels van de begroting (voor posten en hun nummer). */
  items: readonly CostItem[];
  codes: ReferenceCodes;
  /** Decimaalteken van de app-taal. */
  decimal: ',' | '.';
}

/** De code van een regelverwijzing zoals de gebruiker hem ziet ("[R1.L]"), of undefined als de regel er niet is. */
export function lineReferenceLabel(
  lines: readonly Pick<MeasurementLine, 'id'>[] | undefined,
  lineId: string,
  field: MeasurementField,
  codes: ReferenceCodes,
): string | undefined {
  const index = (lines ?? []).findIndex((l) => l.id === lineId);
  return index < 0 ? undefined : `[${codes.line}${index + 1}.${codes[field]}]`;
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
      out += lineReferenceLabel(ctx.post.measurementLines, target.lineId, target.field, ctx.codes) ?? '[?]';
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
  cell: { lineId: string; field: MeasurementField },
  previous?: string,
): ParsedReferenceFormula | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('=') || !/\[[^\]]*\]/.test(trimmed)) return null;
  // Wat er al stond blijft wijzen waar het wees: ook bij twee posten met
  // hetzelfde nummer, of een bron die weg is ([?]), kan de rest van de
  // formule dan nog bewerkt worden.
  const kept = new Map<string, string>();
  for (const m of (previous ?? '').matchAll(TOKEN)) kept.set(formulaToDisplay(m[0], ctx).replace(/\s+/g, ''), m[0]);
  const lines = ctx.post.measurementLines ?? [];
  const fieldByCode = new Map<string, MeasurementField>(
    MEASUREMENT_FIELDS.map((f) => [ctx.codes[f].toLocaleUpperCase(), f]),
  );
  const linePattern = new RegExp(`^${escapeRegExp(ctx.codes.line)}\\s*(\\d+)\\s*[.:]\\s*(\\p{L}+)$`, 'iu');
  const posts = ctx.items.filter(isPost);

  let out = '';
  let last = 0;
  for (const m of trimmed.matchAll(/\[([^\]]*)\]/g)) {
    const plain = canonicalNumbers(trimmed.slice(last, m.index), ctx.decimal);
    if (plain === null) return { error: 'invalid' };
    out += plain;
    last = m.index! + m[0].length;
    const ref = m[1].trim();
    const keptToken = kept.get(`[${ref.replace(/\s+/g, '')}]`);
    if (keptToken) { out += keptToken; continue; }
    const lineMatch = linePattern.exec(ref);
    const field = lineMatch ? fieldByCode.get(lineMatch[2].toLocaleUpperCase()) : undefined;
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
  const rest = canonicalNumbers(trimmed.slice(last), ctx.decimal);
  if (rest === null) return { error: 'invalid' };
  out += rest;
  // Klopt de vorm? Elke verwijzing als 1.
  if (evaluateReferenceFormula(out, () => 1) === null && evaluateReferenceFormula(out, () => 2) === null) {
    return { error: 'invalid' };
  }
  return { formula: out };
}

/** Getallen in een stuk formule naar een punt als decimaalteken; `null` bij een onleesbaar getal. */
function canonicalNumbers(text: string, decimal: ',' | '.'): string | null {
  let bad = false;
  const out = text.replace(/\d[\d.,]*/g, (tok) => {
    // Zoals in een gewone formule: "2.125" is ook met een komma als decimaalteken 2,125.
    const n = parseFormulaNumber(tok, decimal);
    if (n === null || !Number.isFinite(n)) { bad = true; return tok; }
    return plainNumber(n);
  });
  return bad ? null : out;
}

// Sleutels voor de rekengraaf; het teken U+0001 komt niet in een id voor, zodat een post-id als "p" niet botst.
const SEP = '\u0001';
const fieldKey = (postId: string, lineId: string, field: MeasurementField) => `F${SEP}${postId}${SEP}${lineId}${SEP}${field}`;
const postKey = (postId: string) => `P${SEP}${postId}`;

/**
 * Rekent alle vakken met een verwijzing opnieuw uit, en daarmee de
 * hoeveelheid van hun post. Middelen onder zo'n post die zijn aantal
 * volgden, volgen het nieuwe (zoals bij `setMeasurementLines`). Ontbreekt
 * een bron, of verwijst een vak via een kring naar zichzelf (een bestand van
 * buiten), dan houdt het vak zijn laatste waarde. Zonder verwijzingen komt
 * dezelfde lijst terug.
 */
export function resolveMeasurementReferences(items: CostItem[]): CostItem[] {
  if (!items.some(postHasReferences)) return items;
  const byId = new Map(items.map((i) => [i.id, i]));
  const fieldValues = new Map<string, number>();
  const postQuantities = new Map<string, number>();
  const visiting = new Set<string>();
  // Vakken in een kring (alleen uit een bestand van buiten) staan vast op hun
  // laatste waarde; anders liep de waarde bij elke herberekening verder op.
  const cyclic = new Set<string>();
  for (const post of items) {
    if (!isPost(post) || !postHasReferences(post)) continue;
    for (const line of post.measurementLines!) {
      if (line.subtotal) continue;
      for (const field of MEASUREMENT_FIELDS) {
        if (hasReferences(line.formulas?.[field]) && reachesItself(byId, post.id, line.id, field)) cyclic.add(fieldKey(post.id, line.id, field));
      }
    }
  }

  const quantityOf = (postId: string): number | undefined => {
    const post = byId.get(postId);
    if (!isPost(post)) return undefined;
    if (!postHasReferences(post)) return post.quantity ?? 0;
    const memo = postQuantities.get(postId);
    if (memo !== undefined) return memo;
    const key = postKey(postId);
    // Kring: de laatste waarde.
    if (visiting.has(key)) return post.quantity ?? 0;
    visiting.add(key);
    const q = measurementSum(linesOf(post));
    visiting.delete(key);
    postQuantities.set(postId, q);
    return q;
  };

  const fieldOf = (post: CostItem, lineId: string, field: MeasurementField): number | undefined => {
    const line = post.measurementLines?.find((l) => l.id === lineId);
    if (!line || line.subtotal) return undefined;
    const formula = line.formulas?.[field];
    if (!hasReferences(formula)) return line[field] ?? 0;
    const key = fieldKey(post.id, lineId, field);
    const memo = fieldValues.get(key);
    if (memo !== undefined) return memo;
    if (cyclic.has(key) || visiting.has(key)) return line[field] ?? 0;
    visiting.add(key);
    const v = evaluateReferenceFormula(formula!, (t) =>
      t.kind === 'post' ? (t.itemId === post.id ? undefined : quantityOf(t.itemId)) : fieldOf(post, t.lineId, t.field));
    visiting.delete(key);
    // Bron weg of formule zonder uitkomst: de laatste waarde.
    const value = v ?? line[field] ?? 0;
    fieldValues.set(key, value);
    return value;
  };

  /** De regels van een post met de vakken met verwijzing opnieuw uitgerekend. */
  const linesOf = (post: CostItem): MeasurementLine[] => (post.measurementLines ?? []).map((line) => {
    if (line.subtotal) return line;
    let next = line;
    for (const field of MEASUREMENT_FIELDS) {
      if (!hasReferences(line.formulas?.[field])) continue;
      const v = fieldOf(post, line.id, field);
      if (v !== undefined && (line[field] == null || !sameQuantity(v, line[field]))) {
        if (next === line) next = { ...line };
        next[field] = v;
      }
    }
    return next;
  });

  const changed = new Map<string, { lines: MeasurementLine[]; oldQty: number | null; newQty: number }>();
  for (const post of items) {
    if (!isPost(post) || !postHasReferences(post)) continue;
    const lines = linesOf(post);
    const newQty = quantityOf(post.id) ?? measurementSum(lines);
    const linesChanged = lines.some((l, i) => l !== post.measurementLines![i]);
    if (linesChanged || !sameQuantity(post.quantity, newQty)) changed.set(post.id, { lines, oldQty: post.quantity, newQty });
  }
  if (changed.size === 0) return items;

  return items.map((item) => {
    const own = changed.get(item.id);
    if (own) {
      return sameQuantity(item.quantity, own.newQty)
        ? { ...item, measurementLines: own.lines }
        : { ...item, measurementLines: own.lines, quantity: own.newQty };
    }
    // Middelen die het aantal van de post volgden, volgen het nieuwe.
    const parent = item.parentId ? changed.get(item.parentId) : undefined;
    if (parent && item.rowType === 'regel' && parent.oldQty != null && parent.oldQty !== 0
      && !sameQuantity(parent.oldQty, parent.newQty) && sameQuantity(item.quantity, parent.oldQty)) {
      return { ...item, quantity: parent.newQty };
    }
    return item;
  });
}

/**
 * De regels van één post zoals ze na het doorrekenen worden: voor een
 * wijziging in het tabelletje, vóór die in de store komt.
 */
export function resolveLinesForPost(items: readonly CostItem[], postId: string, lines: MeasurementLine[]): MeasurementLine[] {
  const next = items.map((i) => (i.id === postId ? { ...i, measurementLines: lines } : i));
  return resolveMeasurementReferences(next).find((i) => i.id === postId)?.measurementLines ?? lines;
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
    for (const field of MEASUREMENT_FIELDS) {
      const formula = line.formulas?.[field];
      if (!hasReferences(formula)) continue;
      const key = `${line.id}:${field}`;
      const missing = formulaReferences(formula).some((t) => t.kind === 'post'
        ? !isPost(byId.get(t.itemId))
        : !post.measurementLines!.some((l) => l.id === t.lineId && !l.subtotal));
      if (missing) problems.set(key, 'missing');
      else if (reachesItself(byId, post.id, line.id, field)) problems.set(key, 'cycle');
    }
  }
  return problems;
}

/** Of dit vak via zijn verwijzingen weer bij zichzelf uitkomt. */
function reachesItself(byId: Map<string, CostItem>, postId: string, lineId: string, field: MeasurementField): boolean {
  const start = fieldKey(postId, lineId, field);
  const seen = new Set<string>();
  const stack: string[] = [];
  const depsOf = (key: string): string[] => {
    if (key.startsWith(`P${SEP}`)) {
      // Een post hangt af van de vakken met verwijzing in zijn regels.
      const post = byId.get(key.slice(2));
      if (!post || !postHasReferences(post)) return [];
      return post.measurementLines!.flatMap((l) => (l.subtotal ? [] : MEASUREMENT_FIELDS
        .filter((f) => hasReferences(l.formulas?.[f]))
        .map((f) => fieldKey(post.id, l.id, f))));
    }
    const [, pId, lId, f] = key.split(SEP) as [string, string, string, MeasurementField];
    const post = byId.get(pId);
    const formula = post?.measurementLines?.find((l) => l.id === lId)?.formulas?.[f];
    return formulaReferences(formula).map((t) => (t.kind === 'post' ? postKey(t.itemId) : fieldKey(pId, t.lineId, t.field)));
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
  field: MeasurementField,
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
  if (!lines?.some((l) => MEASUREMENT_FIELDS.some((f) => hasReferences(l.formulas?.[f])))) return lines;
  return lines.map((line) => {
    if (!line.formulas) return line;
    const formulas = Object.fromEntries(Object.entries(line.formulas).map(([field, formula]) => [
      field,
      formula?.replace(/\{p:([^{}]+)\}/g, (token, id: string) => (idMap.has(id) ? `{p:${idMap.get(id)}}` : token)),
    ])) as MeasurementLine['formulas'];
    return { ...line, formulas };
  });
}
