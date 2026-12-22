import type React from 'react';
import { useAppStore } from '@/state/appStore';

/** Keys the entry fields of the execution view share. */

/**
 * The global shortcuts leave Ctrl+Z and Ctrl+Y to text fields, and here the
 * focus is always in one. A field with nothing half-typed hands them to the app.
 */
export function historyKey(e: React.KeyboardEvent): 'undo' | 'redo' | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === 'z') return e.shiftKey ? 'redo' : 'undo';
  return key === 'y' && !e.shiftKey ? 'redo' : null;
}

export function stepHistory(step: 'undo' | 'redo') {
  const state = useAppStore.getState();
  const restored = step === 'undo' ? state.undo() : state.redo();
  if (restored) state.setItems(restored);
}

/** Undo and redo from a checkbox or a list: they keep the focus after a choice, and have nothing of their own to undo. */
export function onChoiceKeys(e: React.KeyboardEvent) {
  const step = historyKey(e);
  const from = e.target;
  if (!step || e.defaultPrevented || !(from instanceof HTMLSelectElement || (from instanceof HTMLInputElement && from.type === 'checkbox'))) return;
  e.preventDefault();
  stepHistory(step);
}

/** Ctrl+S saves what is stored, so a field stores its text first. */
export const isSaveKey = (e: React.KeyboardEvent) => (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's';

/** Focus on the field above or below in the same column of the same table; fields that are switched off are passed over. */
export function moveInColumn(from: HTMLInputElement, step: 1 | -1) {
  const fields = [...(from.closest('table')?.querySelectorAll<HTMLInputElement>(`input[data-column="${from.dataset.column}"]:not(:disabled)`) ?? [])];
  const target = fields[fields.indexOf(from) + step] ?? from;
  target.focus();
  target.select();
}
