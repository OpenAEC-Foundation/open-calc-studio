import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { createSiteAppTools, installSiteAppTools } from '@/services/mcp/siteAppTools';
import { createDefaultItems } from '@/data/defaultBudget';
import { executeDesktopCommand } from '@/services/mcp/desktopCommand';
import { zodFromSchema, calcToolNames, registerCalcTools } from '../../mcp-server/src/calcTools';
import definitions from '@/services/mcp/siteAppTools.json';
import { handlers } from '@/commands/handlers';
import { commands } from '@/commands/list';

const initial = useAppStore.getState();
const app = createSiteAppTools();
beforeEach(() => { useAppStore.setState(initial, true); });
function open() { useAppStore.getState().addDocument({ id: 'doc', filePath: null, fileName: 'Test', isModified: false, items: createDefaultItems() }); }

describe('site app tools', () => {
  it('installs on the window with its definitions and refuses unknown tools', async () => {
    const target: Parameters<typeof installSiteAppTools>[0] = {};
    installSiteAppTools(target);
    expect(await target.__OPDS_APP__!.tools()).toContain('calc_preview');
    expect((await app.definitions()).every(def => def.description && def.inputSchema)).toBe(true);
    await expect(app.run('calc_nope')).rejects.toThrow('onbekende_tool');
  });
  it('reports no document and creates a new estimate', async () => {
    expect(await app.run('calc_get_budget_summary')).toEqual({ documents: [], activeDocumentId: null });
    await expect(app.run('calc_create_budget_structure', { chapters: [{ description: 'X' }] })).rejects.toThrow('calc_new_budget');
    const made = await app.run('calc_new_budget', { fileName: 'Aanbouw' }) as { fileName: string };
    expect(made.fileName).toBe('Aanbouw');
    expect(useAppStore.getState().documents.map(doc => doc.fileName)).toEqual(['Aanbouw']);
  });
  it('builds a structure in one undo step and recalculates the totals', async () => {
    open();
    const undoBefore = useAppStore.getState().undoStack.length;
    const out = await app.run('calc_create_budget_structure', { chapters: [
      { code: '21', description: 'Fundering', posts: [
        { description: 'Betonwerk', quantity: 1, unit: 'post', rules: [
          { description: 'Beton C30', quantity: 12, unit: 'm3', normUnitPrice: 145, resourceType: 'materiaal' },
          { description: 'Storten', quantity: 8, unit: 'uur', tariefGroep: 'B' },
        ] },
        { description: 'Grondwerk', rules: [{ description: 'Ontgraven', quantity: 30, unit: 'm3', normUnitPrice: 12 }] },
      ] },
      { code: '22', description: 'Ruwbouw' },
    ] }) as { chapters: number; posts: number; rules: number; grandTotal: number };
    expect(out).toMatchObject({ chapters: 2, posts: 2, rules: 3 });
    const state = useAppStore.getState();
    expect(state.undoStack.length).toBe(undoBefore + 1);
    expect(state.documents[0].isModified).toBe(true);
    const beton = state.items.find(item => item.description === 'Beton C30')!;
    expect(beton.total).toBeCloseTo(12 * 145);
    const uren = state.items.find(item => item.description === 'Storten')!;
    expect(uren.total).toBeCloseTo(8 * 43);
    const fundering = state.items.find(item => item.description === 'Fundering')!;
    expect(fundering.total).toBeCloseTo(12 * 145 + 8 * 43 + 30 * 12);
    expect(out.grandTotal).toBeGreaterThan(fundering.total);
    const betonwerk = state.items.find(item => item.description === 'Betonwerk')!;
    expect(beton.nr.startsWith(betonwerk.nr + '.')).toBe(true);
    await app.run('calc_undo');
    expect(useAppStore.getState().items.some(item => item.description === 'Fundering')).toBe(false);
  });
  it('reads rows with filters, limit and without empty columns', async () => {
    open();
    await app.run('calc_create_budget_structure', { chapters: [{ description: 'Fundering', posts: [{ description: 'Beton', rules: [{ description: 'Beton C30', quantity: 2, unit: 'm3', normUnitPrice: 100 }] }] }] });
    const found = await app.run('calc_get_items', { search: 'c30' }) as { total: number; items: Record<string, unknown>[] };
    expect(found.total).toBe(1);
    expect(found.items[0]).toMatchObject({ description: 'Beton C30', total: 200, rowType: 'regel' });
    expect(found.items[0]).not.toHaveProperty('materialPrice');
    const paged = await app.run('calc_get_items', { limit: 1, offset: 1 }) as { total: number; offset: number; items: unknown[] };
    expect(paged.items).toHaveLength(1);
    const summary = await app.run('calc_get_budget_summary') as { chapters: { description: string }[]; breakdown: object };
    expect(summary.chapters.map(chapter => chapter.description)).toContain('Fundering');
    expect(summary.breakdown).toHaveProperty('aanneemsomAfgerond');
  });
  it('previews without changing, and applies on request', async () => {
    open();
    await app.run('calc_create_budget_structure', { chapters: [{ description: 'Fundering', posts: [{ description: 'Beton', rules: [{ description: 'Beton C30', quantity: 2, unit: 'm3', normUnitPrice: 100 }] }] }] });
    const row = () => useAppStore.getState().items.find(item => item.description === 'Beton C30')!;
    const nr = row().nr;
    const shown = await app.run('calc_preview', { actions: [{ type: 'update', nr, veld: 'aantal', waarde: 5 }] }) as { applied: boolean; proposalId: string; changes: { total: number }[] };
    expect(shown.applied).toBe(false);
    expect(row().quantity).toBe(2);
    expect(shown.changes[0].total).toBe(500);
    await app.run('calc_apply', { proposalId: shown.proposalId });
    expect(row().quantity).toBe(5);
    const direct = await app.run('calc_preview', { actions: [{ type: 'update', nr, veld: 'aantal', waarde: 7 }], apply: true }) as { applied: boolean };
    expect(direct.applied).toBe(true);
    expect(row().quantity).toBe(7);
    const wrong = await app.run('calc_preview', { actions: [{ type: 'verwijder', nr: '99.99' }], apply: true }) as { applied: boolean; errors: string[] };
    expect(wrong.applied).toBe(false);
    expect(wrong.errors.length).toBeGreaterThan(0);
  });
  it('checks the arguments against the schema', async () => {
    await expect(app.run('calc_get_items', { onbekend: 1 })).rejects.toThrow('unknown field');
    await expect(app.run('calc_preview', {})).rejects.toThrow('required');
  });
  it('lists the catalogue in small pieces and hides what needs the desktop', async () => {
    const groups = await app.run('calc_list_actions') as { groups: Record<string, number> };
    expect(groups.groups.CostItems).toBeGreaterThan(0);
    expect(groups.groups.Accounts).toBeUndefined();
    const found = await app.run('calc_list_actions', { search: 'subsheet cell' }) as { actions: { name: string }[] };
    expect(found.actions.map(action => action.name)).toContain('setSubSheetCell');
    const one = await app.run('calc_list_actions', { action: 'setSubSheetCell' }) as { parameters: unknown[] };
    expect(one.parameters.length).toBe(3);
    await expect(app.run('calc_list_actions', { action: 'export.pdf' })).rejects.toThrow('niet_in_browser');
  });
  it('runs store actions and refuses desktop-only ones', async () => {
    open();
    const sheet = await app.run('calc_action', { action: 'addSubSheet', params: { name: 'Hoeveelheden' } }) as { result: string };
    await app.run('calc_action', { action: 'setSubSheetCell', params: { sheetId: sheet.result, cellRef: 'A1', value: '3' } });
    expect(useAppStore.getState().subSheets[0].cells.A1.value).toBe('3');
    for (const action of ['file.export', 'export.pdf', 'recovery.list', 'workspace.openSecondScreen']) {
      await expect(app.run('calc_action', { action })).rejects.toThrow('niet_in_browser');
    }
  });
  it('refuses an answer that would flood the model', async () => {
    open();
    const many = Array.from({ length: 2000 }, (_, index) => ({ ...createDefaultItems()[0], id: String(index), description: 'x'.repeat(100) }));
    useAppStore.setState({ items: many });
    await expect(app.run('calc_action', { action: 'getState' })).rejects.toThrow('te_groot');
    expect(await app.run('calc_get_items', { limit: 10 })).toHaveProperty('total', 2000);
  });
});

describe('the commands (#236)', () => {
  const desktop = createSiteAppTools({ desktop: true });
  type List = { names: string[]; commands: { id: string; params?: object }[] };
  const own = { ...handlers };
  afterEach(() => { Object.assign(handlers, own); });
  it('lists them, on the site without those that need the desktop', async () => {
    const needDesktop = commands.filter(command => command.desktopOnly).length;
    expect(needDesktop).toBeGreaterThan(0);
    expect((await desktop.run('calc_command_search') as List).names).toHaveLength(commands.length);
    expect((await app.run('calc_command_search') as List).names).toHaveLength(commands.length - needDesktop);
    await expect(app.run('calc_command_search', { search: 'row', max: 0 })).rejects.toThrow();
    const found = await app.run('calc_command_search', { search: 'row.add' }) as List;
    expect(found.commands[0]).toMatchObject({ id: 'row.add', params: { type: 'object' } });
  });
  it('keeps calc_command_list compatible and applies the same browser boundary', async () => {
    const legacy = await desktop.run('calc_command_list') as { total: number; commands: { id: string; description: string }[] };
    expect(legacy.total).toBe(commands.length);
    expect(legacy.commands[0]).toHaveProperty('description');
    const hosted = await app.run('calc_command_list') as typeof legacy;
    expect(hosted.total).toBe(commands.filter(command => !command.desktopOnly).length);
    expect(hosted.commands.some(command => command.id === 'report.savePdf')).toBe(false);
    const found = await desktop.run('calc_command_list', { search: 'report.savePdf' }) as List;
    expect(found.commands[0]).toMatchObject({ id: 'report.savePdf', params: { type: 'object' } });
  });
  it('runs them in order and refuses a wrong list before anything runs', async () => {
    const { results } = await app.run('calc_command_run', { commands: [{ command: 'file.new', params: { name: 'Aanbouw' } }, { command: 'row.list' }] }) as { results: unknown[] };
    expect(results).toHaveLength(2);
    expect(useAppStore.getState().documents.map(doc => doc.fileName)).toEqual(['Aanbouw']);
    await expect(app.run('calc_command_run', { commands: [{ command: 'file.new' }, { command: 'row.nope' }] })).rejects.toThrow('Nothing was run. Command 2');
    await expect(app.run('calc_command_run', { commands: [] })).rejects.toThrow('must not be empty');
    await expect(app.run('calc_command_run', { commands: [{ command: 'file.new', param: {} }] })).rejects.toThrow('unknown field');
    await expect(app.run('calc_command_run', { commands: [{ command: 'report.savePdf', params: { path: 'a.pdf' } }] })).rejects.toThrow('only in the desktop app');
    expect(useAppStore.getState().documents).toHaveLength(1);
  });
  it('says that a command did run when its answer is too long, instead of an error', async () => {
    open();
    handlers['row.list'] = () => ({ rows: 'x'.repeat(40000) });
    const long = { command: 'row.list' }, short = { command: 'row.get', params: { id: 'a' } };
    handlers['row.get'] = () => 'short';
    const { results } = await app.run('calc_command_run', { commands: [short, long, short] }) as { results: unknown[] };
    expect(results).toEqual(['short', { tooLong: expect.stringContaining('row.list did run') }, 'short']);
    const many = await app.run('calc_command_run', { commands: Array(500).fill(long) });
    expect(many).toEqual({ note: expect.stringContaining('All 500 commands did run') });
  });
});

describe('opaque host frame', () => {
  it('has no recovery journal', async () => {
    const { recoveryAvailable } = await import('@/services/file/recovery');
    expect(recoveryAvailable()).toBe(true);
    const origin = Object.getOwnPropertyDescriptor(window, 'origin');
    Object.defineProperty(window, 'origin', { configurable: true, value: 'null' });
    try { expect(recoveryAvailable()).toBe(false); }
    finally { if (origin) Object.defineProperty(window, 'origin', origin); else delete (window as { origin?: string }).origin; }
  });
});

describe('the same tools on the desktop (calc.tool)', () => {
  it('runs a calc_* tool through the desktop command boundary', async () => {
    expect(await executeDesktopCommand('calc.tool', { name: 'calc_get_budget_summary' })).toEqual({ documents: [], activeDocumentId: null });
    const made = await executeDesktopCommand('calc.tool', { name: 'calc_new_budget', args: { fileName: 'Desktop' } }) as { fileName: string };
    expect(made.fileName).toBe('Desktop');
    await expect(executeDesktopCommand('calc.tool', {})).rejects.toThrow('name is required');
    await expect(executeDesktopCommand('calc.tool', { name: 'calc_get_items', args: [] })).rejects.toThrow('args must be an object');
    await expect(executeDesktopCommand('calc.tool', { name: 'calc_nope' })).rejects.toThrow('onbekende_tool');
    await expect(executeDesktopCommand('calc.tool', { name: 'calc_get_items', args: { onbekend: 1 } })).rejects.toThrow('unknown field');
  });
  it('does not refuse desktop actions there, and never calls itself', async () => {
    const desktop = createSiteAppTools({ desktop: true });
    expect(await desktop.run('calc_list_actions', { action: 'export.pdf' })).toHaveProperty('action', 'export.pdf');
    const groups = await desktop.run('calc_list_actions') as { groups: Record<string, number> };
    expect(groups.groups.Accounts).toBeGreaterThan(0);
    for (const tools of [app, desktop]) {
      await expect(tools.run('calc_action', { action: 'calc.tool', params: { name: 'calc_undo' } })).rejects.toThrow('not an action');
    }
  });
});

describe('desktop MCP server', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('offers every calc_* tool with the parameters of mcp-tools.json', async () => {
    expect(calcToolNames).toEqual(definitions.tools.map(tool => tool.name));
    for (const tool of definitions.tools) zodFromSchema(tool.inputSchema as never);
    const preview = zodFromSchema(definitions.tools.find(tool => tool.name === 'calc_preview')!.inputSchema as never);
    expect(preview.safeParse({}).success).toBe(false);
    const items = zodFromSchema(definitions.tools.find(tool => tool.name === 'calc_get_items')!.inputSchema as never);
    expect(items.safeParse({ search: 'beton', limit: 5 }).success).toBe(true);
    expect(items.safeParse({ onbekend: 1 }).success).toBe(false);
  });
  it('keeps null and single-member schemas exact', () => {
    const value = zodFromSchema({ anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'null' }] } as never);
    expect(value.safeParse(null).success).toBe(true);
    expect(value.safeParse({ nested: true }).success).toBe(false);
    expect(zodFromSchema({ anyOf: [{ type: 'boolean' }] } as never).safeParse('x').success).toBe(false);
    expect(zodFromSchema({ enum: [1, 'a'] } as never).safeParse('a').success).toBe(true);
  });
  it('registers every tool and sends a call to the desktop as calc.tool', async () => {
    const registered: { name: string; description: string; shape: object; run: (args: object) => Promise<{ content: { text: string }[]; isError?: boolean }> }[] = [];
    const server = { tool: (name: string, description: string, shape: object, run: never) => { registered.push({ name, description, shape, run }); } };
    registerCalcTools(server as never);
    expect(registered.map(tool => tool.name)).toEqual(calcToolNames);
    expect(registered.find(tool => tool.name === 'calc_undo')!.shape).toEqual({});
    expect(Object.keys(registered.find(tool => tool.name === 'calc_get_items')!.shape)).toEqual(['parentId', 'rowType', 'search', 'limit', 'offset']);
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init.body)) });
      return { ok: true, json: async () => ({ success: true, result: { total: 0 } }) };
    });
    const answer = await registered.find(tool => tool.name === 'calc_get_items')!.run({ search: 'beton' });
    expect(JSON.parse(answer.content[0].text)).toEqual({ total: 0 });
    expect(calls).toEqual([{ url: 'http://127.0.0.1:9742/api/v1/command', body: { action: 'calc.tool', params: { name: 'calc_get_items', args: { search: 'beton' } } } }]);
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ success: false, error: 'onbekende_tool' }) }));
    const refused = await registered[0].run({});
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toBe('onbekende_tool');
  });
  it('gives the list of commands while the app is closed', async () => {
    const tools: Record<string, (args: object) => Promise<{ content: { text: string }[]; isError?: boolean }>> = {};
    registerCalcTools({ tool: (name: string, _description: string, _shape: object, run: never) => { tools[name] = run; } } as never);
    vi.stubGlobal('fetch', async () => { throw new Error('fetch failed'); });
    const list = await tools.calc_command_search({ search: 'report.savePdf' });
    expect(JSON.parse(list.content[0].text).commands[0].id).toBe('report.savePdf');
    const oldList = await tools.calc_command_list({ search: 'report.savePdf' });
    expect(JSON.parse(oldList.content[0].text)).toMatchObject({ total: 1, commands: [{ id: 'report.savePdf' }] });
    expect((await tools.calc_command_run({ commands: [{ command: 'row.list' }] })).isError).toBe(true);
  });
});

describe('second screen in a hosted frame', () => {
  it('is hidden only where it cannot work: a sandboxed frame without an origin', async () => {
    const { secondScreenAvailable, openCompanionWindow } = await import('@/services/workspaces/companion');
    expect(secondScreenAvailable()).toBe(true);
    // A site host on a normal origin (e.g. a Frappe page) keeps the second screen.
    const host = { open: async () => { throw Error('x'); }, save: async () => { throw Error('x'); }, list: async () => [], versions: async () => [] };
    (window as { openaecHost?: unknown }).openaecHost = host;
    try { expect(secondScreenAvailable()).toBe(true); }
    finally { delete (window as { openaecHost?: unknown }).openaecHost; }
    const origin = Object.getOwnPropertyDescriptor(window, 'origin');
    Object.defineProperty(window, 'origin', { configurable: true, value: 'null' });
    try {
      expect(secondScreenAvailable()).toBe(false);
      await expect(openCompanionWindow()).rejects.toThrow();
    } finally { if (origin) Object.defineProperty(window, 'origin', origin); else delete (window as { origin?: string }).origin; }
  });
});
