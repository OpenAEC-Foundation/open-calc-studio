// Schrijf het Calc-deel van het gedeelde OpenAEC IFCX-schema, uit src/services/ifcx/calcSchema.ts.
//
//   node scripts/generate-ifcx-schema.mjs                      schrijft docs/ifcx/open-calc-studio.ifcx
//   node scripts/generate-ifcx-schema.mjs <pad>/ifcx-schema    schrijft ook parts/open-calc-studio.ifcx daar
//
// src/test/ifcxFullProject.test.ts faalt als het bestand in docs/ niet meer bij de code past.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = join(import.meta.dirname, '..');
const target = process.argv[2];
if (target && !existsSync(join(target, 'parts'))) {
  console.error(`Geen map parts in ${target}`);
  process.exit(1);
}

const out = mkdtempSync(join(tmpdir(), 'ocs-ifcx-schema-'));
try {
  const bundle = join(out, 'schemaPart.mjs');
  await build({
    stdin: { contents: "export * from './src/services/ifcx/schemaPart';", resolveDir: ROOT, loader: 'ts' },
    bundle: true, platform: 'node', format: 'esm', outfile: bundle, alias: { '@': join(ROOT, 'src') },
    loader: { '.png': 'dataurl', '.svg': 'text' }, logLevel: 'error',
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  const { schemaPartText } = await import(pathToFileURL(bundle).href);
  const file = join(ROOT, 'docs/ifcx/open-calc-studio.ifcx');
  mkdirSync(join(ROOT, 'docs/ifcx'), { recursive: true });
  writeFileSync(file, schemaPartText());
  console.log(file);
  if (target) {
    writeFileSync(join(target, 'parts/open-calc-studio.ifcx'), schemaPartText());
    console.log(join(target, 'parts/open-calc-studio.ifcx'));
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
