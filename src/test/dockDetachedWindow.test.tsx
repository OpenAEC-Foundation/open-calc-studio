// "Dock to main window" in a detached window (?file=). The bridge between the windows is
// replaced, because real windows cannot be tested here; the rest is the real App.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  // App looks at import time whether it is the desktop app.
  Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
  return {
    files: new Map<string, string>(),
    listeners: new Set<(msg: { type: 'close-detached'; windowLabel: string }) => void>(),
    requests: [] as { filePath: string; windowLabel: string }[],
    onDestroy: undefined as undefined | (() => void),
  };
});

vi.mock('@/services/windowBridge', () => ({
  onWindowBridgeMessage: (callback: (msg: { type: 'close-detached'; windowLabel: string }) => void) => {
    m.listeners.add(callback);
    return () => { m.listeners.delete(callback); };
  },
  sendDockRequest: (filePath: string, windowLabel: string) => { m.requests.push({ filePath, windowLabel }); },
  sendCloseDetached: () => {},
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {}, emit: async () => {} }));
vi.mock('@tauri-apps/api/window', () => {
  const win = {
    label: 'window-1',
    onDragDropEvent: async () => () => {}, onCloseRequested: async () => () => {}, onResized: async () => () => {},
    isMaximized: async () => false, setTitle: async () => {},
    minimize: async () => {}, toggleMaximize: async () => {}, close: async () => {}, destroy: async () => { m.onDestroy?.(); },
  };
  return { getCurrentWindow: () => win };
});
vi.mock('@tauri-apps/plugin-dialog', () => ({
  message: async () => {}, ask: async () => false, confirm: async () => false, save: async () => null, open: async () => null,
}));
vi.mock('@tauri-apps/plugin-fs', () => ({
  exists: async (path: string) => m.files.has(path),
  readTextFile: async (path: string) => m.files.get(path) ?? '',
  readFile: async (path: string) => new TextEncoder().encode(m.files.get(path) ?? ''),
}));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (_command: string, args?: { path?: string; content?: string }) => {
    if (args?.path && args.content !== undefined) m.files.set(args.path, args.content);
    return null;
  },
}));
vi.mock('@tauri-apps/plugin-os', () => ({ platform: () => 'windows' }));
vi.mock('@/services/mcp/mcpBridge', () => ({ initMcpBridge: async () => () => {} }));
vi.mock('@/extensions', () => ({ loadAllExtensions: async () => {} }));
vi.mock('@/services/system/osUser', () => ({ initOsUsername: () => {} }));
vi.mock('@/services/file/sampleBudget', () => ({ loadSampleBudgetText: async () => { throw new Error('no sample in test'); } }));

import App from '@/App';
import { useAppStore } from '@/state/appStore';
import { saveDocumentTo } from '@/services/file/desktopFiles';
import { serializeProject } from '@/services/file/fileService';
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';

const OLD = 'C:\\Projecten\\Raming.ifcCalc';
const NEW = 'C:\\Projecten\\Raming.ifcx';
const s = () => useAppStore.getState();
const doc = () => s().documents.find((d) => d.id === s().activeDocumentId)!;
let node: HTMLDivElement;
let root: Root;

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  m.files.set(OLD, serializeProject(createDefaultSchedule(), createDefaultItems()));
  window.history.replaceState(null, '', `/?file=${encodeURIComponent(OLD)}`);
  node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
  await act(async () => root.render(<App />));
  for (let i = 0; i < 200 && !(doc()?.filePath === OLD && node.querySelector('.dock-handle')); i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
  }
}, 60000);

afterAll(async () => {
  await act(async () => root.unmount());
  node.remove();
  window.history.replaceState(null, '', '/');
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  vi.unstubAllGlobals();
});

beforeEach(() => { m.requests.length = 0; m.onDestroy = undefined; });

async function clickDock() {
  await act(async () => {
    node.querySelector<HTMLElement>('.dock-handle')!.click();
    await new Promise((r) => setTimeout(r, 50));
  });
}

it('docking sends the file the estimate is saved in now, not the one it was opened from', async () => {
  expect(doc().filePath).toBe(OLD);
  await act(async () => { await saveDocumentTo(doc().id, NEW); });
  expect(doc().filePath).toBe(NEW);
  expect(doc().isModified).toBe(false);
  await clickDock();
  expect(m.requests.map((r) => r.filePath)).toEqual([NEW]);
});

it('docking does not close the window over unsaved work', async () => {
  await act(async () => { s().addChapter(null); });
  expect(doc().isModified).toBe(true);
  const unsavedAtClose: boolean[] = [];
  m.onDestroy = () => { unsavedAtClose.push(s().documents.some((d) => d.isModified)); };

  await clickDock();
  // The main window opens the file and answers: close.
  await act(async () => {
    for (const { windowLabel } of m.requests) {
      for (const listener of [...m.listeners]) listener({ type: 'close-detached', windowLabel });
    }
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(unsavedAtClose).not.toContain(true);
});
