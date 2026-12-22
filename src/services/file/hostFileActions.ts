import { localStore } from '@/utils/browserStorage';
import { useAppStore } from '@/state/appStore';
import { deserializeProject } from './fileService';
import { projectContentKey, serializeDocument } from './documentSnapshot';
import { isIfcxPath, isOwnFile, toIfcxPath, withoutOwnExtension } from './ownFormat';
import { getSiteHost, hostRecentPath, type HostVersion, type SiteHost } from './siteHost';
import { keepIfcxSource, openImportResult, openProjectJson } from './openProject';
import { canSaveInPlace, fileToWrite, withIfcxSource } from '@/services/ifcx/ifcxFile';
import { isIfcxExchangeJson } from '@/services/importers/ifcxDetection';

function remember(id: string, name: string) {
  localStore.setItem('ocs-host-name:' + id, name);
  const state = useAppStore.getState();
  const path = hostRecentPath(id);
  state.updateSettings({ recentFiles: [path, ...(state.settings.recentFiles ?? []).filter(p => p !== path)].slice(0, 10) });
}

export async function openHostedFile(id: string, version?: HostVersion): Promise<void> {
  const host = getSiteHost();
  if (!host) throw new Error('The site storage is not available.');
  const file = await host.open(id, version);
  const { showImportWarnings } = await import('@/components/common/ImportWarningsDialog');
  if (isOwnFile(file.name)) {
    // With the byte order mark, if there is one: saving without a change then gives the same bytes.
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(file.bytes);
    if (isIfcxPath(file.name)) {
      const { confirmIfcxSchema } = await import('@/components/common/NewerSchemaDialog');
      if (!await confirmIfcxSchema(text, file.name)) return;
    }
    openEstimate(file, text, (result) => showImportWarnings(result, file.name));
  } else {
    // Other formats open as a new estimate: the first save creates a file beside the source, never over it.
    const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
    const { importBudget } = await import('@/lib/importers');
    const result = await importBudget(bytes.slice().buffer, file.name);
    openImportResult(result, file.name.replace(/\.[^.]+$/, ''));
    showImportWarnings(result, file.name);
  }
  remember(file.id, file.name);
}

/** Only an `.ifcx` is saved back into the same host file; an older estimate gets a new file on its first save (#244). */
function openEstimate(file: Awaited<ReturnType<SiteHost['open']>>, text: string, report: Parameters<typeof openProjectJson>[3]): void {
  const documentId = openProjectJson(text, withoutOwnExtension(file.name), null, report);
  if (!isIfcxExchangeJson(text)) {
    const { ifcxSource, ...project } = deserializeProject(text);
    useAppStore.getState().updateDocument(documentId, { hostProject: project });
    // Compare with what Calc writes now that the price articles of the file are part of it.
    if (ifcxSource) keepIfcxSource(documentId, ifcxSource);
  }
  const { documents, updateDocument } = useAppStore.getState();
  if (canSaveInPlace(file.name, text) && documents.find((doc) => doc.id === documentId)?.ifcxSource) {
    updateDocument(documentId, { fileName: file.name, hostFile: { id: file.id, version: file.version, readOnly: file.readOnly } });
  }
}

function snapshot(documentId: string): string {
  const state = useAppStore.getState();
  const doc = state.documents.find(d => d.id === documentId);
  if (!doc) throw new Error('The document has been closed.');
  return serializeDocument(state, doc);
}

/**
 * Keep the dirty flag on conflicts, errors, or edits made while saving. When the host stored the edits under another
 * file than the one that was open (a conflict copy), the result says so, so the caller can tell the user its name.
 */
export async function saveHostedFile(documentId: string, asNew = false): Promise<{ redirected: boolean; name: string } | undefined> {
  const host = getSiteHost();
  if (!host) throw new Error('The site storage is not available.');
  const doc = useAppStore.getState().documents.find(d => d.id === documentId);
  if (!doc) return undefined;
  if (doc.hostFile?.readOnly && !asNew) throw new Error('This version is read-only. Use Save as to create a copy.');
  const json = snapshot(documentId);
  const name = toIfcxPath(null, doc.fileName);
  const { content, ifcxSource } = fileToWrite(name, withIfcxSource(json, doc.ifcxSource));
  const file = await host.save(new TextEncoder().encode(content), {
    name,
    ...(!asNew && doc.hostFile ? { id: doc.hostFile.id, expectedVersion: doc.hostFile.version } : {}),
  });
  const state = useAppStore.getState();
  if (state.documents.some(d => d.id === documentId)) {
    state.updateDocument(documentId, { filePath: null, fileName: file.name,
      hostFile: { id: file.id, version: file.version, readOnly: false },
      hostProject: JSON.parse(json), ifcxSource,
      isModified: projectContentKey(snapshot(documentId)) !== projectContentKey(json),
    });
  }
  remember(file.id, file.name);
  return { redirected: !asNew && !!doc.hostFile && file.id !== doc.hostFile.id, name: file.name };
}
