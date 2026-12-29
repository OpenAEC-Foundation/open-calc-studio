import { useAppStore } from '@/state/appStore';
import { createPdfQuantityResolver } from '@/services/pdf/pdfWorkspace';
import { syncLinkedLines } from '@/services/measurement/measurementLineLinks';
import { resolveQuantityOrigin } from '@/services/quantity/quantityOrigin';

/**
 * Elke gekoppelde hoeveelheid en meetregel (rekenblad, PDF, model) gelijkzetten met wat de bron nu zegt. Geeft geen stap in
 * Ongedaan maken: na ongedaan maken hoort dit bij die stap zelf.
 */
export function syncLinkedQuantities(): void {
  const { subSheets, schedule, ifcQuantities, updateItems, setMeasurementLines } = useAppStore.getState();
  const pdf = createPdfQuantityResolver(schedule.pdfWorkspace);
  const patches: Parameters<typeof updateItems>[0] = [];
  // Meetregels met een eigen bron (#161): het nieuwe getal in het gekoppelde vak.
  const context = { schedule, subSheets, ifcQuantities, pdfResolver: pdf };
  for (const item of useAppStore.getState().items) {
    if (!item.measurementLines?.some(line => line.link)) continue;
    const lines = syncLinkedLines(item.measurementLines, link => resolveQuantityOrigin(link, context)?.value ?? null);
    if (lines !== item.measurementLines) setMeasurementLines(item.id, lines);
  }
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
}
