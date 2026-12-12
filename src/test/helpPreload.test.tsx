import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A fresh copy of the module, so each test starts with nothing fetched. */
const fresh = async () => {
  vi.resetModules();
  return import('@/help/preload');
};

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => { vi.useRealTimers(); });

describe('getting the help ready ahead of time', () => {
  it('fetches the topic texts once and hands them out when they are in', async () => {
    const preload = await fresh();
    expect(preload.loadedHelpContent()).toBeNull();
    const first = preload.loadHelpContent();
    expect(preload.loadHelpContent()).toBe(first);
    const content = await first;
    expect(preload.loadedHelpContent()).toBe(content);
    expect(content.getTopics('en').length).toBeGreaterThan(20);
  });

  it('fetches the texts alongside the help page, not after it', async () => {
    const preload = await fresh();
    const panel = preload.loadHelpPanel();
    expect(preload.loadHelpPanel()).toBe(panel);
    // The texts were asked for by the same call: this is the request already under way.
    await preload.loadHelpContent();
    expect(preload.loadedHelpContent()).not.toBeNull();
    expect(typeof (await panel).default).toBe('function');
  });

  it('waits for a quiet moment after the start, and can be called off', async () => {
    vi.useFakeTimers();
    const preload = await fresh();
    const cancel = preload.preloadHelpWhenIdle();
    cancel();
    vi.advanceTimersByTime(10_000);
    await vi.dynamicImportSettled();
    expect(preload.loadedHelpContent()).toBeNull();

    preload.preloadHelpWhenIdle();
    vi.advanceTimersByTime(2_000);
    expect(preload.loadedHelpContent()).toBeNull();
    vi.advanceTimersByTime(2_000);
    vi.useRealTimers();
    await preload.loadHelpContent();
    expect(preload.loadedHelpContent()).not.toBeNull();
  });

  it('the help page shows its topics on the first draw when the texts are in', async () => {
    const preload = await fresh();
    await preload.loadHelpContent();
    const { default: HelpPanel } = await preload.loadHelpPanel();
    const node = document.createElement('div');
    document.body.append(node);
    const root = createRoot(node);
    // No waiting after the draw: nothing may still be on its way.
    act(() => { root.render(<HelpPanel onClose={() => {}} />); });
    expect(node.querySelector('.help-muted')).toBeNull();
    expect(node.querySelectorAll('.help-nav button').length).toBeGreaterThan(20);
    expect(node.querySelector('.help-article')?.textContent?.length).toBeGreaterThan(200);
    await act(async () => root.unmount());
    node.remove();
  });
});
