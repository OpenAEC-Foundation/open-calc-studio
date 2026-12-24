import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ifcxSave } from '@/services/ifcx/sharedSave';

interface Case { name: string; opened: unknown; current: unknown; base: unknown; ours: unknown; separate?: string[]; result?: unknown; clash?: string[] }
const { cases } = JSON.parse(readFileSync('src/test/fixtures/save-and-merge.json', 'utf8')) as { cases: Case[] };

describe('ifcx-save, the shared library in src/vendor (#250)', () => {
  it.each(cases.map((entry) => [entry.name, entry] as const))('%s', async (_name, { opened, current, base, ours, separate, result, clash }) => {
    const { saveOnto } = await ifcxSave();
    const run = () => saveOnto(JSON.stringify(current), JSON.stringify(opened), JSON.stringify(base), JSON.stringify(ours), separate);
    if (result) expect(JSON.parse(run())).toEqual(result);
    else for (const place of clash!) expect(run).toThrow(place);
  });

  it('keeps every digit and the byte order mark', async () => {
    const { saveOnto } = await ifcxSave();
    const node = (x: number) => JSON.stringify({ data: [{ path: 'a', attributes: { x } }] });
    const saved = saveOnto('\uFEFF{"data":[{"path":"a","attributes":{"x":1,"big":9007199254740993123,"fine":1.50}}]}', node(1), node(1), node(2));
    expect(saved).toContain('9007199254740993123');
    expect(saved).toContain('1.50');
    expect(saved.startsWith('\uFEFF')).toBe(true);
  });
});
