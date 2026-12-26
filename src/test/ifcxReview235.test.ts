/** De gevallen die de twee reviews van #235 vonden: elk ervan verloor eerst iets, of gaf ten onrechte een fout. */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectFile } from '@/types/costModel';

const m = vi.hoisted(() => ({ files: new Map<string, string>(), mutate: undefined as undefined | ((event: { payload: unknown }) => void) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async (name: string, handler: never) => { if (name === 'mcp-mutation') m.mutate = handler; return () => {}; } }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main' }) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (command: string, args: { path: string; content: string }) => {
  if (command === 'save_project_atomic') m.files.set(args.path, args.content);
  return null;
} }));
vi.mock('@tauri-apps/plugin-dialog', () => ({}));
vi.mock('@tauri-apps/plugin-fs', () => ({ readFile: async (path: string) => new TextEncoder().encode(m.files.get(path)) }));

import { useAppStore } from '@/state/appStore';
import { serializeDocument } from '@/services/file/documentSnapshot';
import { deserializeProject } from '@/services/file/fileService';
import { openProjectJson, projectFromIfcx } from '@/services/file/openProject';
import { baseOf, fileContentFor, fileToWrite, withIfcxSource } from '@/services/ifcx/ifcxFile';
import { ifcxToProject } from '@/services/ifcx/readProject';
import { generateOpenaecIfcx } from '@/services/ifc/openaecIfcxGenerator';
import { fullProject } from './helpers/fullProject';
import { lost } from './helpers/ifcxLossless';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PATH = 'C:\\werk\\a.ifcx';
const shared = readFileSync('src/test/fixtures/shared.ifcx', 'utf8');
const store = () => useAppStore.getState();
const active = () => store().documents.find((d) => d.id === store().activeDocumentId)!;
const ownFile = (change?: (doc: Any) => void, indent: number | undefined = 2): string => {
  const doc = JSON.parse(fileContentFor('a.ifcx', JSON.stringify(fullProject())));
  change?.(doc);
  return JSON.stringify(doc, null, indent);
};
/** Openen, iets veranderen en opslaan, zonder dat de begroting opnieuw wordt doorgerekend. */
const edit = (text: string, change: (project: ProjectFile) => void): string => {
  const { ifcxSource: _source, ...project } = deserializeProject(text);
  const base = baseOf(JSON.stringify(project), text);
  change(project);
  return fileToWrite('a.ifcx', withIfcxSource(JSON.stringify(project, null, 2), { text, base })).content;
};
const node = (doc: Any, key: string) => doc.data.find((n: Any) => key in (n?.attributes ?? {}));
/** Wat er weg is, zonder de tijd van opslaan. */
const gone = (before: string, after: string) => lost(before, after).filter((line) => !/modifiedAt/.test(line)).map((line) => line.split(': ')[0]);

beforeEach(() => { store().documents.forEach((d) => store().removeDocument(d.id)); m.files.clear(); });

describe('na een wijziging blijft de rest van het bestand staan (#235)', () => {
  it('een cel zonder ons bekende kolom houdt zijn eigen velden als een andere cel verandert', () => {
    const text = ownFile((doc) => { node(doc, 'openaec::calc::spreadsheet').attributes['openaec::calc::spreadsheet'].cells.forEach((cell: Any) => { cell.acme = cell.cell; }); });
    const after = edit(text, (p) => {
      const { cells } = p.spreadsheets!.sheets[0];
      cells.A1 = { value: 'Aangepast' }; cells.C1 = { value: 'Nieuw' };
    });
    const cells = node(JSON.parse(after), 'openaec::calc::spreadsheet').attributes['openaec::calc::spreadsheet'].cells as Any[];
    expect(Object.fromEntries(cells.map((c) => [c.cell, c.acme]))).toEqual({ A1: 'A1', B2: 'B2', C1: undefined });
    expect(ifcxToProject(after)!.spreadsheets!.sheets[0].cells.A1.value).toBe('Aangepast');
  });

  it('een lijst in een andere volgorde wordt niet door elkaar gehaald', () => {
    const text = ownFile((doc) => { JSON.stringify(doc, (_key, value) => { if (Array.isArray(value?.pageScales)) value.pageScales.reverse(); return value; }); });
    expect(text).toContain('pageScales');
    const after = edit(text, (p) => { p.schedule.name = 'Anders'; });
    expect(gone(text, after).filter((line) => !/name|Name|label|header.description/.test(line))).toEqual([]);
    expect(ifcxToProject(after)!.schedule.name).toBe('Anders');
  });

  it('een koppeling die een ander zette blijft, ook als de post weggaat', () => {
    const plans = { relation: 'plans', target: 'taak-9' };
    const text = ownFile((doc) => { doc.data.find((n: Any) => n.path === 'post-1').attributes['openaec::links'] = [plans, ...(doc.data.find((n: Any) => n.path === 'post-1').attributes['openaec::links'] ?? [])]; });
    const kept = edit(text, (p) => { p.items.find((i) => i.id === 'post-1')!.description = 'Anders'; });
    expect(JSON.parse(kept).data.find((n: Any) => n.path === 'post-1').attributes['openaec::links']).toContainEqual(plans);
    const removed = edit(text, (p) => { p.items = p.items.filter((i) => i.id !== 'post-1' && i.parentId !== 'post-1'); });
    expect(JSON.parse(removed).data.find((n: Any) => n.path === 'post-1').attributes).toEqual({ 'openaec::links': [plans] });
  });

  it('de eerste van twee versies weghalen laat de tweede ongemoeid', () => {
    const text = ownFile((doc) => { doc.data.filter((n: Any) => 'openaec::calc::snapshot' in n.attributes).forEach((n: Any) => { n.attributes['acme::van'] = n.attributes['openaec::calc::snapshot'].label; }); });
    const before = JSON.parse(text).data.filter((n: Any) => 'acme::van' in n.attributes);
    expect(before).toHaveLength(2);
    const after = edit(text, (p) => { p.snapshots = p.snapshots!.slice(1); });
    expect(ifcxToProject(after)!.snapshots!.map((s) => s.id)).toEqual(['snap-2']);
    expect(JSON.parse(after).data.find((n: Any) => n.path === before[1].path)).toEqual(before[1]);
    expect(JSON.parse(after).data.find((n: Any) => n.path === before[0].path).attributes).toEqual({ 'acme::van': before[0].attributes['acme::van'] });
  });

  it('wat Calc bij het openen niet overneemt is geen wijziging van de gebruiker', () => {
    const text = ownFile();
    openProjectJson(text, 'a', PATH);
    store().setProjectInfo({ ...store().projectInfo, architect: 'Nieuwe naam' });
    const after = fileToWrite(PATH, withIfcxSource(serializeDocument(store(), active()), active().ifcxSource)).content;
    const back = ifcxToProject(after)!;
    expect(back.brandSlug).toBe('custom');
    expect(back.resourceLibrary).toEqual(fullProject().resourceLibrary);
    expect(back.schedule.projectInfo!.architect).toBe('Nieuwe naam');
  });

  it('een nieuwere formaatversie met een onbekende soort blijft een nieuwere versie', () => {
    const text = ownFile((doc) => {
      node(doc, 'openaec::calc::document').attributes['openaec::calc::document'].formatVersion = '2.99.0';
      doc.data.push({ path: 'nieuw-1', attributes: { 'openaec::calc::later': { a: 1 } } });
      node(doc, 'openaec::calc::spreadsheet').attributes['openaec::label'] = 'Naam van een ander';
    });
    const after = edit(text, (p) => { p.companyInfo.phone = '020'; });
    expect(gone(text, after)).toHaveLength(1);
    expect(ifcxToProject(after)!.companyInfo.phone).toBe('020');
    expect(node(JSON.parse(after), 'openaec::calc::document').attributes['openaec::calc::document'].formatVersion).toBe('2.99.0');
  });

  it.each<[string, () => string]>([
    ['een lege knoop vooraan', () => ownFile((doc) => doc.data.unshift(null))],
    ['namen die elk object al heeft', () => ownFile((doc) => { Object.assign(doc.data[0].attributes, { constructor: 1, toString: 'x', valueOf: null }); })],
    ['Windows-regeleinden', () => ownFile().replace(/\n/g, '\r\n')],
    ['op één regel', () => ownFile(undefined, 0)],
  ])('%s', (_name, make) => {
    const text = make();
    const after = edit(text, (p) => { p.companyInfo.phone = '020'; p.items.push({ ...p.items[0], id: 'nieuw', parentId: null }); });
    expect(gone(text, after)).toHaveLength(1);
    expect(ifcxToProject(after)!.items).toHaveLength(fullProject().items.length + 1);
    if (text.includes('\r\n')) expect(after.replace(/\r\n/g, '')).not.toContain('\n');
    if (!text.includes('\n')) expect(after).not.toContain('\n');
  });

  it('naam en omschrijving uit een raming van een ander worden gelezen en blijven staan', () => {
    const p = fullProject();
    const doc = JSON.parse(generateOpenaecIfcx(p.schedule, p.items));
    const line = node(doc, 'openaec::cost::estimateItem');
    Object.assign(line.attributes, { 'bsi::ifc::prop::Name': 'X.99', 'bsi::ifc::prop::Description': 'Van een ander' });
    const text = JSON.stringify(doc, null, 2);
    openProjectJson(text, 'a', PATH);
    expect(store().items.find((i) => i.code === 'X.99')?.description).toBe('Van een ander');
    store().setProjectInfo({ ...store().projectInfo, architect: 'Nieuwe naam' });
    const after = fileToWrite(PATH, withIfcxSource(serializeDocument(store(), active()), active().ifcxSource)).content;
    expect(lost(text, after).filter((l) => !/openaecSchema/.test(l))).toEqual([]);
  });

  it('een groot bestand op één regel opslaan duurt niet lang', () => {
    const project = fullProject();
    const [first] = project.items;
    for (let i = 0; i < 3000; i++) project.items.push({ ...first, id: `extra-${i}`, parentId: null, code: `E${i}` });
    const text = JSON.stringify(JSON.parse(fileContentFor('a.ifcx', JSON.stringify(project))));
    const start = performance.now();
    const after = edit(text, (p) => { p.items.forEach((item) => { item.description = `${item.description}!`; }); });
    expect(performance.now() - start).toBeLessThan(15000);
    expect(ifcxToProject(after)!.items[5].description).toMatch(/!$/);
  });
});

describe('een beschadigd bestand geeft een fout (#235)', () => {
  it.each<[string, (doc: Any) => void]>([
    ['zonder de begroting', (doc) => { doc.data = doc.data.filter((n: Any) => !('openaec::calc::schedule' in n.attributes)); }],
    ['met de helft van de knopen', (doc) => { doc.data.length = Math.floor(doc.data.length / 2); }],
    ['zonder de regels waar de begroting naar verwijst', (doc) => { doc.data = doc.data.filter((n: Any) => !(n.path.startsWith('post-'))); }],
    ['met regels waar niets naar verwijst', (doc) => { delete node(doc, 'openaec::calc::schedule').children; }],
  ])('%s', (_name, damage) => {
    const count = store().documents.length;
    expect(() => openProjectJson(ownFile(damage), 'a', PATH)).toThrow();
    expect(store().documents).toHaveLength(count);
  });
});

describe('elke weg naar een bestand (#235)', () => {
  beforeEach(() => { vi.stubGlobal('__TAURI_INTERNALS__', {}); });
  afterEach(() => { vi.unstubAllGlobals(); });
  const saveToDisk = async () => {
    const { saveFileToPath } = await import('@/services/file/nativeFileService');
    await saveFileToPath(PATH, withIfcxSource(serializeDocument(store(), active()), active().ifcxSource));
    return m.files.get(PATH)!;
  };

  it('Opslaan houdt wat een ander programma intussen in het bestand zette', async () => {
    m.files.set(PATH, shared);
    openProjectJson(shared, 'a', PATH);
    store().setProjectInfo({ ...store().projectInfo, architect: 'Nieuwe naam' });
    const later = JSON.parse(shared);
    later.data.push({ path: 'planner/taak', attributes: { 'openaec::planner::task': { id: 't' } } });
    const onDisk = JSON.stringify(later, null, 2);
    m.files.set(PATH, onDisk);
    const after = await saveToDisk();
    expect(lost(onDisk, after).filter((line) => !/openaecSchema/.test(line))).toEqual([]);
    expect(ifcxToProject(after)!.schedule.projectInfo!.architect).toBe('Nieuwe naam');
  });

  it('Opslaan houdt wat iemand anders intussen in de begroting veranderde (#250)', async () => {
    openProjectJson(ownFile(), 'a', PATH);
    store().setProjectInfo({ ...store().projectInfo, architect: 'Nieuwe naam' });
    m.files.set(PATH, edit(ownFile(), (p) => { p.companyInfo.phone = '020'; }));
    await saveToDisk();
    const after = ifcxToProject(m.files.get(PATH)!)!;
    expect(after.companyInfo!.phone).toBe('020');
    expect(after.schedule.projectInfo!.architect).toBe('Nieuwe naam');
  });

  describe('wat de ander wijzigde komt op het scherm (#250)', () => {
    const open = () => {
      const file = ownFile(); // één keer: elke keer schrijven geeft een andere tijd
      m.files.set(PATH, file);
      openProjectJson(file, 'a', PATH);
      const post = store().items.find((item) => item.rowType === 'begrotingspost')!;
      return { file, post, theirs: () => { m.files.set(PATH, edit(file, (p) => { p.items.find((item) => item.id === post.id)!.notes = 'nakijken'; p.items.find((item) => item.id === post.id)!.description = 'Van de collega'; })); } };
    };
    const save = async () => (await import('@/services/file/desktopFiles')).saveDocumentTo(active().id, PATH);

    it('na Opslaan, met de mijne erbij en op hetzelfde tabblad', async () => {
      const { post, theirs } = open();
      const id = active().id;
      store().setProjectInfo({ ...store().projectInfo, architect: 'Nieuwe naam' });
      store().pushHistory(store().items, 'stap');
      theirs();
      const saved = await save();
      expect(saved.merged).toBe(true);
      expect(saved.changes!.join()).toContain('Van de collega');
      expect(active().id).toBe(id);
      expect(store().items.find((item) => item.id === post.id)).toMatchObject({ description: 'Van de collega', notes: 'nakijken' });
      expect(store().projectInfo.architect).toBe('Nieuwe naam');
      expect(active().isModified).toBe(false);
      // Ongedaan maken zou anders de wijziging van de ander terugdraaien.
      expect(store().canUndo()).toBe(false);
      // Daarna is het een gewoon geopend bestand: nog eens opslaan verandert niets.
      const onDisk = m.files.get(PATH);
      expect(await save()).toEqual({ merged: false });
      expect(m.files.get(PATH)).toBe(onDisk);
    });

    it('ook als ik zelf niets wijzigde: Opslaan haalt de wijzigingen op', async () => {
      const { post, theirs } = open();
      theirs();
      const onDisk = m.files.get(PATH);
      await save();
      expect(store().items.find((item) => item.id === post.id)!.description).toBe('Van de collega');
      expect(m.files.get(PATH)).toBe(onDisk);
    });

    it('niet terwijl er een cel openstaat; de volgende keer opslaan wel', async () => {
      const { post, theirs } = open();
      theirs();
      useAppStore.setState({ isEditing: true });
      expect(await save()).toEqual({ merged: true });
      expect(store().items.find((item) => item.id === post.id)!.description).not.toBe('Van de collega');
      useAppStore.setState({ isEditing: false });
      expect((await save()).changes).not.toHaveLength(0);
      expect(store().items.find((item) => item.id === post.id)!.description).toBe('Van de collega');
    });

    it('opslaan als .ifcCalc terwijl het scherm nog achterloopt laat het IFCX-bestand heel', async () => {
      const { theirs } = open();
      theirs();
      useAppStore.setState({ isEditing: true });
      await save();
      useAppStore.setState({ isEditing: false });
      const { saveDocumentTo } = await import('@/services/file/desktopFiles');
      const OTHER = 'C:\\werk\\b.ifcCalc';
      expect(await saveDocumentTo(active().id, OTHER)).toEqual({ merged: false });
      store().pushHistory(store().items, 'stap');
      store().setProjectInfo({ ...store().projectInfo, architect: 'Nieuwe naam' });
      expect(await saveDocumentTo(active().id, OTHER)).toEqual({ merged: false });
      expect(store().canUndo()).toBe(true);
      expect(Array.isArray(JSON.parse(active().ifcxSource!.text).data)).toBe(true);
      await saveDocumentTo(active().id, 'C:\\werk\\c.ifcx');
      expect(ifcxToProject(m.files.get('C:\\werk\\c.ifcx')!)!.schedule.projectInfo!.architect).toBe('Nieuwe naam');
    });

    it('je blijft in je eigen variant en houdt open wat je open had', async () => {
      const { theirs } = open();
      const own = store().schedule.activeBranchId === 'main' ? 'variant-b' : 'main';
      store().setSchedule({ activeBranchId: own });
      const chapter = store().items.find((item) => item.rowType === 'chapter')!;
      useAppStore.setState({ items: store().items.map((item) => (item.id === chapter.id ? { ...item, isCollapsed: !chapter.isCollapsed } : item)) });
      theirs();
      expect((await save()).changes).not.toHaveLength(0);
      expect(store().schedule.activeBranchId).toBe(own);
      expect(store().items.find((item) => item.id === chapter.id)!.isCollapsed).toBe(!chapter.isCollapsed);
    });

    it('klapte de ander alleen iets dicht, dan is er niets te melden', async () => {
      const { file } = open();
      store().pushHistory(store().items, 'stap');
      m.files.set(PATH, edit(file, (p) => { for (const item of p.items) if (item.rowType === 'chapter') item.isCollapsed = !item.isCollapsed; }));
      expect(m.files.get(PATH)).not.toBe(file);
      const saved = await save();
      expect(saved.merged).toBeFalsy();
      expect(saved.changes).toBeUndefined();
      expect(store().canUndo()).toBe(true);
    });

    it('een wijziging daarna gaat samen met die van de ander het bestand in', async () => {
      const { post, theirs } = open();
      theirs();
      await save();
      store().updateItem(post.id, 'unit', 'm³');
      await save();
      expect(ifcxToProject(m.files.get(PATH)!)!.items.find((item) => item.id === post.id)).toMatchObject({ description: 'Van de collega', notes: 'nakijken', unit: 'm³' });
    });
  });

  it('Opslaan weigert als iemand anders hetzelfde veld veranderde (#250)', async () => {
    openProjectJson(ownFile(), 'a', PATH);
    store().setProjectInfo({ ...store().projectInfo, architect: 'Nieuwe naam' });
    const other = edit(ownFile(), (p) => { p.schedule.projectInfo!.architect = 'Andere naam'; });
    m.files.set(PATH, other);
    await expect(saveToDisk()).rejects.toThrow(/someone else|iemand anders/);
    expect(m.files.get(PATH)).toBe(other);
  });

  it('een bestand dat via MCP is geopend, is in de app het hele project', async () => {
    const { initMcpBridge } = await import('@/services/mcp/mcpBridge');
    const stop = await initMcpBridge();
    const text = ownFile();
    const { schedule, items, resourceLibrary: _library, ...project } = deserializeProject(text);
    store().addDocument({ id: crypto.randomUUID(), filePath: null, fileName: 'leeg', isModified: false });
    m.mutate!({ payload: { action: 'open_budget', data: { schedule, items, fileName: 'a', filePath: PATH, project } } });
    expect(store().companyInfo.name).toBe('Bouwbedrijf');
    expect(store().snapshots).toHaveLength(2);
    expect(store().subSheets).toHaveLength(2);
    expect(fileToWrite(PATH, projectFromIfcx()!).content).toBe(text);
    stop();
  });
});
