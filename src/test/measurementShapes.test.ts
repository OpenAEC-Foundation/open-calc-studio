// #132: standaardvormen voor meetregels. Een vorm is de regelformule zelf,
// dus het bestand en BC3 zien gewoon de formule.
import { describe, expect, it } from 'vitest';
import { MEASUREMENT_SHAPES, applyShape, shapeFitsUnit, shapeForExpression, shapeOfLine, standardLineExcessUnit } from '@/services/measurement/measurementShapes';
import { isValidLineExpression, normalizeLineExpression } from '@/services/measurement/lineExpression';
import { lineValue, newMeasurementLine } from '@/services/measurement/measurementLines';

describe('standaardvormen', () => {
  it('elke vorm is een geldige, al genormaliseerde regelformule, en ze verschillen allemaal', () => {
    for (const shape of MEASUREMENT_SHAPES) {
      expect(isValidLineExpression(shape.expression)).toBe(true);
      expect(normalizeLineExpression(shape.expression)).toBe(shape.expression);
    }
    expect(new Set(MEASUREMENT_SHAPES.map((s) => s.expression)).size).toBe(MEASUREMENT_SHAPES.length);
  });

  it('herkent een vorm ook als iemand de formule anders typt', () => {
    expect(shapeForExpression('=A * P * b*b / 4 * d')?.key).toBe('cylinder');
    expect(shapeForExpression('a*b*c/2')?.key).toBe('triangle');
    expect(shapeForExpression('a*b^2')).toBeUndefined();
    expect(shapeForExpression(undefined)).toBeUndefined();
  });

  it('rekent zoals de vorm hoort: diameter, hoogte, aantal', () => {
    const v = (key: string, line: Parameters<typeof newMeasurementLine>[0]) =>
      lineValue(applyShape(newMeasurementLine(line), MEASUREMENT_SHAPES.find((s) => s.key === key)));
    expect(v('triangle', { count: 1, length: 4, width: 3 })).toBe(6);
    expect(v('trapezium', { count: 1, length: 4, width: 2, height: 2 })).toBe(6);
    expect(v('circle', { count: 1, length: 2 })).toBe(3.142);
    expect(v('halfCircle', { count: 1, length: 2 })).toBe(1.571);
    expect(v('cylinder', { count: 2, length: 0.4, height: 3 })).toBe(0.754);
    expect(v('cylinderMantle', { count: 1, length: 0.4, height: 3 })).toBe(3.77);
    expect(v('cone', { count: 1, length: 2, height: 3 })).toBe(3.142);
    expect(v('sphere', { count: 1, length: 2 })).toBe(4.189);
  });

  it('een vorm kiezen zet een leeg aantal op 1 en laat een ingevuld aantal staan', () => {
    const triangle = MEASUREMENT_SHAPES[0];
    expect(applyShape(newMeasurementLine({ length: 4, width: 3 }), triangle)).toMatchObject({ count: 1, expression: 'a*b*c/2' });
    expect(applyShape(newMeasurementLine({ count: 3, length: 4, width: 3 }), triangle).count).toBe(3);
    expect(applyShape(newMeasurementLine({ count: 3, expression: 'a*b*c/2' }), undefined).expression).toBeUndefined();
  });

  it('past bij de eenheid: een oppervlak bij m², een inhoud bij m³, anders niet', () => {
    const byKey = (k: string) => MEASUREMENT_SHAPES.find((s) => s.key === k)!;
    expect(shapeFitsUnit(byKey('cone'), 'm²')).toBe(false);
    expect(shapeFitsUnit(byKey('cone'), 'm³')).toBe(true);
    expect(shapeFitsUnit(byKey('cylinderMantle'), 'm²')).toBe(true);
    expect(shapeFitsUnit(byKey('triangle'), 'm³')).toBe(false);
    expect(shapeFitsUnit(byKey('cone'), 'ton')).toBe(false);
    expect(shapeFitsUnit(byKey('sphere'), 'st')).toBe(false);
  });

  it('gewone regel: alleen te veel maten voor m of m² is verdacht, te weinig niet', () => {
    const l = (length: number | null, width: number | null, height: number | null, extra: { expression?: string } = {}) =>
      ({ length, width, height, ...extra });
    expect(standardLineExcessUnit(l(4, 0.2, 3), 'm²')).toBe('m³');
    expect(standardLineExcessUnit(l(4, null, 3), 'm²')).toBeUndefined();
    expect(standardLineExcessUnit(l(null, null, null), 'm²')).toBeUndefined();
    // Een maat van 0 telt niet als maat.
    expect(standardLineExcessUnit(l(5, 0, null), 'm')).toBeUndefined();
    expect(standardLineExcessUnit(l(4, 3, null), 'm')).toBe('m²');
    expect(standardLineExcessUnit(l(4, 0.2, 3), 'm³')).toBeUndefined();
    expect(standardLineExcessUnit(l(4, 0.2, 3), 'st')).toBeUndefined();
    // Een eigen formule bepaalt het zelf.
    expect(standardLineExcessUnit(l(4, 0.2, 3, { expression: 'a*b*c*d' }), 'm²')).toBeUndefined();
  });

  it('een tussentotaal heeft geen vorm', () => {
    expect(shapeOfLine({ expression: 'a*b*c/2', subtotal: 'partial' })).toBeUndefined();
  });
});
