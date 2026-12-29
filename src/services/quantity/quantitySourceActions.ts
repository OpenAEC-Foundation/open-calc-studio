import { useAppStore } from '@/state/appStore';
import type { QuantityLink } from '@/types/costModel';
import { getQuantityOrigin, pdfLinkUnit, resolveQuantityOrigin } from './quantityOrigin';
import { uiText } from '@/i18n/uiText';

/** Link a row's quantity to a source in one undo step. A PDF link also sets the unit
 *  (m, m² or st), overwriting the previous one, so the control centre sees no unit mismatch. */
export function applyQuantityLink(itemId: string, link: QuantityLink, value: number, undoLabel: string) {
  const state = useAppStore.getState();
  state.pushHistory(state.items, undoLabel);
  state.updateItem(itemId, 'quantityLink', link);
  state.updateItem(itemId, 'quantity', value);
  if (link.source === 'pdf') state.updateItem(itemId, 'unit', pdfLinkUnit(link.kind));
}

export async function openQuantitySource(itemId: string, sourceIndex = 0) {
  const state = useAppStore.getState();
  const item = state.items.find(item => item.id === itemId);
  if (!item) throw Error(uiText('origin.itemMissing', 'The estimate row no longer exists.'));
  const origin = getQuantityOrigin(item, state), link = item.quantityLink;
  if (!link || origin.status === 'missing') throw Error(uiText('origin.sourceMissing', 'The source is unavailable. The last known quantity has been retained.'));
  return openLinkSource(link, sourceIndex);
}

/** Open the drawing, model or sheet a link points to: of a row's quantity or of one measurement line (#161). */
export async function openLinkSource(link: QuantityLink, sourceIndex = 0) {
  const state = useAppStore.getState(), documentId = state.activeDocumentId;
  if (link.source === 'pdf') {
    const resolved = resolveQuantityOrigin(link, state);
    const source = resolved?.sources[sourceIndex];
    if (!source) throw Error(uiText('origin.sourceMissing', 'The source is unavailable. The last known quantity has been retained.'));
    state.setSchedule({ pdfWorkspace: { ...state.schedule.pdfWorkspace!, activeSourceId: source.id } });
    useAppStore.setState({ pdfTargetMeasurementId: source.measurementId ?? null, pdfPage: source.page ?? 1 });
    const view = state.schedule.pdfWorkspace!.sources.some(drawing => drawing.id === source.id && drawing.dxf) ? 'cad' : 'pdf';
    state.setActiveContentTab(view);
    return { view, sourceId: source.id, page: source.page };
  }
  if (link.source === 'spreadsheet') {
    if (!state.subSheets.some(sheet => sheet.id === link.sheetId)) throw Error(uiText('origin.sourceMissing', 'The source is unavailable. The last known quantity has been retained.'));
    state.setActiveSubSheet(link.sheetId);
    useAppStore.setState({ sheetTargetCell: { sheetId: link.sheetId, cellRef: link.cellRef.toUpperCase() } });
    state.setActiveContentTab('spreadsheet');
    return { view: 'spreadsheet', sheetId: link.sheetId, cellRef: link.cellRef };
  }
  const { getIfcSession, ifcCommand } = await import('@/services/ifc/ifcLiteWorkspace');
  if (useAppStore.getState().activeDocumentId !== documentId) throw Error(uiText('origin.documentChanged', 'The active estimate changed. Open the source again.'));
  const entry = state.schedule.ifcTakeoff?.entries.find(entry => entry.fragmentId === link.fragmentId);
  const loaded = !!entry && getIfcSession(documentId)?.model.id === entry.modelId;
  state.setActiveContentTab('viewer3d');
  if (loaded) { await ifcCommand('select', { elementIds: entry!.elementIds }); await ifcCommand('fit', {}); }
  return { view: 'viewer3d', modelId: entry?.modelId, geometryLoaded: loaded };
}
