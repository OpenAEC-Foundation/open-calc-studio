/**
 * What the buttons, menus and shortcuts share (#236): they run the same commands as an assistant and hold no logic of
 * their own about the estimate. What is here is about the screen: what the cursor means, and what somebody sees when a
 * command is refused.
 */
import { uiText } from '@/i18n/uiText';
import { showError } from '@/services/file/nativeFileService';
import { useAppStore } from '@/state/appStore';
import { sheetRemovalStep } from '@/state/slices/spreadsheetHistorySlice';
import type { CostItem } from '@/types/costModel';
import { execute } from './execute';
import type { NewRowKind } from './rowFields';

/**
 * Run a command for a button. `label` is the text of the undo step. A command without files or a network is done when
 * this returns. When it is refused the person sees why, and the answer is undefined.
 */
export async function runCommand(id: string, params: unknown = {}, label?: string): Promise<unknown> {
  try {
    return (await execute(id, params, { label })).result;
  } catch (error) {
    console.error(error);
    await showError(uiText('files.commandFailed', 'This did not work: {{why}}', { why: error instanceof Error ? error.message : String(error) }));
    return undefined;
  }
}

/** The spreadsheet that undo and redo are about now; null is the estimate itself. */
function openSheet(): string | null {
  const { activeContentTab, activeSubSheetId } = useAppStore.getState();
  return activeContentTab === 'spreadsheet' ? activeSubSheetId : null;
}

/** Undo, as the title bar and Ctrl+Z do: a spreadsheet that was just removed, the open one, otherwise the estimate. */
export function undoHere(): void {
  const removed = sheetRemovalStep(useAppStore.getState(), 'spreadsheetUndo');
  const sheet = removed ?? openSheet(), { spreadsheetUndo, undoStack } = useAppStore.getState();
  if (!sheet) { if (undoStack.length) void runCommand('edit.undo'); }
  else if (spreadsheetUndo.some(step => step.sheetId === sheet)) void runCommand('sheet.undo', { id: sheet });
  // With no spreadsheet open, the one that came back is the one to look at.
  const { activeContentTab, activeSubSheetId, setActiveSubSheet } = useAppStore.getState();
  if (removed && activeContentTab === 'spreadsheet' && !activeSubSheetId) setActiveSubSheet(removed);
}

export function redoHere(): void {
  const sheet = sheetRemovalStep(useAppStore.getState(), 'spreadsheetRedo') ?? openSheet(), { spreadsheetRedo, redoStack } = useAppStore.getState();
  if (!sheet) { if (redoStack.length) void runCommand('edit.redo'); }
  else if (spreadsheetRedo.some(step => step.sheetId === sheet)) void runCommand('sheet.redo', { id: sheet });
}

interface NewRow { kind: NewRowKind; children?: NewRow[] }
interface Place { rows: NewRow[]; parentId?: string; afterId?: string }

const HOLDS_TEXT: readonly CostItem['rowType'][] = ['chapter', 'begrotingspost', 'bewakingspost'];
const HOLDS_RESOURCES: readonly CostItem['rowType'][] = ['begrotingspost', 'bewakingspost'];

/**
 * Where a new row goes when the cursor is on this one: the parameters of row.add. Null when there is no place for it
 * here, such as a control item outside an item.
 */
export function placeAtCursor(kind: NewRowKind, itemId: string | null): Place | null {
  const { items } = useAppStore.getState();
  // The ribbon asks this at every cell move: look up the few rows above, not a map of all of them.
  const rowOf = (id: string | null) => id ? items.find(item => item.id === id) : undefined;
  const active = rowOf(itemId);
  /** The row itself and those it is in, from the inside out. */
  const path: CostItem[] = [];
  for (let at = active; at && !path.includes(at); at = rowOf(at.parentId)) path.push(at);

  const rows: NewRow[] = [{ kind }];
  const after = (row: CostItem): Place => ({ rows, ...(row.parentId ? { parentId: row.parentId } : {}), afterId: row.id });
  /** In the nearest row of these kinds: after the part of it that the cursor is in, or at its end. */
  const inNearest = (kinds: readonly CostItem['rowType'][]): Place | null => {
    const depth = path.findIndex(row => kinds.includes(row.rowType));
    return depth < 0 ? null : { rows, parentId: path[depth].id, ...(depth ? { afterId: path[depth - 1].id } : {}) };
  };

  if (kind === 'resource') {
    // An empty estimate, or no cursor: with the chapter and the item that it needs.
    if (!active) return { rows: [{ kind: 'chapter', children: [{ kind: 'item', children: rows }] }] };
    if (active.rowType !== 'chapter') return inNearest(HOLDS_RESOURCES);
    const last = items.filter(item => item.parentId === active.id && HOLDS_RESOURCES.includes(item.rowType)).pop();
    return last ? { rows, parentId: last.id } : { rows: [{ kind: 'item', children: rows }], parentId: active.id };
  }
  if (!active) return kind === 'chapter' || kind === 'item' ? { rows } : null;
  switch (kind) {
    case 'chapter': return after(path.find(row => row.rowType === 'chapter') ?? path[path.length - 1]);
    case 'item': {
      if (active.rowType === 'chapter') return { rows, parentId: active.id };
      return after(path.find((_, depth) => !path[depth + 1] || path[depth + 1].rowType === 'chapter')!);
    }
    case 'controlItem': return inNearest(['begrotingspost']);
    case 'text': return inNearest(HOLDS_TEXT);
    case 'blankLine': return after(active);
  }
}

/** Add a row where the cursor is, as the buttons and Ctrl+Enter do. */
export function addRowAtCursor(kind: NewRowKind, itemId: string | null, label: string): void {
  const place = placeAtCursor(kind, itemId);
  if (place) void runCommand('row.add', place, label);
}
