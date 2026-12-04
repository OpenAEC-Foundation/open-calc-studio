import type { MeasurementField, MeasurementLine } from '@/types/costModel';
import { MEASUREMENT_DECIMALS, MEASUREMENT_FIELDS, lineValue, subtotalValue } from './measurementLines';
import { normalizeLineExpression } from './lineExpression';
import { hasReferences } from './measurementRefs';

/**
 * Meetregels in uitwisselbestanden (IfcX en IFC STEP, #45). Eén vorm voor
 * beide: wat de exporter schrijft en wat de importer terugleest, zodat een
 * export → import dezelfde regels (volgorde, regelformule, tussentotalen,
 * formules per vak) en dezelfde hoeveelheid oplevert.
 *
 * Bij het lezen komt alles van buiten: alleen geldige velden gaan mee en een
 * ingang die geen object is valt weg; een regelformule wordt genormaliseerd
 * en valt weg als hij niet te lezen is. Regel-id's staan niet in het bestand:
 * ze dienen alleen binnen de app (focus, plakken) en worden bij het lezen
 * nieuw gemaakt, net als bij de BC3-import.
 */

/**
 * Regel zoals hij in een bestand staat. Lege vakken worden weggelaten.
 * `value` is ter informatie voor andere programma's.
 */
export interface ExchangedMeasurementLine {
  description: string;
  count?: number;
  length?: number;
  width?: number;
  height?: number;
  formulas?: Partial<Record<MeasurementField, string>>;
  expression?: string;
  subtotal?: 'partial' | 'cumulative';
  /**
   * Uitkomst van de regel (bij een tussentotaal: wat het toont). Ontbreekt als
   * die niet eindig is (overloop bij absurde maten). Wordt bij lezen genegeerd.
   */
  value?: number;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * De regels zoals ze naar een bestand gaan, in volgorde. `decimals`: die van
 * de afmetingenstaat (#139), zodat `value` gelijk is aan wat de app toont.
 */
export function exportMeasurementLines(lines: readonly MeasurementLine[], decimals: number = MEASUREMENT_DECIMALS): ExchangedMeasurementLine[] {
  return lines.map((line, index) => {
    const out: ExchangedMeasurementLine = { description: line.description ?? '' };
    for (const field of MEASUREMENT_FIELDS) {
      const v = num(line[field]);
      if (v !== null) out[field] = v;
    }
    // Een formule met verwijzing (#45) wijst naar regel- en post-id's die niet
    // in het bestand staan: alleen het getal gaat mee.
    const formulas = Object.fromEntries(
      MEASUREMENT_FIELDS
        .filter((f) => typeof line.formulas?.[f] === 'string' && line.formulas[f] !== '' && !hasReferences(line.formulas[f]))
        .map((f) => [f, line.formulas![f]!]),
    ) as Partial<Record<MeasurementField, string>>;
    if (Object.keys(formulas).length > 0) out.formulas = formulas;
    if (line.expression) out.expression = line.expression;
    if (line.subtotal) out.subtotal = line.subtotal;
    const value = line.subtotal ? subtotalValue(lines, index, decimals) : lineValue(line, decimals);
    if (Number.isFinite(value)) out.value = value;
    return out;
  });
}

/**
 * Beschrijving van {@link ExchangedMeasurementLine} voor de `schemas`-sectie
 * van een IfcX-bestand, zodat andere programma's weten wat er staat.
 */
export const IFCX_MEASUREMENT_SCHEMAS = {
  'ifcx::ocs::measurementLines': {
    value: {
      dataType: 'Array',
      arrayRestrictions: {
        value: {
          dataType: 'Object',
          objectRestrictions: {
            values: {
              description: { dataType: 'String' },
              ...Object.fromEntries(MEASUREMENT_FIELDS.map((f) => [f, { dataType: 'Real', optional: true }])),
              formulas: {
                dataType: 'Object',
                optional: true,
                objectRestrictions: { values: Object.fromEntries(MEASUREMENT_FIELDS.map((f) => [f, { dataType: 'String', optional: true }])) },
              },
              expression: { dataType: 'String', optional: true },
              subtotal: { dataType: 'Enum', optional: true, enumRestrictions: { options: ['partial', 'cumulative'] } },
              value: { dataType: 'Real', optional: true },
            },
          },
        },
      },
    },
  },
  'ifcx::ocs::measurementLinesCollapsed': { value: { dataType: 'Boolean' } },
} as const;

/**
 * Regels uit een bestand terug naar meetregels. Geeft `undefined` als er
 * niets bruikbaars staat, zodat de post dan zonder meetregels blijft.
 */
export function importMeasurementLines(raw: unknown): MeasurementLine[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const lines: MeasurementLine[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const r = entry as Record<string, unknown>;
    const line: MeasurementLine = {
      id: crypto.randomUUID(),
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
    // Regelformule zoals de app hem bewaart (punt als decimaalteken); onleesbaar valt weg.
    const expression = typeof r.expression === 'string' ? normalizeLineExpression(r.expression) : null;
    if (expression) line.expression = expression;
    if (r.subtotal === 'partial' || r.subtotal === 'cumulative') line.subtotal = r.subtotal;
    lines.push(line);
  }
  return lines.length > 0 ? lines : undefined;
}
