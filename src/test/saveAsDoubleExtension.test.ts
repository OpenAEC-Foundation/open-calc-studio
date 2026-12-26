import { expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ asked: [] as (string | undefined)[] }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: async ({ defaultPath }: { defaultPath?: string }) => { m.asked.push(defaultPath); return null; } }));
vi.mock('@tauri-apps/plugin-fs', () => ({}));

it('Save as proposes the name with one extension', async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  const { saveFileAsNative } = await import('@/services/file/nativeFileService');
  const { toSavePath } = await import('@/services/file/desktopFiles');
  for (const [path, name] of [[null, 'Sample estimate'], [null, 'Begroting v1.2'], ['C:\\werk\\a.xlsx', 'a'], ['C:\\werk\\a.ifcCalc', 'a']] as const) {
    await saveFileAsNative('{}', toSavePath({ filePath: path, fileName: name }));
  }
  expect(m.asked).toEqual(['Sample estimate.ifcx', 'Begroting v1.2.ifcx', 'C:\\werk\\a.ifcx', 'C:\\werk\\a.ifcCalc']);
  vi.unstubAllGlobals();
});
