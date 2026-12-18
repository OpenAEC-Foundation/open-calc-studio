import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TitleBar from '@/components/layout/TitleBar';
import { useAppStore } from '@/state/appStore';

const m = vi.hoisted(() => ({ toggle: vi.fn(async () => {}), invoke: vi.fn(async () => {}) }));
vi.mock('@/hooks/useFileOperations', () => ({ useFileOperations: () => ({ saveFile: async () => {} }) }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({
  minimize: async () => {}, toggleMaximize: m.toggle, close: async () => {}, isMaximized: async () => false,
  onResized: async () => () => {}, setTitle: async () => {},
}) }));
vi.mock('@tauri-apps/plugin-os', () => ({ platform: () => 'windows' }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: m.invoke }));

const initial = useAppStore.getState();
let node: HTMLDivElement, root: Root;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useAppStore.setState(initial, true);
  Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  vi.clearAllMocks();
  await act(async () => root.render(<TitleBar />));
  // De dynamische imports (venster, invoke) laten landen.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
});
afterEach(async () => {
  await act(async () => root.unmount()); node.remove();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  vi.restoreAllMocks();
});

const doubleClick = (element: Element) => act(async () => {
  element.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }));
  await new Promise(resolve => setTimeout(resolve, 20));
});

describe('knownbugs 188 en 189: titelbalk', () => {
  it('188: zweven boven de maximaliseerknop roept geen plugin aan die er niet is', async () => {
    const button = node.querySelector('.titlebar-maximize')!;
    expect(button).toBeTruthy();
    await act(async () => {
      // React leidt onMouseEnter af uit mouseover.
      button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
      await new Promise(resolve => setTimeout(resolve, 700));
    });
    expect(m.invoke).not.toHaveBeenCalled();
  });

  it('189: dubbelklik op het sleepgebied schakelt niet nog eens naast de ingebouwde afhandeling', async () => {
    // Op een element met data-tauri-drag-region schakelt de webview-laag zelf al bij een dubbelklik.
    for (const region of node.querySelectorAll('[data-tauri-drag-region]')) await doubleClick(region);
    expect(node.querySelectorAll('[data-tauri-drag-region]').length).toBeGreaterThan(0);
    expect(m.toggle).not.toHaveBeenCalled();
  });

  it('189: dubbelklik naast het sleepgebied schakelt nog één keer, en op een knop niet', async () => {
    await doubleClick(node.querySelector('.titlebar-icon')!);
    expect(m.toggle).toHaveBeenCalledTimes(1);
    await doubleClick(node.querySelector('.titlebar-quick-btn')!);
    expect(m.toggle).toHaveBeenCalledTimes(1);
  });
});
