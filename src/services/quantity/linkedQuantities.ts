import { createPdfQuantityResolver } from '@/services/pdf/pdfWorkspace';
import { syncLinkedLines } from '@/services/measurement/measurementLineLinks';
import { resolveQuantityOrigin } from '@/services/quantity/quantityOrigin';
import { itemsWithMeasurementLines, patchedItems, type ItemPatch } from '@/state/slices/costItemsSlice';
import type { IfcQuantity } from '@/state/slices/linkableSourcesSlice';
import type { CostItem, CostSchedule, QuantityLink, SubSheet } from '@/types/costModel';

export interface LinkedSources { items: CostItem[]; schedule: CostSchedule; subSheets: SubSheet[]; ifcQuantities: IfcQuantity[] }

/**
 * De rijen met elke gekoppelde hoeveelheid en meetregel (rekenblad, PDF, model) gelijk aan wat de bron
 * nu zegt; dezelfde lijst als er niets verandert. Zonder store: de app en de rekendienst (#273) gebruiken hem allebei.
 * `emptied`: totalen die net hun laatste meting kwijt zijn en dus 0 worden (`emptiedPdfTotals`).
 */
export function linkedItems({ items: before, schedule, subSheets, ifcQuantities }: LinkedSources, emptied?: ReadonlySet<string>): CostItem[] {
  const whenGone = (link: QuantityLink) => (link.source === 'pdf' && emptied?.has(link.kind) ? 0 : null);
  let items = before;
  const pdf = createPdfQuantityResolver(schedule.pdfWorkspace);
  const patches: ItemPatch[] = [];
  // Meetregels met een eigen bron (#161): het nieuwe getal in het gekoppelde vak.
  const context = { schedule, subSheets, ifcQuantities, pdfResolver: pdf };
  for (const item of before) {
    if (!item.measurementLines?.some(line => line.link)) continue;
    const lines = syncLinkedLines(item.measurementLines, link => resolveQuantityOrigin(link, context)?.value ?? whenGone(link));
    if (lines !== item.measurementLines) items = itemsWithMeasurementLines({ items, schedule }, item.id, lines) ?? items;
  }
  for (const item of items) {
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
      newValue = pdf.resolve(link) ?? whenGone(link);
    } else if (link.source === 'ifc') {
      const q = ifcQuantities.find(q => q.fragmentId === link.fragmentId);
      if (q) newValue = q[link.quantity] ?? null;
    }

    if (newValue !== null && isFinite(newValue) && newValue !== item.quantity) {
      patches.push({ id: item.id, field: 'quantity', value: newValue });
    }
  }
  // Alle gekoppelde hoeveelheden in één keer: één herberekening (knownbug 224).
  return patches.length ? patchedItems({ items, schedule, subSheets, ifcQuantities }, patches) ?? items : items;
}
