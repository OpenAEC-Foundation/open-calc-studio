// The start-up script holds everything src/main.tsx imports statically. This
// follows those imports, so a large library cannot slip back in unnoticed:
// load it on demand instead (`await import(...)`).
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ON_DEMAND = ['xlsx', '@ifc-lite/parser', '@ifc-lite/geometry', 'pdfjs-dist', 'three', 'sql.js', '7z-wasm', 'mdb-reader'];
const SRC = resolve('src');

/** Static imports and re-exports of a file, without those that only name types: the build drops them. */
function staticImports(code: string): string[] {
  const clean = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const found = [...clean.matchAll(/^[ \t]*(?:import|export)\s+(?!type\b)([\w*$\s{},]*?)\s*from\s*['"]([^'"]+)['"]/gm)]
    .filter(([, names]) => {
      const list = /^\{([\s\S]*)\}$/.exec(names.trim())?.[1].split(',').map((n) => n.trim()).filter(Boolean);
      return !list?.length || !list.every((n) => n.startsWith('type '));
    })
    .map((m) => m[2]);
  return [...found, ...[...clean.matchAll(/^[ \t]*import\s*['"]([^'"]+)['"]/gm)].map((m) => m[1])];
}

function resolveFile(spec: string, from: string): string | null {
  const base = spec.startsWith('@/') ? join(SRC, spec.slice(2)) : spec.startsWith('.') ? resolve(dirname(from), spec) : null;
  if (!base) return null;
  return [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]
    .find((file) => existsSync(file) && statSync(file).isFile()) ?? null;
}

/** Every package the start-up script needs, with the files that lead to it. */
function startUpPackages(): { packages: Map<string, string>; files: number } {
  const packages = new Map<string, string>();
  const start = join(SRC, 'main.tsx');
  const chain = new Map([[start, 'main.tsx']]);
  const queue = [start];
  for (let file = queue.shift(); file; file = queue.shift()) {
    for (const spec of staticImports(readFileSync(file, 'utf8'))) {
      const via = `${chain.get(file)} > ${spec}`;
      const next = resolveFile(spec, file);
      if (next && /\.tsx?$/.test(next) && !chain.has(next)) { chain.set(next, via); queue.push(next); }
      // `pkg/file?url` is only an address, not the code.
      if (!next && !/^[.@]\//.test(spec) && !spec.endsWith('?url')) packages.set(spec, packages.get(spec) ?? via);
    }
  }
  return { packages, files: chain.size };
}

describe('the start-up script', () => {
  it('follows the imports of the whole app', () => {
    const { packages, files } = startUpPackages();
    expect(files).toBeGreaterThan(200);
    expect([...packages.keys()]).toEqual(expect.arrayContaining(['react', 'zustand', 'i18next']));
  });

  it('does not hold the large libraries that are only needed for one task', () => {
    const { packages } = startUpPackages();
    const held = [...packages].filter(([spec]) => ON_DEMAND.some((name) => spec === name || spec.startsWith(`${name}/`)));
    expect(held.map(([, via]) => via)).toEqual([]);
  });
});
