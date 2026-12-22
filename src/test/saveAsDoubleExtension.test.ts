import { expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ asked: [] as (string | undefined)[] }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: async ({ defaultPath }: { defaultPath?: string }) => { m.asked.push(defaultPath); return null; } }));
vi.mock('@tauri-apps/plugin-fs', () => ({}));

it('Save as proposes the name with .ifcCalc once', async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  const { saveFileAsNative } = await import('@/services/file/nativeFileService');
  const { toIfcCalcPath } = await import('@/services/file/desktopFiles');
  for (const [path, name] of [[null, 'Sample estimate'], [null, 'Begroting v1.2'], ['C:\\werk\\a.xlsx', 'a'], ['C:\\werk\\a.ifcCalc', 'a']] as const) {
    await saveFileAsNative('{}', toIfcCalcPath(path, name));
  }
  expect(m.asked).toEqual(['Sample estimate.ifcCalc', 'Begroting v1.2.ifcCalc', 'C:\\werk\\a.ifcCalc', 'C:\\werk\\a.ifcCalc']);
  vi.unstubAllGlobals();
});
