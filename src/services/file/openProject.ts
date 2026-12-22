import { useAppStore } from '@/state/appStore';
import { deserializeProject } from './fileService';
import type { IfcxSource, ProjectFile } from '@/types/costModel';
import type { ImportResult } from '@/services/importers/types';
import { uiText } from '@/i18n/uiText';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { assertComplete, baseOf, canAddEstimateTo, canSaveInPlace } from '@/services/ifcx/ifcxFile';
import { isIfcxExchangeJson } from '@/services/importers/ifcxDetection';
import { importIfcx } from '@/services/importers/ifcxImporter';
import { serializeDocument } from './documentSnapshot';

/**
 * Een geparsed project als nieuw documenttabblad openen, met bedrijfsgegevens,
 * spreadsheets, offerte en projectinfo — dezelfde stappen als de open- en
 * importpaden in App.tsx. Geeft het document-id terug.
 */
export function openProjectInStore(parsed: ProjectFile, fileName: string, filePath: string | null = null): string {
  const store = useAppStore.getState();
  const id = crypto.randomUUID();
  store.addDocument({ id, filePath, fileName, isModified: false, items: parsed.items, schedule: parsed.schedule,
    ...(parsed.createdAt ? { createdAt: parsed.createdAt } : {}) });
  if (parsed.companyInfo) store.setCompanyInfo(parsed.companyInfo);
  const sheets = parsed.spreadsheets?.sheets ?? parsed.subSheets ?? [];
  store.setSubSheets(sheets);
  // Het spreadsheet dat bij opslaan actief was, weer actief maken (knownbug 111).
  const activeSheetId = parsed.spreadsheets?.activeSheetId;
  if (activeSheetId && sheets.some((sheet) => sheet.id === activeSheetId)) store.setActiveSubSheet(activeSheetId);
  store.setSnapshots(parsed.snapshots ?? []);
  if (parsed.offerte) store.setOfferte(parsed.offerte);
  if (parsed.schedule.projectInfo) store.setProjectInfo(parsed.schedule.projectInfo);
  if (parsed.ifcxSource) keepIfcxSource(id, parsed.ifcxSource);
  return id;
}

/**
 * Onthoud het IFCX-bestand bij het document (#235), met wat Calc er nu van zou schrijven. Pas nadat
 * het document compleet in de store staat: wat het openen zelf aanpast, is geen wijziging van de gebruiker.
 */
export function keepIfcxSource(id: string, source: IfcxSource): void {
  const state = useAppStore.getState();
  const doc = state.documents.find((d) => d.id === id);
  if (!doc) return;
  state.updateDocument(id, { ifcxSource: { text: source.text, base: source.base ?? baseOf(serializeDocument(state, doc), source.text) } });
}

/**
 * Idem vanuit de JSON-tekst van een .ifcCalc/.ocs/.ifcx-bestand. `report` krijgt de meldingen als het
 * een IFCX-bestand zonder Calc-project is.
 */
export function openProjectJson(json: string, fileName: string, filePath: string | null = null, report?: (result: ImportResult) => void): string {
  const path = filePath && canSaveInPlace(filePath, json) ? filePath : null;
  if (isIfcxExchangeJson(json)) return openIfcxExchange(json, fileName, path, report);
  const project = deserializeProject(json);
  const id = openProjectInStore(project, fileName, path);
  // Een `.ifcCalc` met een IFCX-bestand erin heeft de vergelijking al; een `.ifcx` zelf nog niet.
  if (project.ifcxSource && project.ifcxSource.base === undefined) useAppStore.getState().updateDocument(id, { openedAsIfcx: true });
  return id;
}

/**
 * Een IFCX-bestand van een andere tool. De kosten erin worden de begroting; de begroting komt bij
 * opslaan naast de rest in hetzelfde bestand te staan.
 */
function openIfcxExchange(json: string, fileName: string, filePath: string | null, report?: (result: ImportResult) => void): string {
  assertComplete(json);
  const result = importIfcx(json);
  const old = !canAddEstimateTo(json);
  if (result.items.length === 0 && !old) {
    result.items = createDefaultItems();
    result.schedule = { ...result.schedule, name: fileName };
    result.warnings = [uiText('files.ifcxNoEstimate', 'There is no estimate in this file yet. What you make is saved in it, and everything already in the file stays.')];
  }
  const id = openImportResult(result, fileName, old ? null : filePath);
  if (!old) {
    keepIfcxSource(id, { text: json });
    useAppStore.getState().updateDocument(id, { openedAsIfcx: true });
  }
  report?.(result);
  return id;
}

/**
 * Het resultaat van een importer (.bc3, .onlv, .cuf, …) als document openen.
 * `filePath` is het bronbestand: Opslaan stelt dan .ifcCalc in dezelfde map voor.
 */
export function openImportResult(result: ImportResult, fileName: string, filePath: string | null = null): string {
  const store = useAppStore.getState();
  const id = crypto.randomUUID();
  // Importers leveren een gedeeltelijke schedule; de rest komt uit de standaard.
  const schedule = { ...createDefaultSchedule(), ...result.schedule };
  store.addDocument({ id, filePath, fileName, isModified: false, items: result.items, schedule });
  if (result.companyInfo) store.setCompanyInfo({ ...store.companyInfo, ...result.companyInfo });
  return id;
}
