import { useAppStore, type AppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';

/** The parameters fit the definition of the command by the time a handler gets them, so a handler names its own type. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Handler = (params: any) => unknown;
export type Handlers = Record<string, Handler>;

export const store = (): AppStore => useAppStore.getState();

export function fail(why: string): never { throw new Error(why); }

/** The entry with this id, or an error that says where to find the ids. */
export function byId<T extends { id: string }>(entries: readonly T[] | undefined, id: string, kind: string, listing: string): T {
  return entries?.find(entry => entry.id === id) ?? fail(`there is no ${kind} ${id}; ${listing} has the ids.`);
}

export const row = (id: string): CostItem => byId(store().items, id, 'row', 'row.list');

/** Row numbers shift when rows come or go. The selection stays on its own row; a range of numbers would mean other rows. */
export function keepSelection() {
  const { activeItemId, activeRow, activeCol, getGridRows, setActiveCell } = store();
  if (!activeItemId) return;
  const shown = getGridRows();
  const index = shown.findIndex(item => item.id === activeItemId);
  if (index < 0) setActiveCell(Math.max(0, Math.min(activeRow, shown.length - 1)), activeCol);
  else useAppStore.setState({ activeRow: index, selectionStart: null, selectionEnd: null, cellSelectionStart: null, cellSelectionEnd: null });
}

/** One page of a list. */
export function pageOf<T>(entries: T[], { limit = 100, offset = 0 }: { limit?: number; offset?: number }) {
  return { total: entries.length, offset, entries: entries.slice(offset, offset + limit) };
}

/** Without what is empty: an answer goes into the context of a model. */
export function filled<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== null && entry !== undefined && entry !== '')) as Partial<T>;
}

/** Words that a search needs, all of them, in any of these texts. */
export function matches(search: string | undefined, ...texts: (string | undefined | null)[]): boolean {
  const text = texts.join(' ').toLowerCase();
  return (search ?? '').toLowerCase().split(/\s+/).filter(Boolean).every(word => text.includes(word));
}

export function checkFullPath(path: string): void {
  if (!/^([a-z]:[\\/]|\\\\|\/)/i.test(path)) fail(`path is not a full path: ${path}.`);
}

/** Before writing a file: the path is a full one, and a file that is there is only replaced when asked. */
export async function checkPath(path: string, overwrite?: boolean): Promise<void> {
  checkFullPath(path);
  if (overwrite) return;
  const { activeDocumentId } = store();
  if (await (await import('@tauri-apps/plugin-fs')).exists(path)) fail(`${path} exists already. Choose another path, or give overwrite: true.`);
  if (store().activeDocumentId !== activeDocumentId) fail('another estimate came to the front meanwhile; nothing was saved.');
}

/** A command of the desktop layer that the old MCP tools use as well. */
export async function desktop<T = Record<string, unknown>>(action: string, params: object = {}): Promise<T> {
  const { executeDesktopCommand } = await import('@/services/mcp/desktopCommand');
  return await executeDesktopCommand(action, params as Record<string, unknown>) as T;
}
