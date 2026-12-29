// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// The separate MCP server gives an import the same markups, tax and rounding as the app (after #330).
const serverDir = resolve(process.cwd(), 'mcp-server');
const fixture = (name: string) => resolve(process.cwd(), 'src/test/fixtures/imports', name);
// See knownbugsMcpServer176: skipped locally without mcp-server/node_modules, not in CI.
const skip = !existsSync(join(serverDir, 'node_modules', 'tsx')) && !process.env.CI;
let client: Client;

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: { text: string }[] };
  if (result.isError) throw new Error(`${name}: ${result.content[0].text}`);
  return JSON.parse(result.content[0].text);
}
const tail = async () => {
  const read = await client.readResource({ uri: 'budget://items' }) as { contents: { text: string }[] };
  return (JSON.parse(read.contents[0].text) as { rowType: string; staartPercentage?: number | null; total: number }[]).filter(i => i.rowType.startsWith('staart_'));
};
const CUF = '<Calculatie><Naam>Test</Naam><Hoofdstuk code="1" omschrijving="Ruwbouw"><Post code="1.1" omschrijving="Beton"><Hoeveelheid>2</Hoeveelheid><Eenheid>m3</Eenheid><Prijs>50</Prijs></Post></Hoofdstuk>'
  + '<Staart><Opslag type="winst"><Omschrijving>Winst</Omschrijving><Percentage>10</Percentage></Opslag><Opslag type="btw"><Omschrijving>Btw</Omschrijving><Percentage>21</Percentage></Opslag></Staart></Calculatie>';

beforeEach(async () => {
  if (skip) return;
  client = new Client({ name: 'import-tail', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ['--import', 'tsx', 'src/index.ts'], cwd: serverDir, stderr: 'pipe',
    env: { ...process.env, OCS_DISABLE_BRIDGE: '1', TZ: 'Europe/Brussels' } as Record<string, string>,
  }));
}, 60000);
afterEach(async () => { await client?.close(); });

describe.skipIf(skip)('MCP server: markups after an import', () => {
  it('open_budget: a RAW file gets markups at 0 %, Dutch tax and rounding, with a notice', async () => {
    const opened = await call('open_budget', { filePath: fixture('sample.rsx') });
    const rows = await tail();
    expect(rows.filter(i => !/btw|afronding/.test(i.rowType)).every(i => i.staartPercentage === 0)).toBe(true);
    expect(rows.map(i => i.rowType)).toContain('staart_afronding');
    expect(opened.warnings.join(' ')).toMatch(/no markups.*21 % added/);
    expect(opened.grandTotal).toBeCloseTo(opened.kostprijs * 1.21, 2);
  }, 30000);

  it('import_excel_csv: a new budget gets the rows once, a second import does not add more', async () => {
    const csvContent = 'Code;Omschrijving;Eenheid;Aantal;Prijs\n01;Beton;m3;2;50\n';
    const first = await call('import_excel_csv', { csvContent });
    expect(first.importedCount).toBe(1);
    const rows = await tail();
    expect(rows.filter(i => i.rowType === 'staart_btw')).toHaveLength(1);
    await call('import_excel_csv', { csvContent });
    expect(await tail()).toHaveLength(rows.length);
  }, 30000);

  it('CUF: markups of the file count, and do not come twice', async () => {
    const first = await call('import_cuf_xml', { xmlContent: CUF });
    expect(first.warnings.join(' ')).not.toContain('no markups');
    const once = (await tail()).map(i => i.rowType);
    expect(once).toEqual(['staart_winst', 'staart_btw', 'staart_afronding']);
    expect((await tail())[0].staartPercentage).toBe(10);
    await call('import_cuf_xml', { xmlContent: CUF });
    expect((await tail()).map(i => i.rowType)).toEqual(once);
  }, 30000);

  it('a broken file leaves nothing behind: the next import is a new budget again', async () => {
    await expect(call('import_cuf_xml', { xmlContent: 'no xml' })).rejects.toThrow();
    const next = await call('import_excel_csv', { csvContent: 'Omschrijving;Aantal;Prijs\nBeton;2;50\n' });
    expect(next.warnings.join(' ')).toContain('no markups');
    expect((await tail()).length).toBeGreaterThan(2);
  }, 30000);

  it('leaves an own estimate without markups as it is', async () => {
    const { writeFileSync, mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'ocs-tail-'));
    try {
      const project = JSON.parse(readFileSync(resolve(process.cwd(), 'public/data/voorbeeld.ifcCalc'), 'utf8'));
      project.items = project.items.filter((i: { rowType: string }) => !i.rowType.startsWith('staart_'));
      project.version = '2.2.0';
      const path = join(dir, 'own.ifcCalc');
      writeFileSync(path, JSON.stringify(project));
      await call('open_budget', { filePath: path });
      expect(await tail()).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 30000);
});
