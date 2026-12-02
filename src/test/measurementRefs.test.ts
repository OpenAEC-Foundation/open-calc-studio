// #45: verwijzingen in meetregels. Een vak verwijst naar een vak van dezelfde
// post (`=[R1.L]*2`) of naar de hoeveelheid van een andere post
// (`=[21.01.003]`); bewaard op id, live doorgerekend.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REFERENCE_CODES,
  displayToFormula,
  formulaToDisplay,
  referenceProblems,
  remapPostReferences,
  resolveMeasurementReferences,
  wouldCreateCycle,
  type ReferenceContext,
} from '@/services/measurement/measurementRefs';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import { recalculateItems } from '@/services/calculation/calculator';
import { exportMeasurementLines } from '@/services/measurement/measurementLinesExchange';
import type { CostItem, MeasurementLine } from '@/types/costModel';

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'st', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'begrotingspost', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

const NL = { line: 'R', count: 'A', length: 'L', width: 'B', height: 'H' };

/** Stucwerk (20 m², zonder meetregels) en verfwerk met twee meetregels. */
function budget(paintLines: MeasurementLine[], extra: CostItem[] = []): CostItem[] {
  return [
    mkItem({ id: 'h', rowType: 'chapter', nr: '21' }),
    mkItem({ id: 'plaster', parentId: 'h', depth: 1, nr: '21.01', unit: 'm²', quantity: 20, description: 'Stucwerk' }),
    mkItem({ id: 'paint', parentId: 'h', depth: 1, nr: '21.02', unit: 'm²', quantity: 0, description: 'Verfwerk', measurementLines: paintLines }),
    ...extra,
  ];
}

const ctx = (items: CostItem[], postId = 'paint', decimal: ',' | '.' = ','): ReferenceContext => ({
  post: items.find((i) => i.id === postId)!,
  items,
  codes: NL,
  decimal,
});

describe('verwijzingen lezen en tonen', () => {
  const lines = [
    newMeasurementLine({ id: 'a', count: 1, length: 4, height: 3 }),
    newMeasurementLine({ id: 'b', count: 1 }),
  ];
  const items = budget(lines);

  it('maakt van wat de gebruiker typt de bewaarde vorm op id, met een punt als decimaalteken', () => {
    expect(displayToFormula('=[R1.L]*2,5', ctx(items), { lineId: 'b', field: 'length' })).toEqual({ formula: '={r:a:length}*2.5' });
    expect(displayToFormula('=[21.01]', ctx(items), { lineId: 'b', field: 'count' })).toEqual({ formula: '={p:plaster}' });
    // Kleine letters en spaties mogen.
    expect(displayToFormula('= [ r1 . h ] / 2', ctx(items), { lineId: 'b', field: 'height' })).toEqual({ formula: '= {r:a:height} / 2' });
  });

  it('toont de bewaarde vorm weer zoals de gebruiker hem typte', () => {
    expect(formulaToDisplay('={r:a:length}*2.5', ctx(items))).toBe('=[R1.L]*2,5');
    expect(formulaToDisplay('={p:plaster}', ctx(items, 'paint', '.'))).toBe('=[21.01]');
    // Bron weg: [?]
    expect(formulaToDisplay('={r:gone:length}+{p:gone}', ctx(items))).toBe('=[?]+[?]');
  });

  it('zonder verwijzing: null (een gewone formule)', () => {
    expect(displayToFormula('=10*3', ctx(items), { lineId: 'b', field: 'length' })).toBeNull();
    expect(displayToFormula('12', ctx(items), { lineId: 'b', field: 'length' })).toBeNull();
  });

  it('weigert een onbekende bron, zichzelf, de eigen post, een tussentotaal en een kapotte formule', () => {
    const cell = { lineId: 'b', field: 'length' as const };
    expect(displayToFormula('=[R9.L]', ctx(items), cell)).toEqual({ error: 'unknown', ref: '[R9.L]' });
    expect(displayToFormula('=[R1.X]', ctx(items), cell)).toMatchObject({ error: 'unknown' });
    expect(displayToFormula('=[99.99]', ctx(items), cell)).toMatchObject({ error: 'unknown' });
    expect(displayToFormula('=[R2.L]', ctx(items), cell)).toMatchObject({ error: 'self' });
    expect(displayToFormula('=[21.02]', ctx(items), cell)).toMatchObject({ error: 'self' });
    expect(displayToFormula('=[R1.L]*', ctx(items), cell)).toEqual({ error: 'invalid' });
    const withSubtotal = budget([...lines, newMeasurementLine({ id: 's', subtotal: 'partial' })]);
    expect(displayToFormula('=[R3.L]', ctx(withSubtotal), cell)).toMatchObject({ error: 'unknown' });
  });

  it('een hoofdstuk is geen post; een post zonder nummer is te vinden op zijn code', () => {
    const items2 = budget(lines, [mkItem({ id: 'x', code: 'K-7', nr: '', quantity: 5 })]);
    expect(displayToFormula('=[21]', ctx(items2), { lineId: 'b', field: 'count' })).toMatchObject({ error: 'unknown' });
    expect(displayToFormula('=[K-7]', ctx(items2), { lineId: 'b', field: 'count' })).toEqual({ formula: '={p:x}' });
  });

  it('Engelse codes als de taal er geen heeft', () => {
    const c = { ...ctx(items), codes: DEFAULT_REFERENCE_CODES };
    expect(displayToFormula('=[R1.W]', c, { lineId: 'b', field: 'length' })).toEqual({ formula: '={r:a:width}' });
  });
});

describe('doorrekenen', () => {
  it('een vak volgt een ander vak van dezelfde post, en de hoeveelheid volgt mee', () => {
    const items = budget([
      newMeasurementLine({ id: 'a', count: 1, length: 4, height: 3 }),
      newMeasurementLine({ id: 'b', count: 1, length: 0, height: 3, formulas: { length: '={r:a:length}*2' } }),
    ]);
    const paint = resolveMeasurementReferences(items).find((i) => i.id === 'paint')!;
    expect(paint.measurementLines![1].length).toBe(8);
    expect(paint.quantity).toBe(12 + 24);
  });

  it('een vak volgt de hoeveelheid van een andere post, ook na een wijziging daar', () => {
    const items = budget([newMeasurementLine({ id: 'a', count: 0, formulas: { count: '={p:plaster}' } })]);
    expect(resolveMeasurementReferences(items).find((i) => i.id === 'paint')!.quantity).toBe(20);
    const changed = items.map((i) => (i.id === 'plaster' ? { ...i, quantity: 35 } : i));
    expect(resolveMeasurementReferences(changed).find((i) => i.id === 'paint')!.quantity).toBe(35);
  });

  it('een keten over posten heen: C volgt B, B volgt A', () => {
    const items = budget(
      [newMeasurementLine({ id: 'a', count: 0, formulas: { count: '={p:plaster}' } })],
      [mkItem({ id: 'c', parentId: 'h', depth: 1, nr: '21.03', quantity: 0, measurementLines: [
        newMeasurementLine({ id: 'z', count: 0, length: 2, formulas: { count: '={p:paint}' } }),
      ] })],
    );
    const out = resolveMeasurementReferences(items);
    expect(out.find((i) => i.id === 'c')!.quantity).toBe(40);
  });

  it('middelen die het aantal van de post volgden, volgen het nieuwe', () => {
    const items = budget(
      [newMeasurementLine({ id: 'a', count: 10, formulas: { count: '={p:plaster}' } })],
      [
        mkItem({ id: 'r1', parentId: 'paint', depth: 2, rowType: 'regel', quantity: 10 }),
        mkItem({ id: 'r2', parentId: 'paint', depth: 2, rowType: 'regel', quantity: 3 }),
      ],
    ).map((i) => (i.id === 'paint' ? { ...i, quantity: 10 } : i));
    const out = resolveMeasurementReferences(items);
    expect(out.find((i) => i.id === 'r1')!.quantity).toBe(20);
    expect(out.find((i) => i.id === 'r2')!.quantity).toBe(3);
  });

  it('bron weg: het vak houdt zijn laatste waarde', () => {
    const items = budget([newMeasurementLine({ id: 'a', count: 7, formulas: { count: '={p:gone}' } })]).map((i) => (i.id === 'paint' ? { ...i, quantity: 7 } : i));
    const out = resolveMeasurementReferences(items);
    expect(out.find((i) => i.id === 'paint')!.quantity).toBe(7);
    expect(referenceProblems(out.find((i) => i.id === 'paint')!, out).get('a:count')).toBe('missing');
  });

  it('een kring (uit een bestand van buiten) loopt niet vast en houdt de laatste waarden', () => {
    const items = budget(
      [newMeasurementLine({ id: 'a', count: 5, formulas: { count: '={p:other}' } })],
      [mkItem({ id: 'other', parentId: 'h', depth: 1, nr: '21.03', quantity: 5, measurementLines: [
        newMeasurementLine({ id: 'o', count: 5, formulas: { count: '={p:paint}' } }),
      ] })],
    ).map((i) => (i.id === 'paint' ? { ...i, quantity: 5 } : i));
    const out = resolveMeasurementReferences(items);
    expect(out.find((i) => i.id === 'paint')!.quantity).toBe(5);
    expect(out.find((i) => i.id === 'other')!.quantity).toBe(5);
    expect(referenceProblems(out.find((i) => i.id === 'paint')!, out).get('a:count')).toBe('cycle');
  });

  it('herkent een kring vóór hij er is', () => {
    const items = budget([newMeasurementLine({ id: 'a', count: 1, length: 2 })], [
      mkItem({ id: 'other', parentId: 'h', depth: 1, nr: '21.03', quantity: 0, measurementLines: [
        newMeasurementLine({ id: 'o', count: 0, formulas: { count: '={p:paint}' } }),
      ] }),
    ]);
    const next = [newMeasurementLine({ id: 'a', count: 1, length: 2, formulas: { count: '={p:other}' } })];
    expect(wouldCreateCycle(items, 'paint', next, 'a', 'count')).toBe(true);
    const fine = [newMeasurementLine({ id: 'a', count: 1, length: 2, formulas: { count: '={p:plaster}' } })];
    expect(wouldCreateCycle(items, 'paint', fine, 'a', 'count')).toBe(false);
    // Binnen een post: L van regel 1 = B van regel 1, B = L.
    const inner = [newMeasurementLine({ id: 'a', length: 1, width: 1, formulas: { length: '={r:a:width}', width: '={r:a:length}' } })];
    expect(wouldCreateCycle(items, 'paint', inner, 'a', 'width')).toBe(true);
  });

  it('zonder verwijzingen komt dezelfde lijst terug', () => {
    const items = budget([newMeasurementLine({ id: 'a', count: 1, length: 2 })]);
    expect(resolveMeasurementReferences(items)).toBe(items);
  });

  it('recalculateItems rekent de verwijzingen mee', () => {
    const items = budget([newMeasurementLine({ id: 'a', count: 0, formulas: { count: '={p:plaster}' } })]);
    expect(recalculateItems(items).find((i) => i.id === 'paint')!.quantity).toBe(20);
  });

  it('een gekopieerde post verwijst naar zijn eigen regels (zelfde regel-ids)', () => {
    const lines = [
      newMeasurementLine({ id: 'a', count: 1, length: 4 }),
      newMeasurementLine({ id: 'b', count: 1, length: 0, formulas: { length: '={r:a:length}' } }),
    ];
    const copy = mkItem({ id: 'copy', parentId: 'h', depth: 1, nr: '21.03', quantity: 0, measurementLines: [
      { ...lines[0], length: 10 }, lines[1],
    ] });
    const out = resolveMeasurementReferences(budget(lines, [copy]));
    expect(out.find((i) => i.id === 'paint')!.quantity).toBe(8);
    expect(out.find((i) => i.id === 'copy')!.quantity).toBe(20);
  });
});

describe('uitwisselbestanden', () => {
  it('IFC/IfcX krijgen het getal, niet de verwijzing (de id staat niet in het bestand)', () => {
    const [line] = exportMeasurementLines([newMeasurementLine({ id: 'a', count: 20, length: 2, formulas: { count: '={p:plaster}', length: '=1+1' } })]);
    expect(line.count).toBe(20);
    expect(line.formulas).toEqual({ length: '=1+1' });
  });
});

describe('na de review', () => {
  it('een verwijzing die 0 geeft, in een leeg vak, telt mee als 0', () => {
    const items = budget([
      newMeasurementLine({ id: 'a', length: 3 }),
      newMeasurementLine({ id: 'b', length: 5, formulas: { count: '={r:a:count}' } }),
    ]);
    const paint = resolveMeasurementReferences(items).find((i) => i.id === 'paint')!;
    expect(paint.measurementLines![1].count).toBe(0);
    expect(paint.quantity).toBe(3);
  });

  it('een kring uit een bestand blijft staan en loopt niet op', () => {
    let items = budget([
      newMeasurementLine({ id: 'a', count: 1, length: 1, formulas: { length: '={r:b:length}+1' } }),
      newMeasurementLine({ id: 'b', count: 1, length: 1, formulas: { length: '={r:a:length}' } }),
    ]).map((i) => (i.id === 'paint' ? { ...i, quantity: 2 } : i));
    for (let n = 0; n < 3; n++) items = resolveMeasurementReferences(items);
    const paint = items.find((i) => i.id === 'paint')!;
    expect(paint.measurementLines!.map((l) => l.length)).toEqual([1, 1]);
    expect(paint.quantity).toBe(2);
  });

  it('een punt is ook met een komma als decimaalteken een decimaalteken (numpad), zoals in een gewone formule', () => {
    const items = budget([newMeasurementLine({ id: 'a', count: 1, length: 4 }), newMeasurementLine({ id: 'b', count: 1 })]);
    expect(displayToFormula('=[R1.L]*2.125', ctx(items), { lineId: 'b', field: 'length' })).toEqual({ formula: '={r:a:length}*2.125' });
  });

  it('bewerken van een bestaande formule houdt de bron, ook bij een dubbel nummer of een bron die weg is', () => {
    const items = budget([newMeasurementLine({ id: 'a', count: 1 })], [
      mkItem({ id: 'x', parentId: 'h', depth: 1, nr: '21.05', quantity: 3 }),
      mkItem({ id: 'y', parentId: 'h', depth: 1, nr: '21.05', quantity: 4 }),
    ]);
    const cell = { lineId: 'a', field: 'count' as const };
    expect(displayToFormula('=[21.05]*2', ctx(items), cell)).toMatchObject({ error: 'unknown' });
    expect(displayToFormula('=[21.05]*2', ctx(items), cell, '={p:y}')).toEqual({ formula: '={p:y}*2' });
    expect(displayToFormula('=[?]+2', ctx(items), cell, '={p:gone}+1')).toEqual({ formula: '={p:gone}+2' });
  });

  it('remapPostReferences laat verwijzingen naar mee gekopieerde posten naar de kopie wijzen', () => {
    const lines = [newMeasurementLine({ id: 'a', formulas: { count: '={p:A}*{p:B}', length: '=2' } })];
    const out = remapPostReferences(lines, new Map([['A', 'A2']]))!;
    expect(out[0].formulas).toEqual({ count: '={p:A2}*{p:B}', length: '=2' });
    const plain = [newMeasurementLine({ id: 'a', count: 1 })];
    expect(remapPostReferences(plain, new Map([['A', 'A2']]))).toBe(plain);
  });
});
