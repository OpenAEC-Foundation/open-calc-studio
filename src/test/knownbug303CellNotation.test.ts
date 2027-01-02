// Knownbug 303: the MCP server reads cell values in the notation of the app, and does not guess when it cannot know it.
import { afterEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ handler: null as null | ((event: { payload: unknown }) => void), answers: [] as unknown[] }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async (_name: string, handler: never) => { m.handler = handler; return () => {}; } }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args: { result: unknown }) => { if (cmd === 'api_export_result') m.answers.push(args.result); return null; },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main' }) }));

import { decimalSignFor } from '../../mcp-server/src/cellNumbers';
import { applyTypedCellValues } from '@/state/slices/subSheetSlice';
import { initMcpBridge } from '@/services/mcp/mcpBridge';
import { setNumberFormatPreference } from '@/utils/formatting';

afterEach(() => setNumberFormatPreference('auto'));

describe('cell values from the MCP server', () => {
  it('reads 1,250 as the app does', async () => {
    const values = { A1: '1,250', A2: '=A1*2' };
    for (const [sign, a1] of [['.', 1250], [',', 1.25]] as const) {
      const cells = applyTypedCellValues({}, values, await decimalSignFor({}, values, async () => sign));
      expect([cells.A1.computed, cells.A2.computed]).toEqual([a1, a1 * 2]);
    }
  });

  it('refuses a value with two meanings when the notation is not known, unless the caller gives it', async () => {
    const unknown = async () => null;
    await expect(decimalSignFor({}, { A1: '2', B2: '1,250' }, unknown)).rejects.toThrow('B2 "1,250" is 1.25 with a decimal comma and 1250 with a decimal point');
    await expect(decimalSignFor({}, { A1: '1.2.2026' }, unknown)).rejects.toThrow('text');
    expect(await decimalSignFor({}, { A1: '1,250' }, unknown, '.')).toBe('.');
    await expect(decimalSignFor({}, { A1: '1,250' }, async () => ',', '.')).rejects.toThrow('The app uses ","');
    // Open in an app that does not tell: the app would still read the text in its own way.
    await expect(decimalSignFor({}, { A1: '1,250' }, async () => 'unknown', '.')).rejects.toThrow('does not say how it reads numbers');
  });

  it('does not ask for values that mean the same in both notations', async () => {
    const app = vi.fn(async () => null);
    const values = { A1: '6,66', A2: '1.234,56', A3: '1,234.56', A4: '0.125', A5: '1250', A6: 'tekst', A7: '=1,250*2', A8: '' };
    expect(await decimalSignFor({}, values, app)).toBeUndefined();
    expect(await decimalSignFor({ B1: { value: '1,250', computed: 1250 } }, { B1: '1,250' }, app)).toBeUndefined();
    expect(app).not.toHaveBeenCalled();
  });

  it('the app tells its decimal sign', async () => {
    const cleanup = await initMcpBridge();
    for (const [preference, sign] of [['en-US', '.'], ['nl-NL', ',']] as const) {
      setNumberFormatPreference(preference);
      m.answers = [];
      m.handler!({ payload: { action: 'desktop_command_request', data: { requestId: 'r', action: 'mcp.decimalSign', params: {} } } });
      await vi.waitFor(() => expect(m.answers).toEqual([{ success: true, result: sign }]));
    }
    cleanup();
  });
});
