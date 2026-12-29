import type { CostItem, CostSchedule, QuantityLink, SubSheet } from '@/types/costModel';
import type { IfcQuantity } from '@/state/slices/linkableSourcesSlice';
import { createPdfQuantityResolver, type PdfQuantityResolver } from '@/services/pdf/pdfWorkspace';
import i18next from 'i18next';
import { formatDecimals } from '@/utils/formatting';
import { formatUnit } from '@/i18n/formatUnit';
import { hasQuantityPerParent, perUnitPostIds } from '@/services/calculation/perUnitQuantity';
import { followsPostQuantity, measurementDecimalsOf, measurementSum, quantityMatchesLines } from '@/services/measurement/measurementLines';

export interface QuantityOrigin {
  source: 'manual' | 'spreadsheet' | 'pdf' | 'ifc' | 'excel' | 'measurement' | 'post';
  label: string;
  sources: { id: string; name: string; page?: number; measurementId?: string; elementIds?: number[]; quantityKey?: string }[];
  formula: string;
  value: number | null;
  unit: string;
  capturedAt?: string;
  verified?: boolean;
}
const pdfOrigins = new WeakMap<PdfQuantityResolver, Map<string, QuantityOrigin | null>>();

/** Unit of a PDF quantity: areas (and their sum) in m², lengths (and their sum) in m, counts in pieces. */
export function pdfLinkUnit(kind: Extract<QuantityLink, { source: 'pdf' }>['kind']): 'm' | 'm²' | 'st' {
  if (kind === 'count') return 'st';
  return kind === 'area' || kind === 'sum-area' ? 'm²' : 'm';
}

export interface QuantityOriginContext { schedule: CostSchedule; subSheets: SubSheet[]; ifcQuantities?: IfcQuantity[]; /** Om te zien of een rekenregel het aantal van zijn post volgt (#165). */ items?: CostItem[]; /** Internal, batch-local PDF index. */ pdfResolver?: PdfQuantityResolver }
export interface QuantityOriginInfo extends QuantityOrigin { status: 'manual' | 'linked' | 'missing' | 'different'; currentValue: number | null; unitMismatch: boolean; captured?: QuantityOrigin }

/** Metadata only: never embed PDF bytes, model geometry or spreadsheet contents. */
export function resolveQuantityOrigin(link: QuantityLink, context: QuantityOriginContext): QuantityOrigin | null {
  if (link.source === 'spreadsheet') {
    const sheet = context.subSheets.find(sheet => sheet.id === link.sheetId);
    const cell = sheet?.cells[link.cellRef.toUpperCase()];
    const value = cell ? cell.computed ?? Number.parseFloat(cell.value) : NaN;
    if (!sheet || !cell || !Number.isFinite(value)) return null;
    return { source: 'spreadsheet', label: `${sheet.name}!${link.cellRef.toUpperCase()}`, sources: [{ id: sheet.id, name: sheet.name }], formula: cell.value.startsWith('=') ? cell.value : `${sheet.name}!${link.cellRef.toUpperCase()}`, value, unit: '' };
  }
  if (link.source === 'pdf') {
    const kind = link.kind === 'sum-area' ? 'area' : link.kind === 'sum-length' ? 'length' : link.kind;
    const summed = link.kind.startsWith('sum-');
    const workspace = context.schedule.pdfWorkspace;
    if (!workspace) return null;
    const resolver = context.pdfResolver ?? createPdfQuantityResolver(workspace);
    let cache = pdfOrigins.get(resolver);
    if (!cache) { cache = new Map(); pdfOrigins.set(resolver, cache); }
    const cacheKey = JSON.stringify([link.kind, summed ? null : link.measurementId]);
    if (cache.has(cacheKey)) return cache.get(cacheKey)!;
    const sources = resolver.measurements(link);
    const value = resolver.resolve(link);
    if (value === null || !sources.length) return null;
    const on = !sources[0].source.dxf ? 'PDF points' : sources[0].measurement.shapeIds ? 'DXF shapes' : 'DXF points';
    const origin: QuantityOrigin = { source: 'pdf', verified: sources.every(({ measurement }) => measurement.origin !== 'open-pdf-studio' || measurement.sourceVerified === true), label: summed ? `Σ ${kind}` : sources[0].measurement.label, sources: sources.map(({ source, measurement }) => ({ id: source.id, name: source.fileName, page: measurement.page, measurementId: measurement.id })),
      formula: summed ? sources.map(({ measurement }) => measurement.value).join(' + ') : sources[0].measurement.origin === 'open-pdf-studio' ? `Open PDF Studio · #${sources[0].measurement.annotationId ?? sources[0].measurement.id}` : kind === 'count' ? `count(${on})` : `${kind === 'area' ? 'polygonArea' : 'polylineLength'}(${on}) × (${sources[0].measurement.mmPerPoint}/1000)${kind === 'area' ? '²' : ''}`, value, unit: pdfLinkUnit(link.kind) };
    cache.set(cacheKey, origin); return origin;
  }
  const takeoff = context.schedule.ifcTakeoff;
  const entry = takeoff?.entries.find(entry => entry.fragmentId === link.fragmentId);
  const model = takeoff?.models.find(model => model.id === entry?.modelId);
  const fallback = context.ifcQuantities?.find(entry => entry.fragmentId === link.fragmentId);
  const value = entry?.[link.quantity] ?? fallback?.[link.quantity];
  if (value == null || !Number.isFinite(value)) return null;
  return { source: 'ifc', label: entry?.label ?? fallback?.label ?? link.fragmentId, sources: [{ id: model?.id ?? entry?.modelId ?? link.fragmentId, name: model?.fileName ?? link.fragmentId, elementIds: entry?.elementIds, quantityKey: entry?.quantityKey }],
    formula: entry ? `${entry.quantityKey} · Σ(${entry.elementIds.map(id => `#${id}`).join(', ')})` : link.quantity, value, unit: ({ volume: 'm³', area: 'm²', length: 'm', count: 'st' })[link.quantity] };
}
export function captureQuantityOrigin(link: QuantityLink, context: QuantityOriginContext): QuantityOrigin | undefined {
  const origin = resolveQuantityOrigin(link, context);
  return origin ? { ...origin, capturedAt: new Date().toISOString() } : undefined;
}
export function getQuantityOrigin(item: CostItem, context: QuantityOriginContext): QuantityOriginInfo {
  const captured = item.quantityOrigin;
  if (!item.quantityLink) {
    if (item.excelLink) return { source: 'excel', label: `${item.excelLink.sheet}!${item.excelLink.cell}`, sources: [{ id: item.excelLink.filePath, name: item.excelLink.filePath }], formula: `${item.excelLink.sheet}!${item.excelLink.cell}`, value: item.quantity, unit: item.unit, status: 'missing', currentValue: item.quantity, unitMismatch: false };
    // Meetregels onder de post (#96): de hoeveelheid is hun som. Wijkt hij
    // af (bestand van buiten), dan 'different', net als bij een koppeling.
    if (item.measurementLines?.length) {
      return { source: 'measurement', label: '', sources: [], formula: '', value: measurementSum(item.measurementLines, measurementDecimalsOf(context.schedule)), unit: item.unit, status: quantityMatchesLines(item, measurementDecimalsOf(context.schedule)) ? 'linked' : 'different', currentValue: item.quantity, unitMismatch: false };
    }
    // Rekenregel met het aantal van zijn post: die gaat mee met de meetregels (#165).
    const parent = item.parentId ? context.items?.find(other => other.id === item.parentId) : undefined;
    if (parent && followsPostQuantity(item, parent, perUnitPostIds(context.items ?? []).has(parent.id))) {
      const label = [parent.code || parent.nr, parent.description].filter(Boolean).join(' ');
      // Met een vaste verhouding (#233) horen de eenheden te verschillen: 0,6 m² per m¹.
      if (hasQuantityPerParent(item)) {
        const n = (value: number | null) => formatDecimals(value, 0, 6) || '0';
        return { source: 'post', label, sources: [], formula: i18next.t('dialogs:saveRecipe.ratio', { quantity: `${n(item.quantityPerParent)} ${formatUnit(item.unit)}`, unit: formatUnit(parent.unit) }), value: item.quantity, unit: item.unit, status: 'linked', currentValue: item.quantity, unitMismatch: false };
      }
      return { source: 'post', label, sources: [], formula: '', value: parent.quantity, unit: parent.unit, status: 'linked', currentValue: item.quantity, unitMismatch: !!parent.unit && !!item.unit && parent.unit !== item.unit };
    }
    return { source: 'manual', label: '', sources: [], formula: '', value: item.quantity, unit: item.unit, status: 'manual', currentValue: item.quantity, unitMismatch: false };
  }
  const resolved = resolveQuantityOrigin(item.quantityLink, context);
  const origin = resolved ?? captured ?? { source: item.quantityLink.source, label: '', sources: [], formula: '', value: null, unit: item.unit };
  return { ...origin, captured, currentValue: item.quantity, status: !resolved ? 'missing' : resolved.value !== item.quantity ? 'different' : 'linked', unitMismatch: !!origin.unit && origin.unit !== item.unit };
}
