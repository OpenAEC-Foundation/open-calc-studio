/** Geplakte meetregels in de begroting zetten (#161): één stap in ongedaan maken. */
import { useAppStore } from '@/state/appStore';
import { measurementClip, pasteMeasurementLines, type PasteResult } from './measurementClipboard';
import { canHaveMeasurementLines, newMeasurementLine } from './measurementLines';

/**
 * Plakt de regels van het klembord van de app in post `itemId`, na regel
 * `afterId` (zonder: achteraan). Had de post nog geen meetregels maar wel een
 * hoeveelheid, dan wordt die eerst een regel, zoals bij "Meetregels
 * toevoegen", zodat er niets stil verdwijnt. Een gekoppelde hoeveelheid
 * vervalt (dat vraagt de aanroeper eerst).
 */
export function pasteMeasurementClip(itemId: string, undoLabel: string, afterId?: string): PasteResult | null {
  const clip = measurementClip();
  const state = useAppStore.getState();
  const item = state.items.find((i) => i.id === itemId);
  if (!clip || !item || !canHaveMeasurementLines(item)) return null;
  const existing = item.measurementLines?.length
    ? item.measurementLines
    : item.quantity ? [newMeasurementLine({ count: item.quantity })] : [];
  const result = pasteMeasurementLines(
    { lines: clip.lines, columns: clip.columns },
    { id: item.id, lines: existing, columns: item.measurementColumns ?? [] },
    afterId,
  );
  state.pushHistory(state.items, undoLabel);
  // Alleen een kolom erbij verandert de kolommen; anders blijven ze zoals ze waren.
  const columnsChanged = result.columns.length !== (item.measurementColumns ?? []).length;
  state.setMeasurementLines(item.id, result.lines, columnsChanged ? result.columns : undefined);
  if (item.isCollapsed) state.toggleCollapse(item.id);
  if (item.measurementLinesCollapsed) state.toggleMeasurementLines(item.id);
  return result;
}
