/**
 * Save a table shown on screen as a spreadsheet (#161, idea and first version
 * by Juan): Excel (.xlsx) or CSV. On the desktop a save dialog asks where; in
 * the browser the file is downloaded.
 */
export type TableCell = string | number | null;
export type TableFormat = 'xlsx' | 'csv';

const safeName = (name: string) => name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() || 'table';

/** The file contents; separate from saving, so it can be tested. */
export async function tableFile(rows: TableCell[][], format: TableFormat, sheetName = 'Table'): Promise<Uint8Array> {
  const XLSX = await import('xlsx');
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  if (format === 'csv') {
    // A byte order mark, so Excel reads the accents as UTF-8.
    return new TextEncoder().encode(`\uFEFF${XLSX.utils.sheet_to_csv(sheet, { blankrows: false })}`);
  }
  const widths = rows[0]?.map((_, column) => Math.min(60, Math.max(8, ...rows.slice(0, 200).map(row => String(row[column] ?? '').length + 2))));
  if (widths) sheet['!cols'] = widths.map(wch => ({ wch }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, sheetName.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Table');
  return new Uint8Array(XLSX.write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer);
}

/** Returns false when the user closed the save dialog. */
export async function downloadTable(name: string, rows: TableCell[][], format: TableFormat = 'xlsx'): Promise<boolean> {
  const bytes = await tableFile(rows, format, name);
  const fileName = `${safeName(name)}.${format}`;
  const { isTauriEnvironment, nativeDialogDefaultPath } = await import('@/services/file/nativeFileService');
  if (isTauriEnvironment()) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({
      defaultPath: nativeDialogDefaultPath(fileName),
      filters: [format === 'csv' ? { name: 'CSV', extensions: ['csv'] } : { name: 'Excel', extensions: ['xlsx'] }],
    });
    if (!path) return false;
    await writeFile(path, bytes);
    return true;
  }
  const type = format === 'csv' ? 'text/csv;charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return true;
}
