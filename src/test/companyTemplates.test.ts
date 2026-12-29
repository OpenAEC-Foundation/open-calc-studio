import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changeLanguage } from '@/i18n/config';
import { BUILTIN_CODES } from '@/data/codeLibrary';
import { openTemplates, saveAsTemplate } from '@/components/templates/TemplatesDialog';
import { deserializeProject, serializeProject } from '@/services/file/fileService';
import { openProjectInStore } from '@/services/file/openProject';
import { fileToWrite } from '@/services/ifcx/ifcxFile';
import type { RecordBackend } from '@/services/pricing/ownLibraries';
import { startFromFile } from '@/services/templates/estimateTemplate';
import { listTemplates, setTemplateBackend, type CompanyTemplate } from '@/services/templates/templateStore';
import { isStagartRowType, type CostItem } from '@/types/costModel';
import { freshEstimate, modified, refused, run, store } from './commandsHelper';
import { fullProject } from './helpers/fullProject';

// Company templates (#234): an estimate to start from, without anything of the project it came from.

const kept = new Map<string, CompanyTemplate>();
const memory = (): RecordBackend<CompanyTemplate> => ({
  loadAll: async () => [...kept.values()],
  put: async template => { kept.set(template.id, template); },
  remove: async id => { kept.delete(id); },
});

beforeEach(async () => { await changeLanguage('en'); kept.clear(); setTemplateBackend(memory()); freshEstimate(); });
afterEach(() => { setTemplateBackend(null); document.body.replaceChildren(); });

const saved = async (params: object = {}): Promise<CompanyTemplate> => kept.get((await run('template.save', { name: 'Houses', ...params })).id)!;
const rowsOf = (items: CostItem[]) => items.filter(item => !isStagartRowType(item.rowType));
const FIELDS = ['rowType', 'depth', 'code', 'nr', 'description', 'notes', 'unit', 'quantity', 'materialPrice', 'laborPrice', 'unitPrice', 'total', 'normQuantity', 'normFactor',
  'normDivisor', 'normUnitPrice', 'percentageBase', 'resourceType', 'tariefGroep', 'labourRate', 'priceOrigin', 'btwTarief', 'branchId', 'textBold', 'textSize', 'measurementColumns'] as const;
const content = (items: CostItem[]) => rowsOf(items).map(item => FIELDS.map(field => item[field] ?? null));

describe('what is in a template', () => {
  it('has nothing of the client, the project or the person who made it', async () => {
    openProjectInStore(fullProject(), 'De Vries');
    const { file } = await saved();
    for (const text of ['Opdrachtgever', 'Calculator', 'De Vries', 'Architect', 'Zwijndrecht', 'Bouwbedrijf', 'example.org', 'Aannemer', 'C-1', 'Naar klant', 'Versie 1',
      'plattegrond', 'woning.ifc', 'blad.xlsx', 'computo.xpwe', 'lv.x83', 'Geachte', 'werk-storten', 'Begroting / versie 2', 'JVBERi0']) expect(file, text).not.toContain(text);
    const { schedule, items, snapshots, spreadsheets, offerte } = deserializeProject(file);
    expect(schedule).toMatchObject({ name: 'Houses', projectName: '', projectNumber: '', client: '', author: '', description: '' });
    for (const field of ['reportDate', 'contract', 'pdfWorkspace', 'ifcTakeoff', 'budgetExchange', 'gaebSource', 'ifcx', 'changeTrackingSince', 'staartRows'] as const) expect(schedule[field], field).toBeUndefined();
    expect(schedule.projectProperties!.map(({ name, value }) => [name, value])).toEqual([['BVO', null], ['Verdiepingen', null]]);
    expect([snapshots, offerte, spreadsheets?.sheets]).toEqual([undefined, undefined, []]);
    for (const item of items) for (const field of ['quantityLink', 'quantityOrigin', 'excelLink', 'history', 'workReferences', 'staartDoelbedrag', 'staartVastBedrag', 'staartBtwBasis'] as const) {
      expect(item[field] ?? null, field).toBeNull();
    }
  });

  it('has the rows, prices, norms, markups, rates and variants, also after saving and opening as .ifcCalc and .ifcx', async () => {
    openProjectInStore(fullProject(), 'full');
    const before = store().items, { tarieven, currency, branches, priceRounding, measurementDecimals } = store().schedule;
    const { file } = await saved();
    const { ifcxSource: _source, ...project } = deserializeProject(fileToWrite('t.ifcx', file).content);
    for (const text of [file, JSON.stringify(project)]) {
      startFromFile(text, 'new');
      expect(content(store().items)).toEqual(content(before));
      expect(store().schedule).toMatchObject({ tarieven, currency, branches, priceRounding, measurementDecimals });
      const markups = (items: CostItem[]) => items.filter(item => isStagartRowType(item.rowType)).map(item => [item.rowType, item.description, item.staartPercentage]);
      expect(markups(store().items)).toEqual(markups(before));
    }
  });

  it('leaves the quantities out when asked, and the markup percentages in', async () => {
    openProjectInStore(fullProject(), 'full');
    const { items } = deserializeProject((await saved({ keepQuantities: false })).file);
    const rows = rowsOf(items).filter(item => item.rowType !== 'chapter');
    expect(rows.length).toBeGreaterThan(3);
    expect(rows.every(item => item.quantity === null && !item.measurementLines)).toBe(true);
    expect(rows.find(item => item.code === '21.01')).toMatchObject({ normUnitPrice: 4.4, labourRate: 51.5 });
    expect(items.find(item => item.rowType === 'staart_winst')!.staartPercentage).toBe(2.5);
  });

  it('does not change the estimate', async () => {
    const { items, schedule } = store();
    await saved();
    expect([store().items, store().schedule]).toEqual([items, schedule]);
    expect(modified()).toBe(false);
  });
});

describe('starting from a template', () => {
  it('gives an unsaved estimate with ids of its own, and leaves the template alone', async () => {
    const { rows: [chapter] } = await run('row.add', { rows: [{ kind: 'chapter', values: { description: 'Roof' }, children: [{ kind: 'item', values: { description: 'Tiles', quantity: 3 } }] }] });
    expect(chapter.id).toBeTruthy();
    const source = store().items.map(item => item.id);
    const template = await saved(), { file } = template;
    const one = await run('file.new', { templateId: template.id, name: 'House' });
    const ids = store().items.map(item => item.id);
    expect(store().activeDocumentId).toBe(one.id);
    expect(store().documents.find(doc => doc.id === one.id)).toMatchObject({ fileName: 'House', filePath: null });
    expect(store().schedule.name).toBe('House');
    const roof = store().items.find(item => item.description === 'Roof')!, tiles = store().items.find(item => item.description === 'Tiles')!;
    expect(tiles.parentId).toBe(roof.id);
    await run('row.set', { id: roof.id, values: { description: 'Flat roof' } });
    expect(kept.get(template.id)!.file).toBe(file);
    await run('file.new', { templateId: template.id });
    expect(store().items.some(item => item.description === 'Roof')).toBe(true);
    const all = [...source, ...ids, ...store().items.map(item => item.id)];
    expect(new Set(all).size).toBe(all.length);
  });

  it('keeps a reference between items', () => {
    const project = fullProject();
    const [chapter, post] = project.items;
    post.measurementLines = [{ id: 'l', description: '', count: 2, length: null, width: null, height: null, formulas: { count: '{p:other}*1' } }];
    const other: CostItem = { ...post, id: 'other', sortOrder: 9, description: 'Source', code: '21.02', quantity: 2, measurementLines: undefined, quantityLink: null, excelLink: null };
    project.items = [chapter, post, other];
    startFromFile(serializeProject(project.schedule, project.items), 'new');
    const source = store().items.find(item => item.description === 'Source')!;
    expect(store().items.find(item => item.code === '21.01')!.measurementLines![0].formulas!.count).toBe(`{p:${source.id}}*1`);
  });

  it('offers the STABU chapters of the code list, with the usual markups', async () => {
    const { templates } = await run('template.list');
    expect(templates).toEqual([{ id: 'stabu', name: 'STABU chapters (Dutch)', builtIn: true }]);
    await run('file.new', { templateId: 'stabu' });
    const codes = BUILTIN_CODES.filter(code => code.scheme === 'stabu');
    expect(rowsOf(store().items).map(({ rowType, code, description }) => [rowType, code, description])).toEqual(codes.map(({ code, description }) => ['chapter', code, description]));
    expect(store().items.some(item => item.rowType === 'staart_winst')).toBe(true);
    expect(await refused('template.remove', { id: 'stabu' })).toContain('comes with the app');
  });

  it('says so when the file is no estimate', () => {
    const { documents } = store();
    expect(() => startFromFile('{"a":1}', 'new')).toThrow();
    expect(store().documents).toBe(documents);
  });
});

describe('the list on this computer', () => {
  it('replaces a template only when asked, and renames and removes', async () => {
    const { id } = await saved();
    expect(await refused('template.save', { name: ' houses ' })).toContain('overwrite: true');
    expect((await saved({ name: 'HOUSES', overwrite: true })).id).toBe(id);
    const other = await saved({ name: 'Offices' });
    expect(await refused('template.rename', { id: other.id, name: 'houses' })).toContain('already');
    expect(await run('template.rename', { id: other.id, name: 'Schools' })).toEqual({ id: other.id, before: 'Offices', after: 'Schools' });
    expect((await listTemplates()).map(({ name }) => name)).toEqual(['HOUSES', 'Schools']);
    expect(await run('template.remove', { id })).toEqual({ removedIds: [id] });
    expect(await refused('template.remove', { id })).toContain('template.list');
    expect(await refused('file.new', { templateId: id })).toContain('template.list');
    expect(kept.size).toBe(1);
  });

  it('says that saving failed, and never writes over a list it cannot read', async () => {
    const put = vi.fn(async () => { throw Error('disk full'); });
    setTemplateBackend({ ...memory(), put });
    expect(await refused('template.save', { name: 'Houses' })).toContain('could not be read or saved: disk full');
    put.mockClear();
    setTemplateBackend({ ...memory(), put, loadAll: async () => { throw Error('damaged'); } });
    expect(await refused('template.save', { name: 'Houses' })).toContain('could not be read or saved: damaged');
    expect(put).not.toHaveBeenCalled();
  });

  it('is still there after the browser was closed', async () => {
    setTemplateBackend(null);
    const { id } = await run('template.save', { name: 'Houses' });
    setTemplateBackend(null);
    expect(await listTemplates()).toEqual([{ id, name: 'Houses', savedAt: expect.any(String) }]);
    await run('template.remove', { id });
    expect(await listTemplates()).toEqual([]);
  });

  it('has a file that the desktop app may read and write, also in a hidden folder on Linux (#218)', () => {
    const scope = readFileSync('src-tauri/capabilities/default.json', 'utf8');
    for (const file of ['estimate-templates.json', 'estimate-templates.json.bak']) expect(scope).toContain(`"$APPDATA/${file}"`);
  });
});

describe('the dialogs', () => {
  const button = (label: string) => vi.waitFor(() => {
    const found = [...document.querySelectorAll<HTMLButtonElement>('button')].reverse().find(entry => (entry.getAttribute('aria-label') ?? entry.textContent) === label);
    expect(found, label).toBeTruthy();
    return found!;
  });
  const type = async (value: string) => {
    const input = await vi.waitFor(() => { const found = document.querySelector<HTMLInputElement>('.template-ask input[type="text"]'); expect(found).toBeTruthy(); return found!; });
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('removes a template only after the answer', async () => {
    const { id } = await saved();
    const closed = openTemplates();
    (await button('Remove: Houses')).click();
    (await button('Remove')).focus();
    expect(kept.has(id)).toBe(true);
    (await button('Cancel')).click();
    await vi.waitFor(() => expect(document.querySelector('.template-ask')).toBeNull());
    expect(kept.has(id)).toBe(true);
    (await button('Remove: Houses')).click();
    (await button('Remove')).click();
    await vi.waitFor(() => expect(kept.has(id)).toBe(false));
    (await button('Cancel')).click();
    await closed;
  });

  it('saves the estimate under the name that was typed and then shows the list', async () => {
    store().updateDocument(store().activeDocumentId, { fileName: 'Family De Vries' });
    const done = saveAsTemplate();
    expect((await button('Save')).disabled).toBe(true);
    await type('Houses');
    await vi.waitFor(async () => expect((await button('Save')).disabled).toBe(false));
    (await button('Save')).click();
    await button('Rename: Houses');
    expect([...kept.values()].map(({ name }) => name)).toEqual(['Houses']);
    (await button('Cancel')).click();
    await done;
  });
});
