import type { AppStore } from '@/state/appStore';
import type { DocumentTab, ResourceLibraryItem, SpreadsheetsData, SubSheet } from '@/types/costModel';
import { serializeProject } from './fileService';

/**
 * Prijsartikelen van een gehost bestand samenvoegen op id: de gehoste
 * artikelen blijven staan (met hun volledige gegevens), artikelen die in deze
 * sessie zijn toegevoegd komen erachter. Voorheen gaf het herstel dubbelen en
 * liet opslaan bij de host de nieuwe artikelen weg (knownbug 113).
 */
export function mergeResourceLibraries(hosted: ResourceLibraryItem[] | undefined, current: ResourceLibraryItem[] | undefined): ResourceLibraryItem[] {
  const merged = [...(hosted ?? [])];
  const seen = new Set(merged.map(article => article.id));
  for (const article of current ?? []) if (!seen.has(article.id)) { seen.add(article.id); merged.push(article); }
  return merged;
}

/** Spreadsheets met het actieve blad, zodat dat mee wordt opgeslagen (knownbug 111). */
export function spreadsheetsData(context: { subSheets: SubSheet[]; activeSubSheetId: string | null } | undefined): SpreadsheetsData | undefined {
  if (!context) return undefined;
  const active = context.subSheets.some((sheet) => sheet.id === context.activeSubSheetId) ? context.activeSubSheetId : null;
  return { sheets: context.subSheets, activeSheetId: active ?? context.subSheets[0]?.id ?? null };
}

/** Capture the active live state or the inactive tab's own context. */
export function serializeDocument(state: AppStore, doc: DocumentTab): string {
  const active = state.activeDocumentId === doc.id;
  const context = active ? state : doc.context;
  const json = serializeProject(
    { ...(active ? state.schedule : doc.schedule), ...(context ? { projectInfo: context.projectInfo } : {}) },
    active ? state.items : doc.items, context?.companyInfo, spreadsheetsData(context),
    context?.offerte, context?.snapshots, doc.createdAt,
  );
  if (!doc.hostProject) return json;
  const project = JSON.parse(json);
  return JSON.stringify({ ...doc.hostProject, ...project,
    createdAt: doc.hostProject.createdAt ?? project.createdAt,
    resourceLibrary: mergeResourceLibraries(doc.hostProject.resourceLibrary, project.resourceLibrary),
  });
}
/** The open estimate as Save writes it. Without a tab it is the live state. */
export function serializeActiveDocument(state: AppStore): string {
  const doc = state.documents.find((d) => d.id === state.activeDocumentId);
  return serializeDocument(state, doc ?? { id: state.activeDocumentId } as DocumentTab);
}
export function projectContentKey(json: string): string {
  const project = JSON.parse(json); delete project.createdAt; delete project.modifiedAt;
  // Het actieve spreadsheet wordt mee opgeslagen (knownbug 111), maar een
  // ander tabblad aanklikken verandert de inhoud niet.
  if (project.spreadsheets && typeof project.spreadsheets === 'object') delete project.spreadsheets.activeSheetId;
  return JSON.stringify(project);
}
/** Saved with the estimate, but only how it is shown. */
const VIEW_STATE = ['isCollapsed', 'measurementLinesCollapsed', 'zoomLevel', 'activeSourceId'];
/** The content that a proposal (new prices, new model quantities) is made for: looking around in the estimate keeps it valid. */
export function proposalContentKey(json: string): string {
  return JSON.stringify(JSON.parse(projectContentKey(json), (key, value) => VIEW_STATE.includes(key) ? undefined : value));
}
export function documentChangedSince(state: AppStore, id: string, saved: string): boolean {
  const doc = state.documents.find(d => d.id === id);
  return !!doc && projectContentKey(serializeDocument(state, doc)) !== projectContentKey(saved);
}
