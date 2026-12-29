/** The estimate in front, files, and undo. */
import { createDefaultItems } from '@/data/defaultBudget';
import { uiText } from '@/i18n/uiText';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { addRecentFile } from '@/services/file/recentFiles';
import { syncLinkedQuantities } from '@/services/quantity/syncLinkedQuantities';
import { isStagartRowType, type CostItem, type DocumentTab } from '@/types/costModel';
import { safeCurrency } from '@/utils/formatting';
import { byId, checkFullPath, checkPath, desktop, fail, filled, keepSelection, store, type Handlers } from './common';
import { countedRows } from './markups';
import { REPORT, TAB } from './screen';
import { startFromTemplate } from './templates';

const estimate = (id: string) => byId(store().documents, id, 'open estimate', 'file.list');

/** The name, or the name with a number when an open estimate has it already. */
export function freeName(base: string): string {
  const taken = new Set(store().documents.map(doc => doc.fileName));
  let name = base;
  for (let number = 2; taken.has(name); number++) name = `${base} ${number}`;
  return name;
}

const last = <T,>(stack: T[]): T | undefined => stack[stack.length - 1];

/** `step` takes the step from its list and gives the rows of then. Every undo and redo of the rows goes through here. */
function travel(step: () => CostItem[] | null, description: string) {
  const shown = () => store().getGridRows().map(item => item.id).join();
  const before = shown();
  const restored = step();
  // The rates are back already; the rows are calculated with them.
  store().setItems(restored!);
  // The sources of linked quantities do not go back, so an old quantity would stay.
  syncLinkedQuantities();
  // With the same rows on the screen a selected range still means the same rows.
  if (shown() !== before) keepSelection();
  return { description, canUndo: store().canUndo(), canRedo: store().canRedo() };
}

/** Windows does not tell C:\a.ifcCalc and c:/A.ifccalc apart. */
const samePath = (a: string, b: string) => {
  const [one, other] = [a, b].map(path => path.replace(/\\/g, '/'));
  return one === other || (/^([a-z]:|\/\/)/i.test(one) && one.toLowerCase() === other.toLowerCase());
};
const keyOf = (names: Record<string, string>, value: string) => Object.keys(names).find(name => names[name] === value);

/** Where an assistant starts: what there is, and how much of it. The commands for each part read the rest. */
function inspect() {
  const { schedule, items, subSheets, snapshots, documents, activeDocumentId, activeContentTab, activeSubSheetId, reportView } = store();
  const doc = estimate(activeDocumentId);
  const rows = items.filter(item => !isStagartRowType(item.rowType));
  const count = (...kinds: CostItem['rowType'][]) => rows.filter(item => kinds.includes(item.rowType)).length;
  const { excl, incl } = estimateTotals(countedRows());
  const tab = activeSubSheetId ? 'spreadsheet' : keyOf(TAB, activeContentTab) ?? (activeContentTab === 'offerte' ? 'quotation' : activeContentTab);
  return {
    ...describe(doc), currency: safeCurrency(schedule.currency), totalWithoutVat: excl, totalWithVat: incl,
    counts: {
      rows: rows.length, chapters: count('chapter'), items: count('begrotingspost', 'bewakingspost'), resources: count('regel'),
      sheets: subSheets.length, drawings: schedule.pdfWorkspace?.sources.length ?? 0, models: schedule.ifcTakeoff?.models.length ?? 0,
      variants: schedule.branchesEnabled ? schedule.branches?.length ?? 0 : 0, versions: snapshots.length, openEstimates: documents.length,
    },
    screen: filled({ tab, sheetId: activeSubSheetId, report: tab === 'report' ? keyOf(REPORT, reportView) : null }),
  };
}

const describe = (doc: DocumentTab) => filled({
  id: doc.id, name: doc.fileName, path: doc.filePath, unsavedChanges: doc.isModified, readOnly: doc.hostFile?.readOnly || undefined,
});

/** Formats that a file name does not give away to the general importer. */
const BY_FORMAT = ['s01', 'sufx', 'rsu'];

export const fileHandlers: Handlers = {
  'document.inspect': inspect,

  'file.list': () => ({
    activeId: store().activeDocumentId || null,
    estimates: store().documents.map(describe),
  }),

  'file.new': ({ name, templateId }: { name?: string; templateId?: string }) => {
    const id = crypto.randomUUID();
    const fileName = freeName(name?.trim() || uiText('newBudget', 'New budget'));
    if (templateId) return startFromTemplate(templateId, fileName).then(id => ({ id, name: fileName }));
    store().addDocument({ id, filePath: null, fileName, isModified: false, items: createDefaultItems() });
    store().setSchedule({ name: fileName });
    return { id, name: fileName };
  },

  'file.open': async ({ path }: { path: string }) => {
    checkFullPath(path);
    const open = store().documents.find(doc => doc.filePath && samePath(doc.filePath, path));
    // A second copy would write over the first one.
    if (open) { store().setActiveDocument(open.id); return { id: open.id, name: open.fileName, alreadyOpen: true }; }
    const extension = /\.([^./\\]+)$/.exec(path)?.[1].toLowerCase() ?? '';
    const other = ({ nsx: 'library.import', zsx: 'library.import', pdf: 'drawing.add', dxf: 'drawing.add' } as Record<string, string>)[extension];
    if (other) fail(`${path} is no estimate; use ${other}.`);
    const { canOpenDesktopFile, openDesktopFile } = await import('@/services/file/desktopFiles');
    if (!canOpenDesktopFile(path)) fail(`Calc does not open .${extension} files.`);
    const warnings: string[] = [];
    const id = await openDesktopFile(path, undefined, more => { warnings.push(...more); });
    addRecentFile(path);
    return { id, name: estimate(id).fileName, ...(warnings.length ? { warnings } : {}) };
  },

  'file.save': async ({ path: given, overwrite }: { path?: string; overwrite?: boolean }) => {
    const { activeDocumentId, documents } = store();
    if (!activeDocumentId) fail('no estimate is open. file.new opens one.');
    const { filePath, fileName } = estimate(activeDocumentId);
    const { isNativeSavePath, saveDocumentTo, toSavePath } = await import('@/services/file/desktopFiles');
    const own = filePath && isNativeSavePath(filePath) ? filePath : null;
    const path = given === undefined || (own && samePath(own, given)) ? own : given;
    if (!path) return fail(`${fileName} has no file of its own yet; give a path${filePath ? `, such as ${toSavePath(estimate(activeDocumentId))}` : ' that ends in .ifcx'}.`);
    if (path !== own) {
      if (!isNativeSavePath(path)) fail('path has to end in .ifcCalc or .ifcx. For another format there is file.export.');
      if (documents.some(doc => doc.id !== activeDocumentId && doc.filePath && samePath(doc.filePath, path))) fail(`${path} is open in another tab.`);
      await checkPath(path, overwrite);
    }
    const { merged, changes } = await saveDocumentTo(activeDocumentId, path);
    addRecentFile(path);
    // The person may have closed it meanwhile; the file is there.
    const saved = store().documents.find(doc => doc.id === activeDocumentId);
    return { ...(saved ? describe(saved) : { path }), ...(merged ? { merged } : {}), ...(changes?.length ? { changes } : {}) };
  },

  'file.activate': ({ id }: { id: string }) => {
    const { fileName } = estimate(id);
    store().setActiveDocument(id);
    return { id, name: fileName };
  },

  'file.close': ({ id, discard }: { id: string; discard?: boolean }) => {
    const doc = estimate(id);
    if (doc.isModified && !discard) fail(`${doc.fileName} has unsaved changes. Save it first (file.save), or give discard: true to throw them away.`);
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
    const { activeDocumentId } = store();
    if (!activeDocumentId) fail('no estimate is open. file.new opens one.');
    const items = countedRows();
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
    return travel(() => store().undo(), step.description);
  },

  'edit.redo': () => {
    const step = last(store().redoStack) ?? fail('there is nothing to do again.');
    return travel(() => store().redo(), step.description);
  },
};
