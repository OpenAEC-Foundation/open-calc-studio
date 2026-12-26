import { useAppStore, type AppStore } from '@/state/appStore';
import type { DocumentTab, IfcxSource } from '@/types/costModel';
import { serializeDocument } from './documentSnapshot';
import { deserializeProject } from './fileService';
import { openProjectInStore } from './openProject';
import { isIfcxPath } from '@/services/ifcx/ifcxFile';

export interface RecoveryRecord {
  version: 1; id: string; savedAt: string; activeIndex: number;
  documents: { fileName: string; originalPath: string | null; json: string; ifcxSource?: IfcxSource; openedAsIfcx?: boolean }[];
}
const DB = 'ocs-project-recovery-v1';
const STORE = 'windows';
let database: Promise<IDBDatabase> | undefined;
let windowId = '';
export function recoveryWindowId(): string { return windowId ||= crypto.randomUUID(); }
/** Set once the user closed the window on purpose; this window must not journal again (knownbugs 263). */
let closedDeliberately = false;
/** Drop this window's journal before a deliberate close (Save or Don't save) and stop journaling, so `pagehide` cannot bring it back. */
export async function discardRecoveryOnClose(): Promise<void> {
  closedDeliberately = true;
  if (!recoveryAvailable()) return;
  try { await removeRecovery(recoveryWindowId()); } catch { /* No storage: nothing to discard. */ }
}
/** Undo `discardRecoveryOnClose` when the window did not close after all. */
export function resumeRecovery(): void { closedDeliberately = false; }
/** An opaque host frame has no browser storage at all: there is nothing to journal to, and the host keeps the files. */
export function recoveryAvailable(): boolean { return typeof window === 'undefined' || window.origin !== 'null'; }
export function openRecoveryDatabase(): Promise<IDBDatabase> {
  if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(Error('Persistent recovery storage is unavailable.')); return; }
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => { const db = request.result; db.onversionchange = () => { db.close(); database = undefined; }; resolve(db); };
    request.onerror = () => reject(request.error ?? Error('Could not open recovery storage.'));
    request.onblocked = () => reject(Error('Recovery storage is blocked by another window.'));
  }).catch(error => { database = undefined; throw error; });
  return database;
}
async function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openRecoveryDatabase();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode), request = operation(tx.objectStore(STORE));
    let value: T;
    request.onsuccess = () => { value = request.result; };
    // Success means transaction commit, never an in-memory fallback.
    tx.oncomplete = () => resolve(value);
    tx.onerror = tx.onabort = () => reject(tx.error ?? request.error ?? Error('Recovery transaction failed.'));
  });
}
export async function listRecovery(): Promise<RecoveryRecord[]> {
  const records = await transaction('readonly', store => store.getAll()) as RecoveryRecord[];
  return records.filter(r => r.version === 1 && Array.isArray(r.documents)).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}
/**
 * Levenssignaal per venster (knownbug 119): elk venster houdt zolang het
 * leeft een Web Lock op zijn eigen journaal-id vast. De browser geeft dat slot
 * vanzelf vrij als het venster sluit of crasht, dus er is geen timer nodig en
 * er blijft na een crash niets hangen.
 */
const lockName = (id: string): string => `ocs-recovery-window:${id}`;
type WindowLocks = {
  request: (name: string, callback: () => Promise<unknown>) => Promise<unknown>;
  query: () => Promise<{ held?: { name?: string }[] }>;
};
const windowLocks = (): WindowLocks | undefined =>
  (typeof navigator === 'undefined' ? undefined : (navigator as unknown as { locks?: WindowLocks }).locks);
const heldLocks = new Set<string>();
/** Meld dit venster als levend; het slot blijft staan tot het venster weg is. */
export function holdRecoveryLock(id: string): void {
  const locks = windowLocks();
  if (!locks || heldLocks.has(id)) return;
  heldLocks.add(id);
  try {
    void Promise.resolve(locks.request(lockName(id), () => new Promise<never>(() => { /* nooit: het slot hoort bij het venster */ })))
      .catch(() => { heldLocks.delete(id); });
  } catch { heldLocks.delete(id); }
}
/**
 * Journalen van vensters die er niet meer zijn: niet dat van dit venster, en
 * niet dat van een ander venster dat nog open is (een losgemaakt tabblad, een
 * tweede browsertabblad). Zonder Web Locks is niet te zien wie leeft; dan
 * komen alle andere journalen terug, zoals voorheen.
 */
export async function listAbandonedRecovery(ownId: string): Promise<RecoveryRecord[]> {
  const records = (await listRecovery()).filter(record => record.id !== ownId);
  const locks = windowLocks();
  if (!locks || !records.length) return records;
  let live: Set<string | undefined>;
  try { live = new Set(((await locks.query()).held ?? []).map(lock => lock.name)); } catch { return records; }
  return records.filter(record => !live.has(lockName(record.id)));
}
export async function removeRecovery(id: string): Promise<void> {
  await transaction('readwrite', store => store.delete(id));
}
/**
 * De tekst van een tabblad op de achtergrond. Die verandert pas als het tabblad
 * zelf verandert (een nieuw DocumentTab-object), terwijl het herstel na elke
 * bewerking alle open begrotingen vastlegt.
 */
const backgroundJson = new WeakMap<DocumentTab, string>();
function recoveryJson(state: AppStore, doc: DocumentTab): string {
  if (doc.id === state.activeDocumentId) return serializeDocument(state, doc);
  let json = backgroundJson.get(doc);
  if (json === undefined) { json = serializeDocument(state, doc); backgroundJson.set(doc, json); }
  return json;
}
export function captureRecovery(id: string): RecoveryRecord | null {
  if (closedDeliberately && id === windowId) return null;
  const state = useAppStore.getState();
  // Retain all open tabs when any tab has uncommitted work.
  if (!state.documents.some(d => d.isModified)) return null;
  // An untouched sample can always be opened again; restoring it would only mark it as unsaved work.
  const documents = state.documents.filter(d => d.isModified || !d.untouchedSample);
  return { version: 1, id, savedAt: new Date().toISOString(), activeIndex: Math.max(0, documents.findIndex(d => d.id === state.activeDocumentId)),
    documents: documents.map(doc => ({ fileName: doc.fileName, originalPath: doc.filePath, json: recoveryJson(state, doc),
      openedAsIfcx: doc.openedAsIfcx, ...(doc.ifcxSource ? { ifcxSource: doc.ifcxSource } : {}) })) };
}
export async function writeRecovery(record: RecoveryRecord): Promise<void> {
  if (record.version !== 1 || !record.documents.length || typeof record.id !== 'string') throw Error('Invalid recovery record.');
  // A write captured before the close was confirmed may still be queued; it must not outlive the discard.
  if (closedDeliberately && record.id === windowId) { await removeRecovery(record.id); return; }
  await transaction('readwrite', store => store.put(record));
}
export function restoreRecovery(record: RecoveryRecord): string[] {
  // Validate the complete set before opening any tabs. Never overwrite originals.
  if (record.version !== 1 || !Array.isArray(record.documents) || !record.documents.length) throw Error('Invalid recovery record.');
  const projects = record.documents.map(doc => {
    if (typeof doc.fileName !== 'string' || typeof doc.json !== 'string') throw Error('Invalid recovery document.');
    return deserializeProject(doc.json);
  });
  const ids = projects.map((project, index) => {
    const id = openProjectInStore(project, record.documents[index].fileName, null);
    const { ifcxSource, originalPath } = record.documents[index];
    // It has no path any more; what it was saved as stays the format.
    const openedAsIfcx = isIfcxPath(originalPath ?? '') || (/\.(ifccalc|ocs|json)$/i.test(originalPath ?? '') ? false : record.documents[index].openedAsIfcx);
    // Zonder IFCX-bestand ook wat Calc niet toont, zoals ongebruikte prijsartikelen.
    useAppStore.getState().updateDocument(id, { isModified: true, ifcxSource, openedAsIfcx, ...(ifcxSource ? {} : { hostProject: project }) });
    return id;
  });
  useAppStore.getState().setActiveDocument(ids[record.activeIndex] ?? ids[0]);
  return ids;
}
