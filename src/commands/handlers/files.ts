/** Open estimates, files of other programs, and undo. Opening and saving are a next step of #236. */
import { createDefaultItems } from '@/data/defaultBudget';
import { uiText } from '@/i18n/uiText';
import type { CostItem } from '@/types/costModel';
import { byId, checkPath, desktop, fail, filled, store, type Handlers } from './common';

const estimate = (id: string) => byId(store().documents, id, 'open estimate', 'file.list');

/** The name, or the name with a number when an open estimate has it already. */
function freeName(base: string): string {
  const taken = new Set(store().documents.map(doc => doc.fileName));
  let name = base;
  for (let number = 2; taken.has(name); number++) name = `${base} ${number}`;
  return name;
}

const last = <T,>(stack: T[]): T | undefined => stack[stack.length - 1];

function travel(restored: CostItem[] | null, description: string) {
  // The rates are back already; the rows are calculated with them, as the shortcut does.
  store().setItems(restored!);
  return { description, canUndo: store().canUndo(), canRedo: store().canRedo() };
}

/** Formats that a file name does not give away to the general importer. */
const BY_FORMAT = ['s01', 'sufx', 'rsu'];

export const fileHandlers: Handlers = {
  'file.list': () => ({
    activeId: store().activeDocumentId || null,
    estimates: store().documents.map(doc => filled({
      id: doc.id, name: doc.fileName, path: doc.filePath, unsavedChanges: doc.isModified, readOnly: doc.hostFile?.readOnly || undefined,
    })),
  }),

  'file.new': ({ name }: { name?: string }) => {
    const id = crypto.randomUUID();
    const fileName = freeName(name?.trim() || uiText('newBudget', 'New budget'));
    store().addDocument({ id, filePath: null, fileName, isModified: false, items: createDefaultItems() });
    store().setSchedule({ name: fileName });
    return { id, name: fileName };
  },

  'file.activate': ({ id }: { id: string }) => {
    const { fileName } = estimate(id);
    store().setActiveDocument(id);
    return { id, name: fileName };
  },

  'file.close': ({ id, discard }: { id: string; discard?: boolean }) => {
    const doc = estimate(id);
    if (doc.isModified && !discard) fail(`${doc.fileName} has unsaved changes. Save it first, or give discard: true to throw them away.`);
    store().removeDocument(id);
    return { closed: id, activeId: store().activeDocumentId || null };
  },

  'file.import': async ({ fileName, dataBase64, format }: { fileName: string; dataBase64: string; format?: string }) => {
    const extension = /\.([^.]+)$/.exec(fileName)?.[1].toLowerCase() ?? '';
    if (['nsx', 'zsx'].includes(extension)) fail(`${fileName} is a price list; use library.import.`);
    const { documentId, warnings } = await desktop<{ documentId?: string; warnings?: string[] }>('file.import',
      { fileName, dataBase64, format: format ?? (BY_FORMAT.includes(extension) ? extension : undefined) });
    if (!documentId) fail(`${fileName} holds no estimate.`);
    // As when a person opens it: the tab has the name without the extension.
    const name = fileName.replace(/\.[^.]+$/, '');
    store().updateDocument(documentId, { fileName: name });
    return { id: documentId, name, ...(warnings?.length ? { warnings } : {}) };
  },

  'file.export': async ({ path, format, overwrite }: { path: string; format: string; overwrite?: boolean }) => {
    const { activeDocumentId, items } = store();
    if (!activeDocumentId) fail('no estimate is open. file.new opens one.');
    await checkPath(path, overwrite);
    if (format === 'ifc') return { path: (await desktop<{ outputPath: string }>('export.ifc', { outputPath: path })).outputPath };
    const { outputPath, warnings = [] } = await desktop<{ outputPath: string; warnings?: string[] }>('file.export',
      { outputPath: path, format: format === 'tenderSchedule' ? 'inschrijfstaat' : format, overwrite: overwrite === true });
    const { bc3MarkupsLeftOut } = await import('@/services/export/bc3Exporter');
    const all = format === 'bc3' && bc3MarkupsLeftOut(items) ? [...warnings,
      'The markups are not in the file. BC3 holds only one overheads percentage and one profit percentage on the direct costs; this estimate has other markups.'] : warnings;
    return { path: outputPath, ...(all.length ? { warnings: all } : {}) };
  },

  'edit.undo': () => {
    const step = last(store().undoStack) ?? fail('there is nothing to undo.');
    return travel(store().undo(), step.description);
  },

  'edit.redo': () => {
    const step = last(store().redoStack) ?? fail('there is nothing to do again.');
    return travel(store().redo(), step.description);
  },
};
