// #139: eigen kolommen in de afmetingenstaat. Een kolom per post (bv.
// "Verlies") die meetelt in de vermenigvuldiging; in een regelformule is hij
// een letter (e–h). Mee in het eigen bestand, de afdruk, IFC/IfcX en BC3
// (daar alleen het getal, verrekend).
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addMeasurementColumn,
  columnInUse,
  columnNameProblem,
  foldMeasurementColumns,
  lineValue,
  measurementSum,
  newMeasurementLine,
  pasteIntoMeasurementLines,
  removeMeasurementColumn,
} from '@/services/measurement/measurementLines';
import { evaluateLineExpression, inlineColumnVariables, usesColumnVariables } from '@/services/measurement/lineExpression';
import {
  displayToFormula,
  formulaToDisplay,
  referenceProblems,
  referencedCellsInText,
  resolveMeasurementReferences,
  type ReferenceContext,
} from '@/services/measurement/measurementRefs';
import {
  exportMeasurementColumns,
  exportMeasurementLines,
  importMeasurementColumns,
  importMeasurementLines,
} from '@/services/measurement/measurementLinesExchange';
import { buildMeasurementSheet } from '@/services/measurement/measurementSheet';
import { buildBc3 } from '@/services/export/bc3Exporter';
import { useAppStore } from '@/state/appStore';
import type { CostItem, MeasurementColumn, MeasurementLine } from '@/types/costModel';

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'm2', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'begrotingspost', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

const NL = { line: 'R', count: 'A', length: 'L', width: 'B', height: 'H' };
const VERLIES: MeasurementColumn[] = [{ key: 'e', name: 'Verlies' }];

describe('rekenen met een eigen kolom', () => {
  it('een ingevuld vak vermenigvuldigt mee, een leeg vak niet', () => {
    expect(lineValue(newMeasurementLine({ count: 2, length: 5.4, height: 2.6, extra: { e: 1.05 } }))).toBe(29.484);
    expect(lineValue(newMeasurementLine({ count: 2, length: 5.4, height: 2.6 }))).toBe(28.08);
    // Alleen de eigen kolom ingevuld: dat getal zelf, zoals bij één ingevuld vak.
    expect(lineValue(newMeasurementLine({ extra: { e: 1.2345 } }))).toBe(1.2345);
  });

  it('een regelformule met de letter bepaalt zelf; zonder letter vermenigvuldigt de kolom de uitkomst', () => {
    expect(lineValue(newMeasurementLine({ count: 2, length: 3, expression: 'a*b+e', extra: { e: 0.5 } }))).toBe(6.5);
    // Driehoek a*b*c/2 met 5% verlies: 2*3*1/2*1,05.
    expect(lineValue(newMeasurementLine({ count: 2, length: 3, width: 1, expression: 'a*b*c/2', extra: { e: 1.05 } }))).toBe(3.15);
    // Lege kolom in een formule telt als 0, zoals een leeg vak.
    expect(lineValue(newMeasurementLine({ count: 2, expression: 'a+e' }))).toBe(2);
  });

  it('de regelformule kent e tot en met h', () => {
    expect(evaluateLineExpression('a*e*f*g*h', { a: 1, b: null, c: null, d: null, e: 2, f: 3, g: 4, h: 5 })).toBe(120);
    expect(usesColumnVariables('a*b*c/2')).toBe(false);
    expect(usesColumnVariables('a*b+E')).toBe(true);
  });
});

describe('kolommen toevoegen, hernoemen en weghalen', () => {
  it('een nieuwe kolom krijgt de eerste vrije letter, hoogstens vier', () => {
    let columns: MeasurementColumn[] | undefined;
    const keys: string[] = [];
    for (let i = 0; i < 4; i++) {
      const added = addMeasurementColumn(columns, [], `K${i}`)!;
      columns = added.columns;
      keys.push(added.key);
    }
    expect(keys).toEqual(['e', 'f', 'g', 'h']);
    expect(addMeasurementColumn(columns, [], 'Te veel')).toBeUndefined();
  });

  it('een kolom is in gebruik door een getal, een formule erin, een verwijzing of zijn letter in een regelformule', () => {
    expect(columnInUse([newMeasurementLine({ count: 1 })], 'e')).toBe(false);
    expect(columnInUse([newMeasurementLine({ expression: 'a*b+e' })], 'e')).toBe(true);
    expect(columnInUse([newMeasurementLine({ formulas: { e: '=2' } })], 'e')).toBe(true);
    expect(columnInUse([newMeasurementLine({ formulas: { length: '={r:x:e}' } })], 'e')).toBe(true);
  });

  it('een letter die een formule nog noemt wordt overgeslagen', () => {
    const lines = [newMeasurementLine({ expression: 'a*e' })];
    expect(addMeasurementColumn([], lines, 'Nieuw')!.key).toBe('f');
  });

  it('weghalen haalt ook de getallen en formules in die kolom weg', () => {
    const lines = [newMeasurementLine({ count: 1, extra: { e: 1.05, f: 2 }, formulas: { e: '=1+0.05' } })];
    const out = removeMeasurementColumn([...VERLIES, { key: 'f', name: 'Stuks' }], lines, 'e');
    expect(out.columns).toEqual([{ key: 'f', name: 'Stuks' }]);
    expect(out.lines[0].extra).toEqual({ f: 2 });
    expect(out.lines[0].formulas).toBeUndefined();
  });

  it('een naam mag niet leeg, dubbel of de code van een vaste maat zijn', () => {
    const reserved = ['A', 'L', 'B', 'H'];
    expect(columnNameProblem('  ', VERLIES, reserved)).toBe('empty');
    expect(columnNameProblem('verlies', VERLIES, reserved)).toBe('duplicate');
    expect(columnNameProblem('Verlies', VERLIES, reserved, 'e')).toBeUndefined();
    expect(columnNameProblem('l', VERLIES, reserved)).toBe('reserved');
    expect(columnNameProblem('Stuks per m', VERLIES, reserved)).toBeUndefined();
  });
});

describe('verwijzen naar een eigen kolom', () => {
  const lines = (): MeasurementLine[] => [
    newMeasurementLine({ id: 'a', count: 1, length: 4, extra: { e: 1.1 } }),
    newMeasurementLine({ id: 'b', count: 1, length: 5, extra: { e: 1.2 } }),
    newMeasurementLine({ id: 's', count: 1, length: 0 }),
  ];
  const items = (l: MeasurementLine[] = lines()): CostItem[] => [
    mkItem({ id: 'p', nr: '21.01', measurementLines: l, measurementColumns: VERLIES, quantity: 0 }),
  ];
  const ctx = (its: CostItem[]): ReferenceContext => ({ post: its[0], items: its, codes: NL, decimal: ',' });
  const cell = { lineId: 's', field: 'length' as const };

  it('[R1.Verlies] wordt bewaard op de letter en getoond met de naam', () => {
    const its = items();
    expect(displayToFormula('=[R1.Verlies]*2', ctx(its), cell)).toEqual({ formula: '={r:a:e}*2' });
    expect(displayToFormula('=[r1.verlies]', ctx(its), cell)).toEqual({ formula: '={r:a:e}' });
    expect(formulaToDisplay('={r:a:e}*2', ctx(its))).toBe('=[R1.Verlies]*2');
  });

  it('een hernoemde kolom toont de nieuwe naam; de formule blijft kloppen', () => {
    const its = items();
    its[0] = { ...its[0], measurementColumns: [{ key: 'e', name: 'Zaagverlies' }] };
    expect(formulaToDisplay('={r:a:e}', ctx(its))).toBe('=[R1.Zaagverlies]');
  });

  it('rekent mee, ook in een reeks over de eigen kolom', () => {
    const l = lines();
    l[2] = { ...l[2], formulas: { length: '=SUM({r:a:e}:{r:b:e})' } };
    const out = resolveMeasurementReferences(items(l));
    expect(out[0].measurementLines![2].length).toBeCloseTo(2.3, 9);
  });

  it('een reeks van Hoogte tot de eigen kolom omlijnt beide kolommen', () => {
    const its = items();
    const cells = referencedCellsInText('=SUM([R1.H]:[R2.Verlies])', its[0].measurementLines!, NL, VERLIES);
    expect([...cells].sort()).toEqual(['a:e', 'a:height', 'b:e', 'b:height']);
  });

  it('een verwijzing in een eigen kolom zelf werkt ook', () => {
    const l = lines();
    l[2] = { ...l[2], length: 2, extra: { e: 0 }, formulas: { e: '={r:a:e}' } };
    const out = resolveMeasurementReferences(items(l));
    expect(out[0].measurementLines![2].extra).toEqual({ e: 1.1 });
    // 4*1,1 + 5*1,2 + 1*2*1,1 = 4,4 + 6 + 2,2
    expect(out[0].quantity).toBeCloseTo(12.6, 9);
  });

  it('is de kolom weggehaald, dan is de bron weg en houdt het vak zijn laatste waarde', () => {
    const l = lines();
    l[2] = { ...l[2], length: 7, formulas: { length: '={r:a:e}' } };
    const its = [mkItem({ id: 'p', nr: '21.01', measurementLines: l, quantity: 0 })];
    expect(resolveMeasurementReferences(its)[0].measurementLines![2].length).toBe(7);
    expect(referenceProblems(its[0], its).get('s:length')).toBe('missing');
  });
});

describe('plakken', () => {
  it('een blok vult na Hoogte ook de eigen kolommen', () => {
    const out = pasteIntoMeasurementLines([], 0, 'description', [['Wand', '2', '5,4', '', '2,6', '1,05']], ',', ['e']);
    expect(out.lines[0].extra).toEqual({ e: 1.05 });
    expect(out.droppedColumns).toBe(false);
  });
});

describe('uitwisselen en afdrukken', () => {
  const line = newMeasurementLine({ description: 'Wand', count: 2, length: 5.4, height: 2.6, extra: { e: 1.05 }, formulas: { e: '=1+0.05' } });

  it('IfcX/IFC: kolommen en getallen heen en terug', () => {
    const exported = exportMeasurementLines([line]);
    expect(exported[0]).toMatchObject({ e: 1.05, formulas: { e: '=1+0.05' }, value: 29.484 });
    const columns = importMeasurementColumns(exportMeasurementColumns(VERLIES));
    expect(columns).toEqual(VERLIES);
    const back = importMeasurementLines(JSON.parse(JSON.stringify(exported)), columns)!;
    expect(back[0].extra).toEqual({ e: 1.05 });
    expect(back[0].formulas).toEqual({ e: '=1+0.05' });
    // Zonder kolom bij de post valt het getal weg.
    expect(importMeasurementLines(exported)![0].extra).toBeUndefined();
  });

  it('ongeldige kolommen uit een bestand vallen weg', () => {
    expect(importMeasurementColumns([{ key: 'x', name: 'a' }, { key: 'e', name: '' }, 'e'])).toBeUndefined();
    expect(importMeasurementColumns([{ key: 'e', name: 'A' }, { key: 'e', name: 'B' }, { key: 'f', name: 'a' }])).toEqual([{ key: 'e', name: 'A' }]);
  });

  it('de afdruk zet de ingevulde eigen kolommen achter de omschrijving', () => {
    const sheet = buildMeasurementSheet([mkItem({ id: 'p', measurementLines: [line], measurementColumns: VERLIES, quantity: 29.484 })]);
    const post = sheet.find((e) => e.kind === 'post');
    expect(post?.kind === 'post' && post.lines[0].extras).toEqual([{ name: 'Verlies', value: 1.05 }]);
  });
});

describe('BC3: alleen het getal, verrekend', () => {
  it('zonder formule gaat de factor in het aantal', () => {
    const folded = foldMeasurementColumns(line({ count: 2, length: 5.4, height: 2.6, extra: { e: 1.05 } }));
    expect(folded.extra).toBeUndefined();
    expect(folded.count).toBeCloseTo(2.1, 12);
    expect(lineValue(folded)).toBe(29.484);
    // Leeg aantal: het aantal wordt de factor.
    expect(foldMeasurementColumns(line({ length: 3, extra: { e: 2 } })).count).toBe(2);
  });

  it('een formule krijgt het getal op de plek van de letter, of wordt ermee vermenigvuldigd', () => {
    expect(foldMeasurementColumns(line({ count: 2, expression: 'a+e', extra: { e: -0.5 } })).expression).toBe('a+(-0.5)');
    expect(foldMeasurementColumns(line({ count: 2, length: 3, width: 1, expression: 'a*b*c/2', extra: { e: 1.05 } })).expression)
      .toBe('(a*b*c/2)*1.05');
    expect(inlineColumnVariables('a*e+f', { e: 2 })).toBe('a*2+0');
  });

  it('de som in BC3 is gelijk aan die in de app', () => {
    const lines = [
      line({ description: 'as A', count: 2, length: 5.4, height: 2.6, extra: { e: 1.05 } }),
      line({ description: 'kolom', count: 1, length: 0.4, height: 3, expression: 'p*b^2/4*d', extra: { e: 1.1 } }),
    ];
    const sum = measurementSum(lines);
    const items = [mkItem({ id: 'p', code: 'P1', nr: '1', quantity: sum, measurementLines: lines, measurementColumns: VERLIES })];
    const bc3 = buildBc3(useAppStore.getState().schedule, items);
    const text = typeof bc3 === 'string' ? bc3 : new TextDecoder('windows-1252').decode(bc3 as Uint8Array);
    expect(text).toContain('\\as A\\2.1\\5.4\\\\2.6\\');
    expect(text).toContain('(p*b^2/4*d)*1.1');
  });

  function line(partial: Partial<MeasurementLine>): MeasurementLine {
    return newMeasurementLine(partial);
  }
});

describe('store: één stap in ongedaan maken', () => {
  beforeEach(() => {
    useAppStore.setState({ items: [mkItem({ id: 'p', measurementLines: [newMeasurementLine({ count: 2, length: 3 })], quantity: 6 })] });
  });

  it('kolommen en regels samen zetten; de hoeveelheid rekent mee', () => {
    const st = useAppStore.getState();
    const lines = st.items[0].measurementLines!.map((l) => ({ ...l, extra: { e: 1.5 } }));
    st.setMeasurementLines('p', lines, VERLIES);
    const p = useAppStore.getState().items[0];
    expect(p.measurementColumns).toEqual(VERLIES);
    expect(p.quantity).toBe(9);
    // Lege lijst haalt de kolommen weg; zonder regels gaan ze ook weg.
    useAppStore.getState().setMeasurementLines('p', p.measurementLines!, []);
    expect(useAppStore.getState().items[0].measurementColumns).toBeUndefined();
    useAppStore.getState().setMeasurementLines('p', [newMeasurementLine({ count: 1 })], VERLIES);
    useAppStore.getState().setMeasurementLines('p', null);
    expect(useAppStore.getState().items[0].measurementColumns).toBeUndefined();
  });
});
