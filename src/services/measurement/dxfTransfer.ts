/** Put an amount measured on a DXF drawing (#161) into an estimate row. */
import { useAppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';
import { canHaveMeasurementLines, newMeasurementLine } from './measurementLines';

export type DxfAmountKind = 'length' | 'area' | 'count';

/** How the amount goes in: as a new measurement line, or as the row's whole quantity. */
export type DxfTransferMode = 'line' | 'quantity';

/** Rows that can take a DXF amount: estimate rows that can have measurement lines. */
export function dxfTargetRows(items: readonly CostItem[]): CostItem[] {
  return items.filter(canHaveMeasurementLines);
}

/**
 * Add the amount to the row. A length or area goes in the length field of the
 * new line, a count in the count field; the description says what it is.
 * 'quantity' replaces measurement lines and any quantity link of the row.
 * One undo step. Returns false when the row cannot take it.
 */
export function applyDxfAmount(itemId: string, amount: number, kind: DxfAmountKind, description: string, mode: DxfTransferMode, undoLabel: string): boolean {
  const state = useAppStore.getState();
  const item = state.items.find(row => row.id === itemId);
  if (!item || !canHaveMeasurementLines(item) || !Number.isFinite(amount)) return false;
  state.pushHistory(state.items, undoLabel);
  if (mode === 'line') {
    const lines = item.measurementLines ? [...item.measurementLines]
      // A row with only a quantity keeps it as the first line, so adding does not lose it.
      : item.quantity ? [newMeasurementLine({ count: item.quantity })] : [];
    lines.push(newMeasurementLine(kind === 'count' ? { description, count: amount } : { description, length: amount }));
    state.setMeasurementLines(item.id, lines);
    return true;
  }
  if (item.measurementLines?.length) state.setMeasurementLines(item.id, null);
  if (item.quantityLink) state.updateItem(item.id, 'quantityLink', null);
  if (item.excelLink) state.updateItem(item.id, 'excelLink', null);
  state.updateItem(item.id, 'quantity', amount);
  return true;
}
