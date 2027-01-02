// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { applyTypedCellValues } from '@/state/slices/subSheetSlice';

// Knownbug 303: de losse MCP-server las celwaarden anders dan de app.
const serverDir = resolve(process.cwd(), 'mcp-server');
const sample = resolve(process.cwd(), 'public/data/voorbeeld.ifcCalc');
// Zie knownbugsMcpServer176: lokaal zonder mcp-server/node_modules overslaan, in CI niet.
const skip = !existsSync(join(serverDir, 'node_modules', 'tsx')) && !process.env.CI;
let client: Client;
let tmp: string;

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: { text: string }[] };
  if (result.isError) throw new Error(`${name}: ${result.content[0].text}`);
  return JSON.parse(result.content[0].text);
}

beforeAll(async () => {
  if (skip) return;
  tmp = mkdtempSync(join(tmpdir(), 'ocs-kb-mcp303-'));
  client = new Client({ name: 'knownbugs-mcp-303', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ['--import', 'tsx', 'src/index.ts'], cwd: serverDir, stderr: 'pipe',
    env: { ...process.env, OCS_DISABLE_BRIDGE: '1' } as Record<string, string>,
  }));
}, 60000);
afterAll(async () => {
  await client?.close();
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

describe('applyTypedCellValues (gedeeld door app en MCP-server)', () => {
  it('leest getallen in de getalnotatie, rekent formules door en houdt de opmaak', () => {
    const cells = applyTypedCellValues({ A1: { value: '1', computed: 1, bold: true } }, { A1: '6,66', A2: '1.234,56', A3: '=A1+A2' });
    expect(cells.A1).toEqual({ value: '6,66', computed: 6.66, bold: true });
    expect(cells.A2.computed).toBe(1234.56);
    expect(cells.A3.computed).toBeCloseTo(1241.22, 6);
  });
});

describe.skipIf(skip)('standalone MCP server: celwaarden zoals de app (knownbug 303)', () => {
  it('set_cell leest 6,66 en 1.234,56 als getal en rekent een formule uit', async () => {
    const file = join(tmp, 'cells.ifcCalc');
    copyFileSync(sample, file);
    await call('open_budget', { filePath: file });
    const { id } = await call('add_sheet', { name: 'Getallen' });
    await call('set_cell', { sheetId: id, ref: 'A1', value: '6,66' });
    await call('set_cell', { sheetId: id, ref: 'A2', value: '1.234,56' });
    await call('set_cell', { sheetId: id, ref: 'A3', value: '=A1+A2' });
    expect((await call('get_cell', { sheetId: id, ref: 'A1' })).computed).toBe(6.66);
    expect((await call('get_cell', { sheetId: id, ref: 'A2' })).computed).toBe(1234.56);
    expect((await call('get_cell', { sheetId: id, ref: 'A3' })).computed).toBeCloseTo(1241.22, 6);
    // Een formule volgt een latere wijziging van de cel waar ze naar verwijst.
    await call('set_cell', { sheetId: id, ref: 'A1', value: '10' });
    expect((await call('get_cell', { sheetId: id, ref: 'A3' })).computed).toBeCloseTo(1244.56, 6);
  }, 60000);

  it('raadt niet wat 1,250 is als de notatie van de app niet bekend is', async () => {
    const { id } = await call('add_sheet', { name: 'Twijfel' });
    await expect(call('set_cell', { sheetId: id, ref: 'A1', value: '1,250' })).rejects.toThrow('decimalSign');
    expect((await call('get_cell', { sheetId: id, ref: 'A1' })).value).toBeNull();
    await call('set_cell', { sheetId: id, ref: 'A1', value: '1,250', decimalSign: '.' });
    expect((await call('get_cell', { sheetId: id, ref: 'A1' })).computed).toBe(1250);
  }, 60000);

  it('set_cells_batch gebruikt dezelfde regels', async () => {
    const { id } = await call('add_sheet', { name: 'Batch' });
    await call('set_cells_batch', { sheetId: id, cells: [
      { ref: 'b1', value: '2,5' }, { ref: 'B2', value: '4' }, { ref: 'B3', value: '=B1*B2' }, { ref: 'B4', value: 'tekst' },
    ] });
    expect((await call('get_cell', { sheetId: id, ref: 'B1' })).computed).toBe(2.5);
    expect((await call('get_cell', { sheetId: id, ref: 'B3' })).computed).toBe(10);
    expect((await call('get_cell', { sheetId: id, ref: 'B4' })).computed).toBeNull();
  }, 60000);
});
