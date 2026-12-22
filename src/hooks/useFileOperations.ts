import { uiText } from '@/i18n/uiText';
import { createDefaultItems } from '@/data/defaultBudget';
import { getSiteHost, HOST_RECENT_PREFIX } from '@/services/file/siteHost';
import { openHostedFile, saveHostedFile } from '@/services/file/hostFileActions';
import { pickHostFile } from '@/components/common/HostFileDialog';
import { useCallback } from 'react';
import { documentChangedSince, serializeDocument } from '@/services/file/documentSnapshot';
import { useTranslation } from 'react-i18next';
import { useAppStore, useAppStoreFields } from '@/state/appStore';
import { openImportResult, openProjectInStore, openProjectJson } from '@/services/file/openProject';
import { deserializeProject } from '@/services/file/fileService';
import {
  isTauriEnvironment,
  openFileNative,
  readProjectText,
  saveFileAsNative,
  saveFileToPath,
  showError,
} from '@/services/file/nativeFileService';
import { showImportWarnings } from '@/components/common/ImportWarningsDialog';
import type { DocumentTab } from '@/types/costModel';
import { fileToWrite, withIfcxSource } from '@/services/ifcx/ifcxFile';
import { OWN_OPEN_ACCEPT, OWN_OPEN_EXTENSIONS, isIfcxPath, isOwnFile, toIfcxPath, withoutOwnExtension } from '@/services/file/ownFormat';
import { withReadingFile } from '@/components/common/BusyIndicator';
import { confirmIfcxSchema } from '@/components/common/NewerSchemaDialog';

/** De gebruiker opent een bestand toch niet; zelfde naam als bij het koppelvenster, zie isImportCancelled. */
function openCancelled(): Error {
  const error = new Error('Open cancelled');
  error.name = 'ImportCancelledError';
  return error;
}

/** De gebruiker sloot het koppelvenster van een Excel-import: geen foutmelding. */
function isImportCancelled(err: unknown): boolean {
  return err instanceof Error && err.name === 'ImportCancelledError';
}

/** Tabnaam uit een pad: zonder map en zonder eigen extensie (knownbug 117). Andere extensies blijven staan. */
export function fileNameFromPath(filePath: string): string {
  const segments = filePath.replace(/\\/g, '/').split('/');
  return withoutOwnExtension(segments[segments.length - 1]);
}

/**
 * Sommige bestanden dragen een .calc/.mdb-extensie maar zijn in werkelijkheid
 * een native OCS-project (JSON) — bijv. een begroting die met de verkeerde
 * extensie is opgeslagen. Detecteer dat aan de inhoud (eerste niet-witruimte
 * byte is `{`) en open ze als native, in plaats van ze door de Access-importer
 * te duwen — die faalt dan met "Wrong page type. Expected 0 but received 123".
 */
export function sniffNativeProject(data: ArrayBuffer): ReturnType<typeof deserializeProject> | null {
  try {
    const bytes = new Uint8Array(data);
    let i = 0;
    // UTF-8 BOM + voorafgaande witruimte overslaan
    while (i < bytes.length && [0x20, 0x09, 0x0a, 0x0d, 0xef, 0xbb, 0xbf].includes(bytes[i])) i++;
    if (bytes[i] !== 0x7b) return null; // geen '{' → echt binair (Access/Excel)
    const parsed = deserializeProject(new TextDecoder('utf-8').decode(data));
    return parsed?.schedule && Array.isArray(parsed.items) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Een bestand van schijf openen (desktop: Openen en Recente bestanden, één
 * pad voor beide). Native JSON opent als project; een .calc/.mdb met
 * JSON-inhoud ook, met spreadsheets en al (knownbug 62). Andere formaten gaan
 * naar de geregistreerde importeur, en anders naar de algemene import (CSV,
 * GAEB …), nooit naar de JSON-lezer (knownbug 61). `text` is de al gelezen
 * inhoud van een native bestand. Gooit bij een fout.
 */
export async function openDesktopFile(filePath: string, text?: string): Promise<void> {
  const fullName = filePath.replace(/\\/g, '/').split('/').pop() || filePath;
  // A large file (an 18 MB BC3) takes seconds: say so, or the app looks frozen (#190).
  await withReadingFile(fullName, () => readDesktopFile(filePath, fullName, text));
}

async function readDesktopFile(filePath: string, fullName: string, text?: string): Promise<void> {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  const baseName = isOwnFile(fullName) ? withoutOwnExtension(fullName) : fullName.replace(/\.[^.]+$/, '');
  if (OWN_OPEN_EXTENSIONS.includes(ext)) {
    const content = text ?? await readProjectText(filePath);
    if (!await confirmIfcxSchema(content, fullName)) throw openCancelled();
    openProjectJson(content, baseName, filePath, (result) => showImportWarnings(result, fullName));
    return;
  }
  const { readBinaryFileByPath } = await import('@/services/file/nativeFileService');
  const data = await readBinaryFileByPath(filePath);
  // Inhoud-sniff: een .calc/.mdb met JSON-inhoud is een native OCS-project
  const native = ext === 'calc' || ext === 'mdb' ? sniffNativeProject(data) : null;
  if (native) {
    openProjectInStore(native, baseName, filePath);
    return;
  }
  const imp = useAppStore.getState().extensionImporters.find(i => i.fileExtensions.some(fe => fe.replace(/^\./, '').toLowerCase() === ext));
  const importResult = imp
    ? { warnings: [], ...await imp.handler(new File([data], fullName)) }
    : await (await import('@/lib/importers')).importBudget(data, fullName);
  openImportResult(importResult, baseName, filePath);
  showImportWarnings(importResult, fullName);
}

/** Extensies die openDesktopFile zelf leest (native of via de algemene import). */
const DESKTOP_OPEN_EXTS = [
  ...OWN_OPEN_EXTENSIONS, 'calc', 'mdb', 'xtb', 'xls', 'xlsx', 'csv', 'rsx', 'dnc', 'bc3', 'onlv', 'onlb',
  'x81', 'x82', 'x83', 'x84', 'x86', 'x87', 'xml', 'xpwe', 'xc4', 'cuf',
  // Een planning uit Open Planner Studio of een kostenplan (#155).
  'ifc',
];

/** Kan openDesktopFile dit bestand openen? Een PDF bijvoorbeeld niet. */
export function canOpenDesktopFile(filePath: string): boolean {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  return DESKTOP_OPEN_EXTS.includes(ext)
    || useAppStore.getState().extensionImporters.some(i => i.fileExtensions.some(fe => fe.replace(/^\./, '').toLowerCase() === ext));
}

/**
 * Bestanden die het besturingssysteem aanreikt (dubbelklik op een gekoppeld
 * bestand, slepen naar het venster): hetzelfde pad als Openen, dus een .calc
 * met JSON-inhoud houdt zijn spreadsheets en een CSV wordt geïmporteerd.
 * Bestanden die OCS niet opent, slaan we over; een fout wordt gemeld.
 */
export async function openDesktopFiles(filePaths: string[]): Promise<void> {
  for (const filePath of filePaths) {
    if (!canOpenDesktopFile(filePath)) continue;
    try {
      await openDesktopFile(filePath);
    } catch (err) {
      if (isImportCancelled(err)) continue;
      // Een gebouwmodel (.ifc zonder planning of kostenplan) slepen bleef altijd stil;
      // dat houden we zo. Zelfde naam als IFC_WITHOUT_ESTIMATE in lib/importers.
      if (err instanceof Error && err.name === 'IfcWithoutEstimate') continue;
      console.error('[Open] Failed to open:', filePath, err);
      await showError(uiText('files.openFailed', 'Cannot open file: {{error}}', { error: String(err) }));
    }
  }
}

export function useFileOperations() {
  const { t } = useTranslation();
  const {
    updateDocument,
    setCompanyInfo,
    addDocument,
    settings, updateSettings,
  } = useAppStoreFields('updateDocument', 'setCompanyInfo', 'addDocument', 'settings', 'updateSettings');

  const addToRecentFiles = useCallback((filePath: string) => {
    const current = settings.recentFiles ?? [];
    const filtered = current.filter((p: string) => p !== filePath);
    const updated = [filePath, ...filtered].slice(0, 10);
    updateSettings({ recentFiles: updated });
  }, [settings.recentFiles, updateSettings]);

  // ─── NEW FILE ───
  const newFile = useCallback(() => {
    const id = crypto.randomUUID();
    const baseName = t('newBudget');
    // Find next available number: "New budget", "New budget 2", "New budget 3", ...
    const currentDocs = useAppStore.getState().documents;
    const existingNames = new Set(currentDocs.map((d) => d.fileName));
    let fileName = baseName;
    let counter = 2;
    while (existingNames.has(fileName)) {
      fileName = `${baseName} ${counter}`;
      counter++;
    }
    addDocument({ id, filePath: null, fileName, isModified: false, items: createDefaultItems() });
  }, [addDocument, t]);

  // ─── SAVE (to existing path, or delegate to Save As) ───
  const saveFile = useCallback(async () => {
    // Always read the freshest active tab from the store to avoid stale closures.
    const state = useAppStore.getState();
    const activeId = state.activeDocumentId;
    const doc = state.documents.find((d) => d.id === activeId);
    if (!doc) return;

    // Zelfde serialisatie als de controle op wijzigingen: met de aanmaakdatum
    // van het bestand en het actieve spreadsheet (knownbugs 110, 111).
    const json = serializeDocument(state, doc);

    if (getSiteHost()) {
      try {
        const saved = await saveHostedFile(activeId);
        // The host kept someone else's newer version and stored these edits as a copy (Blueprint contract).
        if (saved?.redirected) window.alert(uiText('host.savedAsCopy', 'Someone else saved a newer version of this file in the meantime. Your changes were saved as a copy: {{name}}. Saving now goes to that copy.', { name: saved.name }));
      } catch (err) {
        // A host that refuses a stale save instead of making a copy: the edits stay in the app (still unsaved).
        if ((err as { code?: unknown } | null)?.code === 'VERSION_CONFLICT') window.alert(uiText('host.versionConflict', 'Not saved: someone else saved a newer version of this file in the meantime. Your changes are still here. Use Save as to keep them in a new file.'));
        else await showError(`Failed to save: ${err instanceof Error ? err.message : JSON.stringify(err)}`);
      }
      return;
    }

    if (doc.filePath && isIfcxPath(doc.filePath) && isTauriEnvironment()) {
      try {
        await saveFileToPath(doc.filePath, withIfcxSource(json, doc.ifcxSource), (ifcxSource) => updateDocument(activeId, { ifcxSource }));
        updateDocument(activeId, { isModified: documentChangedSince(useAppStore.getState(), activeId, json) });
      } catch (err) {
        await showError(`Failed to save: ${err}`);
      }
    } else if (isTauriEnvironment()) {
      // Geen .ifcx — een import (.xls/.xtb) of een begroting uit een ouder formaat:
      // het bronbestand blijft zoals het is, Opslaan vraagt om een nieuw .ifcx-bestand (#244).
      const defaultPath = toIfcxPath(doc.filePath, doc.fileName);
      try {
        const savedPath = await saveFileAsNative(withIfcxSource(json, doc.ifcxSource), defaultPath, (ifcxSource) => updateDocument(activeId, { ifcxSource }), doc.filePath);
        if (savedPath) {
          updateDocument(activeId, {
            filePath: savedPath,
            fileName: fileNameFromPath(savedPath),
            isModified: documentChangedSince(useAppStore.getState(), activeId, json),
          });
          addToRecentFiles(savedPath);
        }
      } catch (err) {
        await showError(`Failed to save: ${err}`);
      }
    } else {
      // Browser fallback
      await browserDownload(json, doc);
    }
  }, [updateDocument, addToRecentFiles]);

  // ─── SAVE AS (always show dialog) ───
  const saveFileAs = useCallback(async () => {
    // Always read the freshest active tab from the store — avoids stale closures
    // where the destructured `schedule` / `documents` could lag behind a tab switch.
    const state = useAppStore.getState();
    const activeId = state.activeDocumentId;
    const doc = state.documents.find((d) => d.id === activeId);
    if (!doc) return;

    // Zelfde serialisatie als de controle op wijzigingen: met de aanmaakdatum
    // van het bestand en het actieve spreadsheet (knownbugs 110, 111).
    const json = serializeDocument(state, doc);
    // De map en naam van het tabblad, altijd met .ifcx: iets anders bewaart Calc niet (#244).
    const defaultPath = toIfcxPath(doc.filePath, doc.fileName);

    if (getSiteHost()) {
      try { await saveHostedFile(activeId, true); } catch (err) { await showError(`Failed to save: ${err instanceof Error ? err.message : JSON.stringify(err)}`); }
      return;
    }
    if (isTauriEnvironment()) {
      try {
        const savedPath = await saveFileAsNative(withIfcxSource(json, doc.ifcxSource), defaultPath, (ifcxSource) => updateDocument(activeId, { ifcxSource }), doc.filePath);
        if (savedPath) {
          updateDocument(activeId, {
            filePath: savedPath,
            fileName: fileNameFromPath(savedPath),
            isModified: documentChangedSince(useAppStore.getState(), activeId, json),
          });
          addToRecentFiles(savedPath);
        }
      } catch (err) {
        await showError(`Failed to save: ${err}`);
      }
    } else {
      await browserDownload(json, doc);
    }
  }, [updateDocument, addToRecentFiles]);

  // ─── OPEN FILE ───
  const openFile = useCallback(async () => {
    if (getSiteHost()) {
      try { const file = await pickHostFile(); if (file) await openHostedFile(file.id, file.version); }
      catch (err) { await showError(`Failed to open: ${err instanceof Error ? err.message : String(err)}`); }
      return;
    }
    if (isTauriEnvironment()) {
      try {
        const result = await openFileNative();
        if (!result) return; // cancelled
        await openDesktopFile(result.path, result.content === '__BINARY__' ? undefined : result.content);
        addToRecentFiles(result.path);
      } catch (err) {
        if (isImportCancelled(err)) return;
        await showError(`Failed to open file: ${err}`);
      }
    } else {
      openFileBrowser();
    }
  }, [addToRecentFiles]);

  // ─── OPEN RECENT FILE ───
  const openRecentFile = useCallback(async (filePath: string) => {
    if (filePath.startsWith(HOST_RECENT_PREFIX)) {
      try { await openHostedFile(decodeURIComponent(filePath.slice(HOST_RECENT_PREFIX.length))); }
      catch (err) { await showError(`Failed to open: ${err instanceof Error ? err.message : String(err)}`); }
      return;
    }
    if (!isTauriEnvironment()) return;
    try {
      await openDesktopFile(filePath);
      addToRecentFiles(filePath);
    } catch (err) {
      if (isImportCancelled(err)) return;
      // Remove invalid path from recent files
      const current = settings.recentFiles ?? [];
      updateSettings({ recentFiles: current.filter((p: string) => p !== filePath) });
      await showError(uiText('files.openFailed', 'Cannot open file: {{error}}', { error: String(err) }));
    }
  }, [addToRecentFiles, settings.recentFiles, updateSettings]);

  // ─── Browser fallbacks ───
  /** Opslaan in de browser: het bestand downloaden. */
  async function browserDownload(json: string, doc: DocumentTab) {
    const name = toIfcxPath(null, doc.fileName);
    let file: ReturnType<typeof fileToWrite>;
    try { file = fileToWrite(name, withIfcxSource(json, doc.ifcxSource)); }
    catch (err) {
      await showError(`Failed to save: ${err instanceof Error ? err.message : err}`);
      return;
    }
    const blob = new Blob([file.content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Mobile browsers may start the download after the click handler returns.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    updateDocument(doc.id, { isModified: false, ifcxSource: file.ifcxSource });
  }

  function openFileBrowser() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = OWN_OPEN_ACCEPT + ',.calc,.mdb,.xls,.xlsx,.xtb,.rsx,.dnc,.bc3,.onlv,.onlb,.ifc';
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('cancel', () => input.remove(), { once: true });
    input.onchange = async (e) => {
      input.remove();
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        await withReadingFile(file.name, () => openBrowserFile(file));
      } catch (err) {
        if (isImportCancelled(err)) return;
        await showError(`Failed to open file: ${err}`);
      }
    };
    input.click();
  }

  async function openBrowserFile(file: File): Promise<void> {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    // Import-formaten (binair én tekst) via de geregistreerde importeurs.
    const imp = useAppStore.getState().extensionImporters.find(
      i => i.fileExtensions.some(fe => fe.replace(/^\./, '') === ext),
    );
    if (imp) {
      const importResult = await imp.handler(file);
      const id = crypto.randomUUID();
      addDocument({ id, filePath: null, fileName: file.name.replace(/\.[^.]+$/, ''), isModified: false, items: importResult.items, schedule: importResult.schedule });
      if (importResult.companyInfo) setCompanyInfo(importResult.companyInfo);
      showImportWarnings(importResult, file.name);
      return;
    }
    // Een planning of kostenplan in IFC is tekst, maar geen native project (#155).
    if (ext === 'ifc') {
      const importResult = await (await import('@/lib/importers')).importBudget(await file.arrayBuffer(), file.name);
      openImportResult(importResult, file.name.replace(/\.[^.]+$/, ''));
      showImportWarnings(importResult, file.name);
      return;
    }
    const fileName = withoutOwnExtension(file.name);
    // Met het bytevolgordeteken, als dat er staat: opslaan zonder wijziging geeft dan dezelfde bytes.
    const content = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await file.arrayBuffer());
    if (await confirmIfcxSchema(content, file.name)) openProjectJson(content, fileName, null, (result) => showImportWarnings(result, file.name));
  }

  return { newFile, saveFile, saveFileAs, openFile, openRecentFile };
}
