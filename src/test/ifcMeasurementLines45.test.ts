import { describe, it, expect } from 'vitest';
import { generateIfcxJson } from '@/services/ifc/ifcxJsonGenerator';
import { importIfcx } from '@/services/importers/ifcxImporter';
import { generateIfcCostFile } from '@/services/ifc/ifcCostGenerator';
import { parseIfcCostFile } from '@/services/ifc/ifcCostParser';
import { formatStepFloat } from '@/services/ifc/ifcHelpers';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { measurementSum, quantityMatchesLines } from '@/services/measurement/measurementLines';
import { importMeasurementLines } from '@/services/measurement/measurementLinesExchange';
import type { CostItem, CostSchedule, MeasurementLine } from '@/types/costModel';
import { ifcxNode } from './helpers/ifcxNodes';

/** #45: meetregels gaan mee in IfcX en IFC STEP. */

const LINES: MeasurementLine[] = [
  { id: 'l1', description: "Wand 'noord'\nmet ü", count: 2, length: 5.25, width: null, height: 2.6, formulas: { length: '=5+0.25' } },
  { id: 'l2', description: 'Sparing', count: -1, length: 1.2, width: null, height: 2.1 },
  { id: 'l3', description: 'Subtotaal', count: null, length: null, width: null, height: null, subtotal: 'partial' },
  { id: 'l4', description: 'Driehoek', count: 3, length: 4, width: 2.5, height: null, expression: 'a*b*c/2' },
  { id: 'l5', description: 'Ronde kolom', count: 0.3, length: 3, width: null, height: null, expression: 'p*a^2*b' },
  { id: 'l6', description: 'Totaal', count: null, length: null, width: null, height: null, subtotal: 'cumulative' },
  { id: 'l7', description: 'Opmerking', count: null, length: null, width: null, height: null },
  { id: 'l8', description: 'Klein', count: 0.0000001, length: null, width: null, height: null },
];

function budget(): { schedule: CostSchedule; items: CostItem[] } {
  const schedule: CostSchedule = { ...createDefaultSchedule(), name: 'Meetstaat', projectName: 'Project' };
  const chapter = makeCostItem({ parentId: null, sortOrder: 0, depth: 0, rowType: 'chapter', code: '01', description: 'Ruwbouw' });
  const measured = makeCostItem({
    parentId: chapter.id, sortOrder: 1, depth: 1, rowType: 'begrotingspost', code: '01.01', description: 'Metselwerk',
    unit: 'm²', quantity: measurementSum(LINES), materialPrice: 25, measurementLines: LINES, measurementLinesCollapsed: true,
  });
  const plain = makeCostItem({ parentId: chapter.id, sortOrder: 2, depth: 1, rowType: 'begrotingspost', code: '01.02', description: 'Wapening', unit: 'kg', quantity: 500, materialPrice: 1.5 });
  const items = recalculateItems([chapter, measured, plain, ...createDefaultItems().map((s, i) => ({ ...s, sortOrder: 10 + i }))]);
  return { schedule, items };
}

const byCode = (items: CostItem[], code: string) => items.find((i) => i.code === code)!;
/** Regels zonder id: id's staan niet in het bestand en worden bij inlezen nieuw gemaakt. */
const withoutIds = (lines: MeasurementLine[] | undefined) => lines?.map(({ id: _id, ...rest }) => rest);
const freshIds = (lines: MeasurementLine[] | undefined) => {
  const ids = (lines ?? []).map((l) => l.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const id of ids) expect(id).toMatch(/^[0-9a-f-]{36}$/);
};

describe('#45: meetregels door IfcX', () => {
  it('export → import geeft dezelfde regels, volgorde en hoeveelheid', () => {
    const { schedule, items } = budget();
    const res = importIfcx(generateIfcxJson(schedule, items));
    const post = byCode(res.items, '01.01');
    expect(withoutIds(post.measurementLines)).toEqual(withoutIds(LINES));
    freshIds(post.measurementLines);
    expect(post.measurementLinesCollapsed).toBe(true);
    expect(post.quantity).toBe(byCode(items, '01.01').quantity);
    expect(quantityMatchesLines(post)).toBe(true);
    const recalculated = byCode(recalculateItems(res.items), '01.01');
    expect(recalculated.total).toBeCloseTo(byCode(items, '01.01').total, 6);
  });

  it('schrijft een leesbare waarde per regel voor andere programma\'s', () => {
    const { schedule, items } = budget();
    const doc = JSON.parse(generateIfcxJson(schedule, items));
    const post = ifcxNode(doc, 'CostSchedules', '01', '01.01');
    const lines = post.attributes['ifcx::ocs::measurementLines'];
    expect(lines.map((l: { value: number }) => l.value)).toEqual([27.3, -2.52, 24.78, 15, 0.848, 39.78 + 0.848, 0, 0.0000001].map((v) => expect.closeTo(v, 9)));
    expect(post.attributes['bsi::ifc::prop::Quantity'].value).toBe(measurementSum(LINES));
    // Lege vakken en id's staan niet in het bestand.
    expect(lines[2]).toEqual({ description: 'Subtotaal', subtotal: 'partial', value: expect.closeTo(24.78, 9) });
    expect(lines.some((l: object) => 'id' in l)).toBe(false);
  });

  it('beschrijft de meetregel-attributen in de schemas-sectie', () => {
    const { schedule, items } = budget();
    const doc = JSON.parse(generateIfcxJson(schedule, items));
    const schema = doc.schemas['ifcx::ocs::measurementLines'].value;
    expect(schema.dataType).toBe('Array');
    const fields = schema.arrayRestrictions.value.objectRestrictions.values;
    // e–h: de eigen kolommen van de post (#139).
    expect(Object.keys(fields).sort()).toEqual(['count', 'description', 'e', 'expression', 'f', 'formulas', 'g', 'h', 'height', 'length', 'subtotal', 'surcharge', 'value', 'width']);
    expect(fields.surcharge).toMatchObject({ dataType: 'Real', optional: true });
    expect(doc.schemas['ifcx::ocs::measurementLinesCollapsed'].value.dataType).toBe('Boolean');
    // Elk attribuut van elke regel past in het schema.
    const post = ifcxNode(doc, 'CostSchedules', '01', '01.01');
    for (const line of post.attributes['ifcx::ocs::measurementLines']) {
      for (const [key, value] of Object.entries(line)) {
        const type = fields[key].dataType;
        if (type === 'Real') expect(typeof value).toBe('number');
        if (type === 'String') expect(typeof value).toBe('string');
        if (type === 'Enum') expect(fields[key].enumRestrictions.options).toContain(value);
      }
    }
    const plain = items.map((i) => ({ ...i, measurementLines: undefined }));
    expect(JSON.parse(generateIfcxJson(schedule, plain)).schemas).toEqual({});
  });

  it('een post zonder meetregels blijft zoals hij was', () => {
    const { schedule, items } = budget();
    const json = generateIfcxJson(schedule, items);
    const plainNode = ifcxNode(JSON.parse(json), 'CostSchedules', '01', '01.02');
    expect(Object.keys(plainNode.attributes).some((k) => k.includes('measurement'))).toBe(false);
    const post = byCode(importIfcx(json).items, '01.02');
    expect(post.measurementLines).toBeUndefined();
    expect(post.measurementLinesCollapsed).toBeUndefined();
    expect(post.quantity).toBe(500);
  });

  it('meetregels op een hoofdstuk of rommel in het bestand worden genegeerd', () => {
    const { schedule, items } = budget();
    const doc = JSON.parse(generateIfcxJson(schedule, items));
    const chapter = ifcxNode(doc, 'CostSchedules', '01');
    chapter.attributes['ifcx::ocs::measurementLines'] = [{ id: 'x', description: 'hoort hier niet', count: 1 }];
    ifcxNode(doc, 'CostSchedules', '01', '01.02').attributes['ifcx::ocs::measurementLines'] = 'geen lijst';
    const res = importIfcx(JSON.stringify(doc));
    expect(byCode(res.items, '01').measurementLines).toBeUndefined();
    expect(byCode(res.items, '01.02').measurementLines).toBeUndefined();
  });
});

describe('#45: meetregels door IFC STEP', () => {
  it('export → import geeft dezelfde regels, volgorde en hoeveelheid', () => {
    const { schedule, items } = budget();
    const ifc = generateIfcCostFile(schedule, items);
    expect(ifc).toContain("'OCS_MeasurementLines'");
    expect(ifc).toMatch(/IFCCOMPLEXPROPERTY\('Line 1',\$,'MeasurementLine',\(#\d+(,#\d+)*\)\)/);
    expect(ifc).toContain('IFCREAL(1.E-7)');
    expect(ifc).not.toContain("'Id'");
    const res = parseIfcCostFile(ifc);
    const post = byCode(res.items, '01.01');
    expect(withoutIds(post.measurementLines)).toEqual(withoutIds(LINES));
    freshIds(post.measurementLines);
    expect(post.measurementLinesCollapsed).toBe(true);
    expect(post.quantity).toBeCloseTo(measurementSum(LINES), 9);
    expect(quantityMatchesLines(post)).toBe(true);
  });

  it('meer dan negen regels blijven op volgorde (Line 10 na Line 9)', () => {
    const { schedule, items } = budget();
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, description: `Regel ${i}`, count: i + 1, length: null, width: null, height: null }));
    const post = byCode(items, '01.01');
    post.measurementLines = many; post.quantity = measurementSum(many); post.measurementLinesCollapsed = undefined;
    const back = byCode(parseIfcCostFile(generateIfcCostFile(schedule, items)).items, '01.01');
    expect(withoutIds(back.measurementLines)).toEqual(withoutIds(many));
    expect(back.measurementLinesCollapsed).toBeUndefined();
  });

  it('een regel die overloopt schrijft geen ongeldig getal', () => {
    const { schedule, items } = budget();
    const huge = [{ id: 'h', description: 'Te groot', count: 1e200, length: 1e200, width: null, height: null }];
    const post = byCode(items, '01.01');
    post.measurementLines = huge; post.measurementLinesCollapsed = undefined;
    const ifc = generateIfcCostFile(schedule, items);
    expect(ifc).not.toMatch(/Infinity|NaN/);
    expect(byCode(parseIfcCostFile(ifc).items, '01.01').measurementLines?.[0]).toMatchObject({ count: 1e200, length: 1e200 });
    const doc = JSON.parse(generateIfcxJson(schedule, items));
    expect('value' in ifcxNode(doc, 'CostSchedules', '01', '01.01').attributes['ifcx::ocs::measurementLines'][0]).toBe(false);
  });

  it('volgorde komt uit het nummer, niet uit de plek in het bestand; dubbele of losse namen gaan niet verloren', () => {
    const { schedule, items } = budget();
    const three = ['A', 'B', 'C'].map((d, i) => ({ id: d, description: d, count: i + 1, length: null, width: null, height: null }));
    const post = byCode(items, '01.01');
    post.measurementLines = three; post.quantity = measurementSum(three);
    let ifc = generateIfcCostFile(schedule, items);
    // Draai de leden van de set om, zoals een ander programma mag doen (IFC: SET zonder volgorde).
    ifc = ifc.replace(/(IFCPROPERTYSET\('[^']*',#\d+,'OCS_MeasurementLines','[^']*',\()([^)]*)\)/, (_m, head: string, refs: string) => `${head}${refs.split(',').reverse().join(',')})`);
    const descriptions = (text: string) => byCode(parseIfcCostFile(text).items, '01.01').measurementLines?.map((l) => l.description);
    expect(descriptions(ifc)).toEqual(['A', 'B', 'C']);
    // Twee keer 'Line 2': beide blijven, in hun volgorde in het bestand.
    const doubled = generateIfcCostFile(schedule, items).replace("IFCCOMPLEXPROPERTY('Line 3'", "IFCCOMPLEXPROPERTY('Line 2'");
    expect(descriptions(doubled)).toEqual(['A', 'B', 'C']);
    // Een regel met een andere naam (wel UsageName 'MeasurementLine') komt achteraan.
    const loose = ifc.replace("IFCCOMPLEXPROPERTY('Line 1'", "IFCCOMPLEXPROPERTY('Eerste'");
    expect(descriptions(loose)).toEqual(['B', 'C', 'A']);
    // Een andere samengestelde eigenschap in dezelfde set is geen meetregel.
    const foreign = ifc.replace("IFCCOMPLEXPROPERTY('Line 1',$,'MeasurementLine'", "IFCCOMPLEXPROPERTY('Iets',$,'Anders'");
    expect(descriptions(foreign)).toEqual(['B', 'C']);
  });

  it('een post zonder meetregels krijgt geen set en komt terug zonder regels', () => {
    const { schedule, items } = budget();
    const plainOnly = items.map((i) => (i.code === '01.01' ? { ...i, measurementLines: undefined, measurementLinesCollapsed: undefined } : i));
    const ifc = generateIfcCostFile(schedule, plainOnly);
    expect(ifc).not.toContain('OCS_MeasurementLines');
    expect(ifc).not.toContain('IFCCOMPLEXPROPERTY');
    for (const item of parseIfcCostFile(ifc).items) expect(item.measurementLines).toBeUndefined();
  });
});

describe('#45: inlezen van meetregels', () => {
  it('id\'s worden altijd nieuw gemaakt, ongeldige velden vallen weg', () => {
    const lines = importMeasurementLines([
      { id: 'a', description: 'een', count: 2, length: 'x', formulas: { count: '=1+1', foo: '=3', width: 5 }, subtotal: 'nope', expression: '  ' },
      { id: 'a', count: Infinity },
      { description: 'zonder id' },
      null, 'tekst', [1],
    ])!;
    expect(lines).toHaveLength(3);
    expect(withoutIds([lines[0]])).toEqual([{ description: 'een', count: 2, length: null, width: null, height: null, formulas: { count: '=1+1' } }]);
    expect(lines[1].count).toBeNull();
    freshIds(lines);
    // Een id uit het bestand met tekens die een CSS-selector breken, komt niet binnen.
    expect(importMeasurementLines([{ id: '"]x[', description: 'd' }])![0].id).not.toContain('"');
    // Regelformule: genormaliseerd zoals in de app, onleesbaar valt weg.
    const [comma, broken] = importMeasurementLines([{ expression: ' 1,5 * a ' }, { expression: 'a*b)' }])!;
    expect(comma.expression).toBe('1.5*a');
    expect(broken.expression).toBeUndefined();
    expect(importMeasurementLines([])).toBeUndefined();
    expect(importMeasurementLines({})).toBeUndefined();
  });

  it('formatStepFloat schrijft exponenten als geldige STEP-getallen', () => {
    expect(formatStepFloat(1e-7)).toBe('1.E-7');
    expect(formatStepFloat(-2.5e-8)).toBe('-2.5E-8');
    expect(formatStepFloat(1e21)).toBe('1.E+21');
    expect(formatStepFloat(3)).toBe('3.');
    expect(formatStepFloat(0.25)).toBe('0.25');
  });
});
