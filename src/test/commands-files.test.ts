import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { freshEstimate, refused, run, store } from './commandsHelper';
import { execute } from '@/commands/execute';
import { deserializeProject } from '@/services/file/fileService';

const disk = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@tauri-apps/plugin-fs', () => ({
  exists: async (path: string) => disk.has(path),
  writeFile: async (path: string, bytes: Uint8Array) => { disk.set(path, bytes); },
  writeTextFile: async (path: string, text: string) => { disk.set(path, text); },
}));

let first: string;
beforeEach(() => { first = freshEstimate(); disk.clear(); });

describe('file', () => {
  it('opens a new estimate with the usual markups and a free name', async () => {
    const one = await run('file.new', { name: 'House' });
    const two = await run('file.new', { name: 'House' });
    expect([one.name, two.name]).toEqual(['House', 'House 2']);
    expect(store().activeDocumentId).toBe(two.id);
    expect(store().schedule.name).toBe('House 2');
    expect(store().items.some(item => item.rowType.startsWith('staart_'))).toBe(true);
    expect(store().undoStack).toEqual([]);
    const { activeId, estimates } = await run('file.list');
    expect(activeId).toBe(two.id);
    expect(estimates).toContainEqual({ id: one.id, name: 'House', unsavedChanges: false });
  });

  it('opens one without any estimate on the screen', async () => {
    store().removeDocument(first);
    expect((await run('file.list')).activeId).toBeNull();
    await run('file.new');
    expect(store().documents).toHaveLength(1);
  });

  it('goes to another estimate, each with its own undo steps', async () => {
    await run('file.new');
    await run('file.activate', { id: first });
    expect(store().activeDocumentId).toBe(first);
    expect(store().undoStack).toEqual([]);
    expect(store().documents.every(doc => !doc.isModified)).toBe(true);
    expect(await refused('file.activate', { id: 'x' })).toContain('file.list');
  });

  it('does not close unsaved work unless it is thrown away', async () => {
    store().updateDocument(first, { isModified: true });
    expect(await refused('file.close', { id: first })).toMatch(/unsaved changes.*discard/);
    expect(store().documents).toHaveLength(1);
    await run('file.close', { id: first, discard: true });
    expect(store().documents).toEqual([]);
  });

  it('opens an estimate of another program and refuses a price list', async () => {
    const file = (name: string) => readFileSync(`src/test/fixtures/imports/${name}`).toString('base64');
    const { id, name } = await run('file.import', { fileName: 'raw.rsx', dataBase64: file('sample.rsx') });
    expect(name).toBe('raw');
    expect(store().activeDocumentId).toBe(id);
    expect(store().documents.find(doc => doc.id === id)!.fileName).toBe('raw');
    expect(await refused('file.import', { fileName: 'prices.nsx', dataBase64: file('sample.nsx') })).toContain('library.import');
    expect(await refused('file.import', { fileName: 'a.txt', dataBase64: 'YQ==' })).toMatch(/txt/);
  });

  it('writes a file, and over an existing one only when asked', async () => {
    const path = 'C:\\out\\a.bc3';
    expect(await run('file.export', { path, format: 'bc3' })).toEqual({ path });
    expect((disk.get(path) as Uint8Array).length).toBeGreaterThan(0);
    expect(await refused('file.export', { path, format: 'bc3' })).toContain('overwrite: true');
    await run('file.export', { path, format: 'bc3', overwrite: true });
    await run('file.export', { path: '/tmp/a.ifc', format: 'ifc' });
    expect(String(disk.get('/tmp/a.ifc'))).toContain('IFCCOSTSCHEDULE');
    expect(await refused('file.export', { path: '/tmp/a.ifc', format: 'ifc' })).toContain('overwrite: true');
    expect(await refused('file.export', { path: 'a.bc3', format: 'bc3' })).toContain('full path');
    expect(await execute('file.export', { path: '/tmp/b.ifc', format: 'ifc' }, { browser: true }).catch(error => error.message)).toContain('desktop');
    expect(store().documents[0].isModified).toBe(false);
  });

  it('writes the project details of the quotation and the date of the estimate along', async () => {
    store().setProjectInfo({ architect: 'Studio' });
    await run('file.export', { path: '/tmp/a.ifcx', format: 'native' });
    const project = deserializeProject(new TextDecoder().decode(disk.get('/tmp/a.ifcx') as Uint8Array));
    expect(project.schedule.projectInfo?.architect).toBe('Studio');
    expect(project.createdAt).toBe(store().documents[0].createdAt);
    await run('file.export', { path: '/tmp/a.ifc', format: 'ifc' });
    expect(String(disk.get('/tmp/a.ifc'))).toContain('Studio');
    await run('file.export', { path: '/tmp/a.xlsx', format: 'tenderSchedule' });
    expect((disk.get('/tmp/a.xlsx') as Uint8Array).length).toBeGreaterThan(0);
  });
});

describe('edit', () => {
  it('goes back and forth, with the rates', async () => {
    const before = store().items.length;
    store().pushHistory(store().items, 'a chapter');
    store().addChapter(null);
    expect(await run('edit.undo')).toEqual({ description: 'a chapter', canUndo: false, canRedo: true });
    expect(store().items).toHaveLength(before);
    expect(store().undoStack).toHaveLength(0);
    expect(store().redoStack).toHaveLength(1);
    await run('edit.redo');
    expect(store().items).toHaveLength(before + 1);
    expect(store().undoStack).toHaveLength(1);
  });

  it('says when there is nothing', async () => {
    expect(await refused('edit.undo')).toContain('nothing to undo');
    expect(await refused('edit.redo')).toContain('nothing to do again');
  });
});
