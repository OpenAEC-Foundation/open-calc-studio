import { useAppStore } from '@/state/appStore';
import type { SavedPdfMeasurement } from '@/types/pdfWorkspace';
import { syncLinkedQuantities } from '@/services/quantity/syncLinkedQuantities';
import { createPdfQuantityResolver, emptiedPdfTotals, swapPdfMeasurement } from './pdfWorkspace';

/**
 * Add, change or remove (null) one measurement on a drawing of the active estimate, for the viewer
 * and for commands. It is one undo step, together with the rows that follow the measurement (#293).
 */
export function storePdfMeasurement(sourceId: string, id: string, measurement: SavedPdfMeasurement | null, undoLabel: string): void {
  const state = useAppStore.getState();
  const swapped = swapPdfMeasurement(state.schedule.pdfWorkspace, { sourceId, id, measurement });
  if (!swapped || !state.activeDocumentId) return;
  state.pushHistory(state.items, undoLabel, undefined, { pdfMeasurement: swapped.back });
  state.setSchedule({ pdfWorkspace: swapped.workspace });
  const pdf = createPdfQuantityResolver(swapped.workspace);
  state.updateItems(state.items.flatMap(item => {
    const value = item.quantityLink?.source === 'pdf' ? pdf.resolve(item.quantityLink) : null;
    return value === null || value === item.quantity ? [] : [{ id: item.id, field: 'quantity', value }];
  }));
  const emptied = emptiedPdfTotals(state.schedule.pdfWorkspace, swapped.workspace);
  if (emptied.size) syncLinkedQuantities(emptied);
  state.updateDocument(state.activeDocumentId, { isModified: true });
}
