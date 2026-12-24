/**
 * Meetregels kopiëren en plakken tussen posten (#161, idee en eerste versie
 * van Juan). De regels gaan mee met alles erop en eraan: formules, vormen,
 * tussentotalen, eigen kolommen en de koppeling met een tekening of werkblad.
 *
 * Het klembord van de app houdt de regels zelf; op het klembord van het
 * systeem staat dezelfde inhoud als tabel (tabs), zodat plakken in Excel ook
 * werkt. Plakt de gebruiker in een meetregel precies die tekst, dan komen de
 * regels uit de app, met hun formules en koppelingen.
 */
import type { MeasurementCell, MeasurementColumn, MeasurementColumnKey, MeasurementLine } from '@/types/costModel';
import { MEASUREMENT_FIELDS, addMeasurementColumn, isMeasurementColumnKey, lineValue } from './measurementLines';

export interface MeasurementClip {
  /** Post waar de regels vandaan komen. */
  itemId: string;
  lines: MeasurementLine[];
  columns: MeasurementColumn[];
  /** De tekst die op het systeemklembord is gezet. */
  text: string;
}

let clip: MeasurementClip | null = null;

export function measurementClip(): MeasurementClip | null {
  return clip;
}

export function clearMeasurementClip(): void {
  clip = null;
}

/** Of `text` (van het systeemklembord) de regels zijn die de app net kopieerde. */
export function isMeasurementClipText(text: string): boolean {
  return !!clip && normalize(text) === normalize(clip.text);
}

const normalize = (text: string) => text.replace(/\r\n?/g, '\n').trim();

/**
 * Regels van een post op het klembord van de app, in de volgorde van de
 * post. Geeft de tabeltekst terug voor het systeemklembord.
 */
export function copyMeasurementLines(
  item: { id: string; measurementLines?: MeasurementLine[]; measurementColumns?: MeasurementColumn[] },
  lineIds: readonly string[],
  decimals?: number,
): string | null {
  const wanted = new Set(lineIds);
  const lines = (item.measurementLines ?? []).filter((line) => wanted.has(line.id));
  if (lines.length === 0) return null;
  const columns = item.measurementColumns ?? [];
  const text = lines.map((line) => [
    line.description,
    ...MEASUREMENT_FIELDS.map((field) => numberText(line[field])),
    ...columns.map((column) => numberText(line.extra?.[column.key])),
    line.subtotal ? '' : numberText(lineValue(line, decimals)),
  ].join('\t')).join('\n');
  clip = { itemId: item.id, lines: structuredClone(lines), columns: structuredClone(columns), text };
  return text;
}

const numberText = (value: number | null | undefined) => (value == null ? '' : String(value));

export interface PasteResult {
  lines: MeasurementLine[];
  columns: MeasurementColumn[];
  /** Id's van de geplakte regels. */
  pastedIds: string[];
  /** Een formule verwees naar een regel die niet mee kwam: daar staat nu het getal. */
  frozen: boolean;
  /** Getallen in een eigen kolom die er bij deze post niet meer bij kon. */
  droppedColumns: boolean;
}

const LINE_REF = /\{r:([^{}:]+):(count|length|width|height|result|[efgh])\}/g;
const POST_REF = /\{p:([^{}]+)\}/g;

/**
 * De regels van `source` in de regels van de post `target`, na de regel met
 * id `afterId` (zonder: achteraan). Pure functie.
 *
 * - Elke regel krijgt een nieuwe id; verwijzingen tussen de gekopieerde
 *   regels gaan mee naar de nieuwe id's.
 * - Een verwijzing naar een regel die niet mee kwam, of naar de post zelf,
 *   kan hier niet: die formule vervalt en het getal blijft staan.
 * - Eigen kolommen gaan op naam: heeft de post er een met dezelfde naam, dan
 *   komen de getallen daarin; anders komt de kolom erbij zolang er plaats is.
 */
export function pasteMeasurementLines(
  source: { lines: readonly MeasurementLine[]; columns: readonly MeasurementColumn[] },
  target: { id: string; lines: readonly MeasurementLine[]; columns: readonly MeasurementColumn[] },
  afterId?: string,
  newId: () => string = () => crypto.randomUUID(),
): PasteResult {
  let columns = [...target.columns];
  let droppedColumns = false;
  const keyMap = new Map<MeasurementColumnKey, MeasurementColumnKey | null>();
  for (const column of source.columns) {
    const used = source.lines.some((line) => line.extra?.[column.key] !== undefined || line.formulas?.[column.key] !== undefined
      || Object.values(line.formulas ?? {}).some((f) => f?.includes(`:${column.key}}`))
      || new RegExp(`\\b${column.key}\\b`).test(line.expression ?? ''));
    if (!used) continue;
    const same = columns.find((c) => c.name.toLocaleLowerCase() === column.name.toLocaleLowerCase());
    if (same) { keyMap.set(column.key, same.key); continue; }
    const added = addMeasurementColumn(columns, [...target.lines], column.name);
    if (added) { columns = added.columns; keyMap.set(column.key, added.key); } else { keyMap.set(column.key, null); droppedColumns = true; }
  }
  const mapKey = (key: MeasurementColumnKey) => (keyMap.has(key) ? keyMap.get(key) ?? null : key);

  const idMap = new Map(source.lines.map((line) => [line.id, newId()]));
  let frozen = false;
  const pasted = source.lines.map((original) => {
    const line: MeasurementLine = structuredClone(original);
    line.id = idMap.get(original.id)!;
    // Eigen kolommen naar de kolommen van deze post.
    if (line.extra) {
      const extra: Partial<Record<MeasurementColumnKey, number>> = {};
      for (const [key, value] of Object.entries(line.extra) as [MeasurementColumnKey, number][]) {
        const to = mapKey(key);
        if (to) extra[to] = value;
      }
      if (Object.keys(extra).length > 0) line.extra = extra; else delete line.extra;
    }
    if (line.expression && keyMap.size > 0) {
      const expression = line.expression.replace(/\b[efgh]\b/g, (key) => mapKey(key as MeasurementColumnKey) ?? '0');
      line.expression = expression;
    }
    if (line.formulas) {
      const formulas: Partial<Record<MeasurementCell, string>> = {};
      for (const [cell, formula] of Object.entries(line.formulas) as [MeasurementCell, string][]) {
        const to: MeasurementCell | null = isMeasurementColumnKey(cell) ? mapKey(cell) : cell;
        if (!to || !formula) continue;
        let broken = false;
        const remapped = formula
          .replace(LINE_REF, (_token, id: string, field: string) => {
            const lineId = idMap.get(id);
            const mapped = isMeasurementColumnKey(field) ? mapKey(field) : field;
            if (!lineId || !mapped) { broken = true; return _token; }
            return `{r:${lineId}:${mapped}}`;
          })
          .replace(POST_REF, (token, id: string) => {
            if (id === target.id) broken = true;
            return token;
          });
        if (broken) { frozen = true; continue; }
        formulas[to] = remapped;
      }
      if (Object.keys(formulas).length > 0) line.formulas = formulas; else delete line.formulas;
    }
    return line;
  });

  const lines = [...target.lines];
  const at = afterId ? lines.findIndex((line) => line.id === afterId) + 1 : lines.length;
  lines.splice(at > 0 ? at : afterId ? lines.length : 0, 0, ...pasted);
  return { lines, columns, pastedIds: pasted.map((line) => line.id), frozen, droppedColumns };
}
