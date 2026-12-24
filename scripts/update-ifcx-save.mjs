/**
 * Copies the artifact of `.github/workflows/ifcx-save.yml` into the app (#250):
 *
 *   node scripts/update-ifcx-save.mjs <folder of the artifact>
 *
 * The WebAssembly file goes in as text, so that the app, the browser version, the MCP server and the tests load it the
 * same way. The shared cases go along: `src/test/ifcxSave.test.ts` runs them.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const from = process.argv[2];
if (!from) throw new Error('Give the folder of the artifact.');
const to = 'src/vendor/ifcx-save';
mkdirSync(to, { recursive: true });
copyFileSync(join(from, 'ifcx-save.mjs'), join(to, 'ifcx-save.mjs'));
const source = readFileSync(join(from, 'SOURCE'), 'utf8').trim();
const text = readFileSync(join(from, 'ifcx-save.wasm')).toString('base64');
writeFileSync(join(to, 'wasm.ts'), `// Built from ${source} (MIT OR LGPL-3.0-or-later) by .github/workflows/ifcx-save.yml. Do not edit.\nexport default '${text}';\n`);
copyFileSync(join(from, 'save-and-merge.json'), 'src/test/fixtures/save-and-merge.json');
console.log(source);
