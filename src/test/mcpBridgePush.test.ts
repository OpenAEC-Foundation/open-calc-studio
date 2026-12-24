// What the desktop app sends to its REST API: only what changed, and one push at a time.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Push = { payload: Record<string, unknown>; resolve: () => void; reject: (error: string) => void };
const m = vi.hoisted(() => ({ pushes: [] as Push[] }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {} }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main' }) }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (_command: string, { changes: payload }: { changes: Record<string, unknown> }) => new Promise<void>((resolve, reject) => {
    m.pushes.push({ payload, resolve, reject });
  }),
}));

import { initMcpBridge } from '@/services/mcp/mcpBridge';
import { useAppStore } from '@/state/appStore';

let cleanup: () => void;
/** Past the 200 ms delay of a push. */
const settle = () => vi.advanceTimersByTimeAsync(250);
const rename = async (name: string) => { useAppStore.getState().setSchedule({ name }); await settle(); };
const addRow = async () => { useAppStore.getState().addChapter(null); await settle(); };
const finish = async (index: number) => { m.pushes[index].resolve(); await settle(); };
const names = () => m.pushes.map((push) => (push.payload.schedule as { name: string } | undefined)?.name);

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  m.pushes = [];
  useAppStore.getState().setSchedule({ name: 'first' });
  cleanup = await initMcpBridge();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('leaves the schedule out while it stays the same', async () => {
  expect(names()).toEqual(['first']);
  await finish(0);
  await addRow();
  expect(m.pushes[1].payload.schedule).toBeUndefined();
  expect(m.pushes[1].payload.items).toBe(useAppStore.getState().items);
  await finish(1);
  await rename('second');
  expect(m.pushes[2].payload.schedule).toBe(useAppStore.getState().schedule);
  expect(m.pushes[2].payload.items).toBeUndefined();
});

it('waits for the running push and then sends only the newest state', async () => {
  await rename('second');
  await addRow();
  await rename('third');
  expect(names()).toEqual(['first']);
  await finish(0);
  expect(names()).toEqual(['first', 'third']);
  expect(m.pushes[1].payload.items).toBe(useAppStore.getState().items);
  await finish(1);
  expect(m.pushes).toHaveLength(2);
});

it('sends everything again after a failed push', async () => {
  await finish(0);
  await rename('second');
  await addRow();
  m.pushes[1].reject('snapshot lock poisoned');
  await settle();
  expect(names()).toEqual(['first', 'second', 'second']);
  expect(m.pushes[2].payload.items).toBe(useAppStore.getState().items);
  expect(m.pushes[2].payload.resourceLibrary).toBe(useAppStore.getState().resourceLibrary);
});

it('says it when no variant is active any more, also in another document', async () => {
  const store = useAppStore.getState();
  const latest = async () => { await finish(m.pushes.length - 1); return m.pushes[m.pushes.length - 1].payload; };
  await finish(0);
  store.addBranch('variant', null, 'v1');
  store.setActiveBranch('v1');
  await settle();
  expect((await latest()).activeBranchId).toBe('v1');

  store.setActiveBranch(undefined);
  await settle();
  // JSON drops undefined, so only null reaches Rust as "no variant".
  expect((await latest()).activeBranchId).toBeNull();

  store.setActiveBranch('v1');
  await settle();
  expect((await latest()).activeBranchId).toBe('v1');
  store.addDocument({ fileName: 'other' });
  await settle();
  const other = await latest();
  expect(other.activeBranchId).toBeNull();
  expect(other.activeDocumentId).toBe(useAppStore.getState().activeDocumentId);
  expect(other.schedule).toBe(useAppStore.getState().schedule);
});

it('sends nothing more after closing', async () => {
  await rename('second');
  cleanup();
  await finish(0);
  expect(m.pushes).toHaveLength(1);
});
