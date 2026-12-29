/** Where quantities come from: drawings, models, and the checks on them. The files and undo are in files.ts. */
import { useAppStore } from '@/state/appStore';
import { uiText } from '@/i18n/uiText';
import { nextMeasurementNumber } from '@/services/pdf/pdfWorkspace';
import { variantCalculatedItems, withVariantTotals } from '@/services/grid/variantTotals';
import { getQuantityOrigin, pdfLinkUnit, type QuantityOrigin } from '@/services/quantity/quantityOrigin';
import { applyQuantityUpdate, proposeQuantityUpdate } from '@/services/quantity/quantityUpdate';
import { reviewBudget, type ReviewFilter } from '@/services/review/budgetReview';
import type { ItemPatch } from '@/state/slices/costItemsSlice';
import type { CostItem, QuantityLink } from '@/types/costModel';
import type { PdfMeasurementType, PdfPoint, SavedPdfMeasurement } from '@/types/pdfWorkspace';
import type { TakeoffElement } from '@/services/ifc/ifcTakeoff';
import type { RevisionPreview } from '@/services/revisions/revisionCommands';
import { quantitySourceOf, rowNote, rowOutput } from '../rowFields';
import { sameValue } from '../sameValue';
import { byId, desktop, fail, filled, pageOf, row, store, type Handlers } from './common';

/** The words of priceUpdate.preview where the app has others. */
const UPDATE_STATUS: Record<string, string> = { override: 'ownQuantity', unit: 'otherUnit', inactive: 'otherVariant' };
const WITH_QUANTITY = ['begrotingspost', 'bewakingspost', 'regel'];
/** How a takeoff names the number of elements; `count` in a command. */
const COUNT = '__count__';
/** One PDF point on paper, in millimetres. */
const POINT = 25.4 / 72;

function rowWithQuantity(id: string): CostItem {
  const item = row(id);
  return WITH_QUANTITY.includes(item.rowType) ? item : fail(`row ${id} is not an item, controlItem or resource; only these have a quantity.`);
}

/** A link takes the place of the measurement lines; a person is asked first, so here it is refused. */
function linkable(id: string): CostItem {
  const item = rowWithQuantity(id);
  if (item.measurementLines?.length) fail(`the quantity of row ${id} is the sum of its measurement lines. Remove these first, with row.setMeasurementLines and an empty list.`);
  return item;
}

/** A row with its new quantity, as row.set gives it. */
function linkedRow(id: string) {
  const { items, schedule } = store();
  return filled({ ...rowOutput(withVariantTotals([row(id)], items, schedule)[0]), note: rowNote(row(id), variantCalculatedItems(items, schedule), ['quantity']) });
}

/** Let a row take its quantity from a source, in place of the link it had. Returns the row. */
export function takeOver(rowId: string, quantityLink: QuantityLink, quantity: number, unit?: CostItem['unit']) {
  const item = linkable(rowId);
  // The same link again would only change the moment it was taken over.
  if (item.excelLink || !sameValue([item.quantityLink, item.quantity, item.unit], [quantityLink, quantity, unit ?? item.unit])) {
    const patches: ItemPatch[] = [{ id: rowId, field: 'quantityLink', value: quantityLink }, { id: rowId, field: 'quantity', value: quantity }];
    if (unit) patches.push({ id: rowId, field: 'unit', value: unit });
    if (item.excelLink) patches.push({ id: rowId, field: 'excelLink', value: null });
    store().updateItems(patches);
  }
  return linkedRow(rowId);
}

/** One of the places a quantity comes from. */
function place({ quantityLink: link, excelLink }: CostItem, { id, name, page, measurementId, elementIds, quantityKey }: QuantityOrigin['sources'][number]) {
  if (!link) return { path: id, sheet: excelLink?.sheet, cell: excelLink?.cell };
  if (link.source === 'pdf') return { drawingId: id, name, page, measurementId };
  if (link.source === 'spreadsheet') return { sheetId: id, name, cell: link.cellRef.toUpperCase() };
  return { modelId: id, name, elementCount: elementIds?.length, quantity: quantityKey === COUNT ? 'count' : quantityKey };
}

// Drawings

const drawings = () => store().schedule.pdfWorkspace?.sources ?? [];
const drawing = (id: string) => byId(drawings(), id, 'drawing', 'drawing.list');
const measurementOf = (id: string, measurementId: string) => byId(drawing(id).measurements, measurementId, 'measurement on this drawing', 'drawing.list');

const measured = (m: SavedPdfMeasurement) => filled({
  id: m.id, name: m.label, kind: m.type, page: m.page, value: m.value, unit: pdfLinkUnit(m.type),
  fromOpenPdfStudio: m.origin === 'open-pdf-studio' || undefined,
  // An old export of Open PDF Studio does not say which drawing it is from.
  unverified: (m.origin === 'open-pdf-studio' && !m.sourceVerified) || undefined,
});
/** 50 for a drawing of 1:50, when it is printed at its true size. */
const ratio = (millimetresPerPoint: number) => Math.round(millimetresPerPoint / POINT * 100) / 100;

async function onPage<T>(id: string, page: number, action: string, params: object): Promise<T> {
  try { return await desktop<T>(action, { sourceId: id, page, ...params }); } catch (error) {
    if (error instanceof Error && error.message === 'Ongeldige PDF-pagina.') fail(`the drawing has no page ${page}.`);
    throw error;
  }
}

// Models

const models = () => store().schedule.ifcTakeoff?.models ?? [];
const model = (id: string) => byId(models(), id, 'model', 'model.list');

const element = ({ expressId, globalId, name, type, quantities }: TakeoffElement) => ({
  id: expressId, ...filled({ globalId, name, type }), quantities: quantities.map(({ key, value, unit }) => ({ name: key, value, unit })),
});

function count(entries: { status: string }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { status } of entries) counts[status] = (counts[status] ?? 0) + 1;
  return counts;
}

export const sourceHandlers: Handlers = {
  'quantity.getSource': ({ rowId }: { rowId: string }) => {
    const item = rowWithQuantity(rowId);
    const quantitySource = quantitySourceOf(item);
    const origin = getQuantityOrigin(item, store());
    return filled({
      quantitySource,
      // The app does not read an Excel file again by itself.
      status: quantitySource === 'excel' ? 'unchecked' : origin.status,
      quantity: item.quantity, unit: item.unit,
      sourceValue: quantitySource === 'manual' ? null : origin.value, sourceUnit: origin.unitMismatch ? origin.unit : null,
      // For a model that is the number of every element.
      label: origin.label, formula: quantitySource === 'model' ? null : origin.formula,
      sources: origin.sources.length ? origin.sources.map(source => place(item, source)) : null, capturedAt: origin.captured?.capturedAt,
    });
  },

  'quantity.showSource': async ({ rowId, index = 0 }: { rowId: string; index?: number }) => {
    const item = rowWithQuantity(rowId);
    const link = item.quantityLink ?? fail(`the quantity of row ${rowId} does not come from a drawing, a cell or a model.`);
    const origin = getQuantityOrigin(item, store());
    if (origin.status === 'missing') fail(`the source of row ${rowId} is gone; the row keeps its quantity.`);
    if (index >= origin.sources.length) fail(`index is at most ${origin.sources.length - 1}.`);
    if (link.source !== 'spreadsheet') store().setActiveSubSheet(null);
    const { openQuantitySource } = await import('@/services/quantity/quantitySourceActions');
    const opened = await openQuantitySource(rowId, index);
    return {
      quantitySource: quantitySourceOf(item), ...place(item, origin.sources[index]),
      ...('geometryLoaded' in opened && opened.geometryLoaded === false
        ? { loaded: false, note: 'The model itself is not loaded, so its elements are not on the screen. model.add with the same file loads it.' } : {}),
    };
  },

  'quantity.previewUpdate': ({ rows: list, limit, offset }: { rows: { code: string; quantity: number; unit?: string }[]; limit?: number; offset?: number }) => {
    if (!store().activeDocumentId) fail('no estimate is open. file.new opens one.');
    const { proposalId, rows, withoutCode, beforeTotal, afterTotal } = proposeQuantityUpdate(list);
    const { entries, ...page } = pageOf(rows.filter(entry => entry.status !== 'unchanged'), { limit, offset });
    return {
      proposalId, counts: count(rows), estimateTotal: { before: beforeTotal, after: afterTotal }, ...page,
      rows: entries.map(({ itemId, code, description, before, after, status, unit, listUnit, ownLineQuantities }) =>
        filled({ rowId: itemId, code, description, status, before, after, unit, listUnit, ownLineQuantities })),
      ...(withoutCode ? { note: `${withoutCode} items have no code and are left alone.` } : {}),
    };
  },

  'quantity.applyUpdate': ({ proposalId, rowIds }: { proposalId: string; rowIds: string[] }) => ({ changed: applyQuantityUpdate(proposalId, rowIds) }),

  'quantity.unlink': ({ rowId }: { rowId: string }) => {
    const item = rowWithQuantity(rowId);
    const links = (['quantityLink', 'excelLink'] as const).filter(field => item[field]);
    if (!links.length) {
      fail(`row ${rowId} has no link${item.measurementLines?.length ? '; its quantity is the sum of its measurement lines (row.setMeasurementLines)' : ''}.`);
    }
    store().updateItems(links.map(field => ({ id: rowId, field, value: null })));
    return linkedRow(rowId);
  },

  'drawing.list': () => ({
    drawings: drawings().map(({ id, fileName, pageScales, measurements }) => ({
      id, fileName,
      scales: Object.entries(pageScales).map(([page, scale]) => ({ page: Number(page), ratio: ratio(scale) })),
      measurements: measurements.map(measured),
    })),
  }),

  'drawing.add': async ({ fileName, dataBase64 }: { fileName: string; dataBase64: string }) => {
    const { sourceId } = await desktop<{ sourceId: string }>('pdf.add', { fileName, dataBase64 });
    return { id: sourceId };
  },

  'drawing.show': ({ id, page = 1 }: { id: string; page?: number }) => {
    const { fileName, dxf } = drawing(id);
    const { schedule, setSchedule, setActiveSubSheet, setActiveContentTab } = store();
    // The viewer goes to page 1 when it opens another drawing, unless this says otherwise.
    useAppStore.setState({ pdfTargetMeasurementId: null, pdfPage: page, pdfTargetPage: { sourceId: id, page } });
    setSchedule({ pdfWorkspace: { ...schedule.pdfWorkspace!, activeSourceId: id } });
    setActiveSubSheet(null);
    setActiveContentTab(dxf ? 'cad' : 'pdf');
    return { id, fileName, page };
  },

  'drawing.remove': async ({ id }: { id: string }) => {
    drawing(id);
    await desktop('pdf.removeSource', { sourceId: id });
    return { removedIds: [id] };
  },

  'drawing.calibrate': async ({ id, page, points, meters }: { id: string; page: number; points: PdfPoint[]; meters: number }) => {
    drawing(id);
    if (points[0].x === points[1].x && points[0].y === points[1].y) fail('the two points are the same.');
    const { mmPerPoint } = await onPage<{ mmPerPoint: number }>(id, page, 'pdf.calibrate', { points, distanceMeters: meters });
    return { page, ratio: ratio(mmPerPoint), measurements: drawing(id).measurements.filter(m => m.page === page).map(measured) };
  },

  'drawing.measure': async ({ id, page, kind, points, name }: { id: string; page: number; kind: PdfMeasurementType; points: PdfPoint[]; name?: string }) => {
    const { pageScales, measurements } = drawing(id);
    if (kind !== 'count' && !pageScales[String(page)]) fail(`page ${page} has no scale yet; set it with drawing.calibrate.`);
    const kindName = kind === 'length' ? uiText('pdf.length', 'Length') : kind === 'area' ? uiText('pdf.area', 'Area') : uiText('pdf.marks.tool', 'Count');
    const label = name ?? `${kindName} ${nextMeasurementNumber(measurements, kind)}`;
    return measured(await onPage<SavedPdfMeasurement>(id, page, 'pdf.measure', { type: kind, points, label }));
  },

  'drawing.removeMeasurement': async ({ id, measurementId }: { id: string; measurementId: string }) => {
    measurementOf(id, measurementId);
    await desktop('pdf.removeMeasurement', { sourceId: id, measurementId });
    return { removedIds: [measurementId] };
  },

  'drawing.importMeasurements': async ({ id, export: exported, allowUnverifiedSource }: { id: string; export: object; allowUnverifiedSource?: boolean }) => {
    drawing(id);
    await desktop('pdf.importMeasurements', { sourceId: id, export: exported, allowUnverifiedSource: allowUnverifiedSource === true });
    return { measurements: drawing(id).measurements.filter(m => m.origin === 'open-pdf-studio').map(measured) };
  },

  'quantity.linkMeasurement': ({ rowId, drawingId, measurementId }: { rowId: string; drawingId: string; measurementId: string }) => {
    const { type, value } = measurementOf(drawingId, measurementId);
    return takeOver(rowId, { source: 'pdf', measurementId, kind: type }, value, pdfLinkUnit(type));
  },

  'drawing.compare': async ({ fromId, toId }: { fromId: string; toId: string }) => {
    drawing(fromId); drawing(toId);
    if (fromId === toId) fail('fromId and toId are the same drawing.');
    const { pageScalesBefore, pageScalesAfter, rows } = await desktop<{ pageScalesBefore: Record<string, number>; pageScalesAfter: Record<string, number>;
      rows: { id: string; label: string; before: number | null; after: number | null; status: string }[] }>('revisions.pdf', { previousId: fromId, nextId: toId });
    const scale = (scales: Record<string, number>, page: string) => scales[page] ? ratio(scales[page]) : null;
    return {
      scales: [...new Set([...Object.keys(pageScalesBefore), ...Object.keys(pageScalesAfter)])]
        .map(page => ({ page: Number(page), before: scale(pageScalesBefore, page), after: scale(pageScalesAfter, page) })),
      measurements: rows.map(({ id, label, before, after, status }) => ({ id, name: label, status, before, after })),
    };
  },

  'model.add': async ({ fileName, dataBase64 }: { fileName: string; dataBase64: string }) => {
    const { modelId, elementCount } = await desktop<{ modelId: string; elementCount: number }>('ifc.load', { fileName, dataBase64 });
    return { id: modelId, elementCount };
  },

  'model.list': () => ({ models: models().map(({ id, fileName, elements }) => ({ id, fileName, elementCount: elements.length })) }),

  'model.listElements': async ({ modelId, search, ...page }: { modelId?: string; search?: string; limit?: number; offset?: number }) => {
    if (modelId) model(modelId);
    const { entries, ...rest } = pageOf(await desktop<TakeoffElement[]>('ifc.listElements', { modelId, search }), page);
    return { ...rest, elements: entries.map(element) };
  },

  'viewer.select': async ({ elementIds, search }: { elementIds?: number[]; search?: string }) => {
    if (!elementIds === (search === undefined)) fail('give elementIds or search, one of the two.');
    const selected = await desktop<{ elementIds: number[] }>(elementIds ? 'ifc.select' : 'ifc.selectFiltered', elementIds ? { elementIds } : { search });
    return { selected: selected.elementIds.length };
  },

  'viewer.getSelection': () => desktop('ifc.getSelection'),

  'viewer.setIsolated': async ({ on }: { on: boolean }) => {
    const { elementIds } = await desktop<{ elementIds: number[] }>('ifc.getSelection');
    if (on && !elementIds.length) fail('nothing is selected; use viewer.select first.');
    await desktop('ifc.isolate', { enabled: on });
    return { on };
  },

  'model.takeoff': async ({ quantity, modelId, elementIds, rowId }: { quantity: string; modelId?: string; elementIds?: number[]; rowId?: string }) => {
    if (modelId) model(modelId);
    if (rowId) linkable(rowId);
    const { value, unit } = await desktop<{ value: number; unit: string }>('ifc.takeoff', { quantityKey: quantity === 'count' ? COUNT : quantity, modelId, elementIds, itemId: rowId });
    if (!rowId) return { value, unit };
    // The model takes the place of an Excel file. Not with updateItems: that would be a second undo step.
    if (row(rowId).excelLink) useAppStore.setState(({ items }) => ({ items: items.map(item => item.id === rowId ? { ...item, excelLink: null } : item) }));
    return { value, unit, row: linkedRow(rowId) };
  },

  'viewer.fit': async () => {
    await desktop('ifc.fit');
    return null;
  },

  'modelUpdate.preview': async ({ fromId, toId, ...page }: { fromId: string; toId: string; limit?: number; offset?: number }) => {
    model(fromId); model(toId);
    if (fromId === toId) fail('fromId and toId are the same model.');
    const preview = await desktop<RevisionPreview>('revisions.preview', { previousId: fromId, nextId: toId });
    const { entries, ...found } = pageOf(preview.rows.map(({ itemId, description, before, after, unit, status }) =>
      ({ rowId: itemId, description, status: UPDATE_STATUS[status] ?? status, before, after, unit })), page);
    const elements = preview.differences.filter(({ status }) => status !== 'unchanged' && status !== 'renumbered');
    return {
      proposalId: preview.proposalId, ...found, counts: count(preview.rows.map(({ status }) => ({ status: UPDATE_STATUS[status] ?? status }))), rows: entries,
      ...(preview.rows.length ? {} : { note: `No row takes its quantity from model ${fromId}; model.takeoff links one.` }),
      elementCounts: count(preview.differences),
      elements: pageOf(elements, page).entries.map(({ name, status, oldId, newId, quantities }) => ({
        ...filled({ name, status, fromElementId: oldId, toElementId: newId }), quantities: quantities.filter(q => q.before !== q.after).map(({ key, ...rest }) => ({ name: key, ...rest })),
      })),
    };
  },

  'modelUpdate.apply': async ({ proposalId, rowIds }: { proposalId: string; rowIds: string[] }) => {
    const { count: changed } = await desktop<{ count: number }>('revisions.apply', { proposalId, itemIds: rowIds });
    return { changed };
  },

  'modelUpdate.discard': async ({ proposalId }: { proposalId: string }) => { await desktop('revisions.discard', { proposalId }); },

  'review.list': ({ category = 'all', ...page }: { category?: ReviewFilter; limit?: number; offset?: number }) => {
    const { issues, counts } = reviewBudget(store());
    const { entries, ...found } = pageOf(issues.filter(issue => category === 'all' || issue.category === category), page);
    return {
      counts, ...found,
      issues: entries.map(({ itemId, number, description, category, code, severity, quantity, unit, source }) => filled({
        rowId: itemId, number, description, category, problem: code.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase()), severity, quantity, unit,
        ...(source ? { quantitySource: quantitySourceOf(row(itemId)), sourceLabel: source.label, sourceValue: source.value, sourceUnit: source.unit } : {}),
      })),
    };
  },

  'review.show': ({ category = 'all' }: { category?: ReviewFilter }) => {
    store().setReviewFilter(category);
    store().setActiveSubSheet(null);
    store().setActiveContentTab('review');
    return { category };
  },
};
