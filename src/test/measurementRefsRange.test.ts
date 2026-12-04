// #139: reeksen en functies in meetregels: `=SUM([R1.L]:[R3.L])`, ook MIN en
// MAX. Bewaard als begin en eind op id; alles daartussen telt mee.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  closeOpenBrackets,
  displayToFormula,
  evaluateReferenceFormula,
  formulaParts,
  formulaToDisplay,
  referenceProblems,
  referencedCellsInText,
  resolveMeasurementReferences,
  shrinkRanges,
  wouldCreateCycle,
  wrapRangeForInsert,
  type ReferenceContext,
} from '@/services/measurement/measurementRefs';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import { exportMeasurementLines } from '@/services/measurement/measurementLinesExchange';
import { buildBc3 } from '@/services/export/bc3Exporter';
import { useAppStore } from '@/state/appStore';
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

/** Drie wanden (4, 5 en 6 m), een tussentotaal, en een regel `s` voor de formule. */
function walls(extra: Partial<Record<'s', Partial<MeasurementLine>>> = {}): MeasurementLine[] {
  return [
    newMeasurementLine({ id: 'a', description: 'Noord', count: 1, length: 4 }),
    newMeasurementLine({ id: 'b', description: 'Oost', count: 1, length: 5 }),
    newMeasurementLine({ id: 't', subtotal: 'partial' }),
    newMeasurementLine({ id: 'c', description: 'Zuid', count: 1, length: 6 }),
    newMeasurementLine({ id: 's', description: 'Plint', count: 1, length: 0, ...extra.s }),
  ];
}

function budget(lines: MeasurementLine[]): CostItem[] {
  return [
    mkItem({ id: 'h', rowType: 'chapter', nr: '21' }),
    mkItem({ id: 'plaster', parentId: 'h', depth: 1, nr: '21.01', quantity: 20 }),
    mkItem({ id: 'skirting', parentId: 'h', depth: 1, nr: '21.02', quantity: 0, measurementLines: lines }),
  ];
}

const ctx = (items: CostItem[], decimal: ',' | '.' = ','): ReferenceContext => ({
  post: items.find((i) => i.id === 'skirting')!,
  items,
  codes: NL,
  decimal,
});
const cell = { lineId: 's', field: 'length' as const };
const skirting = (items: CostItem[]) => resolveMeasurementReferences(items).find((i) => i.id === 'skirting')!;
const lineS = (items: CostItem[]) => skirting(items).measurementLines!.find((l) => l.id === 's')!;

describe('een reeks typen en tonen', () => {
  const items = budget(walls());

  it('bewaart begin en eind op id; functienamen in hoofdletters, ook als ze klein getypt zijn', () => {
    expect(displayToFormula('=SUM([R1.L]:[R4.L])', ctx(items), cell)).toEqual({ formula: '=SUM({r:a:length}:{r:c:length})' });
    expect(displayToFormula('=sum([r1.l]:[r4.l])', ctx(items), cell)).toEqual({ formula: '=SUM({r:a:length}:{r:c:length})' });
    expect(displayToFormula('=max([R1.L]:[R2.L]) * 2', ctx(items), cell)).toEqual({ formula: '=MAX({r:a:length}:{r:b:length}) * 2' });
  });

  it('delen van een functie met ; of met een komma; een komma in een getal blijft een decimaalteken', () => {
    expect(displayToFormula('=SUM([R1.L];[R2.L];2,5)', ctx(items), cell)).toEqual({ formula: '=SUM({r:a:length};{r:b:length};2.5)' });
    expect(displayToFormula('=SUM([R1.L],[R2.L])', ctx(items), cell)).toEqual({ formula: '=SUM({r:a:length};{r:b:length})' });
    expect(displayToFormula('=SUM([R1.L],2.5)', ctx(items, '.'), cell)).toEqual({ formula: '=SUM({r:a:length};2.5)' });
  });

  it('toont de reeks met de regelnummers van nu en getallen in de taal', () => {
    const shown = formulaToDisplay('=SUM({r:a:length}:{r:c:length};2.5)', ctx(items));
    expect(shown).toBe('=SUM([R1.L]:[R4.L];2,5)');
    // En weer terug: hetzelfde.
    expect(displayToFormula(shown, ctx(items), cell)).toEqual({ formula: '=SUM({r:a:length}:{r:c:length};2.5)' });
  });

  it('weigert een onbekende functie, een reeks buiten een functie en een post in een reeks', () => {
    expect(displayToFormula('=AVERAGE([R1.L]:[R2.L])', ctx(items), cell)).toEqual({ error: 'invalid' });
    expect(displayToFormula('=[R1.L]:[R2.L]', ctx(items), cell)).toEqual({ error: 'invalid' });
    expect(displayToFormula('=SUM([R1.L]:[21.01])', ctx(items), cell)).toEqual({ error: 'invalid' });
    expect(displayToFormula('=SUM([R1.L];)', ctx(items), cell)).toEqual({ error: 'invalid' });
    expect(displayToFormula('=SUM([R1.L]2)', ctx(items), cell)).toEqual({ error: 'invalid' });
    expect(displayToFormula('=SUM([R1.L]:[R2.L]', ctx(items), cell)).toEqual({ error: 'invalid' });
  });

  it('een tussentotaal als begin of eind bestaat niet', () => {
    expect(displayToFormula('=SUM([R1.L]:[R3.L])', ctx(items), cell)).toEqual({ error: 'unknown', ref: '[R3.L]' });
  });

  it('formulaParts geeft de reeks als één deel, losse verwijzingen apart', () => {
    expect(formulaParts('=SUM({r:a:length}:{r:c:length})+{p:plaster}*{r:b:count}')).toEqual([
      { kind: 'range', range: { from: { lineId: 'a', field: 'length' }, to: { lineId: 'c', field: 'length' } } },
      { kind: 'single', target: { kind: 'post', itemId: 'plaster' } },
      { kind: 'single', target: { kind: 'line', lineId: 'b', field: 'count' } },
    ]);
  });

  it('tijdens het typen worden alle vakken van de reeks omlijnd, zonder het tussentotaal', () => {
    const lines = walls();
    expect([...referencedCellsInText('=SUM([R1.L]:[R4.L])', lines, NL)].sort()).toEqual(['a:length', 'b:length', 'c:length']);
    expect([...referencedCellsInText('=SUM([R2.A]:[R1.L])+[R4.L]', lines, NL)].sort())
      .toEqual(['a:count', 'a:length', 'b:count', 'b:length', 'c:length']);
  });
});

describe('rekenen met een reeks', () => {
  it('SUM telt alles tussen begin en eind, zonder tussentotaal; de hoeveelheid volgt', () => {
    const items = budget(walls({ s: { formulas: { length: '=SUM({r:a:length}:{r:c:length})' } } }));
    expect(lineS(items).length).toBe(15);
    expect(skirting(items).quantity).toBe(4 + 5 + 6 + 15);
  });

  it('MIN en MAX slaan lege vakken over; zonder getallen is het 0', () => {
    const lines = walls({ s: { formulas: { length: '=MIN({r:a:width}:{r:c:length})' } } });
    expect(lineS(budget(lines)).length).toBe(4);
    const max = walls({ s: { formulas: { length: '=MAX({r:a:length}:{r:c:length})*2' } } });
    expect(lineS(budget(max)).length).toBe(12);
    const empty = walls({ s: { formulas: { length: '=MAX({r:a:width}:{r:c:width})' } } });
    expect(lineS(budget(empty)).length).toBe(0);
  });

  it('een blok over kolommen heen: aantal en lengte van regel 1 en 2', () => {
    const items = budget(walls({ s: { formulas: { length: '=SUM({r:a:count}:{r:b:length})' } } }));
    expect(lineS(items).length).toBe(1 + 4 + 1 + 5);
  });

  it('een vak in de reeks dat zelf een verwijzing heeft, rekent mee met zijn uitkomst', () => {
    const lines = walls({ s: { formulas: { length: '=SUM({r:a:length}:{r:b:length})' } } });
    lines[1] = { ...lines[1], formulas: { length: '={p:plaster}' } };
    expect(lineS(budget(lines)).length).toBe(4 + 20);
  });

  it('zonder rangeValues tellen begin en eind (voor het controleren van de vorm)', () => {
    expect(evaluateReferenceFormula('=SUM({r:a:length}:{r:c:length})', () => 3)).toBe(6);
  });
});

describe('regels erbij, weg of verplaatst', () => {
  const formula = '=SUM({r:a:length}:{r:c:length})';

  it('een regel tussen begin en eind telt mee', () => {
    const lines = walls({ s: { formulas: { length: formula } } });
    lines.splice(1, 0, newMeasurementLine({ id: 'n', count: 1, length: 10 }));
    expect(lineS(budget(lines)).length).toBe(25);
  });

  it('een regel ná het eind telt niet mee, zoals in Excel', () => {
    const lines = walls({ s: { formulas: { length: formula } } });
    lines.splice(4, 0, newMeasurementLine({ id: 'n', count: 1, length: 10 }));
    expect(lineS(budget(lines)).length).toBe(15);
  });

  it('verplaatst: wat nu tussen begin en eind staat telt mee', () => {
    const lines = walls({ s: { formulas: { length: formula } } });
    // Oost (5) naar onderen, buiten de reeks; de reeks is nog Noord t/m Zuid.
    const moved = [lines[0], lines[2], lines[3], lines[1], lines[4]];
    expect(lineS(budget(moved)).length).toBe(10);
    // Eind boven begin: de reeks geldt nog steeds, andersom.
    const flipped = [lines[3], lines[1], lines[0], lines[2], lines[4]];
    expect(lineS(budget(flipped)).length).toBe(15);
  });

  it('een tussenregel weg: hij valt eruit', () => {
    const old = walls({ s: { formulas: { length: formula } } });
    const lines = shrinkRanges(old, old.filter((l) => l.id !== 'b'));
    expect(lines.find((l) => l.id === 's')!.formulas!.length).toBe(formula);
    expect(lineS(budget(lines)).length).toBe(10);
  });

  it('begin of eind weg: de reeks krimpt naar de regel ernaast', () => {
    const old = walls({ s: { formulas: { length: formula } } });
    const noStart = shrinkRanges(old, old.filter((l) => l.id !== 'a'));
    expect(noStart.find((l) => l.id === 's')!.formulas!.length).toBe('=SUM({r:b:length}:{r:c:length})');
    const noEnd = shrinkRanges(old, old.filter((l) => l.id !== 'c'));
    // Het tussentotaal wordt overgeslagen: het eind wordt Oost.
    expect(noEnd.find((l) => l.id === 's')!.formulas!.length).toBe('=SUM({r:a:length}:{r:b:length})');
    expect(lineS(budget(noEnd)).length).toBe(9);
  });

  it('de hele reeks weg: het vak houdt zijn laatste waarde, met een melding', () => {
    const old = walls({ s: { length: 15, formulas: { length: formula } } });
    const lines = shrinkRanges(old, old.filter((l) => l.id === 's' || l.id === 't'));
    expect(lines.find((l) => l.id === 's')!.formulas!.length).toBe(formula);
    const items = budget(lines);
    expect(lineS(items).length).toBe(15);
    expect(referenceProblems(items.find((i) => i.id === 'skirting')!, items).get('s:length')).toBe('missing');
  });

  it('zonder weggehaalde regels verandert er niets', () => {
    const old = walls({ s: { formulas: { length: formula } } });
    const same = [...old];
    expect(shrinkRanges(old, same)).toBe(same);
  });
});

describe('kringen', () => {
  it('een reeks met het vak zelf erin is een kring', () => {
    const lines = walls({ s: { formulas: { length: '=SUM({r:a:length}:{r:s:length})' } } });
    expect(wouldCreateCycle(budget(walls()), 'skirting', lines, 's', 'length')).toBe(true);
  });

  it('een reeks met een vak dat naar dit vak verwijst is ook een kring', () => {
    const lines = walls({ s: { formulas: { length: '=SUM({r:a:length}:{r:b:length})' } } });
    lines[0] = { ...lines[0], formulas: { length: '={r:s:length}' } };
    expect(wouldCreateCycle(budget(walls()), 'skirting', lines, 's', 'length')).toBe(true);
  });

  it('een kring uit een bestand van buiten houdt de laatste waarde, en blijft staan', () => {
    const lines = walls({ s: { length: 7, formulas: { length: '=SUM({r:a:length}:{r:s:length})' } } });
    const items = budget(lines);
    expect(lineS(items).length).toBe(7);
    expect(referenceProblems(items.find((i) => i.id === 'skirting')!, items).get('s:length')).toBe('cycle');
  });
});

describe('na de review', () => {
  const items = budget(walls());

  it('spaties rond de dubbele punt: dezelfde reeks, ook voor de kring en het krimpen', () => {
    const parsed = displayToFormula('=SUM([R1.L] : [R4.L])', ctx(items), cell);
    expect(parsed).toEqual({ formula: '=SUM({r:a:length}:{r:c:length})' });
    // In R2.L getypt is dat een kring.
    const lines = walls();
    lines[1] = { ...lines[1], formulas: { length: '=SUM({r:a:length} : {r:c:length})' } };
    expect(wouldCreateCycle(items, 'skirting', lines, 'b', 'length')).toBe(true);
    // Een bewaarde formule met spaties (een bestand van buiten) krimpt ook.
    const old = walls({ s: { formulas: { length: '=SUM({r:a:length} : {r:c:length})' } } });
    const shrunk = shrinkRanges(old, old.filter((l) => l.id !== 'a'));
    expect(shrunk.find((l) => l.id === 's')!.formulas!.length).toBe('=SUM({r:b:length}:{r:c:length})');
  });

  it('Engels: een komma in een functie scheidt de delen, ook tussen getallen', () => {
    expect(displayToFormula('=MAX([R1.L],0,5)', ctx(items, '.'), cell)).toEqual({ formula: '=MAX({r:a:length};0;5)' });
    expect(displayToFormula('=SUM([R1.L],100,200)', ctx(items, '.'), cell)).toEqual({ formula: '=SUM({r:a:length};100;200)' });
    // Buiten een functie blijft een komma wat hij was.
    expect(displayToFormula('=([R1.L],5)*2', ctx(items, '.'), cell)).toEqual({ error: 'invalid' });
    expect(displayToFormula('=[R1.L]*1,000', ctx(items, '.'), cell)).toEqual({ formula: '={r:a:length}*1000' });
  });

  it('Nederlands: ",5" is nog steeds 0,5, zoals vóór #139', () => {
    expect(displayToFormula('=[R1.L]*,5', ctx(items), cell)).toEqual({ formula: '={r:a:length}*0.5' });
    expect(displayToFormula('=SUM([R1.L];,5)', ctx(items), cell)).toEqual({ formula: '=SUM({r:a:length};0.5)' });
  });

  it('een wiskundig minteken of richtingsteken (andere talen, plakken) rekent gewoon', () => {
    expect(displayToFormula('=[R1.L]−‏1', ctx(items), cell)).toEqual({ formula: '={r:a:length}-1' });
    expect(evaluateReferenceFormula('={r:a:length}−1', () => 5)).toBe(4);
  });

  it('delen door 0 in een deel van MIN of MAX geeft geen uitkomst', () => {
    expect(evaluateReferenceFormula('=MIN({r:a:length}/{r:b:length};5)', (t) => (t.kind === 'line' && t.lineId === 'b' ? 0 : 3))).toBeNull();
  });
});

describe('= en slepen, en Enter sluit de haakjes (#139)', () => {
  it('een reeks buiten een functie komt in SUM; binnen een functie niet', () => {
    expect(wrapRangeForInsert('=', '[R1.L]:[R3.L]')).toBe('SUM([R1.L]:[R3.L])');
    expect(wrapRangeForInsert('=2*(', '[R1.L]:[R3.L]')).toBe('SUM([R1.L]:[R3.L])');
    expect(wrapRangeForInsert('=SUM(', '[R1.L]:[R3.L]')).toBe('[R1.L]:[R3.L]');
    expect(wrapRangeForInsert('=max([R1.L]; ', '[R2.L]:[R3.L]')).toBe('[R2.L]:[R3.L]');
    // Een gesloten functie ervoor telt niet: daarna staat de cursor er weer buiten.
    expect(wrapRangeForInsert('=SUM([R1.L]:[R2.L])+', '[R3.L]:[R4.L]')).toBe('SUM([R3.L]:[R4.L])');
    // Binnen gewone haakjes in een functie: nog steeds in de functie.
    expect(wrapRangeForInsert('=SUM((', '[R1.L]:[R3.L]')).toBe('SUM([R1.L]:[R3.L])');
    // Een losse verwijzing blijft zoals hij is.
    expect(wrapRangeForInsert('=', '[R1.L]')).toBe('[R1.L]');
  });

  it('alleen ontbrekende sluithaakjes aan het eind worden aangevuld', () => {
    expect(closeOpenBrackets('=SUM([R1.L]:[R3.L]')).toBe('=SUM([R1.L]:[R3.L])');
    expect(closeOpenBrackets('=2*(MAX([R1.L];3 ')).toBe('=2*(MAX([R1.L];3))');
    expect(closeOpenBrackets('=SUM([R1.L])')).toBe('=SUM([R1.L])');
    // Iets anders mis: niets aanvullen.
    expect(closeOpenBrackets('=SUM([R1.L]))')).toBe('=SUM([R1.L]))');
    expect(closeOpenBrackets('=SUM([R1.L')).toBe('=SUM([R1.L');
    // Geen formule: niets.
    expect(closeOpenBrackets('(2')).toBe('(2');
  });
});

describe('door de app heen', () => {
  const s = () => useAppStore.getState();
  const initial = useAppStore.getState();
  const post = () => s().items.find((i) => i.id === 'skirting')!;

  beforeEach(() => {
    useAppStore.setState(initial, true);
    s().setItems(budget([]));
    s().setMeasurementLines('skirting', walls({ s: { formulas: { length: '=SUM({r:a:length}:{r:c:length})' } } }));
  });

  it('een eindregel weghalen in de store laat de reeks krimpen, en de som klopt', () => {
    expect(post().quantity).toBe(30);
    s().pushHistory(s().items, 'weg');
    s().setMeasurementLines('skirting', post().measurementLines!.filter((l) => l.id !== 'c'));
    expect(post().measurementLines!.find((l) => l.id === 's')!.formulas!.length).toBe('=SUM({r:a:length}:{r:b:length})');
    expect(post().quantity).toBe(4 + 5 + 9);
    // Ongedaan maken zet de regel en de reeks terug.
    const before = s().undo();
    s().setItems(before!);
    expect(post().measurementLines!.find((l) => l.id === 's')!.formulas!.length).toBe('=SUM({r:a:length}:{r:c:length})');
    expect(post().quantity).toBe(30);
  });

  it('IFC en BC3 krijgen alleen het getal', () => {
    const exported = exportMeasurementLines(post().measurementLines!);
    expect(exported[4].length).toBe(15);
    expect(exported[4].formulas).toBeUndefined();
    const bc3 = buildBc3(s().schedule, s().items);
    expect(bc3).not.toMatch(/\{[rp]:|SUM\(/);
    expect(bc3).toContain('\\Plint\\1\\15\\');
  });
});
