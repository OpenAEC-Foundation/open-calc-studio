// Price articles that no row uses come along from an older file, also after recovery and
// from a .calc file with JSON in it. openProjectJson does keep them (#244).
import { beforeEach, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => {
  // The desktop app, before the file service looks whether it is there.
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  return new Map<string, string>();
});
vi.mock('@tauri-apps/plugin-fs', () => ({
  readFile: async (path: string) => new TextEncoder().encode(disk.get(path) ?? '').slice(),
  readTextFile: async (path: string) => disk.get(path) ?? '',
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({}));

import '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import { openDesktopFile } from '@/services/file/desktopFiles';
import { serializeDocument } from '@/services/file/documentSnapshot';
import { deserializeProject } from '@/services/file/fileService';
import { openProjectJson } from '@/services/file/openProject';
import { captureRecovery, restoreRecovery } from '@/services/file/recovery';
import { fileToWrite, withIfcxSource } from '@/services/ifcx/ifcxFile';
import { fullProject } from './helpers/fullProject';

const store = () => useAppStore.getState();
const active = () => store().documents.find((d) => d.id === store().activeDocumentId)!;
const save = (path: string) => fileToWrite(path, withIfcxSource(serializeDocument(store(), active()), active().ifcxSource)).content;
const articles = (text: string) => (deserializeProject(text).resourceLibrary ?? []).map((a) => a.id);
const clear = () => useAppStore.setState({ documents: [], activeDocumentId: '', items: [], subSheets: [], snapshots: [] });

/** An older estimate with an article that no row uses. */
function oldFile(): string {
  const project = fullProject();
  return JSON.stringify({ ...project, resourceLibrary: [...project.resourceLibrary ?? [],
    { id: 'los', code: 'L1', description: 'Los artikel', unit: 'st', resourceType: 'materiaal', defaultUnitPrice: 3, category: '' }] });
}

beforeEach(() => { clear(); disk.clear(); });

it('recovery keeps the unused price articles of an older file', () => {
  openProjectJson(oldFile(), 'oud', 'C:/w/oud.ifcCalc');
  store().updateItem('hoofdstuk-1', 'description', 'Betonwerk gewijzigd');
  store().updateDocument(active().id, { isModified: true });
  const record = captureRecovery('crashed-window')!;
  // What is kept for recovery does hold the article.
  expect(articles(record.documents[0].json)).toContain('los');

  clear();
  restoreRecovery(record);
  expect(articles(save('C:/w/oud.ifcx'))).toContain('los');
});

it('a .calc file with JSON in it keeps its unused price articles', async () => {
  disk.set('C:/w/oud.calc', oldFile());
  await openDesktopFile('C:/w/oud.calc');
  expect(store().items.some((i) => i.id === 'hoofdstuk-1')).toBe(true);
  expect(articles(save('C:/w/oud.ifcx'))).toContain('los');
});
