import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { useAppStore } from '@/state/appStore';
import { checkParams, commands, findCommand, leftOut, searchCommands, listCommandsLegacy } from '@/commands/list';
import { execute, executeAll } from '@/commands/execute';
import { handlers } from '@/commands/handlers';
import type { Handler } from '@/commands/handlers/common';
import { sameValue } from '@/commands/sameValue';
import { effectiveTarieven } from '@/services/calculation/calculator';
import catalogue from '@/services/mcp/desktopActions.json';
import { freshEstimate, modified, refused, store } from './commandsHelper';

// The list of commands, the check of a call and what holds for every command (#236). What the commands do is tested per group.

/** What people ask for, in their own words. */
const SEARCHES = [
  ['add a chapter', 'row.add'], ['insert line', 'row.add'], ['change the price of a line', 'row.set'], ['delete a line', 'row.remove'],
  ['surcharge', 'markup.list'], ['add a surcharge', 'markup.add'], ['round off the total', 'markup.setRounding'], ['hourly wage', 'project.setLabourRates'],
  ['raise all prices by 5 percent', 'project.scalePrices'], ['total cost', 'project.summary'], ['customer address', 'project.set'],
  ['export to excel', 'file.export'], ['save as', 'file.save'], ['load a budget', 'file.open'], ['print a pdf', 'report.savePdf'], ['landscape', 'report.setPage'],
  ['revert', 'edit.undo'], ['duplicate rows', 'edit.copy'], ['switch to an alternative', 'variant.activate'], ['make a backup', 'version.add'],
  ['compare snapshots', 'version.compare'], ['material price lookup', 'library.search'], ['area on the floor plan', 'drawing.measure'],
  ['quantities from a bim model', 'model.takeoff'], ['mistakes in the estimate', 'review.list'], ['dark mode', 'settings.set'], ['type a formula in a cell', 'sheet.setCells'],
] as const;

describe('the list', () => {
  it('is the one that the definitions give', () => {
    expect(() => execFileSync(process.execPath, ['scripts/generate-commands.mjs', '--check'], { stdio: 'pipe' })).not.toThrow();
  }, 60000);
  it('has a handler for every command and no other', () => {
    expect(Object.keys(handlers).sort()).toEqual(commands.map(command => command.id).sort());
  });
  it('decides about every action of the store: a command uses it, or leftOut says why not', () => {
    const source = readdirSync('src/commands', { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.ts'))
      .map(file => readFileSync(`src/commands/${file}`, 'utf8')).join('\n');
    const used = (action: string) => new RegExp(`\\.${action}(\\?\\.)?\\(`).test(source);
    expect(Object.keys(catalogue.actions).filter(action => !(action in leftOut) && !used(action))).toEqual([]);
    expect(Object.keys(leftOut).filter(action => typeof (store() as unknown as Record<string, unknown>)[action] !== 'function')).toEqual([]);
  });
  it('names what looks like an unknown command', () => {
    expect(findCommand('row.add').changes).toBe(true);
    expect(() => findCommand('edit.undoo')).toThrow('Unknown command edit.undoo. There are: edit.undo, edit.redo, edit.copy, edit.cut, edit.paste.');
    expect(() => findCommand('nope')).toThrow('Unknown command nope. The list of commands has them all.');
  });
  const ids = (search: string, max?: number) => searchCommands(search, max).commands!.map(command => command.id);
  it('gives an assistant only the names, until it searches', () => {
    expect(searchCommands()).toEqual({ names: commands.map(command => command.id) });
    expect(searchCommands('  ', 1)).toEqual(searchCommands());
    const { commands: found, total } = searchCommands('row', 2);
    expect(found).toHaveLength(2);
    expect(total).toBeGreaterThan(2);
    expect(found![0]).toHaveProperty('params');
    expect(found![0]).not.toHaveProperty('keywords');
    expect(ids('row')).toHaveLength(20);
    expect(searchCommands('edit.redo', 200)).not.toHaveProperty('total');
    expect(searchCommands('zebra')).toEqual({ commands: [], groups: [...new Set(commands.map(command => command.id.split('.')[0]))] });
    for (const max of [0, -1, 1.5]) expect(() => searchCommands('row', max)).toThrow('max is a whole number from 1.');
  });
  it('finds every command by its own name', () => {
    expect(commands.map(({ id }) => id).filter(id => ids(id, 1)[0] !== id)).toEqual([]);
  });
  it.each(SEARCHES)('finds "%s" among the first three: %s', (search, id) => {
    expect(ids(search, 3)).toContain(id);
  });
  it('stays short enough for an assistant, whatever it searches for', () => {
    for (const max of [undefined, 500]) for (const search of ['', 'row', 'set', 'estimate price row add set change remove show']) {
      expect(JSON.stringify(searchCommands(search, max)).length).toBeLessThan(30000);
    }
    const wide = searchCommands('estimate price row add set change remove show', 500);
    expect(wide.note).toContain('without their params');
  });
  it('bounds the whole answer even when a caller requests hundreds of matching commands', () => {
    const catalogue = Array.from({ length: 600 }, (_, i) => ({
      ...commands[0], id: `example.command${i}`, keywords: ['resource'], description: 'resource '.repeat(100),
    }));
    const found = searchCommands('resource', 1000, catalogue);
    expect(found.total).toBe(600);
    expect(found.commands!.length).toBeGreaterThan(0);
    expect(found.commands!.length).toBeLessThan(600);
    expect(JSON.stringify(found).length).toBeLessThan(30000);
    expect(found.note).toContain('omitted');
  });
  it('preserves the released list shape and search through parameter names', () => {
    const command = { ...commands[0], params: { type: 'object', properties: { legacyParameter: { type: 'string' } } } };
    expect(listCommandsLegacy('', [command])).toMatchObject({ total: 1, commands: [{ id: command.id, description: command.description }] });
    const found = listCommandsLegacy('legacyParameter', [command]);
    expect(found.total).toBe(1);
    expect(found.commands[0].params).toEqual(command.params);
    expect(found.commands[0]).not.toHaveProperty('keywords');
  });
});

describe('the check of a call', () => {
  const why = (id: string, params: unknown): string => {
    try { checkParams(findCommand(id), params); } catch (error) { return (error as Error).message; }
    return 'nothing wrong';
  };
  it('says what is wrong and what there is', () => {
    const values = { code: '1' };
    for (const [id, params, message] of [
      ['row.set', { values }, 'row.set: id is required.'],
      ['row.set', { id: null, values }, 'row.set: id is required.'],
      ['row.set', { id: 5, values }, 'row.set: id is a text.'],
      ['row.set', { id: 'a', values, too: 1 }, 'row.set: too is not a parameter. It takes: id, values.'],
      ['row.list', { parent: null }, 'row.list: parent is not a parameter. It takes: parentId, '],
      ['row.set', { id: 'a', values: {} }, 'row.set: values is empty. It takes: code, '],
      ['row.set', { id: 'a', values: null }, 'row.set: values is required.'],
      ['row.set', { id: 'a', values: [] }, 'row.set: values is an object.'],
      ['row.set', { id: 'a', values: { colour: 'red' } }, 'row.set: values.colour is not a parameter. It takes: code, '],
      ['row.set', { id: 'a', values: { unit: 'stuks' } }, 'row.set: values.unit is one of "st", "m", '],
      ['row.set', { id: 'a', values: { quantity: '5' } }, 'row.set: values.quantity is a number or null.'],
      ['row.set', { id: 'a', values: { quantity: NaN } }, 'row.set: values.quantity is a number or null.'],
      ['row.set', { id: 'a', values: { bold: 'yes' } }, 'row.set: values.bold is true or false.'],
      ['row.set', { id: 'a', values: { labourRate: 0 } }, 'row.set: values.labourRate is more than 0.'],
      ['row.set', { id: 'a', values: { textSize: 2 } }, 'row.set: values.textSize is at least 4.'],
      ['row.set', { id: 'a', values: { textSize: 100 } }, 'row.set: values.textSize is at most 72.'],
      ['row.add', { rows: [{ kind: 'chapter', children: [{ kind: 'post' }] }] }, 'row.add: rows[0].children[0].kind is one of "chapter", '],
      ['row.list', { limit: 1.5 }, 'row.list: limit is a whole number.'],
      ['row.remove', { ids: [] }, 'row.remove: ids needs at least 1.'],
      ['row.remove', { ids: ['a', 1] }, 'row.remove: ids[1] is a text.'],
      ['drawing.calibrate', { id: 'a', page: 1, meters: 1, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] }, 'drawing.calibrate: points has at most 2.'],
      ['file.new', { name: ' ' }, 'file.new: name cannot be empty.'],
      ['project.set', { values: { currency: 'euro' } }, 'project.set: values.currency does not have the right form: Such as EUR.'],
      ['edit.undo', { steps: 2 }, 'edit.undo: steps is not a parameter. It takes none.'],
      ['edit.undo', [1], 'edit.undo: the parameters are an object.'],
      ['sheet.setCells', { id: 'a', cells: JSON.parse('{"__proto__": "1"}') }, 'sheet.setCells: cells.__proto__ is not allowed.'],
      ['sheet.setCells', { id: 'a', cells: { A1: true } }, 'sheet.setCells: cells.A1 is a text or a number.'],
    ] as [string, unknown, string][]) expect(why(id, params).slice(0, message.length)).toBe(message);
  });
  it('takes null for "not given" at the top, and as a value below it', () => {
    expect(checkParams(findCommand('row.list'), { search: null, limit: 5 })).toEqual({ limit: 5 });
    expect(checkParams(findCommand('row.set'), { id: 'a', values: { quantity: null, resourceKind: null } })).toEqual({ id: 'a', values: { quantity: null, resourceKind: null } });
    expect(checkParams(findCommand('edit.undo'), null)).toEqual({});
    expect(checkParams(findCommand('edit.undo'))).toEqual({});
  });
});

describe('the same content', () => {
  it('takes null, undefined and a field that is not there for the same, and nothing else', () => {
    expect(sameValue({ a: null, b: [1, { c: undefined }] }, { b: [1, {}], d: null })).toBe(true);
    for (const [a, b] of [[null, 0], [undefined, ''], [null, false], [{ a: null }, { a: 0 }], [{}, { a: '' }], [{}, null], [[], {}], [[null], []]]) {
      expect(sameValue(a, b)).toBe(false);
      expect(sameValue(b, a)).toBe(false);
    }
  });
});

describe('execute', () => {
  const initial = store();
  const own = { ...handlers };
  /** Lets a command do something else, to see what holds for every command. */
  const as = (id: string, handler: Handler) => { handlers[id] = handler; };
  beforeEach(() => { useAppStore.setState(initial, true); freshEstimate(); });
  afterEach(() => { Object.assign(handlers, own); });

  it('needs an open estimate, except for what works without one', async () => {
    useAppStore.setState(initial, true);
    await expect(execute('row.list')).rejects.toThrow('row.list: no estimate is open. file.new opens one.');
    expect((await execute('workspace.listLayouts')).changed).toBe(false);
  });
  it('makes a change of rows one undo step and marks the estimate as unsaved', async () => {
    const steps = store().undoStack.length, rows = store().items;
    as('row.remove', () => { store().addChapter(null); return store().addChapter(null); });
    const { result, changed } = await execute('row.remove', { ids: ['x'] });
    expect(changed).toBe(true);
    expect(store().items.some(item => item.id === result)).toBe(true);
    expect(store().undoStack).toHaveLength(steps + 1);
    expect(store().undoStack[steps]).toMatchObject({ items: rows, description: 'row.remove' });
    expect(modified()).toBe(true);
    await execute('row.remove', { ids: ['x'] }, { label: 'Delete' });
    expect(store().undoStack[steps + 1].description).toBe('Delete');
  });
  it('leaves the undo step of an action that makes its own', async () => {
    const steps = store().undoStack.length;
    as('row.remove', () => { store().pushHistory(store().items, 'own'); store().addChapter(null); });
    await execute('row.remove', { ids: ['x'] });
    expect(store().undoStack.slice(steps).map(step => step.description)).toEqual(['own']);
  });
  it('takes the currency back with undo', async () => {
    const { currency } = store().schedule;
    const other = currency === 'GBP' ? 'EUR' : 'GBP';
    as('project.set', () => store().setSchedule({ currency: other }));
    await execute('project.set', { values: { currency: other } });
    expect(store().schedule.currency).toBe(other);
    store().setItems(store().undo()!);
    expect(store().schedule.currency).toBe(currency);
  });
  it('takes labour rates back with undo, also when no row uses them', async () => {
    const rates = effectiveTarieven(store().schedule);
    store().setItems([]);
    as('row.remove', () => store().updateTarieven({ ...rates, A: rates.A + 10 }));
    expect((await execute('row.remove', { ids: ['x'] })).changed).toBe(true);
    expect(store().undoStack).toHaveLength(1);
    store().setItems(store().undo()!);
    expect(effectiveTarieven(store().schedule)).toEqual(rates);
    store().setItems(store().redo()!);
    expect(effectiveTarieven(store().schedule).A).toBe(rates.A + 10);
  });
  it('brings a removed variant back on the screen with undo, and leaves one that is gone', async () => {
    store().setSchedule({ branchesEnabled: true, branches: [{ id: 'main', name: 'main', parentId: null }, { id: 'b', name: 'B', parentId: 'main' }], activeBranchId: 'b' });
    as('row.remove', () => store().removeBranch('b'));
    await execute('row.remove', { ids: ['x'] });
    expect(store().schedule.activeBranchId).toBeUndefined();
    store().setItems(store().undo()!);
    expect(store().schedule).toMatchObject({ activeBranchId: 'b', branches: [{ id: 'main' }, { id: 'b' }] });
    store().setItems(store().redo()!);
    expect(store().schedule.activeBranchId).toBeUndefined();

    as('row.remove', () => store().addBranch('C', 'main', 'c'));
    await execute('row.remove', { ids: ['x'] });
    store().setActiveBranch('c');
    store().setItems(store().undo()!);
    expect(store().schedule.activeBranchId).toBeUndefined();
  });
  it('leaves no trace of a change that changes nothing', async () => {
    store().recalculate();
    const before = store();
    as('project.recalculate', () => { store().pushHistory(store().items, 'own'); store().recalculate(); store().setSchedule({}); store().updateDocument(store().activeDocumentId, { isModified: true }); });
    expect((await execute('project.recalculate')).changed).toBe(false);
    expect(store().items).toBe(before.items);
    expect(store().undoStack).toBe(before.undoStack);
    expect(modified()).toBe(false);
  });
  it('takes the mark for unsaved work off again after a command that waited and changed nothing', async () => {
    as('row.remove', async () => { await Promise.resolve(); store().updateDocument(store().activeDocumentId!, { isModified: true }); });
    expect((await execute('row.remove', { ids: ['x'] })).changed).toBe(false);
    expect(modified()).toBe(false);
  });
  it('does not take the work of the person for that of a command outside the estimate', async () => {
    as('library.rename', async () => { await Promise.resolve(); });
    const running = execute('library.rename', { id: 'a', name: 'b' });
    store().addChapter(null);
    const steps = store().undoStack;
    expect((await running).changed).toBe(false);
    expect(store().undoStack).toBe(steps);
  });
  it('puts everything back when a command fails halfway', async () => {
    const before = store();
    as('row.remove', () => { store().addChapter(null); store().setGridZoom(150); throw new Error('no such row.'); });
    expect(await refused('row.remove', { ids: ['x'] })).toBe('row.remove: no such row.');
    expect(store()).toBe(before);
  });
  it('leaves the work of the person alone when a command that waited fails', async () => {
    as('row.remove', async () => { await Promise.resolve(); throw new Error('row.remove: too late.'); });
    const running = execute('row.remove', { ids: ['x'] });
    const chapter = store().addChapter(null);
    await expect(running).rejects.toThrow(/^row\.remove: too late\.$/);
    expect(store().items.some(item => item.id === chapter)).toBe(true);
  });
  it('gives a new estimate no undo step', async () => {
    as('file.new', () => { store().addDocument({ id: 'new', filePath: null, fileName: 'new', isModified: false }); });
    expect((await execute('file.new')).changed).toBe(true);
    expect(store().activeDocumentId).toBe('new');
    expect(store().undoStack).toHaveLength(0);
    expect(modified()).toBe(false);
  });
  it('refuses what needs the desktop in a browser', async () => {
    await expect(execute('report.savePdf', { path: 'a.pdf' }, { browser: true })).rejects.toThrow('only in the desktop app');
  });

  describe('several commands', () => {
    beforeEach(() => {
      as('row.remove', ({ ids }: { ids: string[] }) => { if (ids[0] === 'bad') throw new Error('no such row.'); return { id: store().addChapter(null) }; });
    });
    const remove = (id: string) => ({ command: 'row.remove', params: { ids: [id] } });
    it('gives the results in order', async () => {
      const results = await executeAll([remove('a'), { command: 'workspace.listLayouts' }, remove('b')]) as { id?: string }[];
      expect(results).toHaveLength(3);
      expect(store().items.filter(item => item.id === results[0].id || item.id === results[2].id)).toHaveLength(2);
    });
    it('checks all of them before the first one runs', async () => {
      const { items } = store();
      await expect(executeAll([remove('a'), { command: 'edit.undoo' }])).rejects.toThrow('Nothing was run. Command 2: Unknown command edit.undoo.');
      await expect(executeAll([remove('a'), { command: 'row.remove', params: {} }])).rejects.toThrow('Nothing was run. Command 2: row.remove: ids is required.');
      await expect(executeAll([remove('a'), { command: 'report.savePdf', params: { path: 'a.pdf' } }], { browser: true })).rejects.toThrow('Nothing was run. Command 2: ');
      expect(store().items).toBe(items);
      await expect(executeAll([{ command: 'row.remove', params: {} }])).rejects.toThrow(/^row\.remove: ids is required\.$/);
    });
    it('starts no next command when another estimate came to the front or it takes too long', async () => {
      const first = store().activeDocumentId!;
      store().addDocument({ id: 'second', filePath: null, fileName: 'second', isModified: false });
      as('row.show', async () => { await Promise.resolve(); });
      const show = { command: 'row.show', params: { id: 'a' } };
      const running = executeAll([show, remove('a')]);
      store().setActiveDocument(first);
      await expect(running).rejects.toThrow(/^Command 2: not run, because another estimate came to the front\. The 1 before it did run and stay; /);
      expect(await executeAll([{ command: 'file.activate', params: { id: 'second' } }, show])).toHaveLength(2);
      const now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
      as('row.show', () => { clock.mockReturnValue(now + 61000); });
      const rows = store().items;
      await expect(executeAll([show, remove('a')])).rejects.toThrow('Command 2: not run, because those before it took too long.');
      clock.mockRestore();
      expect(store().items).toBe(rows);
    });
    it('stops at the first failure and says what did run', async () => {
      const rows = store().items.length;
      const error = await executeAll([remove('a'), remove('bad'), remove('b')]).then(() => '', (e: Error) => e.message);
      expect(error).toMatch(/^Command 2: row\.remove: no such row\. The 1 before it did run and stay; nothing after it was run\. Their results: \[\{"id":"/);
      expect(store().items).toHaveLength(rows + 1);
      await expect(executeAll([remove('bad'), remove('a')])).rejects.toThrow('Command 1: row.remove: no such row. Nothing after it was run.');
      await expect(executeAll([remove('bad')])).rejects.toThrow(/^row\.remove: no such row\.$/);
      expect(store().items).toHaveLength(rows + 1);
    });
  });
});
