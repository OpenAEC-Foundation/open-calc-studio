// Texts such as the name of a new estimate come from here; without it they are undefined.
import '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import { createDefaultItems } from '@/data/defaultBudget';
import { execute } from '@/commands/execute';

export const store = () => useAppStore.getState();

/** A new, saved estimate in front, with an empty undo list. Returns its id. */
export function freshEstimate(): string {
  for (const { id } of store().documents) store().removeDocument(id);
  const id = crypto.randomUUID();
  store().addDocument({ id, filePath: null, fileName: 'test', isModified: false, items: createDefaultItems() });
  store().updateDocument(id, { isModified: false });
  return id;
}

/** The result of a command. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const run = async (id: string, params: unknown = {}): Promise<any> => (await execute(id, params)).result;

export const modified = () => store().documents.find(doc => doc.id === store().activeDocumentId)!.isModified;

/** The message of a command that is refused; the estimate has to be exactly as it was. */
export async function refused(id: string, params: unknown = {}): Promise<string> {
  const before = { items: store().items, schedule: store().schedule, undoStack: store().undoStack, modified: modified() };
  const why = await execute(id, params).then(() => { throw new Error(`${id} was not refused`); }, (error: Error) => error.message);
  const after = { items: store().items, schedule: store().schedule, undoStack: store().undoStack, modified: modified() };
  if ((Object.keys(before) as (keyof typeof before)[]).some(key => before[key] !== after[key])) throw new Error(`${id} was refused but changed something: ${why}`);
  return why;
}
