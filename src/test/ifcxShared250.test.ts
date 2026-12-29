/** Twee mensen (of programma's) in hetzelfde bestand (#250). */
import { describe, expect, it } from 'vitest';
import type { CostItem, ProjectFile } from '@/types/costModel';
import { createDefaultSchedule } from '@/data/defaultBudget';
import { effectiveTarieven, recalculateItems } from '@/services/calculation/calculator';
import { deserializeProject } from '@/services/file/fileService';
import { baseOf, fileContentFor, withIfcxSource } from '@/services/ifcx/ifcxFile';
import { ifcxToProject } from '@/services/ifcx/readProject';
import { fileToSave } from '@/services/ifcx/sharedSave';
import { fullProject } from './helpers/fullProject';
import { lost } from './helpers/ifcxLossless';

const PATH = 'a.ifcx';
const row = (id: string, parentId: string | null, rowType: CostItem['rowType'], sortOrder: number, rest: Partial<CostItem> = {}): CostItem => ({
  id, parentId, rowType, sortOrder, depth: 0, code: '', description: id, unit: 'st', quantity: null, materialPrice: null, laborPrice: null,
  unitPrice: 0, total: 0, isCollapsed: false, notes: '', ifcGuid: '', staartPercentage: null, nr: '', normQuantity: null, normFactor: null,
  normDivisor: null, normUnitPrice: null, resourceType: null, resourceLibraryId: null, tariefGroep: null, verrekenbaar: null, ...rest,
});
const calculate = (project: ProjectFile) => {
  const { schedule } = project;
  // De app houdt de lijst zelf op volgorde; het rekenen nummert op die volgorde.
  project.items = [...project.items].sort((a, b) => a.sortOrder - b.sortOrder);
  project.items = recalculateItems(project.items, effectiveTarieven(schedule), schedule.priceRounding, schedule.measurementDecimals);
  return project;
};
const estimate = (): string => fileContentFor(PATH, JSON.stringify(calculate({
  ...fullProject(), snapshots: [], offerte: undefined, spreadsheets: { sheets: [], activeSheetId: null },
  schedule: { ...createDefaultSchedule(), id: 'begroting', name: 'Test' },
  items: [
    row('grond', null, 'chapter', 0, { code: '21' }),
    row('graven', 'grond', 'begrotingspost', 0, { code: '21.01', quantity: 10 }),
    row('kraan', 'graven', 'regel', 0, { quantity: 10, normUnitPrice: 5 }),
    row('schop', 'graven', 'regel', 1, { quantity: 10, normUnitPrice: 2 }),
    row('storten', 'grond', 'begrotingspost', 1, { code: '21.02', quantity: 4, materialPrice: 100 }),
    row('muur', null, 'chapter', 1, { code: '22' }),
    row('metselen', 'muur', 'begrotingspost', 0, { code: '22.01', quantity: 3, materialPrice: 50 }),
    row('ak', null, 'staart_ak', 2, { staartPercentage: 10 }),
  ],
} as unknown as ProjectFile)));

/** Iemand met dit bestand open. `edit` wijzigt de begroting, `save` slaat op in wat er dan op schijf staat. */
function person(text: string) {
  const { ifcxSource: _source, ...project } = deserializeProject(text);
  let source = { text, base: baseOf(JSON.stringify(project), text) };
  return {
    project,
    find: (id: string) => project.items.find((item) => item.id === id)!,
    edit(change: (project: ProjectFile) => void) { change(project); calculate(project); return this; },
    async save(onDisk: string) {
      const file = await fileToSave(PATH, withIfcxSource(JSON.stringify(project), source), onDisk);
      source = file.ifcxSource as typeof source;
      return file;
    },
  };
}
const setRow = (id: string, values: Partial<CostItem>) => (project: ProjectFile) => { Object.assign(project.items.find((item) => item.id === id)!, values); };
const addRow = (item: CostItem) => (project: ProjectFile) => {
  for (const other of project.items) if (other.parentId === item.parentId && other.sortOrder >= item.sortOrder) other.sortOrder++;
  project.items.push(item);
};
const removeRow = (id: string) => (project: ProjectFile) => { project.items = project.items.filter((item) => item.id !== id && item.parentId !== id); };
const rows = (text: string) => ifcxToProject(text)!.items;
const get = (text: string, id: string) => rows(text).find((item) => item.id === id)!;
const under = (text: string, parentId: string | null) => rows(text).filter((item) => item.parentId === parentId).map((item) => item.id);

/** Allebei openen, de collega slaat eerst op, daarna ik. */
async function both(mine: (project: ProjectFile) => void, theirs: (project: ProjectFile) => void, file = estimate()) {
  const [me, colleague] = [person(file), person(file)];
  const onDisk = (await colleague.edit(theirs).save(file)).content;
  return { me, colleague, onDisk, saved: await me.edit(mine).save(onDisk) };
}

describe('twee mensen in dezelfde begroting (#250)', () => {
  it('ieder een andere post: beide wijzigingen staan erin en de totalen kloppen', async () => {
    const { saved, onDisk } = await both(setRow('storten', { quantity: 6 }), setRow('metselen', { quantity: 5, materialPrice: 60 }));
    expect(saved.merged).toBe(true);
    expect(get(saved.content, 'storten')).toMatchObject({ quantity: 6, total: 600 });
    expect(get(saved.content, 'metselen')).toMatchObject({ quantity: 5, total: 300 });
    expect(get(saved.content, 'grond').total).toBe(670);
    const totals = JSON.stringify(JSON.parse(saved.content).data.find((node: { path: string }) => node.path === 'begroting').attributes['openaec::calc::totals']);
    expect(JSON.parse(totals).directCosts).toBe(970);
    expect(JSON.parse(onDisk).data).toHaveLength(JSON.parse(saved.content).data.length);
  });

  it('ieder een andere regel onder dezelfde post: de prijs van de post telt ze allebei', async () => {
    const { saved } = await both(setRow('kraan', { normUnitPrice: 6 }), setRow('schop', { normUnitPrice: 3 }));
    expect(get(saved.content, 'graven').total).toBe(90);
  });

  it('allebei een nieuwe regel op dezelfde plek: beide staan er, op volgorde en zonder dubbele naam', async () => {
    const { saved } = await both(addRow(row('mijn', 'graven', 'regel', 1, { quantity: 1, normUnitPrice: 1 })), addRow(row('hun', 'graven', 'regel', 1, { quantity: 1, normUnitPrice: 2 })));
    const order = under(saved.content, 'graven');
    expect(order[0]).toBe('kraan');
    expect(order[3]).toBe('schop');
    expect(order.slice(1, 3).sort()).toEqual(['hun', 'mijn']);
    expect(get(saved.content, 'graven').total).toBe(73);
  });

  it('een nieuwe regel boven een post die de ander wijzigt', async () => {
    const { saved } = await both(addRow(row('eerst', 'grond', 'begrotingspost', 0, { quantity: 1, materialPrice: 1 })), setRow('graven', { notes: 'nakijken' }));
    expect(under(saved.content, 'grond')).toEqual(['eerst', 'graven', 'storten']);
    expect(get(saved.content, 'graven').notes).toBe('nakijken');
  });

  it('een nieuwe regel van de ander boven een post die ik wijzig', async () => {
    const { saved } = await both(setRow('graven', { quantity: 12 }), addRow(row('eerst', 'grond', 'begrotingspost', 0, { quantity: 1, materialPrice: 1 })));
    expect(under(saved.content, 'grond')).toEqual(['eerst', 'graven', 'storten']);
    expect(get(saved.content, 'graven').quantity).toBe(12);
    const both12 = await both(setRow('storten', { quantity: 12 }), (project) => { setRow('storten', { quantity: 12 })(project); addRow(row('eerst', 'grond', 'begrotingspost', 0))(project); });
    expect(under(both12.saved.content, 'grond')).toEqual(['eerst', 'graven', 'storten']);
    expect(get(both12.saved.content, 'storten').quantity).toBe(12);
  });

  it('een post die ik weghaal, terwijl de ander er een regel boven zet', async () => {
    const { saved } = await both(removeRow('storten'), addRow(row('eerst', 'grond', 'begrotingspost', 0)));
    expect(under(saved.content, 'grond')).toEqual(['eerst', 'graven']);
  });

  it('de ander sorteert, ik voeg een post toe', async () => {
    const swap = (project: ProjectFile) => { setRow('graven', { sortOrder: 1 })(project); setRow('storten', { sortOrder: 0 })(project); };
    const { saved } = await both(addRow(row('erbij', 'grond', 'begrotingspost', 2)), swap);
    expect(under(saved.content, 'grond')).toEqual(['storten', 'erbij', 'graven']);
  });

  it('een post die een van beiden weghaalt, blijft weg', async () => {
    const { saved } = await both(removeRow('storten'), setRow('metselen', { quantity: 9 }));
    expect(under(saved.content, 'grond')).toEqual(['graven']);
    const other = await both(setRow('metselen', { quantity: 9 }), removeRow('storten'));
    expect(under(other.saved.content, 'grond')).toEqual(['graven']);
    expect(get(other.saved.content, 'grond').total).toBe(70);
  });

  it('projectgegevens: ieder een ander veld', async () => {
    const { saved } = await both((project) => { project.schedule.client = 'Klant'; }, (project) => { project.schedule.author = 'Collega'; });
    expect(ifcxToProject(saved.content)!.schedule).toMatchObject({ client: 'Klant', author: 'Collega' });
  });

  it('allebei wijzigingen bijgehouden bij dezelfde post: het verloop houdt ze allebei', async () => {
    const entry = (field: string, user: string) => ({ field, oldValue: '', newValue: 'x', timestamp: '2026-12-22T10:00:00.000Z', user });
    const { saved } = await both(setRow('storten', { description: 'Beton storten', history: [entry('description', 'ik')] }), setRow('storten', { notes: 'x', history: [entry('notes', 'collega')] }));
    expect(get(saved.content, 'storten').history!.map((change) => change.user).sort()).toEqual(['collega', 'ik']);
  });

  it('daarna nog eens opslaan houdt wat de ander wijzigde, zonder nieuwe melding', async () => {
    const { me, colleague, saved } = await both(setRow('storten', { quantity: 6 }), setRow('metselen', { quantity: 5 }));
    const again = await me.edit(setRow('storten', { quantity: 7 })).save(saved.content);
    expect(again.merged).toBe(false);
    expect([get(again.content, 'storten').quantity, get(again.content, 'metselen').quantity]).toEqual([7, 5]);
    // De collega heeft het bestand nog open van vóór mijn wijzigingen.
    const theirs = await colleague.edit(setRow('metselen', { quantity: 8 })).save(again.content);
    expect(theirs.merged).toBe(true);
    expect([get(theirs.content, 'storten').quantity, get(theirs.content, 'metselen').quantity]).toEqual([7, 8]);
    const untouched = await me.save(theirs.content);
    expect(untouched.content).toBe(theirs.content);
  });

  it('een begroting met alles erin: van de ander gaat niets verloren', async () => {
    const file = fileContentFor(PATH, JSON.stringify(calculate(fullProject())));
    const { saved, onDisk } = await both((project) => { project.companyInfo.phone = '020'; }, (project) => { project.schedule.projectNumber = '2026-99'; }, file);
    const phone = /company\/phone/;
    expect(lost(onDisk, saved.content).filter((line) => !/modifiedAt/.test(line) && !phone.test(line))).toEqual([]);
    expect(ifcxToProject(saved.content)!.schedule.projectNumber).toBe('2026-99');
    expect(ifcxToProject(saved.content)!.companyInfo.phone).toBe('020');
  });

  it('gegevens van een ander programma blijven staan, ook als de begroting ook veranderde', async () => {
    const file = estimate();
    const theirs = JSON.parse((await person(file).edit(setRow('metselen', { quantity: 5 })).save(file)).content);
    theirs.data.push({ path: 'taak', attributes: { 'openaec::planner::task': { id: 't' } } });
    theirs.data.find((node: { path: string }) => node.path === 'storten').attributes['acme::note'] = 1.5;
    const onDisk = JSON.stringify(theirs, null, 2);
    const { content } = await person(file).edit(setRow('storten', { quantity: 6 })).save(onDisk);
    const nodes = JSON.parse(content).data as { path: string; attributes: Record<string, unknown> }[];
    expect(nodes.find((node) => node.path === 'taak')).toBeTruthy();
    expect(nodes.find((node) => node.path === 'storten')!.attributes['acme::note']).toBe(1.5);
  });
});

describe('dezelfde plek (#250): niet opslaan, en zeggen waar', () => {
  const cases: [string, (project: ProjectFile) => void, (project: ProjectFile) => void, RegExp][] = [
    ['dezelfde hoeveelheid', setRow('storten', { quantity: 6 }), setRow('storten', { quantity: 7 }), /21\.02 storten/],
    ['dezelfde omschrijving', setRow('storten', { description: 'A' }), setRow('storten', { description: 'B' }), /21\.02/],
    ['een andere eenheid bij een andere prijs', setRow('storten', { unit: 'm²' }), setRow('storten', { materialPrice: 120 }), /21\.02 storten/],
    ['de een wijzigt wat de ander weghaalt', setRow('storten', { quantity: 6 }), removeRow('storten'), /21\.02 storten/],
    ['de een haalt weg wat de ander wijzigt', removeRow('storten'), setRow('storten', { quantity: 6 }), /21\.02 storten/],
    ['een nieuwe regel in een post die de ander weghaalt', addRow(row('mijn', 'storten', 'regel', 0)), removeRow('storten'), /21\.02 storten/],
    ['allebei een andere plek voor dezelfde post', setRow('storten', { parentId: 'muur', sortOrder: 1 }), setRow('storten', { parentId: 'graven', sortOrder: 2 }), /21\.02 storten/],
    ['twee hoofdstukken in elkaar', setRow('grond', { parentId: 'muur', sortOrder: 1 }), setRow('muur', { parentId: 'grond', sortOrder: 2 }), /2[12]/],
  ];
  it.each(cases)('%s', async (_name, mine, theirs, place) => {
    await expect(both(mine, theirs)).rejects.toThrow(place);
  });

  it('allebei een andere volgorde', async () => {
    const order = (...ids: string[]) => (project: ProjectFile) => ids.forEach((id, sortOrder) => setRow(id, { sortOrder })(project));
    const file = fileContentFor(PATH, JSON.stringify(person(estimate()).edit(addRow(row('derde', 'grond', 'begrotingspost', 2))).project));
    await expect(both(order('derde', 'graven', 'storten'), order('storten', 'graven', 'derde'), file)).rejects.toThrow(/21 grond/);
  });

  it('dezelfde wijziging is geen botsing', async () => {
    const { saved } = await both(setRow('storten', { quantity: 6 }), setRow('storten', { quantity: 6 }));
    expect(get(saved.content, 'storten').quantity).toBe(6);
  });
});
