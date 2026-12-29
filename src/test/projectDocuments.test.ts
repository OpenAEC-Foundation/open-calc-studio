// #161: Spanish project documents — estimate with measurements and the price
// lists no. 1 (price in words) and no. 2 (price broken down).
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { loadLocale } from '@/i18n/config';
import { makeReportContext } from '@/i18n/reportI18n';
import { amountInWordsEs, integerInWordsEs, toCents } from '@/services/report/amountInWordsEs';
import { buildProjectDocument, priceParts, type ProjectDocument } from '@/services/report/projectDocuments';
import { countryHasProjectDocuments, isProjectDocumentView, projectDocumentViewsFor, PROJECT_DOCUMENT_VIEWS } from '@/services/report/projectDocumentViews';
import { projectDocumentFor } from '@/services/print/reportRequest';
import { printHtmlNow } from '@/services/print/printService';

const s = () => useAppStore.getState();

describe('amount in Spanish words', () => {
  it.each([
    [18.45, 'DIECIOCHO EUROS CON CUARENTA Y CINCO CÉNTIMOS'],
    [1, 'UN EURO'],
    [21, 'VEINTIÚN EUROS'],
    [100, 'CIEN EUROS'],
    [571, 'QUINIENTOS SETENTA Y UN EUROS'],
    [1001.01, 'MIL UN EUROS CON UN CÉNTIMO'],
    [21500, 'VEINTIÚN MIL QUINIENTOS EUROS'],
    [100000, 'CIEN MIL EUROS'],
    [2_000_000, 'DOS MILLONES DE EUROS'],
    [1_234_567.89, 'UN MILLÓN DOSCIENTOS TREINTA Y CUATRO MIL QUINIENTOS SESENTA Y SIETE EUROS CON OCHENTA Y NUEVE CÉNTIMOS'],
    [0.5, 'CERO EUROS CON CINCUENTA CÉNTIMOS'],
    [-3, 'MENOS TRES EUROS'],
  ])('%s EUR', (value, words) => {
    expect(amountInWordsEs(value, 'EUR')).toBe(words);
  });

  it('writes pesos the Mexican way and other currencies with their code', () => {
    expect(amountInWordsEs(18.45, 'MXN')).toBe('DIECIOCHO PESOS 45/100 M.N.');
    expect(amountInWordsEs(1, 'MXN')).toBe('UN PESO 00/100 M.N.');
    expect(amountInWordsEs(2.1, 'USD')).toBe('DOS DÓLARES CON DIEZ CENTAVOS');
    expect(amountInWordsEs(7.05, 'GBP')).toBe('SIETE GBP 05/100');
  });

  it('rounds to cents first', () => {
    expect(amountInWordsEs(9.999, 'EUR')).toBe('DIEZ EUROS');
    // Half a cent the way the figures show it (1.005 * 100 is 100.49999…).
    expect(amountInWordsEs(1.005, 'EUR')).toBe('UN EURO CON UN CÉNTIMO');
    expect(toCents(1.005)).toBe(1.01);
    expect(toCents(0.145)).toBe(0.15);
    expect(toCents(1e-7)).toBe(0);
    expect(toCents(-2.675)).toBe(-2.68);
    expect(amountInWordsEs(1e12)).toBe('UN BILLÓN DE EUROS');
    expect(integerInWordsEs(16)).toBe('dieciséis');
    expect(integerInWordsEs(22)).toBe('veintidós');
  });
});

describe('which documents and where', () => {
  it('offers the Spanish documents in Spain and Mexico only', () => {
    expect(countryHasProjectDocuments('ES')).toBe(true);
    expect(countryHasProjectDocuments('mx')).toBe(true);
    expect(countryHasProjectDocuments('NL')).toBe(false);
    expect(countryHasProjectDocuments(null)).toBe(false);
    expect(isProjectDocumentView('cuadroPrecios1')).toBe(true);
    expect(isProjectDocumentView('bouw1')).toBe(false);
  });

  it('offers the overviews in every country (#291)', () => {
    const everywhere = ['listadoRecursos', 'orderList', 'largestItems', 'chapterCosts'];
    expect(projectDocumentViewsFor('NL')).toEqual(everywhere);
    expect(projectDocumentViewsFor(null)).toEqual(everywhere);
    expect(projectDocumentViewsFor('mx')).toEqual([...PROJECT_DOCUMENT_VIEWS]);
    // A Spanish document that is still on the screen after a change of country stays in the list.
    expect(projectDocumentViewsFor('NL', 'resumen')).toEqual(['resumen', ...everywhere]);
  });
});

describe('project documents (#161)', () => {
  let chapter: string;
  let post: string;
  let labour: string;
  let material: string;

  beforeAll(async () => {
    await loadLocale('es');
  });

  beforeEach(() => {
    s().resetSchedule();
    s().setItems([]);
    s().setSchedule({ country: 'ES', currency: 'EUR' });
    chapter = s().addChapter(null);
    s().updateItem(chapter, 'code', '01');
    s().updateItem(chapter, 'description', 'MOVIMIENTO DE TIERRAS');
    post = s().addItem(chapter);
    s().updateItem(post, 'code', '01.01');
    s().updateItem(post, 'description', 'Excavación en zanja');
    s().updateItem(post, 'unit', 'm³');
    s().updateItem(post, 'notes', 'Excavación en zanja en terreno compacto,\ncon medios mecánicos.');
    s().updateItem(post, 'quantity', 10);
    labour = s().addRegel(post);
    s().updateItem(labour, 'resourceType', 'arbeid');
    s().updateItem(labour, 'quantity', 4);
    s().updateItem(labour, 'normUnitPrice', 25);
    material = s().addRegel(post);
    s().updateItem(material, 'resourceType', 'materiaal');
    s().updateItem(material, 'quantity', 3);
    s().updateItem(material, 'normUnitPrice', 15.5);
  });

  const ctx = () => makeReportContext('es', 'ES');
  const build = (view: 'presupuestoMediciones' | 'cuadroPrecios1' | 'cuadroPrecios2') =>
    buildProjectDocument(view, s().items, s().schedule, ctx());
  const kinds = (doc: ProjectDocument) => doc.rows.map((r) => r.kind);
  const item = (id: string) => s().items.find((i) => i.id === id)!;

  it('estimate and measurements: chapter, item, long text, lines, totals', () => {
    s().setMeasurementLines(post, [
      { id: 'a', description: 'Zanja norte', count: 1, length: 12, width: 0.6, height: 0.8 },
      { id: 'b', description: 'Zanja sur', count: 1, length: 9.5, width: 0.6, height: 0.8 },
    ]);
    const doc = build('presupuestoMediciones');
    expect(doc.title).toBe('Presupuesto y mediciones');
    expect(doc.columns.map((c) => c.key)).toEqual(['code', 'unit', 'description', 'count', 'length', 'width', 'height', 'partial', 'quantity', 'price', 'amount']);
    expect(kinds(doc)).toEqual(['chapter', 'item', 'text', 'text', 'line', 'line', 'itemTotal', 'spacer', 'chapterTotal', 'grandTotal']);
    const p = item(post);
    const [, head, text1, , north, , total, , chapterTotal, grand] = doc.rows;
    expect(head.cells.slice(0, 3)).toEqual(['01.01', 'm³', 'Excavación en zanja']);
    // With measurement lines the amounts sit on the line below them.
    expect(head.cells[10]).toBe('');
    expect(text1.cells[2]).toBe('Excavación en zanja en terreno compacto,');
    expect(north.cells.slice(2, 8)).toEqual(['Zanja norte', '1', '12,00', '0,60', '0,80', '5,76']);
    expect(total.cells[8]).toBe(new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 3 }).format(p.quantity!));
    expect(total.cells[10]).toBe(new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(p.total));
    expect(chapterTotal.cells[2]).toBe('Total 01 MOVIMIENTO DE TIERRAS');
    expect(grand.cells[2]).toBe('Total presupuesto de ejecución material');
    expect(grand.cells[10]).toBe(chapterTotal.cells[10]);
    expect(doc.empty).toBeNull();
  });

  it('estimate and measurements: an item without lines carries its amounts on its own row', () => {
    const doc = build('presupuestoMediciones');
    const head = doc.rows.find((r) => r.kind === 'item')!;
    expect(head.cells[9]).not.toBe('');
    expect(head.cells[10]).not.toBe('');
    expect(kinds(doc)).not.toContain('itemTotal');
  });

  it('price list no. 1: the price in figures and in words', () => {
    const doc = build('cuadroPrecios1');
    expect(doc.title).toBe('Cuadro de precios nº 1');
    expect(kinds(doc)).toEqual(['chapter', 'item', 'words']);
    const price = item(post).unitPrice;
    expect(doc.rows[1].cells[3]).toBe(new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(price));
    expect(doc.rows[2].cells[2]).toBe(amountInWordsEs(price, 'EUR'));
  });

  it('price list no. 2: the parts add up to the price', () => {
    const p = item(post);
    const parts = priceParts(p, s().items);
    expect(parts.find((x) => x.key === 'labour')?.amount).toBeCloseTo(item(labour).total / 10, 2);
    expect(parts.find((x) => x.key === 'material')?.amount).toBeCloseTo(item(material).total / 10, 2);
    expect(parts.reduce((sum, x) => sum + x.amount, 0)).toBeCloseTo(Math.round(p.unitPrice * 100) / 100, 2);
    const doc = build('cuadroPrecios2');
    expect(kinds(doc)).toEqual(['chapter', 'item', ...parts.map(() => 'part'), 'itemTotal', 'spacer']);
    expect(doc.rows[2].cells[2]).toBe('Mano de obra');
    expect(doc.rows.find((r) => r.kind === 'itemTotal')!.cells[2]).toBe('Total partida');
  });

  it('price list no. 2: a rounding cent goes into the largest part, not into a rest line', () => {
    // 150 / 8.4 = 17.857 and 793.78 / 8.4 = 94.497: rounded they add up to one cent more than 112.35.
    s().setItems([]);
    const ch = s().addChapter(null);
    const p = s().addItem(ch);
    s().updateItem(p, 'quantity', 8.4);
    const l = s().addRegel(p); s().updateItem(l, 'resourceType', 'arbeid'); s().updateItem(l, 'quantity', 6); s().updateItem(l, 'normUnitPrice', 25);
    const m = s().addRegel(p); s().updateItem(m, 'resourceType', 'materiaal'); s().updateItem(m, 'quantity', 8.6); s().updateItem(m, 'normUnitPrice', 92.3);
    const parts = priceParts(item(p), s().items);
    expect(parts.map((x) => x.key)).toEqual(['labour', 'material']);
    expect(parts.reduce((sum, x) => sum + x.amount, 0)).toBeCloseTo(Math.round(item(p).unitPrice * 100) / 100, 6);
  });

  it('price list no. 2: a post on its own price with only a text row under it is still split', () => {
    s().setItems([]);
    const ch = s().addChapter(null);
    const p = s().addItem(ch);
    s().updateItem(p, 'quantity', 10);
    s().updateItem(p, 'laborPrice', 20);
    s().updateItem(p, 'normUnitPrice', 5);
    s().addTekstregel(p);
    const parts = priceParts(item(p), s().items);
    expect(parts.find((x) => x.key === 'labour')?.amount).toBe(20);
    expect(parts.some((x) => x.key === 'rest')).toBe(false);
  });

  it('includes standalone rows once and derives their unit prices from their totals', () => {
    const line = { ...item(material), quantity: 2, total: 30, unitPrice: 30, parentId: chapter };
    const root = { ...line, id: 'root', parentId: null };
    const items = [{ ...item(chapter), total: 30 }, line, root];
    const doc = buildProjectDocument('presupuestoMediciones', items, s().schedule, ctx());
    expect(doc.rows.filter(r => r.kind === 'item').map(r => r.cells.slice(8))).toEqual([
      ['2,00', '15,00', '30,00'], ['2,00', '15,00', '30,00'],
    ]);
    expect(doc.rows.find(r => r.kind === 'grandTotal')?.cells[10]).toBe('60,00');
    const prices = buildProjectDocument('cuadroPrecios2', items, s().schedule, ctx());
    expect(prices.rows.filter(r => r.kind === 'part').map(r => r.cells[3])).toEqual(['15,00', '15,00']);
  });

  it('explains the measurement and warns when the estimate uses a different quantity', () => {
    const doc = buildProjectDocument('presupuestoMediciones', [{
      ...item(post), parentId: null, quantity: 10, measurementColumns: [{ key: 'e', name: 'Factor' }],
      measurementLines: [{ id: 'line', description: '', count: 2, length: null, width: null, height: null, expression: 'a+e', extra: { e: 3 } }],
    }], s().schedule, ctx());
    expect(doc.rows.find(r => r.kind === 'line')?.cells[2]).toBe('[= a+e] · Factor × 3,00');
    const total = doc.rows.find(r => r.kind === 'itemTotal')!;
    expect(total.cells[2]).toContain('difiere');
    expect(total.cells.slice(7, 9)).toEqual(['5,00', '10,00']);
  });

  it('keeps figures, words and parts in agreement at half cents', () => {
    const p = { ...item(post), parentId: null, unitPrice: 1.005, quantity: 1, total: 1.005 };
    const one = buildProjectDocument('cuadroPrecios1', [p], s().schedule, ctx());
    expect(one.rows[0].cells[3]).toBe('1,01');
    expect(one.rows[1].cells[2]).toBe('UN EURO CON UN CÉNTIMO');
    const two = buildProjectDocument('cuadroPrecios2', [p], s().schedule, ctx());
    expect(two.rows.filter(r => ['part', 'itemTotal'].includes(r.kind)).map(r => r.cells[3])).toEqual(['1,01', '1,01']);
  });

  it('does not divide a monitoring post child price twice', () => {
    const p = s().addBewakingspost(chapter);
    s().updateItem(p, 'quantity', 2);
    const child = s().addRegel(p);
    s().updateItem(child, 'resourceType', 'arbeid');
    s().updateItem(child, 'quantity', 4);
    s().updateItem(child, 'normUnitPrice', 25);
    expect(item(p).unitPrice).toBeGreaterThan(0);
    expect(priceParts(item(p), s().items)).toEqual([{ key: 'labour', amount: item(p).unitPrice }]);
  });

  it('price list no. 2: without a quantity only the total', () => {
    s().updateItem(post, 'quantity', 0);
    expect(priceParts(item(post), s().items)).toEqual([]);
  });

  it('says so when there is nothing to show', () => {
    s().setItems([]);
    const doc = build('cuadroPrecios1');
    expect(doc.rows).toEqual([]);
    expect(doc.empty).toBeTruthy();
  });

  it('goes to the PDF request only for these views', async () => {
    expect(await projectDocumentFor('bouw1', s().items, s().schedule)).toBeNull();
    const doc = await projectDocumentFor('cuadroPrecios1', s().items, s().schedule);
    expect(doc?.rows.some((r) => r.kind === 'words')).toBe(true);
  });

  it('prints in the browser with the same rows', () => {
    const html = printHtmlNow(s().schedule, s().items, 'cuadroPrecios1', true, undefined, 'portrait', 'A4');
    expect(html).toContain('pd-words');
    expect(html).toContain(amountInWordsEs(item(post).unitPrice, 'EUR'));
    // No markups or totals block under a price list.
    expect(html).not.toContain('<tr class="total-row">');
    expect(html).not.toContain('<tr class="subtotal-row">');
  });

  describe('signatures under the Resumen', () => {
    const resumen = () => buildProjectDocument('resumen', s().items, s().schedule, ctx());

    it('by default: place and date, and "Elaboró" with the author', () => {
      s().setSchedule({ author: 'Juan García', reportDate: '2026-12-22' });
      const doc = resumen();
      expect(doc.signatures).toEqual({
        placeDate: 'En ……………………, a 22 de diciembre de 2026',
        signers: [{ role: 'Elaboró', name: 'Juan García' }],
      });
    });

    it('follows the choice in the report properties', () => {
      s().setSchedule({
        author: 'Juan García', client: 'Ayuntamiento de Toledo', reportDate: '2026-12-22',
        reportSignatures: { placeDate: true, place: ' Madrid ', prepared: true, preparedBy: 'Ana Ruiz', approved: true, approvedBy: '', client: true },
      });
      expect(resumen().signatures).toEqual({
        placeDate: 'En Madrid, a 22 de diciembre de 2026',
        signers: [
          { role: 'Elaboró', name: 'Ana Ruiz' },
          { role: 'Aprobó', name: '' },
          { role: 'El cliente', name: 'Ayuntamiento de Toledo' },
        ],
      });
    });

    it('has none when everything is switched off, under other documents or without chapters', () => {
      s().setSchedule({ reportSignatures: { placeDate: false, place: '', prepared: false, preparedBy: '', approved: false, approvedBy: '', client: false } });
      expect(resumen().signatures).toBeNull();
      s().setSchedule({ reportSignatures: undefined });
      expect(build('cuadroPrecios1').signatures).toBeNull();
      s().setItems([]);
      expect(resumen().signatures).toBeNull();
    });

    it('goes with the PDF request and is printed in the browser under the table', async () => {
      s().setSchedule({ author: 'Juan García', reportSignatures: { placeDate: true, place: 'Madrid', prepared: true, preparedBy: '', approved: false, approvedBy: '', client: false } });
      // Report language as set (not necessarily Spanish here): check the names, not the captions.
      expect((await projectDocumentFor('resumen', s().items, s().schedule))?.signatures?.signers.map((x) => x.name)).toEqual(['Juan García']);
      const html = printHtmlNow(s().schedule, s().items, 'resumen', true, undefined, 'portrait', 'A4');
      expect(html.indexOf('class="pd-signatures"')).toBeGreaterThan(html.indexOf('</table>'));
      expect(html).toContain('<p class="pd-place-date">');
      expect(html).toContain('Madrid');
      expect(html).toContain('<div class="pd-sign-name">Juan García</div>');
      expect(printHtmlNow(s().schedule, s().items, 'cuadroPrecios1', true, undefined, 'portrait', 'A4')).not.toContain('class="pd-signatures"');
    });
  });
});
