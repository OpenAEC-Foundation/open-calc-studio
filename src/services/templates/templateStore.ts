/**
 * The company templates on this computer (#234), kept where the own price libraries are (#104): a file in the app-data
 * folder in the desktop app, IndexedDB on the web. The list is read again each time, so another window is never behind.
 */
import { uiText } from '@/i18n/uiText';
import { indexedDbBackend, tauriFileBackend, type RecordBackend } from '@/services/pricing/ownLibraries';

export interface CompanyTemplate {
  id: string;
  name: string;
  /** ISO time. */
  savedAt: string;
  /** The text of an estimate file. */
  file: string;
}
export type CompanyTemplateInfo = Omit<CompanyTemplate, 'file'>;

const defaultBackend = (): RecordBackend<CompanyTemplate> => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
  ? tauriFileBackend<CompanyTemplate>('estimate-templates.json') : indexedDbBackend<CompanyTemplate>('ocs-estimate-templates');

let backend: RecordBackend<CompanyTemplate> | null = null;
/** Changes run one after another, so two quick ones never overwrite each other. */
let changes: Promise<unknown> = Promise.resolve();

/** Use another storage (tests); null for the usual one. */
export function setTemplateBackend(next: RecordBackend<CompanyTemplate> | null): void { backend = next; }

const storageError = (error: unknown) => Error(uiText('templates.storage', 'The templates on this computer could not be read or saved: {{error}}', { error: error instanceof Error ? error.message : String(error) }));
const isTemplate = (value: unknown): value is CompanyTemplate => {
  const { id, name, file } = (value ?? {}) as Partial<CompanyTemplate>;
  return typeof id === 'string' && id !== '' && typeof name === 'string' && typeof file === 'string';
};

async function readAll(): Promise<CompanyTemplate[]> {
  try {
    const data = await (backend ?? defaultBackend()).loadAll();
    const records = Array.isArray(data) ? data : (data as { libraries?: unknown }).libraries;
    if (!Array.isArray(records)) throw Error('Unknown format.');
    return records.filter(isTemplate).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  } catch (error) {
    throw storageError(error);
  }
}

function change(store: (to: RecordBackend<CompanyTemplate>) => Promise<void>): Promise<void> {
  const run = changes.then(async () => {
    // A list that cannot be read is never written over.
    await readAll();
    try {
      await store(backend ?? defaultBackend());
    } catch (error) {
      throw storageError(error);
    }
  });
  changes = run.catch(() => undefined);
  return run;
}

/** By name. */
export const listTemplates = async (): Promise<CompanyTemplateInfo[]> => (await readAll()).map(({ file: _file, ...info }) => info);
export const getTemplate = async (id: string): Promise<CompanyTemplate | undefined> => (await readAll()).find(template => template.id === id);
/** Add a template, or replace the one with the same id. */
export const saveTemplate = (template: CompanyTemplate): Promise<void> => change(to => to.put(template));
export const removeTemplate = (id: string): Promise<void> => change(to => to.remove(id));

/** The template with this name, apart from capitals and spaces around it. */
export function sameName<T extends CompanyTemplateInfo>(templates: readonly T[], name: string): T | undefined {
  const wanted = name.trim().toLowerCase();
  return templates.find(template => template.name.trim().toLowerCase() === wanted);
}
