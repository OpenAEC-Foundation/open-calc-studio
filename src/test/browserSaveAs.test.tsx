/** Save as on the website: the save window of the browser, with a choice of file type. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { useFileOperations } from '@/hooks/useFileOperations';
import { openProjectJson } from '@/services/file/openProject';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { serializeProject } from '@/services/file/fileService';
import { ifcxToProject } from '@/services/ifcx/readProject';

const store = () => useAppStore.getState();
const active = () => store().documents.find((d) => d.id === store().activeDocumentId)!;
let ops: ReturnType<typeof useFileOperations>;
function Harness() { ops = useFileOperations(); return null; }
let node: HTMLDivElement, root: Root;
const download = vi.fn(() => 'blob:x');

/** The browser gives back a file with this name. */
function picker(name: string) {
  const file = { text: '', closed: false };
  const show = vi.fn(async (_options: { suggestedName: string; types: { accept: Record<string, string[]> }[] }) => ({
    name, createWritable: async () => ({ write: async (text: string) => { file.text = text; }, close: async () => { file.closed = true; } }),
  }));
  vi.stubGlobal('showSaveFilePicker', show);
  return { file, show };
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<Harness />));
  store().documents.forEach((d) => store().removeDocument(d.id));
  store().addDocument({ fileName: 'Woning' });
  store().updateDocument(active().id, { isModified: true });
  download.mockClear();
  URL.createObjectURL = download as never; URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Save as on the website', () => {
  it('writes .ifcx when that is chosen, and keeps that type from then on', async () => {
    const { file, show } = picker('Woning v2.ifcx');
    await act(async () => ops.saveFileAs());
    expect(show.mock.calls[0][0].suggestedName).toBe('Woning.ifcx');
    expect(show.mock.calls[0][0].types.map((type) => Object.values(type.accept)[0][0])).toEqual(['.ifcx', '.ifcCalc']);
    expect(file.closed).toBe(true);
    expect(ifcxToProject(file.text)).toBeTruthy();
    expect(active()).toMatchObject({ fileName: 'Woning v2', isModified: false, openedAsIfcx: true });
    expect(download).not.toHaveBeenCalled();
    await act(async () => ops.saveFileAs());
    expect(show.mock.calls[1][0].suggestedName).toBe('Woning v2.ifcx');
  });

  it('writes the own format for .ifcCalc', async () => {
    const { file, show } = picker('Woning.ifcCalc');
    await act(async () => ops.saveFileAs());
    expect(JSON.parse(file.text).schedule).toBeTruthy();
    await act(async () => ops.saveFileAs());
    expect(show.mock.calls[1][0].suggestedName).toBe('Woning.ifcCalc');
  });

  it('keeps .ifcCalc for an estimate that was opened from one', async () => {
    const { show } = picker('Oud.ifcCalc');
    openProjectJson(serializeProject(createDefaultSchedule(), []), 'Oud');
    await act(async () => ops.saveFileAs());
    expect(show.mock.calls[0][0].suggestedName).toBe('Oud.ifcCalc');
  });

  it('does not offer .ifcx when the file would lose data: choosing a file empties it already', async () => {
    vi.spyOn(window, 'alert').mockImplementation(() => {});
    const { show } = picker('Woning.ifcCalc');
    store().updateDocument(active().id, { ifcxSource: { text: '{broken' } });
    await act(async () => ops.saveFileAs());
    expect(show.mock.calls[0][0].suggestedName).toBe('Woning.ifcCalc');
    expect(show.mock.calls[0][0].types).toHaveLength(1);
  });

  it('saves nothing after Cancel', async () => {
    vi.stubGlobal('showSaveFilePicker', async () => { throw new DOMException('', 'AbortError'); });
    await act(async () => ops.saveFileAs());
    expect(active().isModified).toBe(true);
    expect(download).not.toHaveBeenCalled();
  });

  it('downloads where the browser has no such window, or does not allow it', async () => {
    await act(async () => ops.saveFileAs());
    expect(download).toHaveBeenCalledTimes(1);
    vi.stubGlobal('showSaveFilePicker', async () => { throw new DOMException('', 'SecurityError'); });
    await act(async () => ops.saveFileAs());
    expect(download).toHaveBeenCalledTimes(2);
  });
});
