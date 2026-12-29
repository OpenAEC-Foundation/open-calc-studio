import type { TabularData } from '@/services/importers';
import { runImportWorker } from '@/services/importers/importWorkerClient';
import { withReadingFile } from '@/components/common/BusyIndicator';
import { isTauriEnvironment, openBinaryFileNative } from '@/services/file/nativeFileService';
import i18next from 'i18next';

export interface PickedTable { table: TabularData; fileName: string; bytes: Uint8Array }

const MAX_BYTES = 64 * 1024 * 1024;

async function read(bytes: Uint8Array, fileName: string): Promise<PickedTable> {
  const t = i18next.getFixedT(null, 'backstage');
  if (bytes.byteLength > MAX_BYTES) throw Error('Spreadsheet exceeds 64 MiB.');
  // The worker takes over the buffer it gets, so it gets a copy.
  const table = await withReadingFile(fileName, () => runImportWorker<TabularData>('tabular', Uint8Array.from(bytes).buffer, fileName));
  if (table.headers.length === 0) throw Error(t('importPanel.noColumnsFound'));
  return { table, fileName, bytes };
}

/** Lets the user choose an Excel or CSV file and hands its table to `use`. What goes wrong is shown. */
export async function pickTable(extensions: string[], use: (picked: PickedTable) => Promise<void>): Promise<void> {
  const run = async (load: () => Promise<PickedTable>) => {
    try { await use(await load()); } catch (error) {
      console.error('[Excel/CSV] failed:', error);
      alert(i18next.t('backstage:importPanel.importFailed', { error: error instanceof Error ? error.message : String(error) }));
    }
  };
  if (isTauriEnvironment()) {
    const picked = await openBinaryFileNative('Excel/CSV', extensions);
    if (picked) await run(() => read(new Uint8Array(picked.data), picked.path.split(/[\\/]/).pop() || 'import'));
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = extensions.map((extension) => `.${extension}`).join(',');
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) void run(async () => read(new Uint8Array(await file.arrayBuffer()), file.name));
  };
  input.click();
}
