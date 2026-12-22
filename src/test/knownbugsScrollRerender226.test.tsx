// knownbug 226: scrollen schrijft bij elk scroll-event in de store. Onderdelen
// buiten het grid volgen de store daarom zonder de scrollpositie.
import { act, Profiler } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore, useAppStoreWithoutScroll } from '@/state/appStore';
import StatusBar from '@/components/layout/StatusBar';

const initial = useAppStore.getState();
let root: Root, node: HTMLDivElement;
const store = () => useAppStore.getState();

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useAppStore.setState(initial, true);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

const scroll = () => act(async () => { for (let y = 1; y <= 50; y++) store().setScrollTop(y * 20); });

describe('knownbug 226: scrollen tekent alleen het grid opnieuw', () => {
  it('wie de store zonder scrollpositie volgt, tekent niet opnieuw bij scrollen', async () => {
    let renders = 0;
    let seen: ReturnType<typeof useAppStoreWithoutScroll> | undefined;
    const Probe = () => { renders++; seen = useAppStoreWithoutScroll(); return null; };
    await act(async () => root.render(<Probe />));
    const before = renders;
    await scroll();
    expect(renders).toBe(before);

    // Elke andere wijziging komt wel door.
    await act(async () => store().setActiveCell(3, 2));
    expect(renders).toBeGreaterThan(before);
    expect(seen!.activeRow).toBe(3);
    await act(async () => store().setGridZoom(120));
    expect(seen!.gridZoom).toBe(120);
    expect('scrollTop' in seen!).toBe(false);
  });

  it('de hele store volgen tekent wel bij een scroll-event (het oude gedrag)', async () => {
    let renders = 0;
    const Probe = () => { renders++; useAppStore(); return null; };
    await act(async () => root.render(<Probe />));
    const before = renders;
    await act(async () => store().setScrollTop(400));
    expect(renders).toBeGreaterThan(before);
  });

  it('de statusbalk tekent niet opnieuw bij scrollen, wel bij een andere cel', async () => {
    let commits = 0;
    await act(async () => root.render(<Profiler id="status" onRender={() => { commits++; }}><StatusBar /></Profiler>));
    const before = commits;
    await scroll();
    expect(commits).toBe(before);
    await act(async () => store().setActiveCell(1, 1));
    expect(commits).toBeGreaterThan(before);
  });
});
