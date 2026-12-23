// MCP keeps its own copy of the estimate it opened and sends all rows back after an edit.
// Those rows must never end up in another tab, or replace what the user typed meanwhile.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  handler: null as null | ((event: { payload: unknown }) => void),
  answers: new Map<string, { success: boolean; error?: string }>(),
  uploads: [] as string[],
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: async (_name: string, handler: never) => { m.handler = handler; return () => {}; } }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: { requestId: string; result: { success: boolean; error?: string }; content?: string }) => {
    if (cmd === 'api_export_result') m.answers.set(args.requestId, args.result);
    if (cmd === 'accounts_upload_file') m.uploads.push(args.content!);
    return cmd === 'accounts_fetch' ? [] : null;
  },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main' }) }));

import { initMcpBridge } from '@/services/mcp/mcpBridge';
import { executeDesktopCommand } from '@/services/mcp/desktopCommand';
import { useAppStore } from '@/state/appStore';
import type { CostItem, ProjectFile } from '@/types/costModel';

const s = () => useAppStore.getState();
const names = () => s().items.filter((i) => i.rowType === 'begrotingspost').map((i) => i.description);

let request = 0;
/** What the MCP server does: send a change for its estimate and wait for the answer. */
async function mcp(action: string, data: Record<string, unknown>, documentId?: string) {
  const requestId = `r${++request}`;
  m.handler!({ payload: { action: 'desktop_command_request', data: { requestId, action: 'mcp.mutate', params: { action, data, documentId } } } });
  await vi.waitFor(() => expect(m.answers.has(requestId)).toBe(true));
  return m.answers.get(requestId)!;
}
function addRow(description: string): string {
  const id = s().addItem(s().addChapter(null));
  s().updateItem(id, 'description', description);
  return id;
}
/** The copy MCP holds, with one more row. */
function withExtraRow(items: CostItem[], description: string): CostItem[] {
  const copy = structuredClone(items);
  const last = copy.filter((i) => i.rowType === 'begrotingspost').pop()!;
  return [...copy, { ...last, id: crypto.randomUUID(), description }];
}

beforeEach(async () => {
  s().documents.map((d) => d.id).forEach((id) => s().removeDocument(id));
  await initMcpBridge();
  s().addDocument({ fileName: 'source', items: [] });
  addRow('from A');
});

describe('rows from MCP go to the estimate they belong to', () => {
  it('leaves another tab alone, and works again when its own tab is in front', async () => {
    const rows = structuredClone(s().items);
    expect((await mcp('open_budget', { fileName: 'A', items: rows }, 'doc-a')).success).toBe(true);
    s().addDocument({ fileName: 'B', items: [] });
    addRow('from B');

    const answer = await mcp('set_items', { items: withExtraRow(rows, 'from MCP') }, 'doc-a');
    expect(answer).toMatchObject({ success: false, error: expect.stringContaining('"A"') });
    expect(names()).toEqual(['from B']);
    expect(s().undoStack.some((step) => step.description.startsWith('Assistent'))).toBe(false);

    s().setActiveDocument('doc-a');
    expect((await mcp('set_items', { items: withExtraRow(rows, 'from MCP') }, 'doc-a')).success).toBe(true);
    expect(names()).toEqual(['from A', 'from MCP']);
  });

  it('refuses a sheet, a variant or project data for another tab too', async () => {
    await mcp('open_budget', { fileName: 'A', items: [] }, 'doc-a');
    s().addDocument({ fileName: 'B', items: [] });
    const before = s().schedule;
    expect((await mcp('add_sheet', { id: 'sheet-1', name: 'S' }, 'doc-a')).success).toBe(false);
    expect((await mcp('update_schedule', { projectName: 'Wrong' }, 'doc-a')).success).toBe(false);
    expect(s().subSheets).toEqual([]);
    expect(s().schedule).toBe(before);
  });

  it('keeps what the user typed since MCP last sent the rows', async () => {
    await mcp('open_budget', { fileName: 'A', items: structuredClone(s().items) }, 'doc-a');
    const copy = structuredClone(s().items);
    s().updateItem(s().items.find((i) => i.rowType === 'begrotingspost')!.id, 'description', 'typed by the user');

    const answer = await mcp('set_items', { items: withExtraRow(copy, 'from MCP') }, 'doc-a');
    expect(answer).toMatchObject({ success: false, error: expect.stringContaining('changed in the app') });
    expect(names()).toEqual(['typed by the user']);
  });

  it('goes on after folding a chapter, a change by MCP itself, and a visit to another tab', async () => {
    await mcp('open_budget', { fileName: 'A', items: structuredClone(s().items) }, 'doc-a');
    s().toggleCollapse(s().items[0].id);
    const first = withExtraRow(s().items, 'one');
    expect((await mcp('set_items', { items: first }, 'doc-a')).success).toBe(true);
    s().addDocument({ fileName: 'B', items: [] });
    s().setActiveDocument('doc-a');
    expect((await mcp('update_schedule', { projectName: 'P' }, 'doc-a')).success).toBe(true);
    expect((await mcp('set_items', { items: withExtraRow(first, 'two') }, 'doc-a')).success).toBe(true);
    expect(names()).toEqual(['from A', 'one', 'two']);
  });

  it('says so when the estimate is closed', async () => {
    await mcp('open_budget', { fileName: 'A', items: [] }, 'doc-a');
    s().removeDocument('doc-a');
    expect(await mcp('set_items', { items: [] }, 'doc-a')).toMatchObject({ success: false, error: expect.stringContaining('no longer open') });
    expect(names()).toEqual(['from A']);
  });

  it('still takes rows of an older MCP server, which names no estimate', () => {
    m.handler!({ payload: { action: 'set_items', data: { items: withExtraRow(s().items, 'old client') } } });
    expect(names()).toEqual(['from A', 'old client']);
  });
});

describe('sheets and tabs added by MCP keep the id MCP knows', () => {
  it('fills, renames and removes the sheet', () => {
    const send = (action: string, data: unknown) => m.handler!({ payload: { action, data } });
    send('add_sheet', { id: 'sheet-1', name: 'Sheet' });
    send('set_cell', { sheetId: 'sheet-1', ref: 'A1', value: '12' });
    send('rename_sheet', { id: 'sheet-1', name: 'Areas' });
    expect(s().getSubSheet('sheet-1')).toMatchObject({ name: 'Areas', cells: { A1: { value: '12' } } });
    send('remove_sheet', { id: 'sheet-1' });
    expect(s().subSheets).toEqual([]);
  });

  it('switches to and closes the tab', () => {
    const send = (action: string, data: unknown) => m.handler!({ payload: { action, data } });
    const first = s().activeDocumentId;
    send('add_document', { id: 'tab-1', fileName: 'New' });
    expect(s().activeDocumentId).toBe('tab-1');
    s().setActiveDocument(first);
    send('switch_document', { id: 'tab-1' });
    expect(s().activeDocumentId).toBe('tab-1');
    send('remove_document', { id: 'tab-1' });
    expect(s().documents.map((d) => d.id)).toEqual([first]);
  });

  it('refuses an id that is already in use', () => {
    s().addSubSheet('One', 'sheet-1');
    expect(() => s().addSubSheet('Two', 'sheet-1')).toThrow('sheet-1');
    expect(s().subSheets.map((sheet) => sheet.name)).toEqual(['One']);
    const id = s().activeDocumentId;
    expect(() => s().addDocument({ id, fileName: 'Again', items: [] })).toThrow(id);
    expect(names()).toEqual(['from A']);
  });
});

describe('app_save_budget and the cloud write what Save writes', () => {
  beforeEach(() => {
    s().setProjectInfo({ ...s().projectInfo, architect: 'Typed in the app' });
    s().setSnapshots([{ id: 'v1', label: 'Version 1', timestamp: '2026-01-01T00:00:00.000Z', type: 'concept', notitie: '', schedule: s().schedule, items: [], totaalExclBtw: 0 }]);
  });

  it('getProject has the project information', async () => {
    const project = await executeDesktopCommand('getProject') as ProjectFile;
    expect(project.schedule.projectInfo?.architect).toBe('Typed in the app');
    expect(project.snapshots?.map((v) => v.label)).toEqual(['Version 1']);
  });

  it('the cloud upload has the project information and the saved versions', async () => {
    m.uploads = [];
    await s().cloudUploadCurrent();
    const project = JSON.parse(m.uploads[0]) as ProjectFile;
    expect(project.schedule.projectInfo?.architect).toBe('Typed in the app');
    expect(project.snapshots?.map((v) => v.label)).toEqual(['Version 1']);
  });
});
