// A new row above one with the same name in the .ifcx file must not stop the next save.
import { beforeEach, expect, it } from 'vitest';
import { freshEstimate, run, store } from './commandsHelper';
import { addRowAtCursor } from '@/commands/buttons';
import { serializeDocument } from '@/services/file/documentSnapshot';
import { deserializeProject } from '@/services/file/fileService';
import { fileToWrite, withIfcxSource } from '@/services/ifcx/ifcxFile';

const active = () => store().documents.find((d) => d.id === store().activeDocumentId)!;
/** What Ctrl+S writes; the document remembers the file, as after a real save. */
function save(): string {
  const doc = active();
  const { content, ifcxSource } = fileToWrite('C:\\werk\\a.ifcx', withIfcxSource(serializeDocument(store(), doc), doc.ifcxSource));
  if (ifcxSource) store().updateDocument(doc.id, { ifcxSource });
  return content;
}
/** The rows below this one in the saved file, in order. */
const childIds = (content: string, parentId: string) => deserializeProject(content).items
  .filter((i) => i.parentId === parentId).sort((a, b) => a.sortOrder - b.sortOrder).map((i) => i.id);

beforeEach(() => { freshEstimate(); });

it('a text line added above an existing one can be saved', async () => {
  const chapter = (await run('row.add', { rows: [{ kind: 'chapter', values: { description: 'H' } }] })).rows[0].id as string;
  const item = (await run('row.add', { parentId: chapter, rows: [{ kind: 'item', values: { description: 'P' } }] })).rows[0].id as string;
  const [resource, old] = (await run('row.add', { parentId: item, rows: [
    { kind: 'resource', values: { description: 'R' } }, { kind: 'text', values: { description: 'A' } },
  ] })).rows.map((r: { id: string }) => r.id) as string[];
  save();

  const before = new Set(store().items.map((i) => i.id));
  addRowAtCursor('text', resource, 'text');
  const added = store().items.find((i) => !before.has(i.id))!.id;

  let content = '';
  expect(() => { content = save(); }).not.toThrow();
  expect(childIds(content, item)).toEqual([resource, added, old]);
});

it('a copy pasted above a row with the same code can be saved', async () => {
  const chapter = (await run('row.add', { rows: [{ kind: 'chapter', values: { description: 'H' } }] })).rows[0].id as string;
  const [first, coded] = (await run('row.add', { parentId: chapter, rows: [
    { kind: 'item', values: { description: 'P0', code: 'X0' } }, { kind: 'item', values: { description: 'P1', code: 'X1' } },
  ] })).rows.map((r: { id: string }) => r.id) as string[];
  save();

  await run('edit.copy', { ids: [coded] });
  await run('edit.paste', { atId: first });
  const order = store().items.filter((i) => i.parentId === chapter).map((i) => i.id);
  expect(order).toHaveLength(3);
  expect([order[0], order[2]]).toEqual([first, coded]);

  let content = '';
  expect(() => { content = save(); }).not.toThrow();
  expect(childIds(content, chapter)).toEqual(order);
});

it('a new markup moved above an existing one of the same kind can be saved', () => {
  const m1 = store().addMarkup('Eerste');
  save();
  const m2 = store().addMarkup('Tweede');
  store().moveMarkup(m2, m1, 'before');
  const order = store().items.map((i) => i.id);
  expect(order.indexOf(m2)).toBe(order.indexOf(m1) - 1);

  let content = '';
  expect(() => { content = save(); }).not.toThrow();
  const saved = deserializeProject(content).items.map((i) => i.id);
  expect(saved).toContain(m1);
  expect(saved).toContain(m2);
});
