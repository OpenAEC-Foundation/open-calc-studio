import type { IfcxSource } from '@/types/costModel';
import { uiText } from '@/i18n/uiText';
import { isIfcxPath } from '@/services/ifcx/ifcxFile';
import { fileToSave } from '@/services/ifcx/sharedSave';
/**
 * Native file operations via Tauri plugins.
 * All imports are dynamic so the module loads safely in browser mode.
 */

const IFCX_FILTER = { name: 'IFCX (IFC5)', extensions: ['ifcx'] };
/** Save as: one extension per file type, so choosing the type changes the name too. */
const IFCCALC_FILTER = { name: 'Open Calc Studio', extensions: ['ifcCalc'] };
const OCS_FILTER = { name: 'Open Calc Studio', extensions: ['ifcCalc', 'ifcx', 'ocs'] };
const JSON_FILTER = { name: 'JSON', extensions: ['json'] };
const ALL_SUPPORTED_FILTER = { name: 'Alle ondersteunde bestanden', extensions: ['ifcCalc', 'ifcx', 'ocs', 'json', 'calc', 'mdb', 'xtb', 'xls', 'xlsx', 'csv', 'rsx', 'dnc', 'bc3', 'onlv', 'onlb', 'x81', 'x82', 'x83', 'x84', 'x86', 'x87', 'ifc'] };
const WPCALC_FILTER = { name: 'WpCalc', extensions: ['calc', 'mdb'] };
const XTB_FILTER = { name: 'IBIS-TRAD', extensions: ['xtb'] };
const EXCEL_FILTER = { name: 'Excel', extensions: ['xls', 'xlsx'] };
const RSX_FILTER = { name: 'RAW Bestek', extensions: ['rsx'] };
const DNC_FILTER = { name: 'STABU-directiebegroting', extensions: ['dnc'] };
const BC3_FILTER = { name: 'FIEBDC-3 (Spanje)', extensions: ['bc3'] };
const ONLV_FILTER = { name: 'ÖNORM A 2063 (Oostenrijk)', extensions: ['onlv', 'onlb'] };
const GAEB_FILTER = { name: 'GAEB DA XML (Duitsland)', extensions: ['x81', 'x82', 'x83', 'x84', 'x86', 'x87'] };

export function isTauriEnvironment(): boolean {
  return '__TAURI_INTERNALS__' in window;
}

/** Container dialogs start in the mounted user folder, never the image HOME. */
export function nativeDialogDefaultPath(path?: string): string | undefined {
  if (!window.__OCS_CONTAINER__) return path;
  if (!path) return '/openaec/';
  if (path.startsWith('/openaec/')) return path;
  return '/openaec/' + (path.split(/[\\/]/).pop() || 'Budget.ifcCalc');
}

// Lazy-loaded Tauri APIs — null when running in browser
let _dialog: typeof import('@tauri-apps/plugin-dialog') | null = null;
let _fs: typeof import('@tauri-apps/plugin-fs') | null = null;
let _loading: Promise<void> | undefined;

/** Eén keer laden; wie intussen ook iets wil openen of opslaan, wacht daarop. */
const loadTauriApis = (): Promise<void> => (_loading ??= importTauriApis());

async function importTauriApis() {
  if (!isTauriEnvironment()) return;
  try {
    const [dialog, fs] = await Promise.all([
      import('@tauri-apps/plugin-dialog'),
      import('@tauri-apps/plugin-fs'),
    ]);
    _dialog = dialog;
    _fs = fs;
  } catch {
    // Running without Tauri — browser mode
  }
}

// Start loading immediately (non-blocking)
void loadTauriApis();

/**
 * Een projectbestand als tekst. Een `.ifcx` met het bytevolgordeteken dat er staat: opslaan zonder
 * wijziging geeft dan dezelfde bytes terug (#235).
 */
export async function readProjectText(path: string): Promise<string> {
  const fs = _fs ?? await import('@tauri-apps/plugin-fs');
  if (!isIfcxPath(path)) return fs.readTextFile(path);
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(await fs.readFile(path));
}

/** Show native open dialog and read the selected file. Returns null if cancelled. */
export async function openFileNative(): Promise<{ path: string; content: string } | null> {
  await loadTauriApis();
  if (!_dialog || !_fs) return null;
  const selected = await _dialog.open({
    multiple: false,
    defaultPath: nativeDialogDefaultPath(),
    filters: [ALL_SUPPORTED_FILTER, OCS_FILTER, WPCALC_FILTER, XTB_FILTER, EXCEL_FILTER, RSX_FILTER, DNC_FILTER, BC3_FILTER, ONLV_FILTER, GAEB_FILTER, JSON_FILTER],
  });
  if (!selected) return null;
  const filePath = typeof selected === 'string' ? selected : selected;
  if (!filePath) return null;
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  // Alleen native JSON als tekst; al het andere (ook CSV en GAEB) leest de
  // aanroeper als bytes voor de importeur (knownbug 61).
  if (!['ifccalc', 'ifcx', 'ocs', 'json'].includes(ext)) {
    return { path: filePath, content: '__BINARY__' };
  }
  return { path: filePath, content: await readProjectText(filePath) };
}

/** Read a binary file by path (no dialog). Returns ArrayBuffer. */
export async function readBinaryFileByPath(filePath: string): Promise<ArrayBuffer> {
  await loadTauriApis();
  if (!_fs) throw new Error('Tauri FS not available');
  const bytes = await _fs.readFile(filePath);
  return bytes.buffer;
}

/** Show native open dialog for any file type. Returns ArrayBuffer or null if cancelled. */
export async function openBinaryFileNative(
  filterName: string,
  extensions: string[],
): Promise<{ path: string; data: ArrayBuffer } | null> {
  await loadTauriApis();
  if (!_dialog || !_fs) return null;
  const selected = await _dialog.open({
    multiple: false,
    defaultPath: nativeDialogDefaultPath(),
    filters: [{ name: filterName, extensions }],
  });
  if (!selected) return null;
  const filePath = typeof selected === 'string' ? selected : selected;
  if (!filePath) return null;
  const bytes = await _fs.readFile(filePath);
  return { path: filePath, data: bytes.buffer };
}

/** Show native open dialog for text files. Returns string content or null if cancelled. */
export async function openTextFileNative(
  filterName: string,
  extensions: string[],
): Promise<{ path: string; content: string } | null> {
  await loadTauriApis();
  if (!_dialog || !_fs) return null;
  const selected = await _dialog.open({
    multiple: false,
    defaultPath: nativeDialogDefaultPath(),
    filters: [{ name: filterName, extensions }],
  });
  if (!selected) return null;
  const filePath = typeof selected === 'string' ? selected : selected;
  if (!filePath) return null;
  const content = await _fs.readTextFile(filePath);
  return { path: filePath, content };
}

/** More lines than this do not fit in a message. */
const MOST_CHANGES = 10;

/** Wat er nu op schijf staat, voor een bestand dat ook andere programma's opslaan (#235). */
async function textOnDisk(path: string): Promise<string | undefined> {
  if (!isIfcxPath(path)) return undefined;
  try { return await readProjectText(path); } catch { return undefined; }
}

/**
 * Show native save dialog and write content. Returns saved path or null if cancelled.
 * `defaultPath` is a full path or a bare file name, with its extension (see
 * `toSavePath`): nothing is added to it here. `onSaved` gets the IFCX file to keep with the document.
 * `openedPath` is the file the document is from: what someone else saved in that one counts (#250).
 */
export async function saveFileAsNative(content: string, defaultPath: string, onSaved?: (source: IfcxSource | undefined) => void, openedPath?: string | null): Promise<string | null> {
  await loadTauriApis();
  if (!_dialog || !_fs) return null;
  const filePath = await _dialog.save({
    filters: isIfcxPath(defaultPath) ? [IFCX_FILTER, IFCCALC_FILTER] : [IFCCALC_FILTER, IFCX_FILTER],
    defaultPath: nativeDialogDefaultPath(defaultPath),
  });
  if (!filePath) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  // Een ander bestand dat de gebruiker wil vervangen, telt niet mee; hetzelfde bestand wel.
  const file = await fileToSave(filePath, content, filePath === openedPath ? await textOnDisk(filePath) : undefined);
  await invoke('save_project_atomic', { path: filePath, content: file.content });
  onSaved?.(file.ifcxSource);
  if (file.merged) await showMerged(filePath);
  return filePath;
}

/**
 * Write the project JSON directly to a known path (no dialog); a `.ifcx` path gets IFCX. `replaces`: another file
 * than the one the project is from, so what it holds now does not count. The answer is true when someone else
 * changed the estimate in the file too: both are in it now, but the screen does not show theirs yet (#250).
 */
export async function saveFileToPath(path: string, content: string, onSaved?: (source: IfcxSource | undefined, written: string) => void, replaces = false): Promise<boolean> {
  await loadTauriApis();
  if (!_fs) throw new Error('File system not available in browser mode');
  const { invoke } = await import('@tauri-apps/api/core');
  const file = await fileToSave(path, content, replaces ? undefined : await textOnDisk(path));
  await invoke('save_project_atomic', { path, content: file.content });
  onSaved?.(file.ifcxSource, file.content);
  return !!file.merged;
}

/** Tell that the file also holds changes of someone else. `changes`: what those changed on the screen; without it they are not there yet. */
export async function showMerged(path: string, changes?: string[]): Promise<void> {
  const name = path.split(/[\\/]/).pop() ?? path;
  const message = changes
    ? [uiText('files.ifcxMergedShown', 'Someone else changed {{name}} too. Their changes and yours are both saved, and you now see theirs on the screen.', { name }),
      ...(changes.length ? ['', ...changes.slice(0, MOST_CHANGES).map((change) => `• ${change}`), ...(changes.length > MOST_CHANGES ? [`… (+${changes.length - MOST_CHANGES})`] : [])] : [])].join('\n')
    : uiText('files.ifcxMerged', 'Someone else changed {{name}} too. Their changes and yours are both saved; open the file again to see theirs.', { name });
  await loadTauriApis();
  if (_dialog) await _dialog.message(message, { title: 'Open Calc Studio', kind: 'info' });
  else window.alert(message);
}

/** Show an error message dialog. */
export async function showError(msg: string): Promise<void> {
  await loadTauriApis();
  if (!_dialog) {
    // Browser fallback
    window.alert(msg);
    return;
  }
  await _dialog.message(msg, { title: 'Error', kind: 'error' });
}
