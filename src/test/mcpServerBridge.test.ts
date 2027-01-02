// @vitest-environment node
// The MCP server names the tab its budget is in, and passes a refusal of the app on to its client.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';

const serverDir = resolve(process.cwd(), 'mcp-server');
const sample = resolve(process.cwd(), 'public/data/voorbeeld.ifcCalc');
// Same rule as knownbugsMcpServer176: needs mcp-server's own packages, which CI installs.
const skip = !existsSync(join(serverDir, 'node_modules', 'tsx')) && !process.env.CI;

type Change = { action: string; data: Record<string, unknown>; documentId?: string };
type Row = { description: string };
let client: Client;
let http: Server;
let socket: { address(): AddressInfo; close(): void; once(event: string, done: () => void): void };
let received: Change[] = [];
let refusal: string | null = null;
let decimalSign: string | null = null;

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: { text: string }[] };
  if (result.isError) throw new Error(result.content[0].text);
  return JSON.parse(result.content[0].text);
}

beforeAll(async () => {
  if (skip) return;
  // A stand-in for the desktop app: the WebSocket shows that it runs, the command endpoint takes the changes.
  const { WebSocketServer } = createRequire(join(serverDir, 'package.json'))('ws');
  socket = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise<void>((done) => socket.once('listening', done));
  const connected = new Promise<void>((done) => socket.once('connection', done));
  http = createServer((request, response) => {
    let body = '';
    request.on('data', (part) => { body += part; });
    request.on('end', () => {
      const { action, params } = JSON.parse(body) as { action: string; params: Change };
      if (action === 'mcp.decimalSign') {
        // An app from before knownbug 303 does not know this action.
        response.writeHead(decimalSign ? 200 : 500, { 'content-type': 'application/json' });
        response.end(JSON.stringify(decimalSign ? { success: true, result: decimalSign } : { error: 'Unknown action: mcp.decimalSign' }));
        return;
      }
      expect(action).toBe('mcp.mutate');
      if (!refusal) received.push(params);
      response.writeHead(refusal ? 500 : 200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(refusal ? { error: refusal } : { success: true, result: null }));
    });
  });
  await new Promise<void>((done) => http.listen(0, '127.0.0.1', done));
  client = new Client({ name: 'mcp-bridge', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ['--import', 'tsx', 'src/index.ts'], cwd: serverDir, stderr: 'pipe',
    env: { ...process.env, OCS_DISABLE_BRIDGE: '0', OCS_BRIDGE_PORT: String(socket.address().port),
      OCS_DESKTOP_API_URL: `http://127.0.0.1:${(http.address() as AddressInfo).port}` } as Record<string, string>,
  }));
  await connected;
}, 60000);
afterAll(async () => {
  await client?.close();
  socket?.close();
  http?.close();
});
beforeEach(() => { received = []; refusal = null; decimalSign = null; });

describe.skipIf(skip)('MCP server and the running app', () => {
  it('an import without an open budget gets a tab of its own', async () => {
    await call('import_excel_csv', { csvContent: 'description;quantity;unit price\nConcrete;2;10' });
    // One message with the rows and the project fields (it was an empty tab, then the rows): the app
    // needs the country and currency too, and the markups the import got.
    expect(received.map((c) => c.action)).toEqual(['open_budget']);
    expect(received[0].documentId).toBeTruthy();
    const { items, schedule } = received[0].data as { items: { rowType: string; description: string }[]; schedule: { currency: string } };
    expect(items.map((i) => i.description)).toContain('Concrete');
    expect(items.some((i) => i.rowType === 'staart_btw')).toBe(true);
    expect(schedule.currency).toMatch(/^[A-Z]{3}$/);
    // The next import adds rows to that same tab.
    await call('import_excel_csv', { csvContent: 'description;quantity;unit price\nSteel;1;5' });
    expect(received[1]).toMatchObject({ action: 'set_items', documentId: received[0].documentId });
  });

  it('names the opened budget in every change', async () => {
    expect(await call('open_budget', { filePath: sample })).toMatchObject({ openInApp: true });
    await call('add_chapter', { description: 'New' });
    await call('add_sheet', { name: 'S' });
    const { documentId } = received[0];
    expect(received.map((c) => c.documentId)).toEqual([documentId, documentId, documentId]);
    expect((await call('list_documents')).documents.map((d: { id: string }) => d.id)).toContain(documentId);
  });

  it('sends only the project fields that were changed', async () => {
    await call('open_budget', { filePath: sample });
    received = [];
    await call('update_schedule', { projectName: 'Shed' });
    expect(received.find((c) => c.action === 'update_schedule')?.data).toEqual({ projectName: 'Shed' });
  });

  it('reads cell values in the number notation of the app (knownbug 303)', async () => {
    await call('open_budget', { filePath: sample });
    const { id } = await call('add_sheet', { name: 'Notation' });
    for (const [sign, computed] of [['.', 1250], [',', 1.25]] as const) {
      decimalSign = sign;
      const ref = sign === '.' ? 'A1' : 'A2';
      await call('set_cell', { sheetId: id, ref, value: '1,250' });
      expect((await call('get_cell', { sheetId: id, ref })).computed).toBe(computed);
    }
    decimalSign = null;
    received = [];
    await expect(call('set_cells_batch', { sheetId: id, cells: [{ ref: 'A3', value: '1,250' }] })).rejects.toThrow('does not say how it reads numbers');
    expect(received).toEqual([]);
  });

  it('reports a refusal and does not keep the refused change', async () => {
    await call('open_budget', { filePath: sample });
    refusal = 'not the tab in front';
    await expect(call('add_chapter', { description: 'Refused' })).rejects.toThrow('not the tab in front');
    await expect(call('add_sheet', { name: 'Refused' })).rejects.toThrow('not the tab in front');
    refusal = null;
    await call('add_chapter', { description: 'Accepted' });
    const rows = received[received.length - 1].data.items as Row[];
    expect(rows.filter((r) => ['Refused', 'Accepted'].includes(r.description)).map((r) => r.description)).toEqual(['Accepted']);
    expect((await call('list_sheets')).sheets.map((sheet: { name: string }) => sheet.name)).not.toContain('Refused');
  });
});
