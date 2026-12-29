import { useAppStore } from '@/state/appStore';
import { deserializeProject } from './fileService';
import type { CostItem, CostSchedule, IfcxSource, ProjectFile } from '@/types/costModel';
import { computeDiffs } from '@/state/slices/versionSlice';
import { keepSelection } from '@/commands/handlers/common';
import { effectiveTarieven, recalculateItems } from '@/services/calculation/calculator';
import type { ImportResult } from '@/services/importers/types';
import { uiText } from '@/i18n/uiText';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { assertComplete } from '@/services/ifcx/readProject';
import { baseOf, canAddEstimateTo, canSaveInPlace, withIfcxSource, withoutMark } from '@/services/ifcx/ifcxFile';
import { completeTail } from '@/services/project/importedTail';
import { newEstimateCountry } from '@/services/project/newEstimateCountry';
import i18next from 'i18next';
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
  fillStore(parsed);
  if (parsed.ifcxSource) keepIfcxSource(id, parsed.ifcxSource);
  return id;
}

/** Alles van een project naast de regels en het schema. */
function fillStore(parsed: ProjectFile): void {
  const store = useAppStore.getState();
  if (parsed.companyInfo) store.setCompanyInfo(parsed.companyInfo);
  const sheets = parsed.spreadsheets?.sheets ?? parsed.subSheets ?? [];
  store.setSubSheets(sheets);
  // Het spreadsheet dat bij opslaan actief was, weer actief maken (knownbug 111).
  const activeSheetId = parsed.spreadsheets?.activeSheetId;
  if (activeSheetId && sheets.some((sheet) => sheet.id === activeSheetId)) store.setActiveSubSheet(activeSheetId);
  store.setSnapshots(parsed.snapshots ?? []);
  if (parsed.offerte) store.setOfferte(parsed.offerte);
  if (parsed.schedule.projectInfo) store.setProjectInfo(parsed.schedule.projectInfo);
}

/**
 * Zet wat er nu in het `.ifcx`-bestand staat in de open begroting, op hetzelfde tabblad: iemand anders wijzigde
 * het ook (#250). Alleen als het scherm verder niets nieuws heeft. Geeft per regel wat er anders is geworden.
 * De stappen van Ongedaan maken vervallen: die zouden de wijzigingen van de ander weer terugdraaien.
 */
export function showSharedFile(id: string, content: string): string[] {
  const project = deserializeProject(content);
  const before = useAppStore.getState();
  const sheet = before.activeSubSheetId;
  const schedule = withOwnView(project.schedule, before.schedule);
  const rows = new Map(before.items.map((item) => [item.id, item]));
  const items = recalculateItems(project.items.map((item) => {
    const own = rows.get(item.id);
    return own ? { ...item, isCollapsed: own.isCollapsed, measurementLinesCollapsed: own.measurementLinesCollapsed } : item;
  }), effectiveTarieven(schedule), schedule.priceRounding, schedule.measurementDecimals);
  useAppStore.setState({ items, schedule, undoStack: [], redoStack: [], spreadsheetUndo: [], spreadsheetRedo: [] });
  fillStore(project);
  // Het blad waar je op stond, niet dat van de ander.
  if (sheet && useAppStore.getState().subSheets.some((entry) => entry.id === sheet)) useAppStore.getState().setActiveSubSheet(sheet);
  before.updateDocument(id, { hostProject: undefined, ...(project.createdAt ? { createdAt: project.createdAt } : {}) });
  keepIfcxSource(id, { text: content });
  keepSelection();
  return describeChanges(before.items, items);
}

/** De variant en de tekening die je zelf open had: de ander kiest niet waar jij verder werkt. */
function withOwnView(schedule: CostSchedule, own: CostSchedule): CostSchedule {
  const { activeBranchId } = own;
  const pdf = schedule.pdfWorkspace;
  const activeSourceId = own.pdfWorkspace?.activeSourceId;
  return {
    ...schedule,
    ...(!activeBranchId || schedule.branches?.some((branch) => branch.id === activeBranchId) ? { activeBranchId } : {}),
    ...(pdf && activeSourceId && pdf.sources.some((source) => source.id === activeSourceId) ? { pdfWorkspace: { ...pdf, activeSourceId } } : {}),
  };
}

/** "21.02 Beton storten: Hoeveelheid gewijzigd (4 → 6)". Het totaal telt niet mee: dat volgt uit de rest. */
function describeChanges(before: CostItem[], after: CostItem[]): string[] {
  const shown = (value: unknown) => typeof value === 'number' ? value.toLocaleString(i18next.language, { maximumFractionDigits: 3 }) : value || '–';
  return computeDiffs(before, after).filter((diff) => diff.field !== 'total').map((diff) => (
    diff.type === 'changed' && diff.field !== 'description' ? `${diff.description} (${shown(diff.oldValue)} → ${shown(diff.newValue)})` : diff.description));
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
  useAppStore.getState().updateDocument(id, { openedAsIfcx: !!project.ifcxSource && project.ifcxSource.base === undefined });
  // Ook wat Calc niet toont, zoals prijsartikelen die geen regel gebruikt, moet na opslaan nog in het bestand staan.
  if (!project.ifcxSource) useAppStore.getState().updateDocument(id, { hostProject: project });
  return id;
}

function keepForeignFile(id: string, json: string): void {
  keepIfcxSource(id, { text: json });
  useAppStore.getState().updateDocument(id, { openedAsIfcx: true });
}

/**
 * Een IFCX-bestand van een andere tool. De kosten erin worden de begroting; de begroting komt bij
 * opslaan naast de rest in hetzelfde bestand te staan.
 */
function openIfcxExchange(json: string, fileName: string, filePath: string | null, report?: (result: ImportResult) => void): string {
  assertComplete(JSON.parse(withoutMark(json)));
  const result = importIfcx(json);
  const old = !canAddEstimateTo(json);
  if (result.items.length === 0 && !old) {
    // Een nieuwe begroting, dus met het land en de valuta van de gebruiker (#115).
    const id = crypto.randomUUID();
    useAppStore.getState().addDocument({ id, filePath, fileName, isModified: false, items: createDefaultItems() });
    result.warnings = [uiText('files.ifcxNoEstimate', 'There is no estimate in this file yet. What you make is saved in it, and everything already in the file stays.')];
    keepForeignFile(id, json);
    report?.(result);
    return id;
  }
  const complete = prepareImport(result);
  const id = openImportResult(complete, fileName, old ? null : filePath);
  if (!old) keepForeignFile(id, json);
  report?.(complete);
  return id;
}

/**
 * An import with the markups, tax and rounding it lacks, and one notice about them in its
 * warnings (see completeTail). `openImportResult` does this too; do it before that to show the notice.
 */
export function prepareImport(imported: ImportResult): ImportResult {
  return completeTail(imported, newEstimateCountry(useAppStore.getState().settings?.lastCountry), i18next.language);
}

/**
 * Het resultaat van een importer (.bc3, .onlv, .cuf, …) als document openen.
 * `filePath` is het bronbestand: Opslaan stelt dan .ifcCalc in dezelfde map voor.
 */
export function openImportResult(imported: ImportResult, fileName: string, filePath: string | null = null): string {
  const store = useAppStore.getState();
  const result = prepareImport(imported);
  const id = crypto.randomUUID();
  // Importers leveren een gedeeltelijke schedule; de rest komt uit de standaard.
  const schedule = { ...createDefaultSchedule(), ...result.schedule };
  store.addDocument({ id, filePath, fileName, isModified: false, items: result.items, schedule });
  if (result.companyInfo) store.setCompanyInfo({ ...store.companyInfo, ...result.companyInfo });
  return id;
}

/**
 * Het actieve project als het uit een IFCX-bestand komt, met dat bestand erbij: precies wat Opslaan
 * zou schrijven, zodat ook via MCP zonder wijziging geen byte verandert. Anders `null`.
 */
export function projectFromIfcx(): string | null {
  const state = useAppStore.getState();
  const doc = state.documents.find((d) => d.id === state.activeDocumentId);
  return doc?.ifcxSource ? withIfcxSource(serializeDocument(state, doc), doc.ifcxSource) : null;
}
