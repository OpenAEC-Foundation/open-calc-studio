/**
 * Auto-sync CostItem.quantity from quantityLink sources.
 * Runs globally; triggers when subSheets, the PDF workspace or ifcQuantities change.
 * Undo and redo run the same sync themselves (edit.undo and edit.redo).
 */
import { useEffect } from 'react';
import { useAppStore } from '@/state/appStore';
import { syncLinkedQuantities } from '@/services/quantity/syncLinkedQuantities';

export function useQuantityLinkSync() {
  const subSheets = useAppStore(s => s.subSheets);
  const pdfWorkspace = useAppStore(s => s.schedule.pdfWorkspace);
  const ifcQuantities = useAppStore(s => s.ifcQuantities);

  // De regels zelf niet volgen: alleen een gewijzigde bron telt, en App
  // (die deze hook draagt) tekende anders bij elke bewerking opnieuw.
  useEffect(() => { syncLinkedQuantities(); }, [subSheets, ifcQuantities, pdfWorkspace]);
}
