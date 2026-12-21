import type { MeasurementCell, MeasurementColumn, MeasurementColumnKey, MeasurementLine } from '@/types/costModel';
import {
  MAX_MEASUREMENT_COLUMNS,
  MEASUREMENT_COLUMN_KEYS,
  MEASUREMENT_DECIMALS,
  MEASUREMENT_FIELDS,
  cleanColumnName,
  columnNameKey,
  isMeasurementColumnKey,
  lineValue,
  subtotalValue,
} from './measurementLines';
import { normalizeLineExpression } from './lineExpression';
import { hasReferences } from './measurementRefs';

/**
 * Meetregels in uitwisselbestanden (IfcX en IFC STEP, #45). Eén vorm voor
 * beide: wat de exporter schrijft en wat de importer terugleest, zodat een
 * export → import dezelfde regels (volgorde, regelformule, tussentotalen,
 * formules per vak, eigen kolommen) en dezelfde hoeveelheid oplevert.
 *
 * Bij het lezen komt alles van buiten: alleen geldige velden gaan mee en een
 * ingang die geen object is valt weg; een regelformule wordt genormaliseerd
 * en valt weg als hij niet te lezen is. Regel-id's staan niet in het bestand:
 * ze dienen alleen binnen de app (focus, plakken) en worden bij het lezen
 * nieuw gemaakt, net als bij de BC3-import.
 */

/** Alle getalvakken, ook de eigen kolommen (#139: e–h). */
const ALL_CELLS: readonly MeasurementCell[] = [...MEASUREMENT_FIELDS, ...MEASUREMENT_COLUMN_KEYS];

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
  /** Eigen kolommen van de post (#139); hun namen staan bij de post (`measurementColumns`). */
  e?: number;
  f?: number;
  g?: number;
  h?: number;
  formulas?: Partial<Record<MeasurementCell, string>>;
  expression?: string;
  subtotal?: 'partial' | 'cumulative';
  /** Toeslagregel (#198): het percentage; aantal en lengte staan er als getal bij. */
  surcharge?: number;
  /**
   * Uitkomst van de regel (bij een tussentotaal: wat het toont). Ontbreekt als
   * die niet eindig is (overloop bij absurde maten). Wordt bij lezen genegeerd.
   */
  value?: number;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Naam van een vak in IFC STEP (OCS_MeasurementLines): 'Count', 'Length',
 * ... en voor een eigen kolom (#139) 'ColumnE' tot 'ColumnH'. Een formule
 * staat onder dezelfde naam met 'Formula' erachter.
 */
export function ifcMeasurementCellName(cell: MeasurementCell): string {
  return isMeasurementColumnKey(cell) ? `Column${cell.toUpperCase()}` : `${cell[0].toUpperCase()}${cell.slice(1)}`;
}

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
    for (const key of MEASUREMENT_COLUMN_KEYS) {
      const v = num(line.extra?.[key]);
      if (v !== null) out[key] = v;
    }
    // Een formule met verwijzing (#45) wijst naar regel- en post-id's die niet
    // in het bestand staan: alleen het getal gaat mee.
    const formulas = Object.fromEntries(
      ALL_CELLS
        .filter((f) => typeof line.formulas?.[f] === 'string' && line.formulas[f] !== '' && !hasReferences(line.formulas[f]))
        .map((f) => [f, line.formulas![f]!]),
    ) as Partial<Record<MeasurementCell, string>>;
    if (Object.keys(formulas).length > 0) out.formulas = formulas;
    if (line.expression) out.expression = line.expression;
    if (line.subtotal) out.subtotal = line.subtotal;
    if (num(line.surcharge) !== null && !line.subtotal) out.surcharge = line.surcharge;
    const value = line.subtotal ? subtotalValue(lines, index, decimals) : lineValue(line, decimals);
    if (Number.isFinite(value)) out.value = value;
    return out;
  });
}

/** Eigen kolommen (#139) zoals ze naar een bestand gaan; `undefined` als er geen zijn. */
export function exportMeasurementColumns(columns: readonly MeasurementColumn[] | undefined): MeasurementColumn[] | undefined {
  return columns?.length ? columns.map(({ key, name }) => ({ key, name })) : undefined;
}

/**
 * Eigen kolommen uit een bestand: alleen een geldige letter (e–h) en een
 * naam, elke letter en naam één keer, hoogstens het maximum. `undefined` als
 * er niets bruikbaars staat.
 */
export function importMeasurementColumns(raw: unknown): MeasurementColumn[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const columns: MeasurementColumn[] = [];
  for (const entry of raw) {
    if (columns.length >= MAX_MEASUREMENT_COLUMNS) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const { key, name } = entry as Record<string, unknown>;
    if (!isMeasurementColumnKey(key) || typeof name !== 'string') continue;
    const clean = cleanColumnName(name);
    if (!clean || columns.some((c) => c.key === key || columnNameKey(c.name) === columnNameKey(clean))) continue;
    columns.push({ key, name: clean });
  }
  return columns.length > 0 ? columns : undefined;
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
              ...Object.fromEntries(ALL_CELLS.map((f) => [f, { dataType: 'Real', optional: true }])),
              formulas: {
                dataType: 'Object',
                optional: true,
                objectRestrictions: { values: Object.fromEntries(ALL_CELLS.map((f) => [f, { dataType: 'String', optional: true }])) },
              },
              expression: { dataType: 'String', optional: true },
              subtotal: { dataType: 'Enum', optional: true, enumRestrictions: { options: ['partial', 'cumulative'] } },
              surcharge: { dataType: 'Real', optional: true },
              value: { dataType: 'Real', optional: true },
            },
          },
        },
      },
    },
  },
  'ifcx::ocs::measurementLinesCollapsed': { value: { dataType: 'Boolean' } },
  // Eigen kolommen (#139): de letter (e–h) waaronder de regels hun getal hebben, en de naam.
  'ifcx::ocs::measurementColumns': {
    value: {
      dataType: 'Array',
      arrayRestrictions: {
        value: {
          dataType: 'Object',
          objectRestrictions: {
            values: {
              key: { dataType: 'Enum', enumRestrictions: { options: [...MEASUREMENT_COLUMN_KEYS] } },
              name: { dataType: 'String' },
            },
          },
        },
      },
    },
  },
} as const;

/**
 * Regels uit een bestand terug naar meetregels. Geeft `undefined` als er
 * niets bruikbaars staat, zodat de post dan zonder meetregels blijft.
 * `columns`: de eigen kolommen van de post; getallen en formules in een
 * andere letter vallen weg.
 */
export function importMeasurementLines(raw: unknown, columns?: readonly MeasurementColumn[]): MeasurementLine[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const keys = new Set<MeasurementColumnKey>((columns ?? []).map((c) => c.key));
  const cells = ALL_CELLS.filter((c) => !isMeasurementColumnKey(c) || keys.has(c));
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
    const extra: Partial<Record<MeasurementColumnKey, number>> = {};
    for (const key of keys) {
      const v = num(r[key]);
      if (v !== null) extra[key] = v;
    }
    if (Object.keys(extra).length > 0) line.extra = extra;
    if (r.formulas && typeof r.formulas === 'object' && !Array.isArray(r.formulas)) {
      const f = r.formulas as Record<string, unknown>;
      const formulas: Partial<Record<MeasurementCell, string>> = {};
      for (const field of cells) {
        if (typeof f[field] === 'string' && f[field] !== '') formulas[field] = f[field] as string;
      }
      if (Object.keys(formulas).length > 0) line.formulas = formulas;
    }
    // Regelformule zoals de app hem bewaart (punt als decimaalteken); onleesbaar valt weg.
    const expression = typeof r.expression === 'string' ? normalizeLineExpression(r.expression) : null;
    if (expression) line.expression = expression;
    if (r.subtotal === 'partial' || r.subtotal === 'cumulative') line.subtotal = r.subtotal;
    else if (num(r.surcharge) !== null) line.surcharge = num(r.surcharge)!;
    lines.push(line);
  }
  return lines.length > 0 ? lines : undefined;
}
