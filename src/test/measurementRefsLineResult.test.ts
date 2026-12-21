// #198: verwijzen naar de uitkomst van een hele meetregel, `[R3]`, en een
// reeks daarvan, `=SUM([R1]:[R3])`. Zo kan een regel "Zaagverlies 10%" met
// aantal 0,1 de regels erboven optellen.
import { describe, expect, it } from 'vitest';
import {
  displayToFormula,
  formulaToDisplay,
  referenceProblems,
  referencedCellsInText,
  resolveMeasurementReferences,
  shrinkRanges,
  wouldCreateCycle,
  wrapRangeForInsert,
  type ReferenceContext,
} from '@/services/measurement/measurementRefs';
import { measurementSum, newMeasurementLine } from '@/services/measurement/measurementLines';
import { exportMeasurementLines } from '@/services/measurement/measurementLinesExchange';
import type { CostItem, MeasurementLine } from '@/types/costModel';

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'm', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'begrotingspost', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

const NL = { line: 'R', count: 'A', length: 'L', width: 'B', height: 'H' };

/** Een balklaag: 10 balken van 4 m, 2 raveelbalken van 3 m, een opmerking, en de regel `w` voor het zaagverlies. */
function joists(w: Partial<MeasurementLine> = {}): MeasurementLine[] {
  return [
    newMeasurementLine({ id: 'a', description: 'Balken', count: 10, length: 4 }),
    newMeasurementLine({ id: 'b', description: 'Raveelbalken', count: 2, length: 3 }),
    newMeasurementLine({ id: 'c', description: 'Opmerking' }),
    newMeasurementLine({ id: 'w', description: 'Zaagverlies 10%', count: 0.1, length: 0, ...w }),
  ];
}

function budget(lines: MeasurementLine[]): CostItem[] {
  return [
    mkItem({ id: 'h', rowType: 'chapter', nr: '22' }),
    mkItem({ id: 'floor', parentId: 'h', depth: 1, nr: '22.01', quantity: 0, measurementLines: lines }),
  ];
}

const ctx = (items: CostItem[]): ReferenceContext => ({
  post: items.find((i) => i.id === 'floor')!,
  items,
  codes: NL,
  decimal: ',',
});
const cell = { lineId: 'w', field: 'length' as const };
const floor = (items: CostItem[]) => resolveMeasurementReferences(items).find((i) => i.id === 'floor')!;
const lineW = (items: CostItem[]) => floor(items).measurementLines!.find((l) => l.id === 'w')!;

describe('de uitkomst van een regel typen en tonen', () => {
  const items = budget(joists());

  it('[R1] is de uitkomst van regel 1, bewaard op id', () => {
    expect(displayToFormula('=[R1]', ctx(items), cell)).toEqual({ formula: '={r:a:result}' });
    expect(displayToFormula('=[r2]*1,5', ctx(items), cell)).toEqual({ formula: '={r:b:result}*1.5' });
    expect(formulaToDisplay('={r:b:result}*1.5', ctx(items))).toBe('=[R2]*1,5');
  });

  it('een reeks van uitkomsten in SUM', () => {
    expect(displayToFormula('=SUM([R1]:[R3])', ctx(items), cell)).toEqual({ formula: '=SUM({r:a:result}:{r:c:result})' });
    expect(formulaToDisplay('=SUM({r:a:result}:{r:c:result})', ctx(items))).toBe('=SUM([R1]:[R3])');
  });

  it('weigert de eigen regel, een regel die er niet is en een reeks van een uitkomst naar een vak', () => {
    expect(displayToFormula('=[R4]', ctx(items), cell)).toMatchObject({ error: 'self' });
    expect(displayToFormula('=[R9]', ctx(items), cell)).toMatchObject({ error: 'unknown' });
    expect(displayToFormula('=SUM([R1]:[R2.L])', ctx(items), cell)).toMatchObject({ error: 'invalid' });
  });

  it('weigert een tussentotaalregel', () => {
    const withSubtotal = budget([...joists().slice(0, 2), newMeasurementLine({ id: 't', subtotal: 'partial' }), joists()[3]]);
    expect(displayToFormula('=[R3]', ctx(withSubtotal), cell)).toMatchObject({ error: 'unknown' });
  });

  it('omlijnt tijdens het typen de uitkomsten van de reeks', () => {
    expect([...referencedCellsInText('=SUM([R1]:[R3])', joists(), NL)].sort()).toEqual(['a:result', 'b:result', 'c:result']);
    expect([...referencedCellsInText('=[R2]+[R1.L]', joists(), NL)].sort()).toEqual(['a:length', 'b:result']);
  });

  it('een gesleepte reeks van uitkomsten komt in SUM', () => {
    expect(wrapRangeForInsert('=', '[R1]:[R3]')).toBe('SUM([R1]:[R3])');
  });
});

describe('zaagverlies over de regels erboven', () => {
  it('telt 10% van de regels erboven bij de hoeveelheid van de post', () => {
    const items = budget(joists({ formulas: { length: '=SUM({r:a:result}:{r:c:result})' } }));
    expect(lineW(items).length).toBe(46);
    // 40 + 6 + 0 + 0,1 × 46
    expect(floor(items).quantity).toBeCloseTo(50.6, 6);
  });

  it('rekent mee als een regel erboven verandert', () => {
    const lines = joists({ formulas: { length: '=SUM({r:a:result}:{r:c:result})' } });
    lines[0] = { ...lines[0], count: 12 };
    const items = budget(lines);
    expect(lineW(items).length).toBe(54);
    expect(floor(items).quantity).toBeCloseTo(48 + 6 + 5.4, 6);
  });

  it('gebruikt de uitkomst van de regel zelf: regelformule, vorm of eigen kolom', () => {
    const lines = joists({ formulas: { length: '={r:b:result}' } });
    lines[1] = { ...lines[1], expression: 'a*b/2' };
    expect(lineW(budget(lines)).length).toBe(3);
  });

  it('volgt een regel die zelf een verwijzing heeft', () => {
    const lines = joists({ formulas: { length: '={r:b:result}' } });
    lines[1] = { ...lines[1], length: 0, formulas: { length: '={r:a:length}' } };
    // Regel 2: 2 × 4 = 8
    expect(lineW(budget(lines)).length).toBe(8);
  });

  it('MIN en MAX slaan een opmerkingsregel over, zoals een leeg vak', () => {
    expect(lineW(budget(joists({ formulas: { length: '=MIN({r:a:result}:{r:c:result})' } }))).length).toBe(6);
  });

  it('een kring via een uitkomst wordt herkend', () => {
    const lines = joists({ formulas: { length: '={r:a:result}' } });
    const next = lines.map((l) => (l.id === 'a' ? { ...l, formulas: { length: '={r:w:result}' } } : l));
    expect(wouldCreateCycle(budget(lines), 'floor', next, 'a', 'length')).toBe(true);
    // Zonder kring mag het wel.
    expect(wouldCreateCycle(budget(lines), 'floor', lines, 'w', 'length')).toBe(false);
  });

  it('een weggehaalde regel: de reeks krimpt; een losse verwijzing meldt een ontbrekende bron', () => {
    const lines = joists({ formulas: { length: '=SUM({r:a:result}:{r:c:result})', count: '={r:a:result}*0' } });
    const without = lines.filter((l) => l.id !== 'a');
    const shrunk = shrinkRanges(lines, without);
    expect(shrunk.find((l) => l.id === 'w')!.formulas!.length).toBe('=SUM({r:b:result}:{r:c:result})');
    const post = { ...budget(shrunk)[1] };
    expect(referenceProblems(post, budget(shrunk)).get('w:count')).toBe('missing');
    expect(referenceProblems(post, budget(shrunk)).has('w:length')).toBe(false);
  });

  it('naar buiten gaat het getal, niet de verwijzing', () => {
    const resolved = floor(budget(joists({ formulas: { length: '=SUM({r:a:result}:{r:c:result})' } })));
    const out = exportMeasurementLines(resolved.measurementLines!);
    const w = out.find((l) => l.description === 'Zaagverlies 10%')!;
    expect(w.length).toBe(46);
    expect(w.formulas).toBeUndefined();
    expect(measurementSum(resolved.measurementLines)).toBeCloseTo(50.6, 6);
  });
});
