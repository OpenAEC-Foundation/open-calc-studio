// Add keys to pretty-printed locale JSON files without rewriting the rest of
// the file (escapes, invisible characters and line endings stay as they are).
//
//   node scripts/i18n-add-keys.mjs <keys.json>
//
// keys.json: { "<lang>": { "<namespace>": { "<dotted.object.path>": { "<key>": "<text>" } } } }
// e.g. { "nl": { "common": { "projectInfo": { "country": "Land" } } } }
// An existing key is replaced in place; the object must already exist.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const LOCALES = join(import.meta.dirname, '..', 'src', 'i18n', 'locales');

/** Line index of the "key": { line of every object, by dotted path ('' = root). */
function objectLines(lines) {
  const found = new Map([['', { open: 0 }]]);
  const stack = [{ path: '', open: 0 }];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    const open = line.match(/^\s*"((?:[^"\\]|\\.)*)":\s*\{\s*$/);
    if (open) {
      const path = stack.at(-1).path ? `${stack.at(-1).path}.${open[1]}` : open[1];
      stack.push({ path, open: i });
      continue;
    }
    if (/^\s*\},?\s*$/.test(line)) {
      const top = stack.pop();
      if (top) found.set(top.path, { open: top.open, close: i });
    }
  }
  found.get('').close = lines.findLastIndex(l => /^\}\s*$/.test(l));
  return found;
}

function addKeys(file, path, entries) {
  const raw = readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  for (const [key, text] of Object.entries(entries)) {
    const objects = objectLines(lines);
    const obj = objects.get(path);
    if (!obj) throw Error(`${file}: no object ${path}`);
    const indent = lines[obj.close].match(/^\s*/)[0] + '  ';
    const value = JSON.stringify(text);
    // Replace an existing key at this level.
    const existing = lines.slice(obj.open + 1, obj.close).findIndex(l => l.startsWith(`${indent}${JSON.stringify(key)}:`));
    if (existing >= 0) {
      const at = obj.open + 1 + existing;
      lines[at] = `${indent}${JSON.stringify(key)}: ${value}${lines[at].trimEnd().endsWith(',') ? ',' : ''}`;
      continue;
    }
    const last = obj.close - 1;
    if (last > obj.open && !lines[last].trimEnd().endsWith(',')) lines[last] = lines[last].trimEnd() + ',';
    lines.splice(obj.close, 0, `${indent}${JSON.stringify(key)}: ${value}`);
  }
  const out = lines.join(eol);
  JSON.parse(out);
  writeFileSync(file, out);
}

const spec = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (const [lang, namespaces] of Object.entries(spec)) {
  for (const [ns, paths] of Object.entries(namespaces)) {
    for (const [path, entries] of Object.entries(paths)) addKeys(join(LOCALES, lang, `${ns}.json`), path, entries);
  }
}
