// Read a price-list file, ask for its columns when it is a table, and keep it
// as an own price library (#104). One path for the library dialog and
// Backstage → Import → Price library.
import { prepareOwnLibrary, prepareOwnLibraryFromTable, readOwnLibraryTable, type PreparedOwnLibrary } from '@/services/pricing/ownLibraryImport';
import { rememberLibraryMapping } from '@/services/pricing/libraryColumnMappings';
import { installOwnLibrary } from '@/services/pricing/installOwnLibrary';
import { getOwnLibrary } from '@/services/pricing/ownLibraries';
import { askLibraryColumnMapping, defaultListCurrency } from './askLibraryColumnMapping';
import { withReadingFile } from '@/components/common/BusyIndicator';

/**
 * Import `file` as an own library, or as a new version of `updateId`.
 * Returns the imported library, or null when the user cancelled. Throws when
 * the file cannot be read as a price library.
 */
export async function importOwnLibraryFile(file: File, { updateId }: { updateId?: string } = {}): Promise<PreparedOwnLibrary | null> {
  // Always as bytes: Excel is binary, a BC3 file declares its own character
  // set, and a supplier's text file is often Windows-1252 instead of UTF-8.
  // The reader of each format decodes them.
  // A large price database (BC3, 18 MB) takes seconds: show a notice (#190),
  // but not while the column dialog waits for the user.
  const { content, table } = await withReadingFile(file.name, async () => {
    const content = new Uint8Array(await file.arrayBuffer());
    return { content, table: await readOwnLibraryTable(file.name, content) };
  });
  const libraryCurrency = updateId === undefined ? undefined : getOwnLibrary(updateId)?.currency;
  const choice = table ? await askLibraryColumnMapping(table, libraryCurrency) : { currency: defaultListCurrency(libraryCurrency) };
  if (choice === null) return null;
  const prepared = await withReadingFile(file.name, () => table
    ? prepareOwnLibraryFromTable(table, file.name, { updateId, ...choice })
    : prepareOwnLibrary(file.name, content, { updateId, ...choice }));
  if (!await installOwnLibrary(prepared, { askReplace: updateId === undefined })) return null;
  if (table && 'columnMapping' in choice) rememberLibraryMapping(table.headers, choice.columnMapping);
  return prepared;
}
