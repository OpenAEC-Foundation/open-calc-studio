import type { MeasurementField, MeasurementLine } from '@/types/costModel';
import { MEASUREMENT_FIELDS, lineValue, subtotalValue } from './measurementLines';

/**
 * Meetregels in uitwisselbestanden (IfcX en IFC STEP, #45). Eén vorm voor
 * beide: wat de exporter schrijft en wat de importer terugleest, zodat een
 * export → import dezelfde regels (volgorde, regelformule, tussentotalen,
 * formules per vak) en dezelfde hoeveelheid oplevert.
 *
 * Bij het lezen komt alles van buiten: alleen geldige velden gaan mee, een
 * ingang die geen object is valt weg en ontbrekende of dubbele id's krijgen
 * een nieuwe.
 */

/** Regel zoals hij in een bestand staat. `value` is ter informatie voor andere programma's. */
export interface ExchangedMeasurementLine {
  id: string;
  description: string;
  count: number | null;
  length: number | null;
  width: number | null;
  height: number | null;
  formulas?: Partial<Record<MeasurementField, string>>;
  expression?: string;
  subtotal?: 'partial' | 'cumulative';
  /** Uitkomst van de regel (bij een tussentotaal: wat het toont). Wordt bij lezen genegeerd. */
  value: number;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** De regels zoals ze naar een bestand gaan, in volgorde. */
export function exportMeasurementLines(lines: readonly MeasurementLine[]): ExchangedMeasurementLine[] {
  return lines.map((line, index) => {
    const formulas = Object.fromEntries(
      MEASUREMENT_FIELDS.filter((f) => typeof line.formulas?.[f] === 'string' && line.formulas[f] !== '').map((f) => [f, line.formulas![f]!]),
    ) as Partial<Record<MeasurementField, string>>;
    return {
      id: line.id,
      description: line.description ?? '',
      count: num(line.count),
      length: num(line.length),
      width: num(line.width),
      height: num(line.height),
      ...(Object.keys(formulas).length > 0 ? { formulas } : {}),
      ...(line.expression ? { expression: line.expression } : {}),
      ...(line.subtotal ? { subtotal: line.subtotal } : {}),
      value: line.subtotal ? subtotalValue(lines, index) : lineValue(line),
    };
  });
}

/**
 * Regels uit een bestand terug naar meetregels. Geeft `undefined` als er
 * niets bruikbaars staat, zodat de post dan zonder meetregels blijft.
 */
export function importMeasurementLines(raw: unknown): MeasurementLine[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const usedIds = new Set<string>();
  const lines: MeasurementLine[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const r = entry as Record<string, unknown>;
    const line: MeasurementLine = {
      id: '',
      description: typeof r.description === 'string' ? r.description : '',
      count: num(r.count),
      length: num(r.length),
      width: num(r.width),
      height: num(r.height),
    };
    if (r.formulas && typeof r.formulas === 'object' && !Array.isArray(r.formulas)) {
      const f = r.formulas as Record<string, unknown>;
      const formulas: Partial<Record<MeasurementField, string>> = {};
      for (const field of MEASUREMENT_FIELDS) {
        if (typeof f[field] === 'string' && f[field] !== '') formulas[field] = f[field] as string;
      }
      if (Object.keys(formulas).length > 0) line.formulas = formulas;
    }
    if (typeof r.expression === 'string' && r.expression.trim() !== '') line.expression = r.expression.trim();
    if (r.subtotal === 'partial' || r.subtotal === 'cumulative') line.subtotal = r.subtotal;
    const id = typeof r.id === 'string' ? r.id.trim() : '';
    line.id = id && !usedIds.has(id) ? id : crypto.randomUUID();
    usedIds.add(line.id);
    lines.push(line);
  }
  return lines.length > 0 ? lines : undefined;
}
