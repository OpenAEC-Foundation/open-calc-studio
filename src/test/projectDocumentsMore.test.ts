// #161: the other Spanish project documents — measurements, estimate, summary,
// price justification and resource list.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { loadLocale } from '@/i18n/config';
import { makeReportContext } from '@/i18n/reportI18n';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { withCountryDefaults } from '@/services/project/newEstimateCountry';
import { getGrandTotal } from '@/services/calculation/calculator';
import { amountInWordsEs, toCents } from '@/services/report/amountInWordsEs';
import { buildProjectDocument, type ProjectDocument } from '@/services/report/projectDocuments';
import { PROJECT_DOCUMENT_VIEWS, type ProjectDocumentView } from '@/services/report/projectDocumentViews';
import { printHtmlNow } from '@/services/print/printService';

const s = () => useAppStore.getState();
const money = (value: number) => new Intl.NumberFormat('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
const parse = (text: string) => Number(text.replace(/\./g, '').replace(',', '.'));

describe('more project documents (#161)', () => {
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
    s().updateItem(post, 'notes', 'Excavación en zanja en terreno compacto.');
    s().updateItem(post, 'quantity', 10);
    labour = s().addRegel(post);
    s().updateItem(labour, 'code', 'MO001');
    s().updateItem(labour, 'description', 'Peón ordinario');
    s().updateItem(labour, 'unit', 'u');
    s().updateItem(labour, 'resourceType', 'arbeid');
    s().updateItem(labour, 'quantity', 4);
    s().updateItem(labour, 'normUnitPrice', 25);
    material = s().addRegel(post);
    s().updateItem(material, 'code', 'MT001');
    s().updateItem(material, 'description', 'Arena');
    s().updateItem(material, 'resourceType', 'materiaal');
    s().updateItem(material, 'quantity', 3);
    s().updateItem(material, 'normUnitPrice', 15.5);
  });

  const build = (view: ProjectDocumentView) => buildProjectDocument(view, s().items, s().schedule, makeReportContext('es', 'ES'));
  const kinds = (doc: ProjectDocument) => doc.rows.map((r) => r.kind);
  const item = (id: string) => s().items.find((i) => i.id === id)!;
  const lines = [
    { id: 'a', description: 'Zanja norte', count: 1, length: 12, width: 0.6, height: 0.8 },
    { id: 'b', description: 'Zanja sur', count: 1, length: 9.5, width: 0.6, height: 0.8 },
  ];

  it('lists the eight documents in the Spanish order, then the overviews', () => {
    expect(PROJECT_DOCUMENT_VIEWS).toEqual([
      'mediciones', 'presupuestoMediciones', 'presupuesto', 'resumen',
      'cuadroPrecios1', 'cuadroPrecios2', 'justificacionPrecios', 'listadoRecursos',
      'orderList', 'largestItems', 'chapterCosts',
    ]);
  });

  it('measurements: the lines and quantities, no prices and no money totals', () => {
    s().setMeasurementLines(post, lines);
    const doc = build('mediciones');
    expect(doc.title).toBe('Mediciones');
    expect(doc.columns.map((c) => c.key)).toEqual(['code', 'unit', 'description', 'count', 'length', 'width', 'height', 'partial', 'quantity']);
    expect(kinds(doc)).toEqual(['chapter', 'item', 'text', 'line', 'line', 'itemTotal', 'spacer']);
    expect(doc.rows.every((r) => r.cells.length === 9)).toBe(true);
    expect(doc.rows[3].cells.slice(2, 8)).toEqual(['Zanja norte', '1', '12,00', '0,60', '0,80', '5,76']);
  });

  it('estimate: quantity, price and amount on the item row, no measurement lines', () => {
    s().setMeasurementLines(post, lines);
    const doc = build('presupuesto');
    expect(doc.title).toBe('Presupuesto');
    expect(doc.columns.map((c) => c.key)).toEqual(['code', 'unit', 'description', 'quantity', 'price', 'amount']);
    expect(kinds(doc)).toEqual(['chapter', 'item', 'text', 'chapterTotal', 'grandTotal']);
    const p = item(post);
    expect(doc.rows[1].cells).toEqual(['01.01', 'm³', 'Excavación en zanja', expect.any(String), money(p.unitPrice), money(p.total)]);
    expect(doc.rows[4].cells[5]).toBe(money(p.total));
  });

  it('summary without markups: the chapters, the total and the total in words', () => {
    const doc = build('resumen');
    expect(doc.title).toBe('Resumen de presupuesto');
    expect(doc.columns.map((c) => c.key)).toEqual(['code', 'description', 'amount', 'percent']);
    expect(kinds(doc)).toEqual(['item', 'grandTotal', 'spacer', 'words']);
    const total = item(chapter).total;
    expect(doc.rows[0].cells).toEqual(['01', 'MOVIMIENTO DE TIERRAS', money(total), '100,00']);
    expect(doc.rows[3].cells[1]).toBe(`Asciende el presupuesto a la expresada cantidad de ${amountInWordsEs(total, 'EUR')}`);
  });

  it('summary with the Spanish markups and IVA adds up to the estimate total', () => {
    const { items } = withCountryDefaults(createDefaultSchedule(), createDefaultItems(), 'ES', 'es');
    s().setItems(items);
    const ch = s().addChapter(null);
    s().updateItem(ch, 'code', '01');
    s().updateItem(ch, 'description', 'CIMENTACIÓN');
    const p = s().addItem(ch);
    s().updateItem(p, 'quantity', 10);
    s().updateItem(p, 'materialPrice', 100);
    const doc = build('resumen');
    const labels = doc.rows.map((r) => r.cells[1]);
    expect(labels[1]).toBe('Total presupuesto de ejecución material');
    const gg = doc.rows.find((r) => r.cells[1].startsWith('Gastos generales'))!;
    expect(gg.cells[3]).toBe('13,00');
    expect(labels.some((l) => l.startsWith('Beneficio industrial'))).toBe(true);
    expect(labels.some((l) => l.startsWith('IVA'))).toBe(true);
    const grand = doc.rows.find((r) => r.kind === 'grandTotal')!;
    expect(parse(grand.cells[2])).toBeCloseTo(getGrandTotal(s().items), 2);
    // Every amount above the grand total adds up to it, to the cent, as printed.
    const above = doc.rows.slice(1, doc.rows.indexOf(grand)).filter((r) => r.kind === 'line' || r === doc.rows[1]);
    expect(above.reduce((sum, r) => sum + parse(r.cells[2]), 0)).toBeCloseTo(parse(grand.cells[2]), 2);
    expect(doc.rows[doc.rows.length - 1].cells[1]).toContain(amountInWordsEs(toCents(getGrandTotal(s().items)), 'EUR'));
  });

  it('price justification: each line per unit of the item, adding up to the price', () => {
    const doc = build('justificacionPrecios');
    expect(doc.title).toBe('Justificación de precios');
    expect(kinds(doc)).toEqual(['chapter', 'item', 'line', 'line', 'itemTotal', 'spacer']);
    const [, , peon, arena, total] = doc.rows;
    // 4 hours for 10 m³ = 0.4 h per m³, at the hourly price of the line.
    const hourly = item(labour).total / 4;
    expect(peon.cells).toEqual(['MO001', 'u', 'Peón ordinario', '0,400', money(hourly), money(hourly * 0.4)]);
    expect(arena.cells.slice(3)).toEqual(['0,300', '15,50', '4,65']);
    expect(total.cells[5]).toBe(money(item(post).unitPrice));
  });

  it('price justification: an item on its own price is split like price list no. 2', () => {
    s().setItems([]);
    const ch = s().addChapter(null);
    const p = s().addItem(ch);
    s().updateItem(p, 'quantity', 2);
    s().updateItem(p, 'materialPrice', 40);
    s().updateItem(p, 'laborPrice', 10);
    const doc = build('justificacionPrecios');
    expect(kinds(doc)).toEqual(['chapter', 'item', 'part', 'part', 'itemTotal', 'spacer']);
    expect(doc.rows.find((r) => r.kind === 'itemTotal')!.cells[5]).toBe('50,00');
  });

  it('a line with a price and a wage on a norm is material plus labour in hours', () => {
    s().updateItem(material, 'normQuantity', 0.4);
    s().updateItem(material, 'laborPrice', 25);
    const m = item(material);
    const wage = m.laborPrice!;
    const norm = m.normQuantity! / (m.normFactor || 1);
    const just = build('justificacionPrecios');
    const labourRow = just.rows.find((r) => r.cells[2] === 'Arena · Mano de obra')!;
    // 3 units × 0.4 h = 1.2 h for 10 m³ = 0.12 h per m³ at the hourly wage.
    expect(labourRow.cells[3]).toBe('0,120');
    expect(labourRow.cells[4]).toBe(money(wage / norm));
    expect(just.rows.find((r) => r.kind === 'itemTotal')!.cells[5]).toBe(money(item(post).unitPrice));
    expect(just.rows.some((r) => r.cells[2] === 'Resto de obra')).toBe(false);
    const list = build('listadoRecursos');
    const material2 = list.rows.find((r) => r.cells[2] === 'Arena' && r.cells[4] === '15,50')!;
    expect(material2.cells[5]).toBe(money(3 * 15.5));
    const labour2 = list.rows.find((r) => r.cells[2] === 'Arena' && r !== material2)!;
    expect(labour2.cells[3]).toBe('1,20');
    expect(labour2.cells[5]).toBe(money(3 * wage));
  });

  it('price justification: what the lines leave unexplained shows as a rest', () => {
    s().updateItem(material, 'quantity', 0);
    s().updateItem(post, 'materialPrice', 50);
    const doc = build('justificacionPrecios');
    const price = item(post).unitPrice;
    const shown = doc.rows.filter((r) => r.kind === 'line' || r.kind === 'part').reduce((sum, r) => sum + parse(r.cells[5]), 0);
    expect(shown).toBeCloseTo(Math.round(price * 100) / 100, 2);
  });

  it('resource list: resources added up per kind, with a total', () => {
    const second = s().addItem(chapter);
    s().updateItem(second, 'quantity', 5);
    const again = s().addRegel(second);
    s().updateItem(again, 'code', 'MO001');
    s().updateItem(again, 'description', 'Peón ordinario');
    s().updateItem(again, 'unit', 'u');
    s().updateItem(again, 'resourceType', 'arbeid');
    s().updateItem(again, 'quantity', 2);
    s().updateItem(again, 'normUnitPrice', 25);
    const doc = build('listadoRecursos');
    expect(doc.title).toBe('Listado de recursos');
    expect(kinds(doc)).toEqual(['chapter', 'line', 'chapterTotal', 'chapter', 'line', 'chapterTotal', 'grandTotal']);
    expect(doc.rows[0].cells[2]).toBe('Mano de obra');
    // The same labourer in two items is one line: 4 + 2 hours.
    const hourly = item(labour).total / 4;
    expect(doc.rows[1].cells.slice(3)).toEqual(['6,00', money(hourly), money(hourly * 6)]);
    expect(doc.rows[doc.rows.length - 1].cells[5]).toBe(money(hourly * 6 + 3 * 15.5));
  });

  it('says so when there is nothing to show', () => {
    s().setItems([]);
    for (const view of ['mediciones', 'presupuesto', 'resumen', 'justificacionPrecios', 'listadoRecursos'] as const) {
      const doc = build(view);
      expect(doc.rows).toEqual([]);
      expect(doc.empty).toBeTruthy();
    }
  });

  it('prints the summary in the browser with the total in words', () => {
    const html = printHtmlNow(s().schedule, s().items, 'resumen', true, undefined, 'portrait', 'A4');
    expect(html).toContain('pd-words');
    expect(html).toContain(amountInWordsEs(item(chapter).total, 'EUR'));
  });
});
