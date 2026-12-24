import { uiText } from '@/i18n/uiText';
import { createDefaultItems } from '@/data/defaultBudget';
import { getSiteHost, HOST_RECENT_PREFIX } from '@/services/file/siteHost';
import { openHostedFile, saveHostedFile } from '@/services/file/hostFileActions';
import { pickHostFile } from '@/components/common/HostFileDialog';
import { useCallback } from 'react';
import { documentChangedSince, serializeDocument } from '@/services/file/documentSnapshot';
import { useTranslation } from 'react-i18next';
import { useAppStore, useAppStoreFields } from '@/state/appStore';
import { openImportResult, openProjectJson } from '@/services/file/openProject';
import { fileNameFromPath, isImportCancelled, isNativeSavePath, openDesktopFile, saveDocumentTo, toIfcCalcPath } from '@/services/file/desktopFiles';
import { addRecentFile } from '@/services/file/recentFiles';
import {
  isTauriEnvironment,
  openFileNative,
  saveFileAsNative,
  showMerged,
  showError,
} from '@/services/file/nativeFileService';
import { showImportWarnings } from '@/components/common/ImportWarningsDialog';
import { confirmBc3Import } from '@/components/common/Bc3ReviewDialog';
import type { DocumentTab } from '@/types/costModel';
import { fileToWrite, isIfcxPath, withIfcxSource } from '@/services/ifcx/ifcxFile';
import { withReadingFile } from '@/components/common/BusyIndicator';
import { confirmIfcxSchema } from '@/components/common/NewerSchemaDialog';

/**
 * The button that made the estimate keeps the focus: typing then goes nowhere and
 * Enter presses it again, for one more estimate. The table takes over instead.
 */
function focusNewEstimate(): void {
  const pressed = document.activeElement;
  if (pressed instanceof HTMLButtonElement) pressed.blur();
  requestAnimationFrame(() => {
    // A field or a dialog that took the focus since keeps it; the button a closing menu gives it back to does not.
    const now = document.activeElement;
    if (now && now !== document.body && (!(now instanceof HTMLButtonElement) || now.closest('[role="dialog"]'))) return;
    document.querySelector<HTMLElement>('.cost-grid')?.focus({ preventScroll: true });
  });
}

/** The file that the save window of the browser gives back. */
interface BrowserFile { name: string; createWritable: () => Promise<{ write: (text: string) => Promise<void>; close: () => Promise<void> }> }

export function useFileOperations() {
  const { t } = useTranslation();
  const {
    updateDocument,
    setCompanyInfo,
    addDocument,
    settings, updateSettings,
  } = useAppStoreFields('updateDocument', 'setCompanyInfo', 'addDocument', 'settings', 'updateSettings');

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
    focusNewEstimate();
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

    if (doc.filePath && isNativeSavePath(doc.filePath) && isTauriEnvironment()) {
      try {
        const { merged, changes } = await saveDocumentTo(activeId, doc.filePath);
        if (merged || changes) await showMerged(doc.filePath, changes);
      } catch (err) {
        await showError(`Failed to save: ${err}`);
      }
    } else if (isTauriEnvironment()) {
      // Geen (native) pad — bv. een import uit .xls/.xtb: NOOIT het
      // bronbestand overschrijven met OCS-JSON, maar Opslaan-als tonen
      // met .ifcCalc als standaard.
      const defaultPath = toIfcCalcPath(doc.filePath, doc.fileName);
      try {
        const savedPath = await saveFileAsNative(withIfcxSource(json, doc.ifcxSource), defaultPath, (ifcxSource) => updateDocument(activeId, { ifcxSource }), doc.filePath);
        if (savedPath) {
          updateDocument(activeId, {
            filePath: savedPath,
            fileName: fileNameFromPath(savedPath),
            isModified: documentChangedSince(useAppStore.getState(), activeId, json),
          });
          addRecentFile(savedPath);
        }
      } catch (err) {
        await showError(`Failed to save: ${err}`);
      }
    } else {
      // Browser fallback
      await browserDownload(json, doc);
    }
  }, [updateDocument]);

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
    // Prefer the active tab's folder + filename, but always with .ifcCalc als
    // standaardformaat — ook als het document uit een import (.xls/.xtb/…)
    // komt. Opslaan-als schrijft immers altijd het native OCS-formaat.
    const defaultPath = toIfcCalcPath(doc.filePath, doc.fileName);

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
          addRecentFile(savedPath);
        }
      } catch (err) {
        await showError(`Failed to save: ${err}`);
      }
    } else if (!await browserSaveAs(json, doc)) {
      await browserDownload(json, doc);
    }
  }, [updateDocument]);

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
        addRecentFile(result.path);
      } catch (err) {
        if (isImportCancelled(err)) return;
        await showError(`Failed to open file: ${err}`);
      }
    } else {
      openFileBrowser();
    }
  }, []);

  // ─── OPEN RECENT FILE ───
  /** Geeft terug of het bestand echt open is. */
  const openRecentFile = useCallback(async (filePath: string): Promise<boolean> => {
    if (filePath.startsWith(HOST_RECENT_PREFIX)) {
      try { await openHostedFile(decodeURIComponent(filePath.slice(HOST_RECENT_PREFIX.length))); return true; }
      catch (err) { await showError(`Failed to open: ${err instanceof Error ? err.message : String(err)}`); }
      return false;
    }
    if (!isTauriEnvironment()) return false;
    try {
      await openDesktopFile(filePath);
      addRecentFile(filePath);
      return true;
    } catch (err) {
      if (isImportCancelled(err)) return false;
      // Remove invalid path from recent files
      const current = settings.recentFiles ?? [];
      updateSettings({ recentFiles: current.filter((p: string) => p !== filePath) });
      await showError(uiText('files.openFailed', 'Cannot open file: {{error}}', { error: String(err) }));
      return false;
    }
  }, [settings.recentFiles, updateSettings]);

  // ─── Browser fallbacks ───
  /**
   * Save as in a browser that can show the save window of the computer (Chrome, Edge): folder, name and
   * file type, .ifcCalc or .ifcx. False when there is no such window here; the file is then downloaded.
   */
  async function browserSaveAs(json: string, doc: DocumentTab): Promise<boolean> {
    const { showSaveFilePicker } = window as unknown as { showSaveFilePicker?: (options: object) => Promise<BrowserFile> };
    if (!showSaveFilePicker) return false;
    const native = { description: 'Open Calc Studio', accept: { 'application/json': ['.ifcCalc'] } };
    const ifcx = { description: 'IFCX (IFC5)', accept: { 'application/json': ['.ifcx'] } };
    const suggested = toIfcCalcPath(null, doc.fileName);
    let chosen: BrowserFile;
    try {
      chosen = await showSaveFilePicker.call(window, {
        suggestedName: doc.openedAsIfcx ? suggested.replace(/\.ifcCalc$/, '.ifcx') : suggested,
        types: doc.openedAsIfcx ? [ifcx, native] : [native, ifcx],
      });
    } catch (err) {
      // Cancelled: nothing is saved. Any other reason, such as a page inside another site: download it.
      return (err as { name?: string } | null)?.name === 'AbortError';
    }
    try {
      const file = fileToWrite(chosen.name, withIfcxSource(json, doc.ifcxSource));
      const stream = await chosen.createWritable();
      await stream.write(file.content);
      await stream.close();
      updateDocument(doc.id, {
        fileName: fileNameFromPath(chosen.name), ifcxSource: file.ifcxSource, openedAsIfcx: isIfcxPath(chosen.name) || undefined,
        isModified: documentChangedSince(useAppStore.getState(), doc.id, json),
      });
    } catch (err) {
      await showError(`Failed to save: ${err instanceof Error ? err.message : err}`);
    }
    return true;
  }

  /** Opslaan in de browser: het bestand downloaden. */
  async function browserDownload(json: string, doc: DocumentTab) {
    // Een begroting uit een .ifcx gaat weer als .ifcx terug, met alles wat andere software erin zette (#235).
    const native = toIfcCalcPath(null, doc.fileName || 'begroting');
    let name = doc.openedAsIfcx ? native.replace(/\.ifcCalc$/, '.ifcx') : native;
    let file: ReturnType<typeof fileToWrite>;
    try { file = fileToWrite(name, withIfcxSource(json, doc.ifcxSource)); }
    catch (err) {
      await showError(`Failed to save: ${err instanceof Error ? err.message : err}`);
      if (name === native) return;
      // In de browser is er geen bestandstype te kiezen: geef de begroting dan als .ifcCalc.
      name = native;
      file = fileToWrite(name, withIfcxSource(json, doc.ifcxSource));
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
    input.accept = '.ifcCalc,.ifcx,.ocs,.json,.calc,.mdb,.xls,.xlsx,.xtb,.rsx,.dnc,.bc3,.onlv,.onlb,.ifc';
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
      // A FIEBDC-3 file is checked first (#161); the findings are in that window.
      if (!await confirmBc3Import(importResult, file.name)) return;
      const id = crypto.randomUUID();
      addDocument({ id, filePath: null, fileName: file.name.replace(/\.[^.]+$/, ''), isModified: false, items: importResult.items, schedule: importResult.schedule });
      if (importResult.companyInfo) setCompanyInfo(importResult.companyInfo);
      if (!importResult.bc3Review) showImportWarnings(importResult, file.name);
      return;
    }
    // Een planning of kostenplan in IFC is tekst, maar geen native project (#155).
    if (ext === 'ifc') {
      const importResult = await (await import('@/lib/importers')).importBudget(await file.arrayBuffer(), file.name);
      openImportResult(importResult, file.name.replace(/\.[^.]+$/, ''));
      showImportWarnings(importResult, file.name);
      return;
    }
    const fileName = file.name.replace(/\.(ifcCalc|ifcx|ocs|json)$/i, '');
    // Met het bytevolgordeteken, als dat er staat: opslaan zonder wijziging geeft dan dezelfde bytes.
    const content = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await file.arrayBuffer());
    if (await confirmIfcxSchema(content, file.name)) openProjectJson(content, fileName, null, (result) => showImportWarnings(result, file.name));
  }

  return { newFile, saveFile, saveFileAs, openFile, openRecentFile };
}
