/**
 * Auto-sync CostItem.quantity from quantityLink sources.
 * Runs globally; triggers when subSheets, the PDF workspace or ifcQuantities change.
 */
import { useEffect } from 'react';
import { useAppStore } from '@/state/appStore';
import { createPdfQuantityResolver } from '@/services/pdf/pdfWorkspace';

export function useQuantityLinkSync() {
  const subSheets = useAppStore(s => s.subSheets);
  const pdfWorkspace = useAppStore(s => s.schedule.pdfWorkspace);
  const ifcQuantities = useAppStore(s => s.ifcQuantities);
  const updateItems = useAppStore(s => s.updateItems);

  useEffect(() => {
    const pdf = createPdfQuantityResolver(pdfWorkspace);
    const patches: Parameters<typeof updateItems>[0] = [];
    // De regels zelf niet volgen: alleen een gewijzigde bron telt, en App
    // (die deze hook draagt) tekende anders bij elke bewerking opnieuw.
    for (const item of useAppStore.getState().items) {
      const link = item.quantityLink;
      if (!link) continue;

      let newValue: number | null = null;

      if (link.source === 'spreadsheet') {
        const sheet = subSheets.find(s => s.id === link.sheetId);
        const cell = sheet?.cells[link.cellRef];
        if (cell) {
          newValue = cell.computed ?? parseFloat(cell.value);
          if (!isFinite(newValue)) newValue = null;
        }
      } else if (link.source === 'pdf') {
        newValue = pdf.resolve(link);
      } else if (link.source === 'ifc') {
        const q = ifcQuantities.find(q => q.fragmentId === link.fragmentId);
        if (q) newValue = q[link.quantity] ?? null;
      }

      if (newValue !== null && isFinite(newValue) && newValue !== item.quantity) {
        patches.push({ id: item.id, field: 'quantity', value: newValue });
      }
    }
    // Alle gekoppelde hoeveelheden in één keer: één herberekening (knownbug 224).
    updateItems(patches);
  }, [subSheets, ifcQuantities, pdfWorkspace, updateItems]);
}
