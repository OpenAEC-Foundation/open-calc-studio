import { beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { toIfcxPath } from '@/services/file/ownFormat';

const m = vi.hoisted(() => ({ asked: [] as { path?: string; extensions: string[] }[], answers: [] as (string | null)[], written: [] as { path: string; content: string }[] }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: async ({ defaultPath, filters }: { defaultPath?: string; filters: { extensions: string[] }[] }) => {
  m.asked.push({ path: defaultPath, extensions: filters.flatMap((filter) => filter.extensions) });
  return m.answers.shift() ?? null;
} }));
vi.mock('@tauri-apps/plugin-fs', () => ({}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (_command: string, args: { path: string; content: string }) => { m.written.push(args); } }));

const project = readFileSync('test/fixtures/legacy/voorbeeld.ifcCalc', 'utf8');
beforeEach(() => { m.asked = []; m.answers = []; m.written = []; vi.stubGlobal('__TAURI_INTERNALS__', {}); return () => { vi.unstubAllGlobals(); }; });

it('Save as proposes the name with .ifcx once, and offers nothing else', async () => {
  const { saveFileAsNative } = await import('@/services/file/nativeFileService');
  for (const [path, name] of [[null, 'Sample estimate'], [null, 'Begroting v1.2'], ['C:\\werk\\a.xlsx', 'a'], ['C:\\werk\\a.ifcCalc', 'a'], ['C:\\werk\\a.ifcCalc.ifcCalc', 'a']] as const) {
    await saveFileAsNative(project, toIfcxPath(path, name));
  }
  expect(m.asked.map((ask) => ask.path)).toEqual(['Sample estimate.ifcx', 'Begroting v1.2.ifcx', 'C:\\werk\\a.ifcx', 'C:\\werk\\a.ifcx', 'C:\\werk\\a.ifcx']);
  expect(m.asked.flatMap((ask) => ask.extensions)).toEqual(['ifcx', 'ifcx', 'ifcx', 'ifcx', 'ifcx']);
  expect(m.written).toEqual([]);
});

it('a typed former extension is asked again with the right name, never written (#244)', async () => {
  const { saveFileAsNative, saveFileToPath } = await import('@/services/file/nativeFileService');
  m.answers = ['C:/w/b.IFCCALC', 'C:/w/b.ocs.ifcx', 'C:/w/b', 'C:/w/b.ifcx'];
  expect(await saveFileAsNative(project, 'C:/w/a.ifcx')).toBe('C:/w/b.ifcx');
  expect(m.asked.map((ask) => ask.path)).toEqual(['C:/w/a.ifcx', 'C:/w/b.ifcx', 'C:/w/b.ifcx', 'C:/w/b.ifcx']);
  expect(m.written.map((file) => file.path)).toEqual(['C:/w/b.ifcx']);
  expect(Array.isArray(JSON.parse(m.written[0].content).data)).toBe(true);
  for (const path of ['C:/w/a.ifcCalc', 'C:/w/a.OCS', 'C:/w/a.json']) await expect(saveFileToPath(path, project)).rejects.toThrow('.ifcx');
  expect(m.written).toHaveLength(1);
});
