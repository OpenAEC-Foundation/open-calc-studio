/**
 * Standaardvormen voor meetregels (#132): een vaste regelformule met een
 * naam en een icoon, zodat niemand `a*p*b*b/4*d` hoeft te kennen.
 *
 * Een vorm is géén apart veld in het bestand: hij ís de regelformule. Een
 * regel met formule `a*b*c/2` is een driehoek, ook als iemand die formule
 * zelf typte, en een oudere versie of een BC3-programma ziet gewoon de
 * formule. Letters zoals bij elke regelformule: a = aantal, b = lengte,
 * c = breedte, d = hoogte, p = π. Bij ronde vormen is b de diameter.
 */
import type { MeasurementField, MeasurementLine } from '@/types/costModel';
import { normalizeLineExpression } from './lineExpression';

export type MeasurementShapeKey =
  | 'triangle'
  | 'trapezium'
  | 'circle'
  | 'halfCircle'
  | 'cylinder'
  | 'cylinderMantle'
  | 'cone'
  | 'sphere';

export interface MeasurementShape {
  key: MeasurementShapeKey;
  /** De regelformule, al genormaliseerd (zie normalizeLineExpression). */
  expression: string;
  /** Vakken die meetellen; de andere doen voor deze vorm niets. */
  fields: readonly MeasurementField[];
  /** Ronde vorm: de lengte is de diameter. */
  diameter?: boolean;
  /** Wat de vorm oplevert: een oppervlak of een inhoud. */
  unit: 'm²' | 'm³';
  /**
   * De formule in woorden voor het menu: L, B en H worden de kolomnamen in de
   * taal van de app, ø is de diameter. Het aantal telt altijd mee en staat er niet bij.
   */
  readable: string;
}

export const MEASUREMENT_SHAPES: readonly MeasurementShape[] = [
  { key: 'triangle', expression: 'a*b*c/2', fields: ['count', 'length', 'width'], unit: 'm²', readable: 'L × B ÷ 2' },
  { key: 'trapezium', expression: 'a*(b+c)/2*d', fields: ['count', 'length', 'width', 'height'], unit: 'm²', readable: '(L + B) ÷ 2 × H' },
  { key: 'circle', expression: 'a*p*b*b/4', fields: ['count', 'length'], diameter: true, unit: 'm²', readable: 'π × ø² ÷ 4' },
  { key: 'halfCircle', expression: 'a*p*b*b/8', fields: ['count', 'length'], diameter: true, unit: 'm²', readable: 'π × ø² ÷ 8' },
  { key: 'cylinderMantle', expression: 'a*p*b*d', fields: ['count', 'length', 'height'], diameter: true, unit: 'm²', readable: 'π × ø × H' },
  { key: 'cylinder', expression: 'a*p*b*b/4*d', fields: ['count', 'length', 'height'], diameter: true, unit: 'm³', readable: 'π × ø² ÷ 4 × H' },
  { key: 'cone', expression: 'a*p*b*b/12*d', fields: ['count', 'length', 'height'], diameter: true, unit: 'm³', readable: 'π × ø² ÷ 12 × H' },
  { key: 'sphere', expression: 'a*p*b*b*b/6', fields: ['count', 'length'], diameter: true, unit: 'm³', readable: 'π × ø³ ÷ 6' },
];

/** De gewone regel in woorden, zoals `readable` bij een vorm. */
export const STANDARD_READABLE = 'L × B × H';

/**
 * Of een vorm bij de eenheid van de post past. Een vorm levert altijd m² of
 * m³ op; kiezen zet de eenheid van de post mee, maar een bestand van buiten
 * of een later gewijzigde eenheid kan afwijken en krijgt dan een waarschuwing.
 */
export function shapeFitsUnit(shape: MeasurementShape, unit: string | undefined): boolean {
  return shape.unit === unit;
}

/**
 * Gewone regel (zonder formule) met meer maten dan de eenheid van de post
 * toelaat: 3 maten in een post in m² geven m³. Te weinig maten kan juist wel
 * (een oppervlak van tekening als aantal), dus daar zegt dit niets over; ook
 * niet bij eenheden die geen lengte, oppervlak of inhoud zijn (st, kg, ...).
 * Geeft de eenheid die de regel oplevert, of `undefined` als het klopt.
 */
export function standardLineExcessUnit(
  line: Pick<MeasurementLine, 'length' | 'width' | 'height' | 'expression' | 'subtotal'>,
  unit: string | undefined,
): 'm²' | 'm³' | undefined {
  if (line.subtotal || line.expression) return undefined;
  const allowed = unit === 'm' ? 1 : unit === 'm²' ? 2 : undefined;
  if (allowed === undefined) return undefined;
  const measures = standardLineMeasureCount(line);
  if (measures <= allowed) return undefined;
  return measures === 2 ? 'm²' : 'm³';
}

/** Aantal ingevulde maten (lengte, breedte, hoogte) van een regel; een 0 telt niet als maat. */
export function standardLineMeasureCount(line: Pick<MeasurementLine, 'length' | 'width' | 'height'>): number {
  return [line.length, line.width, line.height].filter((v) => v != null && Number.isFinite(v) && v !== 0).length;
}

const BY_EXPRESSION = new Map(MEASUREMENT_SHAPES.map((s) => [s.expression, s]));

/** De vorm van een regelformule, of `undefined` voor een eigen formule (of geen). */
export function shapeForExpression(expression: string | undefined): MeasurementShape | undefined {
  if (!expression) return undefined;
  const normalized = normalizeLineExpression(expression);
  return normalized ? BY_EXPRESSION.get(normalized) : undefined;
}

/** De vorm van een meetregel; een tussentotaal heeft er nooit een. */
export function shapeOfLine(line: Pick<MeasurementLine, 'expression' | 'subtotal'>): MeasurementShape | undefined {
  return line.subtotal ? undefined : shapeForExpression(line.expression);
}

/**
 * Een vorm kiezen op een regel: de formule wordt die van de vorm. Een leeg
 * aantal wordt 1, want in een regelformule telt een leeg vak als 0 en dan
 * zou de nieuwe driehoek niets opleveren.
 */
export function applyShape(line: MeasurementLine, shape: MeasurementShape | undefined): MeasurementLine {
  // Een toeslagregel (#198) wordt een gewone regel met dezelfde getallen.
  const { expression: _old, surcharge: _surcharge, ...rest } = line;
  if (!shape) return rest;
  return { ...rest, expression: shape.expression, count: line.count ?? 1 };
}
