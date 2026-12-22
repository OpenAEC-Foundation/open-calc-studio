import { describe, it, expect } from 'vitest';
import { importBc3, decodeBc3, importBc3File } from '@/services/importers/bc3Importer';
import { recalculateItems, getKostprijs } from '@/services/calculation/calculator';

/** De regels uit het bestand, zonder de opslagregels die de import onderaan toevoegt. */
const body = <T extends { rowType: string }>(items: T[]): T[] => items.filter((i) => !i.rowType.startsWith('staart_'));

/**
 * Afwijkingen die in echte .bc3-bestanden voorkomen. De fragmenten zijn
 * modellen van publieke bestanden uit Presto, Arquímedes/CYPE, TCQ, SISPRE en
 * de Base de Costes de la Construcción de Andalucía; elk exemplaar hier hoort
 * bij een bug die op zulke bestanden aan het licht kwam.
 */
describe('FIEBDC-3 (.bc3) praktijkafwijkingen', () => {
  const bytes = (s: string): ArrayBuffer => {
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out.buffer;
  };

  it('herkent codes die met CRLF worden afgebroken vóór het scheidingsteken', () => {
    // Arquímedes/Presto knippen lange records af; de code eindigt dan op CRLF
    // en de #-suffix staat niet meer aan het einde van de string.
    const src = [
      '~V||FIEBDC-3/2004|ARQUIMEDES||ANSI|Presupuesto|2|',
      '~C|URBANIZACION##||PROYECTO DE URBANIZACION|100.00|010602|0|',
      '~C|CAPITULO1#||MOVIMIENTO DE TIERRAS|100.00|010602|0|',
      '~C|U01|m3|Excavación|10.00|010602|0|',
      '~D|URBANIZACION##\r\n|CAPITULO1#\\1\\1\\|',
      '~D|CAPITULO1#\r\n|U01\\1\\1\\|',
      '~M|CAPITULO1#\\U01|1\\1\\|10.00||',
    ].join('\r\n');
    const res = importBc3(src);
    expect(res.schedule.projectName).toBe('PROYECTO DE URBANIZACION');
    expect(body(res.items).map((i) => i.rowType)).toEqual(['chapter', 'begrotingspost']);
    expect(res.items[1].quantity).toBe(10);
  });

  it('leest UTF-8 ook als het ~V-record ANSI zegt', () => {
    // Presto 22 schrijft UTF-8 met "ANSI" in de kop.
    const src = '~V|RIB Spain|FIEBDC-3/2020|Pr22.03||ANSI||2||||\r\n'
      + '~C|X##||BAJA ADJUDICACIÓN|1.00||0|\r\n';
    const utf8 = new TextEncoder().encode(src);
    expect(decodeBc3(utf8.buffer as ArrayBuffer)).toContain('ADJUDICACIÓN');
  });

  it('leest CP850 als het ~V-record geen tekenset noemt (FIEBDC-3/95)', () => {
    // 0xA2 = ó en 0xA1 = í in CP850; in Windows-1252 zijn dat ¢ en ¡.
    const src = '~V|Iturribizia, S.L.|FIEBDC-3/95|ppl 0.1|\r\n'
      + '~C|PR##||Excavaci\xA2n de tuber\xA1a|1.00|040400|0|\r\n';
    expect(decodeBc3(bytes(src))).toContain('Excavación de tubería');
  });

  it('ziet subhoofdstukken zonder #-suffix aan de lege eenheid', () => {
    // FIEBDC-3/95: alleen het eerste niveau krijgt een #, dieper niet.
    const src = [
      '~V|Iturribizia, S.L.|FIEBDC-3/95|ppl 0.1|',
      '~C|PR##||Prueba|100|040400|0|',
      '~C|1#||Tubería y camino de servicio.|100|040400|0|',
      '~C|1_1||Movimiento de tierras.|100|040400|0|',
      '~C|02.001|M3|Excavación en tierra vegetal|10|040400|0|',
      '~C|01007|H|Peón ordinario.|8|040400|1|',
      '~D|PR##|1\\1\\1\\|',
      '~D|1#|1_1\\1\\1\\|',
      '~D|1_1|02.001\\1\\10\\|',
      '~D|02.001|01007\\1\\1.25\\|',
      '~M|1_1\\02.001|1\\1\\1\\|10|',
    ].join('\r\n');
    const res = importBc3(src);
    expect(body(res.items).map((i) => `${i.rowType}:${i.code}`)).toEqual([
      'chapter:1', 'chapter:1_1', 'begrotingspost:02.001', 'regel:01007',
    ]);
    expect(res.items[2].quantity).toBe(10);
  });

  it('rekent een percentageregel over de voorgaande regels', () => {
    // SISPRE/Presto: %CI is een opslag, het rendement is de fractie.
    const src = [
      '~V|SOFT S.A.|FIEBDC-3/95|Presto 7.00|',
      '~C|PR##||Obra|77.98|181099|0|',
      '~C|CAP#||Capítulo|77.98|181099|0|',
      '~C|0001|M2|Acondicionamiento de terrenos|77.98|181099|0|',
      '~C|02.001|H|Pala cargadora.|5538|181099|0|',
      '~C|02.002|H|Camión volquete.|2900|181099|0|',
      '~C|01.004|H|Peón albañilería.|1125|181099|0|',
      '~C|%CI||COSTE INDIRECTO.|6|181099|2|',
      '~D|PR##|CAP#\\1\\1\\|',
      '~D|CAP#|0001\\1\\1\\|',
      '~D|0001|02.001\\1\\.005\\02.002\\1\\.01\\01.004\\1\\.015\\%CI\\1\\.06\\|',
      '~M|CAP#\\0001|1\\1\\|1|',
    ].join('\r\n');
    // Rekenen zoals de app: met de afrondingsregel van de import (#83); de
    // calculator rekent de grondslag van de opslagregel zelf opnieuw uit.
    const imported = importBc3(src);
    const items = recalculateItems(imported.items, undefined, imported.schedule.priceRounding);
    // 27,69 + 29,00 + 16,875 = 73,565 → +6% = 77,98
    expect(items.find((i) => i.code === '0001')!.total).toBeCloseTo(77.98, 2);
    const opslag = items.find((i) => i.code === '%CI')!;
    expect(opslag.normQuantity).toBeCloseTo(0.06, 6);
    // Grondslag is de som van de afgeronde regels (FIEBDC-3, #83): 16,875 →
    // 16,88, dus 73,57 en niet 73,565. Zonder ~K gelden 2 decimalen.
    expect(opslag.normUnitPrice).toBe(73.57);
  });

  it('laat een %-code die géén opslag is met rendement × prijs staan', () => {
    // Zelfde vorm als hierboven, maar hier reproduceert alleen rendement ×
    // prijs de eenheidsprijs op het ~C-record.
    const src = [
      '~V|Iturribizia, S.L.|FIEBDC-3/95|ppl 0.1|',
      '~C|PR##||Prueba|156.31|040400|0|',
      '~C|CAP#||Capítulo|156.31|040400|0|',
      '~C|02.001|M3|Excavación en tierra vegetal|156.31|040400|0|',
      '~C|02008|H|Camión basculante 10 m3|3486|040400|2|',
      '~C|01007|H|Peón ordinario.|819|040400|1|',
      '~C|%7||Costes indirectos |7|040400|1|',
      '~D|PR##|CAP#\\1\\1\\|',
      '~D|CAP#|02.001\\1\\1\\|',
      '~D|02.001|02008\\1\\0.04\\01007\\1\\0.02\\%7\\1\\0.07\\|',
      '~M|CAP#\\02.001|1\\1\\|1|',
    ].join('\r\n');
    const items = recalculateItems(importBc3(src).items);
    // 139,44 + 16,38 + 0,49 = 156,31 (en niet 155,82 × 1,07 = 166,73)
    expect(items.find((i) => i.code === '02.001')!.total).toBeCloseTo(156.31, 2);
  });

  it('houdt twee hoofdstukken met dezelfde code uit elkaar', () => {
    // Ppl-export: 4.1# staat er twee keer, alleen de volgorde onderscheidt ze.
    const src = [
      '~V|Iturribizia, S.L.|FIEBDC-3/95|ppl 0.1|',
      '~C|PB##||Planta|30|040400|0|',
      '~C|4#||Red eléctrica|30|040400|0|',
      '~C|4.1#||Alumbrado|10|040400|0|',
      '~C|240.001|ud|Cuadro|10|040400|0|',
      '~Y|4.1|240.001\\1\\1\\|',
      '~M|4.1\\240.001|1\\1\\1\\|1|',
      '~C|4.1#||Fuerza|20|040400|0|',
      '~Y|4.1|240.001\\1\\1\\|',
      '~M|4.1\\240.001|1\\2\\1\\|2|',
      '~D|PB##|4\\1\\1\\|',
      '~D|4#|4.1\\1\\1\\4.1\\1\\1\\|',
    ].join('\r\n');
    const items = recalculateItems(importBc3(src).items);
    const hoofdstukken = items.filter((i) => i.rowType === 'chapter');
    expect(hoofdstukken.map((h) => h.description)).toEqual(['Red eléctrica', 'Alumbrado', 'Fuerza']);
    // De meting hangt aan het positiepad, niet aan de (dubbele) code.
    expect(items.filter((i) => i.code === '240.001').map((i) => i.quantity)).toEqual([1, 2]);
    expect(getKostprijs(items)).toBeCloseTo(30, 2);
  });

  it('geeft dezelfde partida twee keer in één hoofdstuk elk zijn eigen meting', () => {
    const src = [
      '~V|Iturribizia, S.L.|FIEBDC-3/95|ppl 0.1|',
      '~C|PB##||Planta|300|040400|0|',
      '~C|31#||Saneamiento|300|040400|0|',
      '~C|220.008|ud|Pozo de registro|100|040400|0|',
      '~D|PB##|31\\1\\1\\|',
      '~Y|31|220.008\\1\\1\\220.008\\1\\1\\|',
      '~M|31\\220.008|1\\1\\|1|',
      '~M|31\\220.008|1\\2\\|2|',
    ].join('\r\n');
    const items = recalculateItems(importBc3(src).items);
    expect(items.filter((i) => i.code === '220.008').map((i) => i.quantity)).toEqual([1, 2]);
    expect(getKostprijs(items)).toBeCloseTo(300, 2);
  });

  it('valt terug op de eigen prijs bij een samenstelling zonder rendementen', () => {
    // Presto 8.8-export: de samenstelling staat er wel, maar alle rendementen
    // zijn 0. Dan is de prijs op het ~C-record de enige bruikbare bron.
    const src = [
      '~V|SOFT S.A.|FIEBDC-3/2002|Presto 8.8||ANSI|',
      '~C|PA11##||INSTALACION DE ASCENSOR|602.31|190825|0|',
      '~C|C02.00#||URBANIZACIÓN|602.31|190825|0|',
      '~C|D02HF010|M3|EXCAVACION ZAPATAS CORRIDAS|122.42|190825|0|',
      '~C|U01AA011|h|Peón suelto|15.00|190825|1|',
      '~C|%CI|%|Costes indirectos..(s/total)|86|080208|0|',
      '~D|PA11##|C02.00\\1\\1\\|',
      '~D|C02.00#|D02HF010\\1\\4.92\\|',
      '~D|D02HF010|U01AA011\\1\\0\\%CI\\1\\0.03\\|',
      '~M|C02.00#\\D02HF010|1\\1\\|4.92|',
    ].join('\r\n');
    const res = importBc3(src);
    const items = recalculateItems(res.items);
    expect(items.filter((i) => i.rowType === 'regel')).toHaveLength(0);
    expect(items.find((i) => i.code === 'D02HF010')!.total).toBeCloseTo(122.42 * 4.92, 2);
    expect(res.warnings.some((w) => w.includes('zonder rendementen'))).toBe(true);
  });

  it('meldt partidas waarvan de samenstelling niet op de eigen prijs uitkomt', () => {
    const src = [
      '~V|Iturribizia, S.L.|FIEBDC-3/95|ppl 0.1|',
      '~C|PR##||Prueba|1|040400|0|',
      '~C|CAP#||Capítulo|1|040400|0|',
      '~C|1201|ud|Turbina Francis|1|040400|0|',
      '~C|SINDESCO|***|Unidad sin descompuesto|1|040400|1|',
      '~D|PR##|CAP#\\1\\1\\|',
      '~D|CAP#|1201\\1\\1\\|',
      '~D|1201|SINDESCO\\1\\134299606\\|',
      '~M|CAP#\\1201|1\\1\\|1|',
    ].join('\r\n');
    const res = importBc3(src);
    // Beide bedragen in de melding: wat het bronprogramma toonde (~C) en wat
    // de samenstelling oplevert (~D).
    expect(res.warnings.some((w) => w.includes('1201 (~C 1.00, ~D 134299606.00)'))).toBe(true);
    expect(res.warningCodes?.some((c) => c.code === 'priceMismatch' && String(c.params?.examples).includes('~D 134299606.00'))).toBe(true);
    expect(recalculateItems(res.items).find((i) => i.code === '1201')!.total).toBeCloseTo(134299606, 0);
  });

  it('neemt geen meting uit een ander hoofdstuk over voor een post zonder eigen ~M', () => {
    // Arquímedes schrijft alleen ~M voor posten met meetregels; staat dezelfde
    // partida ook in een ander hoofdstuk, dan is daar het rendement in de ~D
    // de hoeveelheid. Voorheen kreeg dat tweede voorkomen de ~M van het eerste.
    const src = [
      '~V||FIEBDC-3/2004|ARQUIMEDES||ANSI|',
      '~C|OBRA##||Obra|0||0|',
      '~C|CAP1.4#||Alumbrado|0||0|',
      '~C|CAP1.5#||Riego|0||0|',
      '~C|DCANA1208|M|Canalización|9.6||0|',
      '~D|OBRA##|CAP1.4\\1\\1\\CAP1.5\\1\\1\\|',
      '~D|CAP1.4#|DCANA1208\\\\45\\|',
      '~D|CAP1.5#|DCANA1208\\\\31.75\\|',
      '~M|CAP1.4#\\DCANA1208|1\\4\\1\\|45|',
    ].join('\r\n');
    const items = recalculateItems(importBc3(src).items);
    expect(items.filter((i) => i.code === 'DCANA1208').map((i) => i.quantity)).toEqual([45, 31.75]);
    expect(getKostprijs(items)).toBeCloseTo(9.6 * (45 + 31.75), 2);
  });

  it('ziet een gemeten concept zonder eenheid als partida, niet als hoofdstuk', () => {
    // Presto 8.8: partida zonder eenheid, samenstelling met rendement 0 en een
    // ~M met hoeveelheid 7. Voorheen werd hij een hoofdstuk met zijn middelen
    // als posten (1 × prijs), zodat 7 × 137,90 verdween.
    const src = [
      '~V|SOFT S.A.|FIEBDC-3/2002|Presto 8.8||ANSI|',
      '~C|PA11##||Obra|965.30||0|',
      '~C|C21#||PROTECCIÓN CONTRA INCENDIOS|965.30||0|',
      '~C|E18GNA020||BLOQ.AUT.EMERG.AUTOTESTEABLE EA-300|137.9||0|',
      '~C|O01OB200|h|Oficial 1ª electricista|18.59||1|',
      '~C|P16ENA020|ud|Bloque emergencia|36.61||3|',
      '~C|P01DW090|ud|Pequeño material|1.25||3|',
      '~D|PA11##|C21\\1\\1\\|',
      '~D|C21#|E18GNA020\\1\\7\\|',
      '~D|E18GNA020|O01OB200\\1\\0\\P16ENA020\\1\\0\\P01DW090\\1\\0\\|',
      '~M|C21#\\E18GNA020|12\\5\\|7||',
    ].join('\r\n');
    const items = recalculateItems(importBc3(src).items);
    expect(body(items).map((i) => `${i.rowType}:${i.code}`)).toEqual(['chapter:C21', 'begrotingspost:E18GNA020']);
    expect(items[1].quantity).toBe(7);
    expect(getKostprijs(items)).toBeCloseTo(965.3, 2);
  });

  it('leest een %-eenheid mét prijs als prijs × rendement als de ~C-prijs dat zegt', () => {
    // Presto 7: 03.284 heeft eenheid % en prijs 2,5, maar de prijs van de
    // partida (16.378,28) komt alleen uit als 2,5 × 0,025 = 0,0625 wordt
    // opgeteld; als 2,5 % over de voorgaande regels zou het 16.715,25 zijn.
    // %CI blijft een echte opslag (6 %).
    const src = [
      '~V|SOFT S.A.|FIEBDC-3/95|Presto 7.00|',
      '~C|PR##||Obra|16378.28|181099|0|',
      '~C|412#||Conducciones|16378.28|181099|0|',
      '~C|0191|Ml|Tubo de hormigón armado|16378.28|181099|0|',
      '~C|03.307|Ml|Tubería de hormigón armado|12718|181099|0|',
      '~C|03.284|%|Pruebas según P.P.T.P.|2.5|181099|0|',
      '~C|01.002|H|Oficial 1ª albañilería.|1208|181099|0|',
      '~C|01.004|H|Peón albañilería.|1125|181099|0|',
      '~C|02.005|H|Grua 15/20 Tn.|5800|181099|0|',
      '~C|%CI||COSTE INDIRECTO.|6|181099|2|',
      '~D|PR##|412\\1\\1\\|',
      '~D|412#|0191\\1\\1\\|',
      '~D|0191|03.307\\1\\1\\03.284\\1\\.025\\01.002\\1\\.55\\01.004\\1\\.55\\02.005\\1\\.25\\%CI\\1\\.06\\|',
      '~M|412#\\0191|1\\1\\|1|',
    ].join('\r\n');
    const res = importBc3(src);
    const items = recalculateItems(res.items);
    expect(items.find((i) => i.code === '0191')!.total).toBeCloseTo(16378.29, 2);
    expect(items.find((i) => i.code === '03.284')!.resourceType).not.toBe('overig');
    expect(items.find((i) => i.code === '%CI')!.resourceType).toBe('overig');
    expect(res.warnings.some((w) => w.includes('wijkt de som'))).toBe(false);
  });

  it('rekent een TCQ-opslag "despeses auxiliars" (A%) alleen over de arbeid', () => {
    // TCQ/BEDEC: A%… is een percentage over de mà d'obra, niet over alle
    // voorgaande regels. Alleen die lezing geeft de ~C-prijs 6.607.
    const src = [
      '~V||FIEBDC-3/98\\180900|TCQ 2.1||ANSI|',
      '~C|01##||Obra|\\|\\||',
      '~C|01.01.01.01\\|| Demoliciones|\\|\\||',
      '~C|EE101020\\|ML|DEMOLICION DE COLECTORES|6607||0|',
      '~C|A1000010|H|Oficial 1a|1418||1|',
      '~C|A1000070|H|Peón|1257||1|',
      '~C|B0400ARM|M3|Arena|350||3|',
      '~C|C00202MQ|H|Retroexcavadora|5800||0|',
      '~C|C00233MQ|H|Camión|1405||0|',
      '~C|A%NAAC||Despeses auxiliars|1||3|',
      '~D|01##|01.01.01.01\\\\\\|',
      '~D|01.01.01.01|EE101020\\1\\ 25\\|',
      '~D|EE101020|A1000010\\ 1\\ .1\\A1000070\\ 1\\ .5\\B0400ARM\\\\ 7.5\\C00202MQ\\\\ .5\\C00233MQ\\\\ .2\\A%NAAC\\ 1\\ .04\\|',
      '~M|01.01.01.01\\EE101020|001\\| 25|\\\\25.000\\\\\\\\|',
    ].join('\r\n');
    const items = recalculateItems(importBc3(src).items);
    const post = items.find((i) => i.code === 'EE101020')!;
    // 141,80 + 628,50 + 2.625 + 2.900 + 281 = 6.576,30; + 4 % van 770,30 = 6.607,11
    expect(post.unitPrice).toBeCloseTo(6607.11, 2);
    expect(post.quantity).toBe(25);
    const opslag = items.find((i) => i.code === 'A%NAAC')!;
    expect(opslag.unit).toBe('%');
    expect(opslag.normUnitPrice).toBeCloseTo(770.3, 2);
  });

  it('crasht niet op records die de importer niet kent', () => {
    // ~L, ~X, ~P, ~K en ~A komen in echte bestanden voor. CI staat in deze ~K op 0:
    // indirecte kosten hebben een eigen test (bc3IndirectCosts).
    const src = [
      '~V|RIB Spain|FIEBDC-3/2020\\01112023|Presto 22.01||ANSI||2||||',
      '~L||ESP\\Especificación\\TEC\\Características técnicas\\|',
      '~K|\\2\\3\\3\\2\\2\\2\\2\\EUR\\|0\\0\\0\\0\\21|3\\2\\\\3\\3\\|',
      '~X||eCO2\\Emisión de CO2\\kg\\v\\|',
      '~P|AAA010$|#1 Definición Parámetros\\DIÁMETRO\\=<0,15 m\\|',
      '~A|OBRA##|CLI\\Cliente\\|',
      '~C|OBRA##||Obra|10.00||0|',
      '~C|CAP#||Capítulo|10.00||0|',
      '~C|P1|m2|Partida|10.00||0|',
      '~D|OBRA##|CAP#\\1\\1\\|',
      '~D|CAP#|P1\\1\\1\\|',
      '~M|CAP#\\P1|1\\1\\|1|',
    ].join('\r\n');
    const res = importBc3(src);
    expect(body(res.items).map((i) => i.rowType)).toEqual(['chapter', 'begrotingspost']);
    expect(getKostprijs(recalculateItems(res.items))).toBeCloseTo(10, 2);
  });

  it('telt een decompositieregel met rendement 0 niet mee', () => {
    // BCCA, Arquímedes: één regel van de samenstelling heeft rendement 0 en
    // telt in het bestand niet mee. De calculator leest norm 0 als "directe
    // prijs" (aantal × prijs); daarom krijgt zo'n regel aantal 0.
    const src = [
      '~V||FIEBDC-3/2004|X||ANSI|',
      '~C|PR##||Obra|20||0|',
      '~C|CAP#||Capítulo|20||0|',
      '~C|0001|m2|Partida|10||0|',
      '~C|MO|h|Peón|10||1|',
      '~C|MAT|kg|Cemento|99||3|',
      '~C|%003|%|3 % Medios auxiliares|0||%|',
      '~D|PR##|CAP#\\1\\1\\|',
      '~D|CAP#|0001\\1\\1\\|',
      '~D|0001|MO\\1\\1\\MAT\\1\\0\\%003\\1\\0\\|',
      '~M|CAP#\\0001|1\\1\\|2|',
    ].join('\r\n');
    const items = recalculateItems(importBc3(src).items);
    expect(items.filter((i) => i.rowType === 'regel').map((i) => `${i.code}:${i.quantity}:${i.total}`))
      .toEqual(['MO:2:20', 'MAT:0:0', '%003:0:0']);
    expect(getKostprijs(items)).toBeCloseTo(20, 2);
  });

  it('herstelt stuurtekens uit dubbel gecodeerde UTF-8', () => {
    // Arquímedes-export die als ISO-8859-1 is gelezen en als UTF-8 is
    // weggeschreven: 0x93/0x94 (“ ”) werden U+0093/U+0094.
    const src = Buffer.from('~V||FIEBDC-3/2004|ARQUIMEDES||ANSI|\r\n~C|A|ud|versión \u0093Directo\u0094|1||0|\r\n', 'utf-8');
    expect(decodeBc3(src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength) as ArrayBuffer)).toContain('versión “Directo”');
  });

  it('leest Windows-1252-specials (€, “ ”) onafhankelijk van de omgeving', () => {
    // Buiten de browser valt TextDecoder('windows-1252') terug op ISO-8859-1.
    const src = '~V||FIEBDC-3/2004|X||ANSI|\r\n~C|A|ud|12 \x80 \x93ok\x94|1||0|\r\n';
    expect(decodeBc3(bytes(src))).toContain('12 € “ok”');
  });

  it('haalt een regeleinde uit de korte omschrijving en houdt LF in de tekst', () => {
    const src = [
      '~V|Iturribizia, S.L.|FIEBDC-3/95|ppl 0.1|',
      '~C|A|ud|Señal cuadrada\r\ntornillos incluidos|1||0|',
      '~T|A|Primera línea.\r\nSegunda línea.|',
    ].join('\r\n');
    const item = importBc3(src).items.find((i) => i.code === 'A')!;
    expect(item.description).toBe('Señal cuadrada tornillos incluidos');
    expect(item.notes).toBe('Primera línea.\nSegunda línea.');
  });

  it('neemt de eerste regel van ~T als omschrijving als ~C er geen heeft', () => {
    // Presto 11 (`fjht_018-12`): alle 198 partida's hebben een lege korte
    // omschrijving en de volledige tekst in ~T; in het raster verscheen dan
    // de code als omschrijving. De volledige tekst blijft in de notities.
    const long = 'Excavación mecánica de zanja en zona urbanizada y en cualquier clase de terreno '
      + 'a excepción de roca, para profundidades superiores a 2,50 m, incluyendo la p.p. de ayuda manual.';
    const src = [
      '~V|SOFT S.A.|FIEBDC-3/2002|Presto 11.02||ANSI|',
      '~C|PR##||Obra|3||0|',
      '~C|02#||Red de saneamiento|3||0|',
      '~C|02.01|m3||3|170712|0|',
      '~C|02.02|m2||5|170712|0|',
      '~C|02.03|ud||7|170712|0|',
      '~C|MO|h||10|170712|1|',
      '~D|PR##|02\\1\\1\\|',
      '~D|02#|02.01\\1\\1\\02.02\\1\\1\\02.03\\1\\1\\|',
      '~D|02.03|MO\\1\\0.7\\|',
      `~T|02.01|${long}|`,
      '~T|02.02|Corta.\r\nTweede regel hoort niet in de omschrijving.|',
      '~T|MO|Oficial primera.|',
      '~M|02#\\02.01|1\\1\\|545.538||',
    ].join('\r\n');
    const items = importBc3(src).items;
    const first = items.find((i) => i.code === '02.01')!;
    expect(first.description.length).toBeLessThanOrEqual(121);
    expect(first.description).toMatch(/^Excavación mecánica de zanja .*…$/);
    expect(first.description).not.toMatch(/ …$/);
    expect(first.notes).toBe(long);
    expect(items.find((i) => i.code === '02.02')!.description).toBe('Corta.');
    expect(items.find((i) => i.code === '02.02')!.notes).toBe('Corta.\nTweede regel hoort niet in de omschrijving.');
    expect(items.find((i) => i.code === '02.03')!.description).toBe('02.03'); // geen ~T: de code
    expect(items.find((i) => i.rowType === 'regel' && i.code === 'MO')!.description).toBe('Oficial primera.');
  });

  it('geeft een opslagregel de eenheid % zodat hij na export herkenbaar blijft', () => {
    const src = [
      '~V||FIEBDC-3/2004|X||ANSI|',
      '~C|PR##||Obra|10.3||0|',
      '~C|CAP#||Capítulo|10.3||0|',
      '~C|0001|m2|Partida|10.3||0|',
      '~C|MO|h|Peón|10||1|',
      '~C|IS13|%|Perfilería complementaria|29.45||0|',
      '~D|PR##|CAP#\\1\\1\\|',
      '~D|CAP#|0001\\1\\1\\|',
      '~D|0001|MO\\1\\1\\IS13\\1\\0.03\\|',
      '~M|CAP#\\0001|1\\1\\|1|',
    ].join('\r\n');
    const opslag = recalculateItems(importBc3(src).items).find((i) => i.code === 'IS13')!;
    expect(opslag.unit).toBe('%');
    expect(opslag.total).toBeCloseTo(0.3, 2);
  });

  it('importeert een bestand met een UTF-8 BOM', () => {
    const src = '﻿~V||FIEBDC-3/2016|X||UTF-8|||\r\n~C|A1|ud|Concepto ñ|5.00||0|\r\n';
    const res = importBc3File(new TextEncoder().encode(src).buffer as ArrayBuffer);
    expect(res.items.some((i) => i.description === 'Concepto ñ')).toBe(true);
  });
});
