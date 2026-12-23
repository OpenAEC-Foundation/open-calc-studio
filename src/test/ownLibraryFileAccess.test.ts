// Issue #218: on Linux the desktop app could not read or write its own
// price-libraries.json ("forbidden path"), so no price library could be imported.
// There "**" skips hidden folders, and app data is in one (~/.local/share), so
// the scope has to name the folder and its files.
// src-tauri/src/file_access_tests.rs asks the file plugin itself, on Linux and macOS.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

type Permission = string | { identifier: string; allow?: { path?: string }[] };

it('the desktop file scope names the own price library file, its backup, their folder and the files for a new window (#218)', () => {
  const { permissions } = JSON.parse(readFileSync(join(process.cwd(), 'src-tauri/capabilities/default.json'), 'utf8')) as { permissions: Permission[] };
  const paths = permissions.flatMap(p => (typeof p !== 'string' && p.identifier === 'fs:scope' ? p.allow ?? [] : [])).map(entry => entry.path);
  expect(paths).toEqual(expect.arrayContaining(['$APPDATA', '$APPDATA/price-libraries.json', '$APPDATA/price-libraries.json.bak', '$APPDATA/temp/**']));
});
