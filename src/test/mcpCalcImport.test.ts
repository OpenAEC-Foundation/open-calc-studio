// @vitest-environment node
// The standalone MCP server must give the amounts the app gives: same importers, only the chosen variant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const serverDir = resolve(process.cwd(), 'mcp-server');
// Same rule as knownbugsMcpServer176: needs mcp-server's own packages, which CI installs.
const skip = !existsSync(join(serverDir, 'node_modules', 'tsx')) && !process.env.CI;
let client: Client;
let tmp: string;

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: { text: string }[] };
  if (result.isError) throw new Error(result.content[0].text);
  return JSON.parse(result.content[0].text);
}

// A .calc file is an Access database, which nothing here can write; the server gets a reader with these tables.
const tables = {
  calculaties: [{ docnr: 1, calculatietitel: 'Shed', valuta: 'usd' }],
  tarieven: [{ tariefgroep: 'D', tarief: 80 }],
  data: [
    { recnr: 1, docnr: 1, groep: 1, paragraaf: 0, volgnr: 0, tabs: 0, rectype: 8, omschrijving: 'Groundwork' },
    { recnr: 2, docnr: 1, groep: 1, paragraaf: 0, volgnr: 1, tabs: 1, rectype: 0, omschrijving: 'Digging', eenheid: 'st', aantal: 1, prijs: 1000, kosteneh: 1000 },
    { recnr: 3, docnr: 1, groep: 1, paragraaf: 0, volgnr: 2, tabs: 1, rectype: 0, omschrijving: 'Hours D', eenheid: 'uur', aantal: 1, prijs: 0, norm: 1, tariefgroep: 'D', tarief: 80, kosteneh: 80 },
  ],
  staart: [['Uitvoeringskosten:', 0.06, 1], ['Algemene kosten:', 0.08, 2], ['Winst & risico:', 0.05, 2], ['Btw hoog:', 0.21, 64], ['Eigen toeslag:', 0.01, 2]]
    .map(([omschrijving, percentage, itemtype], i) => ({ volgnr: i + 1, itemtype, omschrijving, percentage })),
};

beforeAll(async () => {
  if (skip) return;
  tmp = mkdtempSync(join(tmpdir(), 'ocs-mcp-calc-'));
  const reader = join(tmp, 'reader.mjs');
  writeFileSync(reader, `const T = ${JSON.stringify(tables)};
export default class { getTableNames() { return Object.keys(T); } getTable(name) { return { getData: () => T[name] ?? [] }; } }`);
  const hooks = join(tmp, 'hooks.mjs');
  writeFileSync(hooks, `import { registerHooks } from 'node:module';
registerHooks({ resolve: (name, context, next) => (name === 'mdb-reader' ? { url: ${JSON.stringify(pathToFileURL(reader).href)}, format: 'module', shortCircuit: true } : next(name, context)) });`);
  client = new Client({ name: 'mcp-calc-import', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ['--import', 'tsx', '--import', pathToFileURL(hooks).href, 'src/index.ts'], cwd: serverDir, stderr: 'pipe',
    env: { ...process.env, OCS_DISABLE_BRIDGE: '1' } as Record<string, string>,
  }));
}, 60000);
afterAll(async () => {
  await client?.close();
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

describe.skipIf(skip)('MCP amounts are those of the app', () => {
  it('.calc: the markups, own hourly wage and currency of the file', async () => {
    const file = join(tmp, 'shed.calc');
    writeFileSync(file, 'x');
    const opened = await call('open_budget', { filePath: file });
    // An unknown markup is not dropped in silence.
    expect(opened.warnings.join()).toContain('Eigen toeslag');
    const { staartItems, breakdown } = await call('get_staart');
    expect(staartItems.filter((i: { percentage: number | null }) => i.percentage).map((i: { rowType: string; percentage: number }) => [i.rowType, i.percentage]))
      .toEqual([['staart_ukk', 6], ['staart_ak', 8], ['staart_wr', 5], ['staart_btw_laag', 9], ['staart_btw', 21]]);
    expect(breakdown.kostprijs).toBeCloseTo(1080, 2);
    // 1080 x 1.06 x 1.08 x 1.05
    expect(breakdown.aanneemsomAfgerond - breakdown.btwAmount).toBeCloseTo(1298.20, 2);
    expect((await call('get_project_info')).schedule.currency).toBe('USD');
  });

  it('.xtb: the markups that are not in the file are at 0 %, with tax', async () => {
    await call('open_budget', { filePath: resolve(process.cwd(), 'test/fixtures/import-formats/06-xtb-ibis.xtb') });
    const { staartItems, breakdown } = await call('get_staart');
    expect(staartItems.filter((i: { percentage: number | null }) => i.percentage).map((i: { rowType: string; percentage: number }) => [i.rowType, i.percentage]))
      .toEqual([['staart_btw_laag', 9], ['staart_btw', 21]]);
    expect(breakdown.kostprijs).toBeGreaterThan(0);
    expect(breakdown.aanneemsomAfgerond - breakdown.btwAmount).toBeCloseTo(breakdown.kostprijs, 2);
  });

  it('totals and rows of the chosen variant only', async () => {
    const project = JSON.parse(readFileSync(resolve(process.cwd(), 'public/data/voorbeeld.ifcCalc'), 'utf8'));
    const chapter = project.items.find((i: { rowType: string }) => i.rowType === 'chapter');
    const row = (id: string, parentId: string | null, rowType: string, price: number | null, branchId?: string) =>
      ({ ...chapter, id, parentId, rowType, branchId, depth: parentId ? 1 : 0, description: id, quantity: 1, materialPrice: price, unitPrice: 0, total: 0 });
    project.items = [row('chapter', null, 'chapter', null), row('basis', 'chapter', 'begrotingspost', 100), row('option', 'chapter', 'begrotingspost', 40, 'opt')];
    Object.assign(project.schedule, { branchesEnabled: true, activeBranchId: 'main',
      branches: [{ id: 'main', name: 'main', parentId: null }, { id: 'opt', name: 'Option', parentId: 'main' }] });
    const file = join(tmp, 'variants.ifcCalc');
    writeFileSync(file, JSON.stringify(project));

    expect(await call('open_budget', { filePath: file })).toMatchObject({ kostprijs: 100, chapters: [{ total: 100 }] });
    expect(await call('get_budget_summary')).toMatchObject({ breakdown: { kostprijs: 100 }, chapters: [{ total: 100 }] });
    expect(await call('recalculate')).toMatchObject({ kostprijs: 100 });
    expect((await call('get_items', { parentId: 'chapter' })).items.map((i: { id: string }) => i.id)).toEqual(['basis']);
    await call('set_active_branch', { id: 'opt' });
    expect((await call('get_staart')).breakdown.kostprijs).toBe(140);
    // Nothing of the other variant is lost in the file.
    await call('set_active_branch', { id: 'main' });
    await call('save_budget');
    expect(JSON.parse(readFileSync(file, 'utf8')).items.map((i: { id: string }) => i.id)).toEqual(expect.arrayContaining(['basis', 'option']));
  });

  it('import_uittrekstaat reads a thousands separator', async () => {
    const { items } = await call('import_uittrekstaat', { sectionTitle: 'Areas', data: 'Floor\t1.234,5\tm2\n\nWall\t12.5\tm2\n\nRoof\t2,75\tm2' });
    expect(items.map((i: { quantity: number }) => i.quantity)).toEqual([1234.5, 12.5, 2.75]);
  });
});
