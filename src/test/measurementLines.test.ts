// Issue #96: meetregels (aantal × lengte × breedte × hoogte) onder een post.
// De hoeveelheid van de post is hun som; de middelen eronder schalen mee;
// zelf een andere hoeveelheid invullen haalt de regels weg; BC3 neemt ze
// mee in beide richtingen.
import { beforeEach, describe, expect, it } from 'vitest';
import { detectPasteDecimal, followsPostQuantity, isClipboardBlock, lineValue, measurementSum, newMeasurementLine, parseClipboardBlock, pasteIntoMeasurementLines, quantityMatchesLines, subtotalValue } from '@/services/measurement/measurementLines';
import { importBc3 } from '@/services/importers/bc3Importer';
import { buildBc3Bytes, buildBc3 } from '@/services/export/bc3Exporter';
import { importBc3File } from '@/services/importers/bc3Importer';
import { recalculateItems } from '@/services/calculation/calculator';
import { makeCostItem } from '@/services/importers/core';
import { useAppStore } from '@/state/appStore';
import { getQuantityOrigin } from '@/services/quantity/quantityOrigin';
import type { CostItem, CostSchedule } from '@/types/costModel';

const line = (count: number | null, length: number | null = null, width: number | null = null, height: number | null = null, description = '') =>
  newMeasurementLine({ count, length, width, height, description });

describe('rekenen met meetregels', () => {
  it('een regelformule (#45) vervangt het product; lege vakken tellen als 0', () => {
    expect(lineValue({ ...line(2, 3), expression: 'a*b/2' })).toBe(3);
    expect(lineValue({ ...line(0.5, 2), expression: 'p*a^2*b' })).toBe(1.571);
    expect(lineValue({ ...line(null), expression: 'a*b' })).toBe(0);
    // Deling door een leeg vak: de regel telt als 0.
    expect(lineValue({ ...line(1), expression: 'a/b' })).toBe(0);
    expect(measurementSum([line(2, 10), { ...line(2, 3), expression: 'a*b/2' }])).toBe(23);
    // Eén kale letter: het vak zoals getypt, niet afgerond (zoals een regel met één vak).
    expect(lineValue({ ...line(10.12345), expression: 'a' })).toBe(10.12345);
  });

  it('rondt elke regel en de som half-up af op 3 decimalen, zoals DS in BC3', () => {
    expect(lineValue(line(3, 1.3333, null, 1.3333))).toBe(5.333);
    expect(lineValue(line(1, 0.0005))).toBe(0.001);
    expect(lineValue(line(-1, 0.0005))).toBe(-0.001);
    expect(measurementSum([line(0.1), line(0.2)])).toBe(0.3);
    expect(measurementSum([line(3, 1.3333, null, 1.3333), line(3, 1.3333, null, 1.3333)])).toBe(10.666);
  });

  it('een regel met één vak houdt de getypte precisie; de som verliest niets', () => {
    expect(lineValue(line(10.12345))).toBe(10.12345);
    expect(measurementSum([line(10.12345), line(0.00001)])).toBe(10.12346);
    expect(measurementSum([line(0.1), line(0.2)])).toBe(0.3);
  });

  it('ziet of de hoeveelheid de som van de regels is', () => {
    const lines = [line(2, 10, null, 3)];
    expect(quantityMatchesLines({ quantity: 60, measurementLines: lines })).toBe(true);
    expect(quantityMatchesLines({ quantity: 60.0004, measurementLines: lines })).toBe(true);
    expect(quantityMatchesLines({ quantity: 61, measurementLines: lines })).toBe(false);
    expect(quantityMatchesLines({ quantity: 5, measurementLines: undefined })).toBe(true);
  });

  it('vermenigvuldigt de ingevulde vakken; lege vakken tellen niet mee', () => {
    expect(lineValue(line(1, 10, null, 3))).toBe(30);
    expect(lineValue(line(4, 12, 0.8, 0.6))).toBeCloseTo(23.04, 10);
    expect(lineValue(line(null, 7.4))).toBe(7.4);
  });

  it('een regel met alleen een omschrijving is 0', () => {
    expect(lineValue(newMeasurementLine({ description: 'Fachada' }))).toBe(0);
  });

  it('een negatief aantal trekt af', () => {
    const lines = [line(1, 10, null, 3), line(-1, null, null, 8.04)];
    expect(measurementSum(lines)).toBeCloseTo(21.96, 10);
  });

  it('tussentotalen tellen niet mee en tonen de som sinds het vorige (of vanaf het begin)', () => {
    const lines = [
      line(2), line(3),
      newMeasurementLine({ subtotal: 'partial' }),
      line(10),
      newMeasurementLine({ subtotal: 'partial' }),
      newMeasurementLine({ subtotal: 'cumulative' }),
    ];
    expect(measurementSum(lines)).toBe(15);
    expect(subtotalValue(lines, 2)).toBe(5);
    expect(subtotalValue(lines, 4)).toBe(10);
    expect(subtotalValue(lines, 5)).toBe(15);
  });
});

describe('store: setMeasurementLines', () => {
  const s = () => useAppStore.getState();
  const item = (id: string) => s().items.find((i) => i.id === id)!;

  beforeEach(() => {
    const post = makeCostItem({ id: 'p', rowType: 'begrotingspost', code: '01.01', description: 'Fábrica', unit: 'm²', quantity: 96 });
    const r1 = makeCostItem({ id: 'r1', rowType: 'regel', parentId: 'p', quantity: 96, normQuantity: 0.25, normFactor: 1, normUnitPrice: 20, resourceType: 'arbeid' });
    const r2 = makeCostItem({ id: 'r2', rowType: 'regel', parentId: 'p', quantity: 5, normQuantity: 1, normFactor: 1, normUnitPrice: 100, resourceType: 'materiaal' });
    useAppStore.setState({ items: recalculateItems([post, r1, r2]) } as never);
  });

  it('de hoeveelheid wordt de som en het totaal beweegt mee via de middelen', () => {
    const before = item('p').total;
    s().setMeasurementLines('p', [line(2, 10, null, 3, 'Fachada norte'), line(2, 7.4, null, 3), line(-1, null, null, 8.04)]);
    expect(item('p').quantity).toBeCloseTo(96.36, 10);
    expect(item('p').measurementLines).toHaveLength(3);
    // r1 volgde de post (96) en volgt nu de som; r2 had een eigen aantal.
    expect(item('r1').quantity).toBeCloseTo(96.36, 10);
    expect(item('r2').quantity).toBe(5);
    expect(item('p').total).toBeGreaterThan(before);
  });

  it('het teken "volgt de post" (#165) staat precies bij de regels die meegaan', () => {
    const follows = (id: string) => followsPostQuantity(item(id), item('p'));
    // Zonder meetregels gaat er niets mee, dus ook geen teken.
    expect(follows('r1')).toBe(false);
    s().setMeasurementLines('p', [line(96)]);
    expect(follows('r1')).toBe(true);
    expect(follows('r2')).toBe(false);
    const origin = getQuantityOrigin(item('r1'), { schedule: s().schedule, subSheets: [], items: s().items });
    expect(origin.source).toBe('post');
    expect(origin.label).toBe('01.01 Fábrica');
    // Zonder items in de context blijft het handmatig (oude aanroepen).
    expect(getQuantityOrigin(item('r1'), { schedule: s().schedule, subSheets: [] }).source).toBe('manual');
    // Wat het teken toont, gaat ook echt mee.
    s().setMeasurementLines('p', [line(100)]);
    expect(item('r1').quantity).toBe(100);
    expect(follows('r1')).toBe(true);
    // Een ander getal typen: geen teken meer, en hij gaat niet meer mee.
    s().updateItem('r1', 'quantity', 50);
    expect(follows('r1')).toBe(false);
    s().setMeasurementLines('p', [line(120)]);
    expect(item('r1').quantity).toBe(50);
    // Een gekoppelde hoeveelheid heeft zijn eigen bron.
    s().updateItem('r2', 'quantity', 120);
    expect(follows('r2')).toBe(true);
    s().updateItem('r2', 'excelLink', { filePath: 'x.xlsx', sheet: 'Blad1', cell: 'A1' });
    expect(follows('r2')).toBe(false);
  });

  it('een koppeling als bron van de hoeveelheid vervalt', () => {
    s().updateItem('p', 'excelLink', { filePath: 'x.xlsx', sheet: 'Blad1', cell: 'A1' });
    s().setMeasurementLines('p', [line(10)]);
    expect(item('p').excelLink).toBeNull();
    expect(item('p').quantityLink).toBeNull();
  });

  it('een koppeling zetten haalt de meetregels weg, ook bij dezelfde hoeveelheid', () => {
    s().setMeasurementLines('p', [line(96)]);
    s().updateItem('p', 'quantityLink', { source: 'pdf', measurementId: 'm1', kind: 'area' });
    expect(item('p').measurementLines).toBeUndefined();
    s().setMeasurementLines('p', [line(96)]);
    s().updateItem('p', 'excelLink', { filePath: 'x.xlsx', sheet: 'Blad1', cell: 'A1' });
    expect(item('p').measurementLines).toBeUndefined();
    // Een koppeling weghalen laat de regels juist staan.
    s().setMeasurementLines('p', [line(96)]);
    s().updateItem('p', 'excelLink', null);
    expect(item('p').measurementLines).toHaveLength(1);
  });

  it('vanaf een lege of 0-hoeveelheid schaalt geen middel mee', () => {
    const post = makeCostItem({ id: 'p', rowType: 'begrotingspost', code: '01.01', quantity: 0 });
    const zero = makeCostItem({ id: 'r0', rowType: 'regel', parentId: 'p', quantity: 0, normQuantity: 1, normFactor: 1, normUnitPrice: 10 });
    const empty = makeCostItem({ id: 're', rowType: 'regel', parentId: 'p', quantity: null, normQuantity: 1, normFactor: 1, normUnitPrice: 10 });
    useAppStore.setState({ items: recalculateItems([post, zero, empty]) } as never);
    s().setMeasurementLines('p', [line(5)]);
    expect(item('p').quantity).toBe(5);
    expect(item('r0').quantity).toBe(0);
    expect(item('re').quantity).toBeNull();
  });

  it('zelf een andere hoeveelheid invullen haalt de regels weg; dezelfde laat ze staan', () => {
    s().setMeasurementLines('p', [line(10), line(5)]);
    s().updateItem('p', 'quantity', 15);
    expect(item('p').measurementLines).toHaveLength(2);
    s().updateItem('p', 'quantity', 20);
    expect(item('p').measurementLines).toBeUndefined();
    expect(item('p').quantity).toBe(20);
  });

  it('beginnen bij een preciezere hoeveelheid verandert niets aan hoeveelheid of totaal', () => {
    useAppStore.setState({ items: recalculateItems(s().items.map((i) => (i.id === 'p' || i.id === 'r1' ? { ...i, quantity: 10.12345 } : i))) } as never);
    const before = item('p').total;
    s().setMeasurementLines('p', [line(10.12345)]);
    expect(item('p').quantity).toBe(10.12345);
    expect(item('r1').quantity).toBe(10.12345);
    expect(item('p').total).toBe(before);
  });

  it('precies de som intypen houdt de regels en neemt de som over', () => {
    s().setMeasurementLines('p', [line(10), line(5)]);
    useAppStore.setState({ items: s().items.map((i) => (i.id === 'p' ? { ...i, quantity: 15.004 } : i)) } as never);
    s().updateItem('p', 'quantity', 15);
    expect(item('p').measurementLines).toHaveLength(2);
    expect(item('p').quantity).toBe(15);
  });

  it('regels weghalen laat de hoeveelheid staan', () => {
    s().setMeasurementLines('p', [line(12)]);
    s().setMeasurementLines('p', null);
    expect(item('p').measurementLines).toBeUndefined();
    expect(item('p').quantity).toBe(12);
  });

  it('alle meetregels tegelijk in- en uitklappen', () => {
    s().setMeasurementLines('p', [line(96)]);
    s().setAllMeasurementLinesCollapsed(true);
    expect(item('p').measurementLinesCollapsed).toBe(true);
    expect(item('r1').measurementLinesCollapsed).toBeUndefined();
    s().setAllMeasurementLinesCollapsed(false);
    expect(item('p').measurementLinesCollapsed).toBe(false);
  });

  it('de herkomst van de hoeveelheid is "meetregels"; wijkt hij af, dan "different"', () => {
    s().setMeasurementLines('p', [line(10), line(5)]);
    const ctx = { schedule: s().schedule, subSheets: [], ifcQuantities: [] } as never;
    expect(getQuantityOrigin(item('p'), ctx)).toMatchObject({ source: 'measurement', status: 'linked', value: 15 });
    useAppStore.setState({ items: s().items.map((i) => (i.id === 'p' ? { ...i, quantity: 16 } : i)) } as never);
    expect(getQuantityOrigin(item('p'), ctx)).toMatchObject({ source: 'measurement', status: 'different', value: 15, currentValue: 16 });
  });

  it('alleen op (bewakings)posten', () => {
    s().setMeasurementLines('r1', [line(3)]);
    expect(item('r1').measurementLines).toBeUndefined();
  });
});

describe('BC3', () => {
  const header = '~V|SOFT|FIEBDC-3/2016|Test||ANSI|\r\n~K|\\2\\2\\3\\2\\2\\2\\2\\EUR\\|0|\r\n';
  const bc3 = (m: string) => header + [
    '~C|OBRA##||Obra|1000|',
    '~C|01#||Capítulo|1000|',
    '~C|01.01|m2|Fábrica|10|',
    '~D|OBRA##|01#\\1\\1\\|',
    '~D|01#|01.01\\1\\1\\|',
    m,
  ].join('\r\n') + '\r\n';
  const post = (r: { items: CostItem[] }) => r.items.find((i) => i.code === '01.01')!;

  it('neemt de meetregels over als ze samen de meting zijn', () => {
    const r = importBc3(bc3('~M|01#\\01.01|1\\1\\|96.36|\\Fachada norte\\2\\10\\\\3\\\\\\2\\7.4\\\\3\\\\A deducir huecos\\-1\\\\\\8.04\\|'));
    const p = post(r);
    expect(p.quantity).toBeCloseTo(96.36, 10);
    expect(p.measurementLines?.map((l) => [l.description, l.count, l.length, l.width, l.height])).toEqual([
      ['Fachada norte', 2, 10, null, 3],
      ['', 2, 7.4, null, 3],
      ['A deducir huecos', -1, null, null, 8.04],
    ]);
  });

  it('meer dan 8 regels: de post begint ingeklapt', () => {
    // Elke regel: TIPO\COMENTARIO\UNIDADES\LONGITUD\LATITUD\ALTURA\ met alleen Uds = 1.
    const many = Array.from({ length: 9 }, () => '\\\\1\\\\\\\\').join('');
    const r = importBc3(bc3(`~M|01#\\01.01|1\\1\\|9|${many}|`));
    expect(post(r).measurementLines).toHaveLength(9);
    expect(post(r).measurementLinesCollapsed).toBe(true);
    const few = importBc3(bc3('~M|01#\\01.01|1\\1\\|2|\\\\2\\\\\\\\|'));
    expect(post(few).measurementLinesCollapsed).toBeUndefined();
  });

  it('0 in een vak is "niet ingevuld" (pyCost schrijft 0 waar Presto leeg laat)', () => {
    const r = importBc3(bc3('~M|01#\\01.01|1\\1\\|210.25|\\\\1\\14.5\\14.5\\0\\|'));
    expect(post(r).measurementLines?.[0]).toMatchObject({ count: 1, length: 14.5, width: 14.5, height: null });
  });

  it('een echte 0 blijft 0 als alleen dat op het totaal uitkomt (eigen export, regel die niet meetelt)', () => {
    const r = importBc3(bc3(String.raw`~M|01#\01.01|1\1\|20|\a\2\10\\\\b\0\5\\\|`));
    expect(post(r).quantity).toBe(20);
    expect(post(r).measurementLines?.map((l) => [l.description, l.count, l.length])).toEqual([['a', 2, 10], ['b', 0, 5]]);
  });

  it('regels die niet op de meting uitkomen of een onleesbare formule hebben: alleen de hoeveelheid, met melding', () => {
    const off = importBc3(bc3('~M|01#\\01.01|1\\1\\|50|\\Muro\\1\\10\\\\3\\|'));
    expect(post(off).quantity).toBe(50);
    expect(post(off).measurementLines).toBeUndefined();
    expect(off.warnings.some((w) => w.includes('meetregels'))).toBe(true);

    // a*x: x bestaat niet.
    const unreadable = importBc3(bc3(String.raw`~M|01#\01.01|1\1\|30|3\a*x\1\10\\3\|`));
    expect(post(unreadable).quantity).toBe(30);
    expect(post(unreadable).measurementLines).toBeUndefined();
    // Een formule die wel te lezen is maar niet op het totaal uitkomt (a*b = 10, niet 30).
    const wrong = importBc3(bc3(String.raw`~M|01#\01.01|1\1\|30|3\a*b\1\10\\3\|`));
    expect(post(wrong).measurementLines).toBeUndefined();
  });

  it('formuleregel (type 3, #45): rekent met a/b/c/d en geldt voor de regels eronder, ook over een tussentotaal heen', () => {
    // 2·10·3/2 = 30; 1·4·2/2 = 4; tussentotaal; 1·2·2/2 = 2; nieuwe formule π·0,5²·2 = 1,571.
    const r = importBc3(bc3(String.raw`~M|01#\01.01|1\1\|37.571|3\a*b*d/2\2\10\\3\\Gevel\1\4\\2\1\\\\\\\\1\2\\2\3\p*a^2*b\0.5\2\\\|`));
    const p = post(r);
    expect(p.quantity).toBeCloseTo(37.571, 10);
    expect(p.measurementLines?.map((l) => [l.description, l.count, l.length, l.width, l.height, l.expression, l.subtotal])).toEqual([
      ['', 2, 10, null, 3, 'a*b*d/2', undefined],
      ['Gevel', 1, 4, null, 2, 'a*b*d/2', undefined],
      ['', null, null, null, null, undefined, 'partial'],
      ['', 1, 2, null, 2, 'a*b*d/2', undefined],
      ['', 0.5, 2, null, null, 'p*a^2*b', undefined],
    ]);
    expect(p.measurementLines!.map((l) => lineValue(l))).toEqual([30, 4, 0, 2, 1.571]);
    expect(r.warnings.some((w) => w.includes('meetregels'))).toBe(false);
  });

  it('een tekstregel direct boven een formuleregel wordt de omschrijving', () => {
    const r = importBc3(bc3(String.raw`~M|01#\01.01|1\1\|2.356|\Pilares circulares\\\\\3\p*a^2*b\0.5\3\\\|`));
    expect(post(r).measurementLines?.map((l) => [l.description, l.count, l.length, l.expression])).toEqual([
      ['Pilares circulares', 0.5, 3, 'p*a^2*b'],
    ]);
  });

  it('exporteert regelformules als type 3 en leest ze terug', () => {
    const schedule = { id: 's', name: 'T', description: '', status: 'DRAFT', predefinedType: 'BUDGET', currency: 'EUR', projectName: 'T', projectNumber: '', client: '', author: '', ifcGuid: 'g', uitvoeringskosten: 0, algemeneKosten: 0, winstRisico: 0 } as CostSchedule;
    const chapter = makeCostItem({ rowType: 'chapter', code: '01', description: 'Capítulo' });
    const lines = [
      line(1, 10, null, 3, 'Muro'),
      { ...line(0.5, 3, null, null, 'Pilares'), expression: 'p*a^2*b' },
      { ...line(0.5, 3, null, null, 'otro'), expression: 'p*a^2*b' },
      // Gewone regel ná een formule: krijgt zijn eigen product als formule, anders rekent Presto hem met π·a²·b.
      line(1, 4, null, 2, 'Tabique'),
    ];
    const p = makeCostItem({
      rowType: 'begrotingspost', parentId: chapter.id, code: '01.01', description: 'Fábrica', unit: 'm²',
      quantity: measurementSum(lines), normUnitPrice: 10, measurementLines: lines,
    });
    expect(p.quantity).toBeCloseTo(42.712, 10);
    const items = recalculateItems([chapter, p]);
    expect(buildBc3(schedule, items)).toContain(
      String.raw`|\Muro\1\10\\3\\Pilares\\\\\3\p*a^2*b\0.5\3\\\\otro\0.5\3\\\\Tabique\\\\\3\a*b*d\1\4\\2\|`,
    );
    const back = importBc3File(buildBc3Bytes(schedule, items).bytes.buffer as ArrayBuffer);
    const q = back.items.find((i) => i.code === '01.01')!;
    expect(q.quantity).toBeCloseTo(42.712, 10);
    expect(q.measurementLines?.map((l) => [l.description, l.count, l.length, l.height, l.expression])).toEqual([
      ['Muro', 1, 10, 3, undefined],
      ['Pilares', 0.5, 3, null, 'p*a^2*b'],
      ['otro', 0.5, 3, null, 'p*a^2*b'],
      ['Tabique', 1, 4, 2, 'a*b*d'],
    ]);
  });

  it('rondreis met randgevallen: notitie, tussentotaal en negatief onder een formule, één vak met 5 decimalen erna', () => {
    const schedule = { id: 's', name: 'T', description: '', status: 'DRAFT', predefinedType: 'BUDGET', currency: 'EUR', projectName: 'T', projectNumber: '', client: '', author: '', ifcGuid: 'g', uitvoeringskosten: 0, algemeneKosten: 0, winstRisico: 0 } as CostSchedule;
    const chapter = makeCostItem({ rowType: 'chapter', code: '01', description: 'Capítulo' });
    const lines = [
      { ...line(2, 3), expression: 'a*b' },
      line(null, null, null, null, 'nota'),
      newMeasurementLine({ subtotal: 'partial' }),
      { ...line(-1, 2), expression: 'a*b' },
      line(10.12345),
    ];
    const p = makeCostItem({
      rowType: 'begrotingspost', parentId: chapter.id, code: '01.01', description: 'Fábrica', unit: 'm²',
      quantity: measurementSum(lines), normUnitPrice: 10, measurementLines: lines,
    });
    expect(p.quantity).toBe(14.12345);
    const items = recalculateItems([chapter, p]);
    // De notitie blijft een gewone tekstregel; de regel met één vak krijgt "a".
    expect(buildBc3(schedule, items)).toContain(String.raw`|3\a*b\2\3\\\\nota\\\\\1\\\\\\\\-1\2\\\3\a\10.12345\\\\|`);
    const back = importBc3File(buildBc3Bytes(schedule, items).bytes.buffer as ArrayBuffer);
    const q = back.items.find((i) => i.code === '01.01')!;
    expect(q.quantity).toBe(14.12345);
    expect(q.measurementLines?.map((l) => [l.description, l.count, l.length, l.expression, l.subtotal])).toEqual([
      ['', 2, 3, 'a*b', undefined],
      ['nota', null, null, undefined, undefined],
      ['', null, null, undefined, 'partial'],
      ['', -1, 2, 'a*b', undefined],
      ['', 10.12345, null, 'a', undefined],
    ]);
    expect(measurementSum(q.measurementLines)).toBe(14.12345);
  });

  it('exporteert de regels en leest ze terug', () => {
    const schedule: CostSchedule = {
      id: 's', name: 'T', description: '', status: 'DRAFT', predefinedType: 'BUDGET', currency: 'EUR',
      projectName: 'T', projectNumber: '', client: '', author: '', ifcGuid: 'g',
      uitvoeringskosten: 0, algemeneKosten: 0, winstRisico: 0,
    } as CostSchedule;
    const chapter = makeCostItem({ rowType: 'chapter', code: '01', description: 'Capítulo' });
    const lines = [line(2, 10, null, 3, 'Fachada | norte'), line(-1, null, null, 8.04, 'Huecos')];
    const p = makeCostItem({
      rowType: 'begrotingspost', parentId: chapter.id, code: '01.01', description: 'Fábrica', unit: 'm²',
      quantity: measurementSum(lines), normUnitPrice: 10, measurementLines: lines,
    });
    const items = recalculateItems([chapter, p]);
    expect(buildBc3(schedule, items)).toContain('|\\Fachada   norte\\2\\10\\\\3\\\\Huecos\\-1\\\\\\8.04\\|');
    const back = importBc3File(buildBc3Bytes(schedule, items).bytes.buffer as ArrayBuffer);
    const q = back.items.find((i) => i.code === '01.01')!;
    expect(q.quantity).toBeCloseTo(51.96, 10);
    expect(q.measurementLines?.map((l) => [l.count, l.length, l.width, l.height])).toEqual([[2, 10, null, 3], [-1, null, null, 8.04]]);
  });
});

describe('plakken uit Excel (pure functies)', () => {
  it('leest een blok: tabs, \r\n en \n, laatste regeleinde telt niet', () => {
    expect(parseClipboardBlock('a\t1\r\nb\t2\r\n')).toEqual([['a', '1'], ['b', '2']]);
    expect(parseClipboardBlock('a\t1\nb\t\n')).toEqual([['a', '1'], ['b', '']]);
    expect(parseClipboardBlock('x\t')).toEqual([['x', '']]);
  });

  it('cellen tussen aanhalingstekens (Excel) houden hun tab, regeleinde en ""', () => {
    expect(parseClipboardBlock('"Gevel\nnoord"\t2\r\n"zeg ""hoi"""\t3')).toEqual([['Gevel\nnoord', '2'], ['zeg "hoi"', '3']]);
    // Een " midden in gewone tekst is gewoon tekst.
    expect(parseClipboardBlock('12" buis\t1')).toEqual([['12" buis', '1']]);
  });

  it('één waarde (ook met het regeleinde van één Excel-cel) is geen blok', () => {
    expect(isClipboardBlock('7')).toBe(false);
    expect(isClipboardBlock('7\r\n')).toBe(false);
    expect(isClipboardBlock('7\t8')).toBe(true);
    expect(isClipboardBlock('7\n8')).toBe(true);
  });

  it('slaat tussentotaalregels over; nieuwe regels komen vóór een tussentotaal onderaan', () => {
    const lines = [
      newMeasurementLine({ id: 'a', count: 1 }),
      newMeasurementLine({ id: 's', subtotal: 'partial' }),
      newMeasurementLine({ id: 'b', count: 1 }),
      newMeasurementLine({ id: 't', subtotal: 'cumulative' }),
    ];
    const { lines: next, invalidLines } = pasteIntoMeasurementLines(lines, 0, 'count', [['2'], ['3'], ['4'], ['x']]);
    expect(next.map((l) => l.count)).toEqual([2, null, 3, 4, null, null]);
    expect(next.map((l) => l.subtotal ?? '')).toEqual(['', 'partial', '', '', '', 'cumulative']);
    expect(next.slice(0, 3).map((l) => l.id)).toEqual(['a', 's', 'b']);
    // Regelnummers zijn die in het tabelletje na het plakken.
    expect(invalidLines).toEqual([5]);
  });

  it('begint het plakken op het eindtotaal, dan komen de regels eronder', () => {
    const lines = [newMeasurementLine({ id: 'a', count: 1 }), newMeasurementLine({ id: 't', subtotal: 'cumulative' })];
    const { lines: next } = pasteIntoMeasurementLines(lines, 1, 'description', [['x', '2'], ['y', '3']]);
    expect(next.map((l) => l.id.length > 1 ? l.description : l.id)).toEqual(['a', 't', 'x', 'y']);
  });

  it('kolommen voorbij Hoogte worden niet geplakt en gemeld; formules blijven, een getal haalt de oude formule weg', () => {
    const lines = [newMeasurementLine({ id: 'a', count: 2, formulas: { count: '=1+1' } })];
    const { lines: next, invalidLines, droppedColumns } = pasteIntoMeasurementLines(lines, 0, 'width', [['=2*1,5', '4', '99', '98']]);
    expect(next[0]).toMatchObject({ count: 2, width: 3, height: 4, formulas: { count: '=1+1', width: '=2*1,5' } });
    expect(invalidLines).toEqual([]);
    expect(droppedColumns).toBe(true);
    const again = pasteIntoMeasurementLines(next, 0, 'count', [['5']]);
    expect(again.lines[0].formulas).toEqual({ width: '=2*1,5' });
    // Lege cellen rechts van Hoogte tellen niet als weggelaten kolom.
    expect(pasteIntoMeasurementLines(next, 0, 'height', [['1', '']]).droppedColumns).toBe(false);
  });

  it('ongeldige getallen worden leeg en noemen hun regelnummer', () => {
    const { lines, invalidLines } = pasteIntoMeasurementLines([], 0, 'description', [['x', 'abc', '2'], ['y', '3', '€ 12'], ['z', '1', '=1/0'], ['w', '1e3', '2']]);
    expect(lines.map((l) => [l.description, l.count, l.length])).toEqual([['x', null, 2], ['y', 3, null], ['z', 1, null], ['w', null, 2]]);
    expect(invalidLines).toEqual([1, 2, 3, 4]);
  });

  it('een eenheid achter het getal wordt weggelaten en gemeld', () => {
    const { lines, unitLines, invalidLines } = pasteIntoMeasurementLines([], 0, 'count', [['2 st', '12 m', '8,5m2', '0,30 m³'], ['1', '3', '', '']]);
    expect(lines.map((l) => [l.count, l.length, l.width, l.height])).toEqual([[2, 12, 8.5, 0.3], [1, 3, null, null]]);
    expect(unitLines).toEqual([1]);
    expect(invalidLines).toEqual([]);
  });

  it('het decimaalteken volgt uit het blok, niet uit de taal van de app', () => {
    expect(detectPasteDecimal(['2,5', '10'])).toBe(',');
    expect(detectPasteDecimal(['1.234,5'])).toBe(',');
    expect(detectPasteDecimal(['1,234.5'])).toBe('.');
    expect(detectPasteDecimal(['2.5'])).toBe('.');
    expect(detectPasteDecimal(['1.234.567'])).toBe(',');
    expect(detectPasteDecimal(['1,250'])).toBeUndefined();
    expect(detectPasteDecimal(['2,5', '2.5'])).toBeUndefined();
    // Spaans werkboek, app in het Engels: "1,250" naast "2,5" is 1,25.
    const es = pasteIntoMeasurementLines([], 0, 'count', [['1,250', '2,5']], '.');
    expect([es.lines[0].count, es.lines[0].length]).toEqual([1.25, 2.5]);
    expect(es.decimalGuess).toBeUndefined();
    // Engels werkboek, app in het Nederlands: "1,234.5" en "1,250" zijn duizendtallen.
    const en = pasteIntoMeasurementLines([], 0, 'count', [['1,234.5', '1,250']], ',');
    expect([en.lines[0].count, en.lines[0].length]).toEqual([1234.5, 1250]);
  });

  it('geeft het blok geen uitsluitsel, dan de app-taal, en dat wordt gemeld', () => {
    const nl = pasteIntoMeasurementLines([], 0, 'count', [['1,250', '3']], ',');
    expect(nl.lines[0].count).toBe(1.25);
    expect(nl.decimalGuess).toEqual({ text: '1,250', value: 1.25 });
    const en = pasteIntoMeasurementLines([], 0, 'count', [['1,250', '3']], '.');
    expect(en.lines[0].count).toBe(1250);
    expect(en.decimalGuess).toEqual({ text: '1,250', value: 1250 });
    // Gehele getallen zijn niet dubbelzinnig.
    expect(pasteIntoMeasurementLines([], 0, 'count', [['3', '4']], '.').decimalGuess).toBeUndefined();
  });

  it('0,250 en 1234,500 beslissen het decimaalteken; het hele blok leest dan hetzelfde', () => {
    expect(detectPasteDecimal(['0,250', '1,250', '2,400'])).toBe(',');
    expect(detectPasteDecimal(['1234,500', '1,250'])).toBe(',');
    expect(detectPasteDecimal(['0.250', '1.250'])).toBe('.');
    const en = pasteIntoMeasurementLines([], 0, 'length', [['0,250'], ['1,250'], ['2,400']], '.');
    expect(en.lines.map((l) => l.length)).toEqual([0.25, 1.25, 2.4]);
    expect(en.decimalGuess).toBeUndefined();
    const nl = pasteIntoMeasurementLines([], 0, 'length', [['0.250'], ['1.250']], ',');
    expect(nl.lines.map((l) => l.length)).toEqual([0.25, 1.25]);
  });

  it('een negatief getal tussen haakjes (boekhoudnotatie in Excel) blijft negatief', () => {
    const { lines, invalidLines } = pasteIntoMeasurementLines([], 0, 'count', [['(12)', '(1,50)'], ['-2', '−3']], ',');
    expect(lines.map((l) => [l.count, l.length])).toEqual([[-12, -1.5], [-2, -3]]);
    expect(invalidLines).toEqual([]);
  });

  it('rekensommen en formules lezen met het decimaalteken van het blok', () => {
    const { lines } = pasteIntoMeasurementLines([], 0, 'count', [['1,250*2', '2,5', '=1,250*2', '10 - 2']], '.');
    expect(lines.map((l) => [l.count, l.length, l.width, l.height])).toEqual([[2.5, 2.5, 2.5, 8]]);
    expect(lines[0].formulas).toEqual({ width: '=1,250*2' });
  });

  it('een datum of code wordt niet uitgerekend maar gemeld', () => {
    const { lines, invalidLines } = pasteIntoMeasurementLines([], 0, 'count', [['1-2-2024'], ['12-3'], ['3']], '.');
    expect(lines.map((l) => l.count)).toEqual([null, null, 3]);
    expect(invalidLines).toEqual([1, 2]);
  });

  it('het decimaalteken twee keer in één getal is ongeldig, niet stil afgekapt', () => {
    const { lines, invalidLines } = pasteIntoMeasurementLines([], 0, 'count', [['1.234.567', '2.5']], '.');
    expect(lines[0].count).toBeNull();
    expect(lines[0].length).toBe(2.5);
    expect(invalidLines).toEqual([1]);
  });

  it('randgevallen: start voorbij het einde, lege en ongelijke rijen, harde spatie, alleen \r', () => {
    const base = [newMeasurementLine({ id: 'a', count: 1 })];
    const beyond = pasteIntoMeasurementLines(base, 9, 'count', [['2']]);
    expect(beyond.lines.map((l) => l.count)).toEqual([1, 2]);
    const ragged = pasteIntoMeasurementLines([], 0, 'description', [['x', '1', '2'], [''], ['y']]);
    expect(ragged.lines.map((l) => [l.description, l.count, l.length])).toEqual([['x', 1, 2], ['', null, null], ['y', null, null]]);
    expect(pasteIntoMeasurementLines([], 0, 'count', [['1 234,5']], '.').lines[0].count).toBe(1234.5);
    expect(parseClipboardBlock('a\t1\rb\t2')).toEqual([['a', '1'], ['b', '2']]);
  });
});
