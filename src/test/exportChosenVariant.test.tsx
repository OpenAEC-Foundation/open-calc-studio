import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import Backstage from '@/components/backstage/Backstage';
import RapportageTab from '@/components/ribbon/RapportageTab';
import i18next from '@/i18n/config';
import { handleApiExport } from '@/services/mcp/apiExports';
import { fileCommand } from '@/services/mcp/fileCommands';
import { useAppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';

/**
 * An export holds the chosen variant, like the grid, the status bar and the reports
 * (knownbug 165). Item "Wand" is 200 in main; variant "alt" adds a line of 3000.
 */

const tauri = vi.hoisted(() => ({
  invoke: vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined),
  writeFile: vi.fn(async (..._args: unknown[]): Promise<void> => undefined),
  writeTextFile: vi.fn(async (..._args: unknown[]): Promise<void> => undefined),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: tauri.invoke }));
vi.mock('@tauri-apps/plugin-fs', () => ({ exists: async () => false, writeFile: tauri.writeFile, writeTextFile: tauri.writeTextFile }));
vi.mock('@/hooks/useFileOperations', () => ({ useFileOperations: () => ({ newFile: vi.fn(), saveFile: vi.fn(), saveFileAs: vi.fn(), openFile: vi.fn(), openRecentFile: vi.fn() }) }));

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
let node: HTMLDivElement, root: Root, blobs: Blob[], post: string, altRow: string;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  s().addDocument({ id: 'variants', items: [] });
  const chapter = s().addChapter(null);
  post = s().addItem(chapter);
  s().updateItem(post, 'description', 'Wand');
  s().updateItem(post, 'quantity', 1);
  const base = s().addRegel(post);
  s().updateItem(base, 'description', 'BasisRegel');
  s().updateItem(base, 'quantity', 2); s().updateItem(base, 'normUnitPrice', 100);
  altRow = s().addRegel(post);
  s().updateItem(altRow, 'description', 'AlleenInAlt');
  s().updateItem(altRow, 'quantity', 3); s().updateItem(altRow, 'normUnitPrice', 1000);
  s().updateItem(altRow, 'branchId', 'alt');
  s().setSchedule({ branchesEnabled: true, activeBranchId: 'main',
    branches: [{ id: 'main', parentId: null, name: 'Main' }, { id: 'alt', parentId: 'main', name: 'Alternative' }] });
  blobs = [];
  vi.clearAllMocks();
  if (!URL.createObjectURL) URL.createObjectURL = () => '';
  if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};
  vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { blobs.push(blob as Blob); return 'blob:test'; });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  vi.spyOn(window, 'alert').mockImplementation(() => {});
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

/** The other variant is not in the text, not as a row and not in an amount. */
function expectOnlyMain(text: string) {
  expect(text).toContain('Wand');
  expect(text).not.toContain('AlleenInAlt');
  expect(text).not.toMatch(/\b3[.,]?200\b/);
}
const sheetText = (bytes: Uint8Array) => {
  const book = XLSX.read(bytes, { type: 'array' });
  return JSON.stringify(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 }));
};

describe('exports follow the chosen variant', () => {
  // The order of the buttons, as in backstageButtonAudit.test.tsx.
  it.each(['ifc', 'excel', 'xlsx', 'cuf', 'bc3', 'onlv', 'tradxml', 'rsx'].map((format, index) => [format, index] as const))('File > Export: %s', async (format, index) => {
    await act(async () => root.render(<Backstage open onClose={() => {}} onOpenSettings={() => {}} />));
    const label = i18next.t('export', { ns: 'backstage' });
    const menu = [...node.querySelectorAll<HTMLButtonElement>('.backstage-item')].find(b => b.querySelector('.backstage-item-label')?.textContent === label);
    expect(menu, label).toBeTruthy();
    await act(async () => menu!.click());
    const buttons = node.querySelectorAll<HTMLButtonElement>('.bs-panel-options button:not([data-export="gaeb-x84"]):not([data-export="fill-excel"])');
    await act(async () => buttons[index].click());
    await vi.waitFor(() => expect(blobs).toHaveLength(1), { timeout: 10000 });
    if (format === 'xlsx' || format === 'excel') expectOnlyMain(sheetText(new Uint8Array(await blobs[0].arrayBuffer())));
    else {
      const text = await blobs[0].text();
      // An IFC file has GUIDs and a time stamp, in which "3200" can appear by chance; it holds no totals.
      if (format === 'ifc') { expect(text).toContain('Wand'); expect(text).not.toContain('AlleenInAlt'); }
      else expectOnlyMain(text);
    }
  });

  it('Reports > IFC', async () => {
    await act(async () => root.render(<RapportageTab />));
    const title = i18next.t('rapportage.ifcExport', { ns: 'ribbon' });
    const button = [...node.querySelectorAll('button')].find(b => b.title === title);
    expect(button, title).toBeTruthy();
    await act(async () => button!.click());
    expect(blobs).toHaveLength(1);
    expect(await blobs[0].text()).not.toContain('AlleenInAlt');
  });

  it.each(['bc3', 'excel', 'inschrijfstaat', 'onlv', 'cuf', 'tradxml', 'rsx'])('file.export (assistant, MCP): %s', async format => {
    await fileCommand('export', { format, outputPath: 'C:/uit/bestand' });
    expect(tauri.writeFile).toHaveBeenCalledOnce();
    const bytes = tauri.writeFile.mock.calls[0][1] as Uint8Array;
    expectOnlyMain(format === 'inschrijfstaat' || format === 'excel' ? sheetText(bytes) : new TextDecoder().decode(bytes));
  });

  it('.calc export says that a currency does not go along (knownbug 273)', async () => {
    s().setSchedule({ currency: 'USD' });
    expect(await fileCommand('export', { format: 'wpcalc', outputPath: 'C:/uit/bestand.calc' })).toMatchObject({ warnings: [expect.stringContaining('USD')] });
    s().setSchedule({ currency: 'EUR' });
    expect(await fileCommand('export', { format: 'wpcalc', outputPath: 'C:/uit/bestand.calc' })).toEqual({ outputPath: 'C:/uit/bestand.calc' });
  });

  it('.calc export', async () => {
    await fileCommand('export', { format: 'wpcalc', outputPath: 'C:/uit/bestand.calc' });
    const call = tauri.invoke.mock.calls.find(c => c[0] === 'export_wpcalc');
    const items = (call![1] as { request: { items: CostItem[] } }).request.items;
    expect(items.some(i => i.id === altRow)).toBe(false);
    expect(items.find(i => i.id === post)!.total).toBe(200);
  });

  it('REST/MCP IFC export', async () => {
    await handleApiExport('export_ifc_request', { outputPath: 'C:/uit/bestand.ifc' });
    expect(tauri.writeTextFile).toHaveBeenCalledOnce();
    const text = tauri.writeTextFile.mock.calls[0][1] as string;
    expect(text).toContain('Wand');
    expect(text).not.toContain('AlleenInAlt');
  });
});
