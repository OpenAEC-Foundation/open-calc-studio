import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { freshEstimate, refused, run, store } from './commandsHelper';
import { execute } from '@/commands/execute';
import { deserializeProject } from '@/services/file/fileService';

const disk = vi.hoisted(() => {
  // The desktop app, before the file service looks whether it is there.
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  return new Map<string, unknown>();
});
vi.mock('@tauri-apps/plugin-fs', () => ({
  exists: async (path: string) => disk.has(path),
  readFile: async (path: string) => { const text = disk.get(path); if (text === undefined) throw Error(`missing ${path}`); return typeof text === 'string' ? new TextEncoder().encode(text) : (text as Uint8Array).slice(); },
  readTextFile: async (path: string) => { if (!disk.has(path)) throw Error(`missing ${path}`); return String(disk.get(path)); },
  writeFile: async (path: string, bytes: Uint8Array) => { disk.set(path, bytes); },
  writeTextFile: async (path: string, text: string) => { disk.set(path, text); },
}));

vi.mock('@tauri-apps/plugin-dialog', () => ({}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (_command: string, { path, content }: { path: string; content: string }) => { duringWrite?.(); disk.set(path, content); } }));

let duringWrite: (() => void) | undefined;
let first: string;
beforeEach(() => { first = freshEstimate(); disk.clear(); duringWrite = undefined; });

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

describe('opening and saving', () => {
  const active = () => store().documents.find(doc => doc.id === store().activeDocumentId)!;
  const recent = () => store().settings.recentFiles;

  it('saves in a file, then in the same one, and opens it again as it was', async () => {
    expect(await refused('file.save')).toContain('give a path');
    const path = 'C:\\out\\House.ifcx';
    await run('row.add', { rows: [{ kind: 'chapter', values: { description: 'Foundations' } }] });
    expect(active().isModified).toBe(true);
    const steps = store().undoStack.length;
    expect(await run('file.save', { path })).toEqual({ id: first, name: 'House', path, unsavedChanges: false });
    expect(store().undoStack).toHaveLength(steps);
    expect(recent()![0]).toBe(path);
    await run('company.set', { values: { name: 'Builder' } });
    await run('file.save');
    expect(deserializeProject(String(disk.get(path))).companyInfo?.name).toBe('Builder');

    expect(await run('file.open', { path: 'c:/out/house.IFCX' })).toEqual({ id: first, name: 'House', alreadyOpen: true });
    await run('file.close', { id: first });
    const opened = await run('file.open', { path });
    expect(opened).toEqual({ id: store().activeDocumentId, name: 'House' });
    expect(store().companyInfo.name).toBe('Builder');
    expect((await run('row.list', { search: 'foundations' })).total).toBe(1);
    expect(active()).toMatchObject({ filePath: path, isModified: false });
  });

  it('leaves work of the person alone that comes while it saves', async () => {
    duringWrite = () => { store().addChapter(null); };
    expect(await run('file.save', { path: '/tmp/a.ifcx' })).toMatchObject({ unsavedChanges: true });
    expect(active()).toMatchObject({ filePath: '/tmp/a.ifcx', isModified: true });
  });

  it('refuses another file unless asked, one that is open in another tab, and another format', async () => {
    await run('file.save', { path: '/tmp/a.ifcx' });
    const { id } = await run('file.new');
    disk.set('/tmp/b.ifcx', 'x');
    expect(await refused('file.save', { path: '/tmp/a.ifcx', overwrite: true })).toContain('another tab');
    expect(await refused('file.save', { path: '/tmp/b.ifcx' })).toContain('overwrite: true');
    expect(await refused('file.save', { path: '/tmp/b.xlsx' })).toContain('file.export');
    expect(await refused('file.save', { path: 'b.ifcx' })).toContain('full path');
    await run('file.save', { path: '/tmp/b.ifcx', overwrite: true });
    expect(store().documents.find(doc => doc.id === id)!.filePath).toBe('/tmp/b.ifcx');
  });

  it('keeps an older estimate as it is and saves it in a new .ifcx (#244)', async () => {
    const old = readFileSync('test/fixtures/legacy/voorbeeld.ifcCalc', 'utf8');
    disk.set('/tmp/old.ifcCalc', old);
    await run('file.open', { path: '/tmp/old.ifcCalc' });
    expect(await refused('file.save')).toContain('/tmp/old.ifcx');
    for (const path of ['/tmp/old.ifcCalc', '/tmp/x.OCS', '/tmp/x.ocs.ifcx']) expect(await refused('file.save', { path, overwrite: true })).toContain('.ifcx');
    await run('file.save', { path: '/tmp/old.ifcx' });
    expect(disk.get('/tmp/old.ifcCalc')).toBe(old);
    expect(active()).toMatchObject({ filePath: '/tmp/old.ifcx', isModified: false });
  });

  it('replaces another .ifcx as a whole, and keeps what others put in its own', async () => {
    await run('project.set', { values: { estimateName: 'One' } });
    await run('file.save', { path: '/tmp/one.ifcx' });
    await run('file.new', { name: 'Two' });
    await run('file.save', { path: '/tmp/two.ifcx' });
    await run('file.close', { id: first });
    await run('file.save', { path: '/tmp/one.ifcx', overwrite: true });
    expect(String(disk.get('/tmp/one.ifcx'))).toBe(String(disk.get('/tmp/two.ifcx')));

    const doc = JSON.parse(String(disk.get('/tmp/one.ifcx')));
    doc.data.push({ path: 'planner/task', attributes: { 'openaec::planner::task': { id: 't' } } });
    disk.set('/tmp/one.ifcx', JSON.stringify(doc, null, 2));
    await run('company.set', { values: { name: 'Builder' } });
    await run('file.save');
    expect(String(disk.get('/tmp/one.ifcx'))).toContain('planner/task');
  });

  it('opens a file of another program, asks nothing on the screen, and never saves over it', async () => {
    disk.set('/tmp/raw.rsx', new Uint8Array(readFileSync('src/test/fixtures/imports/sample.rsx')));
    const { id } = await run('file.open', { path: '/tmp/raw.rsx' });
    expect(store().activeDocumentId).toBe(id);
    expect(await refused('file.save')).toContain('/tmp/raw.ifcx');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(await refused('file.open', { path: '/tmp/plan.pdf' })).toContain('drawing.add');
    expect(await refused('file.open', { path: '/tmp/a.docx' })).toContain('.docx');
    expect(await refused('file.open', { path: '/tmp/gone.ifcCalc' })).toContain('missing');
  });

  it('says that a file is newer in the answer, not in a window', async () => {
    await run('file.save', { path: '/tmp/new.ifcx' });
    await run('file.close', { id: first });
    disk.set('/tmp/new.ifcx', String(disk.get('/tmp/new.ifcx')).replace(/(ifcx-schema\/releases\/download\/v)[\d.]+/g, '$12999.1').replace(/("openaecSchema"\s*:\s*")[\d.]+/, '$12999.1'));
    const { warnings } = await run('file.open', { path: '/tmp/new.ifcx' });
    expect(warnings[0]).toContain('newer schema version');
  });
});

describe('document.inspect', () => {
  it('says what there is and what is on the screen', async () => {
    await run('row.add', { rows: [{ kind: 'chapter', children: [{ kind: 'item', values: { quantity: 2, price: 10 } }] }] });
    const { id } = await run('sheet.add', { name: 'Sums' });
    await run('view.showTab', { tab: 'review' });
    const seen = await run('document.inspect');
    expect(seen).toMatchObject({ id: first, name: 'test', unsavedChanges: true, currency: 'EUR', counts: { items: 1, sheets: 1, drawings: 0, openEstimates: 1 }, screen: { tab: 'review' } });
    expect(seen.totalWithoutVat).toBe((await run('project.summary')).totalWithoutVat);
    await run('sheet.show', { id });
    expect((await run('document.inspect')).screen).toEqual({ tab: 'spreadsheet', sheetId: id });
    store().removeDocument(first);
    await expect(run('document.inspect')).rejects.toThrow('no estimate is open');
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
