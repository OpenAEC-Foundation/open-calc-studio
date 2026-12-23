/** Een post koppelen aan een werkzaamheid (#249). De proef met zes palen gebruikt het openbare voorbeeld; zie fixtures/heiwerk.md. */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { freshEstimate, refused, run, store } from './commandsHelper';
import { lost } from './helpers/ifcxLossless';
import { SHARED_SCHEMAS, validateIfcx } from './helpers/ifcxValidator';
import { useAppStore } from '@/state/appStore';
import { serializeDocument } from '@/services/file/documentSnapshot';
import { openProjectJson } from '@/services/file/openProject';
import { calcSchemas } from '@/services/ifcx/calcSchema';
import { fileToWrite, withIfcxSource } from '@/services/ifcx/ifcxFile';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PATH = 'C:\\werk\\heiwerk.ifcx';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const example = readFileSync('src/test/fixtures/heiwerk.ifcx', 'utf8');
const PILES = ['paal-01', 'paal-02', 'paal-03', 'paal-04', 'paal-05', 'paal-06'];
const REFERENCE = 'openaec::work::reference';

const change = (text: string, edit: (doc: Any) => void): string => { const doc = JSON.parse(text); edit(doc); return JSON.stringify(doc, null, 2); };
const node = (text: string, path: string): Any => JSON.parse(text).data.find((n: Any) => n.path === path);
const worksOf = (text: string): string[] => JSON.parse(text).data.filter((n: Any) => 'openaec::work' in n.attributes).map((n: Any) => n.path);
const active = () => store().documents.find((d) => d.id === store().activeDocumentId)!;
const row = (id: string) => store().items.find((item) => item.id === id)!;
const open = (text: string) => openProjectJson(text, 'heiwerk', PATH);
const save = (path = PATH): string => {
  const { content, ifcxSource } = fileToWrite(path, withIfcxSource(serializeDocument(store(), active()), active().ifcxSource));
  store().updateDocument(active().id, { isModified: false, ...(ifcxSource ? { ifcxSource } : {}) });
  return content;
};
/** Een kopie waarin alleen de verwijzing van post-heien los is. */
const unlinked = change(example, (doc) => { delete doc.data.find((n: Any) => n.path === 'post-heien').attributes[REFERENCE]; });
/** Alleen de planning: palen, werken en taken, zonder kosten. */
const planning = change(example, (doc) => {
  const costs = ['hoeveelheid-palen', 'post-leveren', 'post-heien'];
  doc.data = doc.data.filter((n: Any) => !costs.includes(n.path));
  for (const path of costs) delete doc.data[0].children[path];
});

beforeEach(() => { freshEstimate(); });

describe('de proef met zes palen (#249)', () => {
  it('één post prijst al het heiwerk, ook als de planning daarna verandert', async () => {
    open(unlinked);
    expect(row('post-heien').workReferences).toBeUndefined();

    // Eén keuze per werkzaamheid: de maandag- en de dinsdagtaak horen bij hetzelfde werk.
    const { works } = await run('work.list');
    expect(works).toHaveLength(2);
    expect(works.find((work: Any) => work.id === 'werk-heien')).toEqual({
      id: 'werk-heien', name: 'Heien van zes palen', source: 'file', tasks: ['Heien P01 t/m P03', 'Heien P04 t/m P06'],
      elements: PILES.map((id, i) => ({ id, name: `P0${i + 1}` })),
    });
    await run('work.link', { rowId: 'post-heien', workId: 'werk-heien' });
    expect(row('post-heien').workReferences).toEqual([{ work: 'werk-heien' }]);

    // Zes palen à € 250, samen € 1.500; leveren blijft een eigen werkzaamheid met een eigen post.
    await run('row.set', { id: 'post-heien', values: { quantity: 6, price: 250 } });
    expect(row('post-heien')).toMatchObject({ quantity: 6, total: 1500 });
    expect(row('post-leveren')).toMatchObject({ workReferences: [{ work: 'werk-leveren' }], total: 2400 });
    const saved = save();
    expect(node(saved, 'post-heien').attributes[REFERENCE]).toEqual([{ work: 'werk-heien' }]);
    expect(worksOf(saved)).toEqual(['werk-leveren', 'werk-heien']);

    // In de planning gaat P03 naar dinsdag.
    const moved = change(saved, (doc) => {
      const [monday, tuesday] = ['taak-heien-1', 'taak-heien-2'].map((path) => doc.data.find((n: Any) => n.path === path).attributes[REFERENCE][0]);
      monday.elements = ['paal-01', 'paal-02'];
      tuesday.elements = ['paal-03', 'paal-04', 'paal-05', 'paal-06'];
    });
    open(moved);
    expect(row('post-heien')).toMatchObject({ workReferences: [{ work: 'werk-heien' }], quantity: 6, total: 1500 });
    expect((await run('work.list')).works.map((work: Any) => [work.id, work.elements.length])).toEqual([['werk-leveren', 6], ['werk-heien', 6]]);
    // Openen en bewaren zonder wijziging laat het bestand zoals het is.
    expect(save()).toBe(moved);
  });

  it('koppelen en prijzen verandert niets aan de palen, de werken en de taken', async () => {
    open(unlinked);
    expect(save()).toBe(unlinked);
    await run('work.link', { rowId: 'post-heien', workId: 'werk-heien' });
    await run('row.set', { id: 'post-heien', values: { price: 275 } });
    const saved = save();
    for (const path of [...PILES, 'werk-leveren', 'werk-heien', 'hoeveelheid-palen', 'taak-heien-1', 'taak-heien-2']) expect(node(saved, path)).toEqual(node(unlinked, path));
    // De validator kent het schema van de planning niet; verder mag er niets mis zijn.
    const wrong = validateIfcx(JSON.parse(saved).data, { ...SHARED_SCHEMAS, ...calcSchemas() });
    expect(wrong.filter((line) => !line.includes('openaec::planning::activity staat niet in het schema'))).toEqual([]);

    // En ontkoppelen laat ook na opnieuw openen alles van de planning staan.
    open(saved);
    await run('work.unlink', { rowId: 'post-heien' });
    const cut = save();
    expect(REFERENCE in node(cut, 'post-heien').attributes).toBe(false);
    expect(lost(saved, cut).filter((line) => !/modifiedAt/.test(line) && !line.startsWith(`/data/post-heien/attributes/${REFERENCE}`))).toEqual([]);
    expect((await run('work.list')).works).toHaveLength(2);
  });
});

describe('koppelen', () => {
  it('vervangt de koppeling die er was, en is met één stap ongedaan te maken', async () => {
    open(example);
    await run('work.link', { rowId: 'post-heien', workId: 'werk-leveren' });
    expect(row('post-heien').workReferences).toEqual([{ work: 'werk-leveren' }]);
    expect(store().undoStack).toHaveLength(1);
    // Dezelfde koppeling nog eens is geen wijziging.
    await run('work.link', { rowId: 'post-heien', workId: 'werk-leveren', elements: PILES });
    expect(store().undoStack).toHaveLength(1);
    await run('edit.undo');
    expect(row('post-heien').workReferences).toEqual([{ work: 'werk-heien' }]);
    await run('edit.redo');
    expect(row('post-heien').workReferences).toEqual([{ work: 'werk-leveren' }]);
  });

  it('een deel alleen als dat gekozen is, in de volgorde van het werk', async () => {
    open(example);
    await run('work.link', { rowId: 'post-heien', workId: 'werk-heien', elements: ['paal-02', 'paal-01'] });
    expect(row('post-heien').workReferences).toEqual([{ work: 'werk-heien', elements: ['paal-01', 'paal-02'] }]);
    expect((await run('row.get', { id: 'post-heien' })).works).toEqual([{ workId: 'werk-heien', elements: ['paal-01', 'paal-02'] }]);
    const saved = save();
    expect(node(saved, 'post-heien').attributes[REFERENCE]).toEqual([{ work: 'werk-heien', elements: ['paal-01', 'paal-02'] }]);
    open(saved);
    expect(row('post-heien').workReferences).toEqual([{ work: 'werk-heien', elements: ['paal-01', 'paal-02'] }]);
  });

  it('weigert wat niet kan', async () => {
    open(example);
    const chapter = store().addChapter(null);
    expect(await refused('work.link', { rowId: chapter, workId: 'werk-heien' })).toContain('not an item');
    expect(await refused('work.link', { rowId: 'post-heien', workId: 'bestaat-niet' })).toContain('work.list');
    expect(await refused('work.link', { rowId: 'post-heien', workId: 'werk-heien', elements: ['paal-07'] })).toContain('paal-07');
    expect(await refused('work.unlink', { rowId: 'post-heien', workId: 'werk-leveren' })).toContain('no link');
    await run('work.unlink', { rowId: 'post-heien' });
    expect(await refused('work.unlink', { rowId: 'post-heien' })).toContain('no link');
  });

  it('zoekt op naam, taak en bouwdeel', async () => {
    open(example);
    const found = async (search: string) => (await run('work.list', { search })).works.map((work: Any) => work.id);
    expect(await found('LEVEREN')).toEqual(['werk-leveren']);
    expect(await found('t/m P03')).toEqual(['werk-heien']);
    expect(await found('p06')).toEqual(['werk-leveren', 'werk-heien']);
    expect(await found('dak')).toEqual([]);
  });

  it('kan ook met een bestand waar alleen een planning in staat', async () => {
    open(planning);
    expect(store().undoStack).toHaveLength(0);
    expect((await run('work.list')).works.map((work: Any) => work.id)).toEqual(['werk-leveren', 'werk-heien']);
    expect(save()).toBe(planning);
    const item = store().addItem(store().addChapter(null));
    await run('row.set', { id: item, values: { description: 'Palen heien', quantity: 6, price: 250 } });
    await run('work.link', { rowId: item, workId: 'werk-heien' });
    const saved = save();
    expect(lost(planning, saved)).toEqual([]);
    expect(worksOf(saved)).toEqual(['werk-leveren', 'werk-heien']);
    open(saved);
    expect(row(item)).toMatchObject({ workReferences: [{ work: 'werk-heien' }], total: 1500 });
  });
});

describe('een nieuwe werkzaamheid', () => {
  let item: string;
  beforeEach(async () => {
    item = store().addItem(store().addChapter(null));
    await run('row.set', { id: item, values: { description: 'Palen heien', quantity: 6, price: 250 } });
    useAppStore.setState({ undoStack: [], redoStack: [] });
  });

  it('krijgt een eigen, blijvende UUID in het bestand en blijft na ontkoppelen en verwijderen', async () => {
    expect((await run('work.list')).works).toEqual([]);
    const { id } = await run('work.add', { name: ' Heien ', rowId: item });
    expect(id).toMatch(UUID);
    expect(row(item).workReferences).toEqual([{ work: id }]);
    const first = save();
    expect(node(first, id).attributes).toEqual({ 'openaec::work': { name: 'Heien', elements: [] } });
    expect(validateIfcx(JSON.parse(first).data, { ...SHARED_SCHEMAS, ...calcSchemas() })).toEqual([]);

    // De planner koppelt er een taak aan; daarna verandert de prijs en gaat de koppeling los.
    const task = { path: 'taak-1', attributes: { 'openaec::planning::activity': { name: 'Maandag' }, [REFERENCE]: [{ work: id }] } };
    open(change(first, (doc) => { doc.data.push(task); }));
    expect((await run('work.list')).works).toMatchObject([{ id, name: 'Heien', source: 'file', tasks: ['Maandag'], rowIds: [item] }]);
    await run('row.set', { id: item, values: { price: 300 } });
    await run('work.unlink', { rowId: item });
    const second = save();
    expect(node(second, id).attributes).toEqual(node(first, id).attributes);
    expect(node(second, 'taak-1')).toEqual(task);
    await run('row.remove', { ids: [item] });
    const third = save();
    expect(node(third, id).attributes).toEqual(node(first, id).attributes);
    expect(node(third, 'taak-1')).toEqual(task);
  });

  it('ongedaan maken haalt haar weer weg, maar niet meer als ze al in het bestand staat', async () => {
    const { id } = await run('work.add', { name: 'Heien', rowId: item });
    await run('edit.undo');
    expect(row(item).workReferences).toBeUndefined();
    expect((await run('work.list')).works).toEqual([]);
    await run('edit.redo');
    expect(row(item).workReferences).toEqual([{ work: id }]);
    save();
    await run('edit.undo');
    expect(row(item).workReferences).toBeUndefined();
    expect((await run('work.list')).works.map((work: Any) => work.id)).toEqual([id]);
    await run('edit.redo');
    expect(row(item).workReferences).toEqual([{ work: id }]);
    expect((await run('work.list')).works).toHaveLength(1);
  });

  it('blijft ook in een .ifcCalc bewaard', async () => {
    const { id } = await run('work.add', { name: 'Heien', rowId: item });
    openProjectJson(save('C:\\werk\\begroting.ifcCalc'), 'begroting', 'C:\\werk\\begroting.ifcCalc');
    expect(row(item).workReferences).toEqual([{ work: id }]);
    expect((await run('work.list')).works).toMatchObject([{ id, name: 'Heien', source: 'new' }]);
  });
});

describe('kopiëren, plakken en verwijderen', () => {
  it('een kopie in hetzelfde project hoort bij hetzelfde werk; in een ander project vervalt de koppeling', async () => {
    open(example);
    await run('edit.copy', { ids: ['post-heien'] });
    const { ids: [copy] } = await run('edit.paste', { atId: 'post-heien' });
    expect(copy).not.toBe('post-heien');
    expect(row(copy).workReferences).toEqual([{ work: 'werk-heien' }]);
    expect((await run('work.list')).works).toHaveLength(2);

    freshEstimate();
    const chapter = store().addChapter(null);
    const { ids: [other] } = await run('edit.paste', { atId: chapter });
    expect(row(other).description).toBe('Palen heien');
    expect(row(other).workReferences).toBeUndefined();
  });

  it('een post verwijderen laat het werk en de taken staan', async () => {
    open(example);
    await run('row.remove', { ids: ['post-heien'] });
    const saved = save();
    for (const path of ['werk-heien', 'taak-heien-1', 'taak-heien-2']) expect(node(saved, path)).toEqual(node(example, path));
    await run('edit.undo');
    expect(row('post-heien').workReferences).toEqual([{ work: 'werk-heien' }]);
  });
});

describe('een post die aan een model hangt', () => {
  const GLOBAL = ['3cHSOn1B5Vx8wg_ICwfkOC', '0000000000000000000002'];
  let item: string, other: string;
  beforeEach(async () => {
    const chapter = store().addChapter(null);
    [item, other] = [store().addItem(chapter), store().addItem(chapter)];
    await run('row.setMany', { rows: [item, other].map((id, i) => ({ id, values: { description: `Wanden ${i + 1}`, quantity: 2, price: 10 } })) });
    store().setSchedule({ ifcTakeoff: {
      models: [{ id: 'model', fileName: 'woning.ifc', elements: GLOBAL.map((globalId, i) => ({ id: `model:${i}`, expressId: i, globalId, name: `Wand ${i}`, type: 'IfcWall', quantities: [] })) }],
      entries: [{ fragmentId: 'f', label: 'Wanden', modelId: 'model', elementIds: [0, 1], quantityKey: '__count__', count: 2 }],
    } });
    store().updateItem(item, 'quantityLink', { source: 'ifc', fragmentId: 'f', quantity: 'count' });
  });

  it('laat zien welk werk daarbij hoort, en dat is niet los te maken', async () => {
    const { works } = await run('work.list');
    expect(works).toMatchObject([{ id: `${item}-work`, source: 'model', rowIds: [item], elements: [{ name: 'Wand 0' }, { name: 'Wand 1' }] }]);
    expect(await refused('work.unlink', { rowId: item })).toContain('model');
  });

  it('een tweede post kan hetzelfde werk kiezen; het staat één keer in het bestand', async () => {
    const work = `${item}-work`;
    await run('work.link', { rowId: other, workId: work });
    expect([row(item), row(other)].map((entry) => entry.workReferences)).toEqual([[{ work }], [{ work }]]);
    const saved = save();
    expect(worksOf(saved)).toEqual([work]);
    open(saved);
    expect((await run('work.list')).works).toMatchObject([{ id: work, rowIds: [item, other] }]);
  });

  it('een nieuwe werkzaamheid neemt de bouwdelen van de koppeling mee', async () => {
    const added = await run('work.add', { name: 'Metselen', rowId: item });
    expect(added.elements.map((element: Any) => element.name)).toEqual(['Wand 0', 'Wand 1']);
    expect(worksOf(save())).toEqual([added.id]);
  });

  it('het werk van een verwijderde post blijft als een taak ernaar verwijst', async () => {
    const work = `${item}-work`;
    const task = { path: 'taak-1', attributes: { 'openaec::planning::activity': { name: 'Metselen' }, [REFERENCE]: [{ work }] } };
    const saved = change(save(), (doc) => { doc.data.push(task); });
    open(saved);
    await run('row.remove', { ids: [item] });
    const after = save();
    expect(node(after, item)).toBeUndefined();
    expect(node(after, work)).toEqual(node(saved, work));
    expect(node(after, 'taak-1')).toEqual(task);
  });
});
