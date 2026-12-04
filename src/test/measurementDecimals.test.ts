// #139: decimalen van de afmetingenstaat per project. Rekenwerk, store
// (instelling wijzigen, ongedaan maken), opslaan en openen, BC3 en afdruk.
import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import {
  applyMeasurementDecimals,
  lineValue,
  measurementDecimalsOf,
  measurementDisplayDecimals,
  measurementSum,
  newMeasurementLine,
  normalizeMeasurementDecimals,
  quantityMatchesLines,
  subtotalValue,
} from '@/services/measurement/measurementLines';
import { buildMeasurementSheet } from '@/services/measurement/measurementSheet';
import { measurementFormatters } from '@/services/print/measurementSheetHtml';
import { exportMeasurementLines } from '@/services/measurement/measurementLinesExchange';
import { recalculateItems } from '@/services/calculation/calculator';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { serializeProject, deserializeProject } from '@/services/file/fileService';
import { buildBc3 } from '@/services/export/bc3Exporter';
import { importBc3 } from '@/services/importers/bc3Importer';
import type { CostItem, MeasurementLine } from '@/types/costModel';

const s = () => useAppStore.getState();
const initial = useAppStore.getState();
const byId = (id: string) => s().items.find((i) => i.id === id)!;
const line = (partial: Partial<MeasurementLine>) => newMeasurementLine(partial);

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'm²', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'begrotingspost', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

/** 2 × 3,3333 = 6,6666: op 3 decimalen 6,667, op 2 decimalen 6,67, op 0 decimalen 7. */
const ODD = () => line({ id: 'odd', count: 2, length: 3.3333 });

describe('rekenen met decimalen', () => {
  it('zonder instelling precies als vroeger: 3 decimalen', () => {
    expect(measurementDecimalsOf({})).toBe(3);
    expect(measurementDecimalsOf(undefined)).toBe(3);
    expect(lineValue(ODD())).toBe(6.667);
    expect(measurementSum([ODD(), ODD()])).toBe(13.334);
  });

  it('de uitkomst per regel en de som volgen de instelling', () => {
    expect(lineValue(ODD(), 2)).toBe(6.67);
    expect(lineValue(ODD(), 0)).toBe(7);
    expect(lineValue(ODD(), 5)).toBe(6.6666);
    expect(measurementSum([ODD(), ODD()], 2)).toBe(13.34);
    expect(measurementSum([ODD(), ODD()], 0)).toBe(14);
    // Regelformule ook
    expect(lineValue(line({ count: 1, length: 2, width: 1.255, expression: 'a*b*c/2' }), 2)).toBe(1.26);
  });

  it('een los getypt getal blijft zoals getypt, ook in de som', () => {
    expect(lineValue(line({ length: 1.255 }), 2)).toBe(1.255);
    expect(measurementSum([line({ length: 1.255 }), line({ length: 2 })], 2)).toBe(3.255);
    // Eén kale letter als formule: dat vak zelf
    expect(lineValue(line({ length: 1.255, expression: 'b' }), 0)).toBe(1.255);
  });

  it('tussentotalen volgen de instelling', () => {
    const lines = [ODD(), line({ subtotal: 'partial' })];
    expect(subtotalValue(lines, 1, 2)).toBe(6.67);
    expect(subtotalValue(lines, 1)).toBe(6.667);
  });

  it('ongeldige instellingen vallen terug op 3', () => {
    for (const bad of [-1, 7, 2.5, NaN, '2', null]) expect(normalizeMeasurementDecimals(bad)).toBe(3);
    for (const ok of [0, 1, 6]) expect(normalizeMeasurementDecimals(ok)).toBe(ok);
  });

  it('bij 0 decimalen geldt 10,4 niet als de som 10', () => {
    const lines = [line({ count: 2, length: 5 })];
    expect(quantityMatchesLines({ quantity: 10, measurementLines: lines }, 0)).toBe(true);
    expect(quantityMatchesLines({ quantity: 10.4, measurementLines: lines }, 0)).toBe(false);
  });

  it('weergave: minstens 2 decimalen (minder bij 0 of 1), hoogstens 3 of meer', () => {
    expect(measurementDisplayDecimals(3)).toEqual({ min: 2, max: 3 });
    expect(measurementDisplayDecimals(0)).toEqual({ min: 0, max: 3 });
    expect(measurementDisplayDecimals(5)).toEqual({ min: 2, max: 5 });
  });
});

describe('applyMeasurementDecimals', () => {
  const items = () => [
    mkItem({ id: 'p', quantity: 6.667, measurementLines: [ODD()] }),
    mkItem({ id: 'r', parentId: 'p', rowType: 'regel', quantity: 6.667 }),
    mkItem({ id: 'r2', parentId: 'p', rowType: 'regel', quantity: 1 }),
    // Wijkt al af (bestand van buiten): blijft staan
    mkItem({ id: 'x', quantity: 99, measurementLines: [ODD()] }),
  ];

  it('posten die de som waren krijgen de nieuwe som; volgende middelen gaan mee', () => {
    const out = applyMeasurementDecimals(items(), 3, 2);
    const get = (id: string) => out.find((i) => i.id === id)!;
    expect(get('p').quantity).toBe(6.67);
    expect(get('r').quantity).toBe(6.67);
    expect(get('r2').quantity).toBe(1);
    expect(get('x').quantity).toBe(99);
  });

  it('niets te doen: dezelfde lijst', () => {
    const list = items();
    expect(applyMeasurementDecimals(list, 3, 3)).toBe(list);
  });
});

describe('instelling in de store', () => {
  beforeEach(() => {
    useAppStore.setState(initial, true);
    s().setItems([
      mkItem({ id: 'h', rowType: 'chapter', code: '21' }),
      mkItem({ id: 'p', parentId: 'h', depth: 1, quantity: 1 }),
      mkItem({ id: 'p-r', parentId: 'p', depth: 2, rowType: 'regel', quantity: 1, normUnitPrice: 10 }),
    ]);
    s().setMeasurementLines('p', [ODD()]);
  });

  it('een andere instelling rekent meteen door, met een regel in de historie', () => {
    expect(byId('p').quantity).toBe(6.667);
    s().setSchedule({ measurementDecimals: 2 });
    expect(byId('p').quantity).toBe(6.67);
    expect(byId('p-r').quantity).toBe(6.67);
    expect(byId('p').total).toBeCloseTo(66.7, 6);
    // Binnen 2 minuten voegt de historie wijzigingen van hetzelfde veld samen (oude waarde = de eerste).
    expect(byId('p').history!.slice(-1)[0]).toMatchObject({ field: 'quantity', newValue: 6.67 });
  });

  it('nieuwe meetregels rekenen met de instelling', () => {
    s().setSchedule({ measurementDecimals: 0 });
    s().setMeasurementLines('p', [ODD(), ODD()]);
    expect(byId('p').quantity).toBe(14);
  });

  it('één keer ongedaan maken zet instelling en hoeveelheden terug, opnieuw weer vooruit', () => {
    s().pushHistory(s().items, 'decimalen', undefined, { measurementDecimals: s().schedule.measurementDecimals ?? null });
    s().setSchedule({ measurementDecimals: 2 });
    s().setItems(s().undo()!);
    expect(s().schedule.measurementDecimals).toBeUndefined();
    expect(byId('p').quantity).toBe(6.667);
    expect(byId('p-r').quantity).toBe(6.667);
    s().setItems(s().redo()!);
    expect(s().schedule.measurementDecimals).toBe(2);
    expect(byId('p').quantity).toBe(6.67);
  });

  it('een post met een verwijzing houdt de decimalen bij een bewerking elders', () => {
    s().setItems([
      ...s().items,
      mkItem({ id: 'q', parentId: 'h', depth: 1, quantity: 1 }),
    ]);
    s().setMeasurementLines('q', [line({ id: 'qa', count: 2, length: 1, formulas: { length: '={p:p}/3' } })]);
    s().setSchedule({ measurementDecimals: 2 });
    // 2 × (6,67 / 3) = 4,4466… → 4,45
    expect(byId('q').quantity).toBe(4.45);
    // De historie krijgt de eindwaarde, na het doorrekenen van de verwijzing (review #139).
    expect(byId('q').history!.slice(-1)[0]).toMatchObject({ field: 'quantity', newValue: 4.45 });
    s().updateItem('h', 'description', 'iets anders');
    expect(byId('q').quantity).toBe(4.45);
  });
});

describe('opslaan, openen, BC3, afdruk', () => {
  beforeEach(() => {
    useAppStore.setState(initial, true);
    s().setItems([
      mkItem({ id: 'h', rowType: 'chapter', code: '21' }),
      mkItem({ id: 'p', parentId: 'h', depth: 1, code: '21.1', description: 'Wand', quantity: 1 }),
    ]);
    s().setMeasurementLines('p', [ODD()]);
  });

  it('een oud bestand zonder instelling rekent als vanouds en blijft zonder instelling', () => {
    const file = deserializeProject(serializeProject(s().schedule, s().items));
    expect(file.schedule.measurementDecimals).toBeUndefined();
    expect(file.items.find((i) => i.id === 'p')!.quantity).toBe(6.667);
  });

  it('de instelling gaat mee in het bestand', () => {
    s().setSchedule({ measurementDecimals: 2 });
    const file = deserializeProject(serializeProject(s().schedule, s().items));
    expect(file.schedule.measurementDecimals).toBe(2);
    expect(file.items.find((i) => i.id === 'p')!.quantity).toBe(6.67);
    s().setSchedule(file.schedule);
    s().setItems(file.items);
    s().setMeasurementLines('p', [ODD(), ODD()]);
    expect(byId('p').quantity).toBe(13.34);
  });

  it('BC3 zonder instelling: geen ~K, zoals voorheen', () => {
    expect(buildBc3(s().schedule, s().items)).not.toMatch(/^~K/m);
  });

  it('BC3 met instelling: de decimalen als DS in ~K', () => {
    s().setSchedule({ measurementDecimals: 2 });
    expect(buildBc3(s().schedule, s().items)).toContain('~K|-9\\-9\\2\\-9\\2\\2\\2\\2\\EUR\\|');
    s().setSchedule({ measurementDecimals: 4, currency: 'USD' });
    expect(buildBc3(s().schedule, s().items)).toContain('~K|-9\\-9\\4\\-9\\2\\2\\2\\2\\USD\\|');
  });

  it('BC3 met prijsafronding: DS naast de afronding; zonder instelling -9 zoals voorheen', () => {
    s().setSchedule({ priceRounding: { line: 2, unitPrice: 2, total: 2 } });
    expect(buildBc3(s().schedule, s().items)).toContain('~K|-9\\-9\\-9\\-9\\2\\2\\2\\2\\EUR\\|');
    s().setSchedule({ measurementDecimals: 1 });
    expect(buildBc3(s().schedule, s().items)).toContain('~K|-9\\-9\\1\\-9\\2\\2\\2\\2\\EUR\\|');
  });

  it('BC3 ~M schrijft de hoeveelheid volgens de instelling', () => {
    s().setSchedule({ measurementDecimals: 2 });
    expect(buildBc3(s().schedule, s().items)).toMatch(/~M\|[^|]*\|[^|]*\|6\.67\|/);
  });

  it('BC3-import leest DS: som op 2 decimalen, heen en terug dezelfde waarde', () => {
    s().setSchedule({ measurementDecimals: 2 });
    const res = importBc3(buildBc3(s().schedule, s().items));
    expect(res.schedule.measurementDecimals).toBe(2);
    const post = res.items.find((i) => i.description === 'Wand')!;
    expect(post.quantity).toBe(6.67);
    expect(post.measurementLines).toHaveLength(1);
    // Geopend in de app: de som volgt 2 decimalen.
    useAppStore.setState(initial, true);
    s().setSchedule(res.schedule);
    s().setItems(res.items);
    s().setMeasurementLines(post.id, [ODD(), ODD()]);
    expect(byId(post.id).quantity).toBe(13.34);
    // En weer naar BC3: dezelfde DS, en ingelezen weer dezelfde waarde.
    const again = importBc3(buildBc3(s().schedule, s().items));
    expect(again.schedule.measurementDecimals).toBe(2);
    expect(again.items.find((i) => i.description === 'Wand')!.quantity).toBe(13.34);
  });

  it('BC3-import zonder DS, met -9, met de standaard 3 of buiten 0–6: geen instelling, rekent als voorheen', () => {
    const base = buildBc3(s().schedule, s().items);
    expect(base).not.toMatch(/^~K/m);
    const withK = (k: string) => base.replace(/\r\n/, `\r\n${k}\r\n`);
    for (const text of [
      base,
      withK(String.raw`~K|-9\-9\-9\-9\2\2\2\2\EUR\|`),
      withK(String.raw`~K|2\2\3\3\2\2\2\2\EUR\|`),
      withK(String.raw`~K|-9\-9\8\-9\2\2\2\2\EUR\|`),
      // CYPE zet de percentages van veld 2 soms in veld 1: de 6 is BI, geen DS.
      withK(String.raw`~K|0\13\6\\21|`),
    ]) {
      const res = importBc3(text);
      expect(res.schedule.measurementDecimals).toBeUndefined();
      expect(res.items.find((i) => i.description === 'Wand')!.quantity).toBe(6.667);
    }
  });

  it('BC3-import: DS uit veld 3 gaat vóór veld 1 (zoals de specificatie zegt)', () => {
    const base = buildBc3(s().schedule, s().items);
    const k = String.raw`~K|-9\-9\2\-9\2\2\2\2\EUR\|0\0\0\0\0|2\2\\2\2\\2\2\2\2\2\4\2\2\EUR\|`;
    expect(importBc3(base.replace(/\r\n/, `\r\n${k}\r\n`)).schedule.measurementDecimals).toBe(4);
  });

  it('afdruk: uitkomsten en som volgens de instelling, met genoeg decimalen', () => {
    const sheet = buildMeasurementSheet(s().items, 5);
    const post = sheet.find((e) => e.kind === 'post')!;
    if (post.kind !== 'post') throw new Error('geen post');
    expect(post.decimals).toBe(5);
    expect(post.lines[0].value).toBe(6.6666);
    expect(post.sum).toBe(6.6666);
    expect(post.quantityMatches).toBe(false); // de post staat nog op 3 decimalen
    expect(measurementFormatters('nl-NL', 5).measure(6.6666)).toBe('6,6666');
    expect(measurementFormatters('nl-NL', 0).measure(7)).toBe('7');
    expect(measurementFormatters('nl-NL').measure(7)).toBe('7,00');
  });

  it('IFC-uitwisseling: de uitkomst per regel volgens de instelling', () => {
    expect(exportMeasurementLines([ODD()], 2)[0].value).toBe(6.67);
    expect(exportMeasurementLines([ODD()])[0].value).toBe(6.667);
  });

  it('recalculateItems en de variant-totalen geven de decimalen door', () => {
    const items = [
      mkItem({ id: 'a', quantity: 6.67, measurementLines: [ODD()] }),
      mkItem({ id: 'b', quantity: 1, measurementLines: [line({ id: 'ba', count: 1, formulas: { count: '={p:a}' } })] }),
    ];
    expect(recalculateItems(items, undefined, null, 2).find((i) => i.id === 'b')!.quantity).toBe(6.67);
    const scope = { branchesEnabled: false, activeBranchId: undefined, branches: [], priceRounding: null, measurementDecimals: 2 };
    expect(variantCalculatedItems(items, scope)).toBe(items); // geen variant: ongewijzigd
  });
});
