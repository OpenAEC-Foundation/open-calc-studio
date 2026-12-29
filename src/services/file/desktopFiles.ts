import { uiText } from '@/i18n/uiText';
import { useAppStore } from '@/state/appStore';
import { documentChangedSince, serializeDocument } from '@/services/file/documentSnapshot';
import { deserializeProject } from '@/services/file/fileService';
import { openImportResult, openProjectInStore, openProjectJson, prepareImport, showSharedFile } from '@/services/file/openProject';
import { readProjectText, saveFileToPath, showError } from '@/services/file/nativeFileService';
import type { DocumentTab } from '@/types/costModel';
import { isIfcxPath, withIfcxSource } from '@/services/ifcx/ifcxFile';
import { ifcxSchemaWarnings } from '@/services/ifcx/schemaOf';
import type { TabularData } from '@/services/importers/genericTabularImporter';
import type { ImportResult } from '@/services/importers/types';
import { withReadingFile } from '@/components/common/BusyIndicator';
import { confirmBc3Import } from '@/components/common/Bc3ReviewDialog';
import { showImportWarnings } from '@/components/common/ImportWarningsDialog';
import { confirmIfcxSchema } from '@/components/common/NewerSchemaDialog';

/** Bestanden op deze computer openen en bewaren, voor de knoppen (useFileOperations) en de opdrachten (src/commands). */

/** De gebruiker opent een bestand toch niet; zelfde naam als bij het koppelvenster, zie isImportCancelled. */
function openCancelled(): Error {
  const error = new Error('Open cancelled');
  error.name = 'ImportCancelledError';
  return error;
}

/** De gebruiker sloot het koppelvenster van een Excel-import: geen foutmelding. */
export function isImportCancelled(err: unknown): boolean {
  return err instanceof Error && err.name === 'ImportCancelledError';
}

/** Tabnaam uit een pad: zonder map en zonder native extensie. Ook `.ifcCalc`
 *  en `.ocs`, anders stond na Opslaan als "Begroting.ifcCalc" op het tabblad
 *  (knownbug 117). Andere extensies blijven staan. */
export function fileNameFromPath(filePath: string): string {
  const segments = filePath.replace(/\\/g, '/').split('/');
  const fullName = segments[segments.length - 1];
  return fullName.replace(/\.(ifccalc|ifcx|ocs|json)$/i, '');
}

/** Extensies waarin OCS zijn native JSON-projectformaat wegschrijft. */
const NATIVE_SAVE_EXTS = ['ifccalc', 'ifcx', 'ocs', 'json'];

/** Is dit pad een native OCS-bestand waar we in-place naartoe mogen schrijven? */
export function isNativeSavePath(filePath: string): boolean {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  return NATIVE_SAVE_EXTS.includes(ext);
}

/**
 * Voorstel voor Opslaan (als): een nieuwe begroting wordt een `.ifcx` (#235), ook als die uit een import komt
 * (.xls/.xtb/…): dat bestand blijft zoals het is. Een begroting die al in het eigen formaat staat, houdt dat.
 */
export function toSavePath({ filePath, fileName, openedAsIfcx }: Pick<DocumentTab, 'filePath' | 'fileName' | 'openedAsIfcx'>): string {
  const own = filePath && isNativeSavePath(filePath) ? !isIfcxPath(filePath) : openedAsIfcx === false;
  const path = toIfcCalcPath(filePath, fileName);
  return own ? path : path.replace(/\.ifcCalc$/, '.ifcx');
}

/** Map en bestandsnaam van het document, met `.ifcCalc` als extensie. */
export function toIfcCalcPath(filePath: string | null | undefined, fileName: string | null | undefined): string {
  if (filePath) return filePath.replace(KNOWN_FILE_EXTENSION, '') + '.ifcCalc';
  const base = (fileName || 'begroting').replace(KNOWN_FILE_EXTENSION, '');
  return `${base || 'begroting'}.ifcCalc`;
}

/**
 * Extensies die OCS opent of importeert. Alleen die gaan eraf bij het voorstel
 * voor de opslagnaam: "Begroting v1.2" blijft "Begroting v1.2" (knownbug 63).
 */
const KNOWN_FILE_EXTENSION = /\.(ifccalc|ifcx|ocs|json|calc|mdb|xtb|xlsx?|csv|rsx|dnc|bc3|onl[vb]|x8[1-7]|xml|xpwe|xc4|cuf|ifc)$/i;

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

/** Extensies waarvan de inhoud een native OCS-project (JSON) is. */
const NATIVE_OPEN_EXTS = ['ifccalc', 'ifcx', 'ocs', 'json'];

/**
 * Een bestand van schijf openen (desktop: Openen en Recente bestanden, één
 * pad voor beide). Native JSON opent als project; een .calc/.mdb met
 * JSON-inhoud ook, met spreadsheets en al (knownbug 62). Andere formaten gaan
 * naar de geregistreerde importeur, en anders naar de algemene import (CSV,
 * GAEB …), nooit naar de JSON-lezer (knownbug 61). `text` is de al gelezen
 * inhoud van een native bestand. Gooit bij een fout. Met `report` (een opdracht,
 * #236) komt er geen vraag of melding op het scherm: die gaan daarheen.
 * Geeft het id van de begroting.
 */
export async function openDesktopFile(filePath: string, text?: string, report?: (warnings: string[]) => void): Promise<string> {
  const fullName = filePath.replace(/\\/g, '/').split('/').pop() || filePath;
  // A large file (an 18 MB BC3) takes seconds: say so, or the app looks frozen (#190).
  return withReadingFile(fullName, () => readDesktopFile(filePath, fullName, text, report));
}

/** Een Excel-bestand zonder iemand om de kolommen na te kijken: BasCalc, en anders een tabel met de geraden kolommen. */
async function readWorkbookUnasked(data: ArrayBuffer, fullName: string): Promise<ImportResult> {
  const { runImportWorker } = await import('@/services/importers/importWorkerClient');
  try {
    return await runImportWorker<ImportResult>('bascalc', data, fullName);
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'NotBasCalcError') throw error;
  }
  const { autoDetectMapping, buildFromMapping } = await import('@/services/importers/genericTabularImporter');
  const table = await runImportWorker<TabularData>('tabular', data, fullName);
  const result = buildFromMapping(table, autoDetectMapping(table.headers));
  return { ...result, warnings: ['The columns of this Excel file were guessed from their headings; check the rows.', ...result.warnings] };
}

async function readDesktopFile(filePath: string, fullName: string, text?: string, report?: (warnings: string[]) => void): Promise<string> {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  const baseName = fullName.replace(/\.[^.]+$/, '');
  const show = (result: ImportResult) => { if (report) report(result.warnings ?? []); else showImportWarnings(result, fullName); };
  if (NATIVE_OPEN_EXTS.includes(ext)) {
    const content = text ?? await readProjectText(filePath);
    if (report) report(ifcxSchemaWarnings(content));
    else if (!await confirmIfcxSchema(content, fullName)) throw openCancelled();
    // Naam zonder extensie, ook bij .ifcCalc (zoals dubbelklikken en slepen dat al deden).
    return openProjectJson(content, baseName, filePath, show);
  }
  const { readBinaryFileByPath } = await import('@/services/file/nativeFileService');
  const data = await readBinaryFileByPath(filePath);
  // Inhoud-sniff: een .calc/.mdb met JSON-inhoud is een native OCS-project
  const native = ext === 'calc' || ext === 'mdb' ? sniffNativeProject(data) : null;
  if (native) {
    const id = openProjectInStore(native, baseName, filePath);
    useAppStore.getState().updateDocument(id, { openedAsIfcx: false });
    // Ook wat Calc niet toont, zoals ongebruikte prijsartikelen, net als bij een ander ouder bestand (#244).
    if (!native.ifcxSource) useAppStore.getState().updateDocument(id, { hostProject: native });
    return id;
  }
  const imp = useAppStore.getState().extensionImporters.find(i => i.fileExtensions.some(fe => fe.replace(/^\./, '').toLowerCase() === ext));
  const imported = report && /^xlsx?$/.test(ext) ? await readWorkbookUnasked(data, fullName) : imp
    ? { warnings: [], ...await imp.handler(new File([data], fullName)) }
    : await (await import('@/lib/importers')).importBudget(data, fullName);
  const importResult = prepareImport(imported);
  // A FIEBDC-3 file is checked first (#161); the findings are in that window. Commands (report) skip it.
  if (!report && !await confirmBc3Import(importResult, fullName)) throw openCancelled();
  const id = openImportResult(importResult, baseName, filePath);
  if (report || !importResult.bc3Review) show(importResult);
  return id;
}

/** Extensies die openDesktopFile zelf leest (native of via de algemene import). */
const DESKTOP_OPEN_EXTS = [
  ...NATIVE_OPEN_EXTS, 'calc', 'mdb', 'xtb', 'xls', 'xlsx', 'csv', 'rsx', 'dnc', 'bc3', 'onlv', 'onlb',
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

/**
 * Een begroting in dit bestand bewaren (desktop). Een ander bestand dan het eigen is Opslaan als: dat wordt
 * vanaf dan het bestand van de begroting. Wat iemand tijdens het schrijven wijzigt, blijft onopgeslagen.
 * `merged` als iemand anders de begroting in dat bestand ook wijzigde, zie `saveFileToPath`. Die wijzigingen komen
 * dan op het scherm: `changes` zegt welke. Kan dat nu niet, omdat er net getypt wordt, dan bij de volgende keer opslaan.
 */
export interface SavedDocument { merged: boolean; changes?: string[] }

export function saveDocumentTo(id: string, filePath: string): Promise<SavedDocument> {
  // Eén tegelijk: automatisch opslaan en Ctrl+S zagen elkaars bestand anders aan voor dat van een ander.
  const saved = turn.then(() => writeDocument(id, filePath));
  turn = saved.catch(() => {});
  return saved;
}

/** Een veld waar iemand in staat, houdt de oude waarde vast en zou die straks terugzetten. */
function isFieldOpen(): boolean {
  const field = document.activeElement;
  return field instanceof HTMLTextAreaElement || (field instanceof HTMLElement && field.isContentEditable)
    || (field instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'range', 'file'].includes(field.type));
}

let turn: Promise<unknown> = Promise.resolve();

async function writeDocument(id: string, filePath: string): Promise<SavedDocument> {
  const state = useAppStore.getState();
  const doc = state.documents.find((d) => d.id === id);
  if (!doc) return { merged: false };
  const own = doc.filePath === filePath;
  // Zelfde serialisatie als de controle op wijzigingen: met de aanmaakdatum
  // van het bestand en het actieve spreadsheet (knownbugs 110, 111).
  const json = serializeDocument(state, doc);
  let shared: string | undefined;
  const merged = await saveFileToPath(filePath, withIfcxSource(json, doc.ifcxSource), (ifcxSource, written) => {
    state.updateDocument(id, { ifcxSource });
    // `onDisk`: in het bestand staat meer dan op het scherm.
    if (own && isIfcxPath(filePath) && ifcxSource?.onDisk !== undefined) shared = written;
  }, !own);
  state.updateDocument(id, { ...(own ? {} : { filePath, fileName: fileNameFromPath(filePath) }), isModified: documentChangedSince(useAppStore.getState(), id, json) });
  const now = useAppStore.getState();
  if (shared === undefined || now.activeDocumentId !== id || now.isEditing || isFieldOpen() || now.documents.find((d) => d.id === id)?.isModified !== false) return { merged };
  return { merged, changes: showSharedFile(id, shared) };
}
