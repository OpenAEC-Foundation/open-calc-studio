import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18next from '@/i18n/config';
import { LoadFailureBoundary, isLoadFailure } from '@/components/common/LoadFailureBoundary';

// A website page that was open while a new version went online asks for a part
// of the old version that is gone. That may not take the whole app down.
let node: HTMLDivElement, root: Root;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('nl');
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

const Throws = ({ error }: { error: Error }): never => { throw error; };

describe('a part of the app that cannot be fetched', () => {
  it('recognises the wording of Chrome, Firefox and Safari', () => {
    expect(isLoadFailure(new TypeError('Failed to fetch dynamically imported module: https://x/assets/HelpTutorial-1zUPWXPQ.js'))).toBe(true);
    expect(isLoadFailure(new TypeError('error loading dynamically imported module: https://x/a.js'))).toBe(true);
    expect(isLoadFailure(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isLoadFailure(new Error('Cannot read properties of undefined'))).toBe(false);
  });

  it('shows a message with reload and close instead of the app-wide error screen', async () => {
    const onClose = vi.fn();
    await act(async () => root.render(
      <div>
        <p id="estimate">begroting</p>
        <LoadFailureBoundary onClose={onClose}>
          <Throws error={new TypeError('Failed to fetch dynamically imported module: https://x/assets/HelpTutorial-old.js')} />
        </LoadFailureBoundary>
      </div>,
    ));
    expect(node.querySelector('#estimate')?.textContent).toBe('begroting');
    const dialog = document.querySelector('.load-failure-dialog')!;
    expect(dialog.textContent).toContain('nieuwe versie');
    const buttons = [...dialog.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons).toEqual(expect.arrayContaining(['Pagina herladen', 'Sluiten']));
    await act(async () => ([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Sluiten') as HTMLButtonElement).click());
    expect(onClose).toHaveBeenCalled();
  });

  it('passes any other error up, to the app-wide error screen', async () => {
    let caught: unknown = null;
    class Outer extends (await import('react')).Component<{ children: React.ReactNode }, { failed: boolean }> {
      state = { failed: false };
      static getDerivedStateFromError() { return { failed: true }; }
      componentDidCatch(error: unknown) { caught = error; }
      render() { return this.state.failed ? <p>outer</p> : this.props.children; }
    }
    await act(async () => root.render(
      <Outer>
        <LoadFailureBoundary onClose={() => {}}>
          <Throws error={new Error('a bug')} />
        </LoadFailureBoundary>
      </Outer>,
    ));
    expect((caught as Error)?.message).toBe('a bug');
    expect(document.querySelector('.load-failure-dialog')).toBeNull();
  });
});

describe('the tutorial card is fetched with the help', () => {
  it('in the quiet moment after the start, so a later new version cannot break it', async () => {
    vi.resetModules();
    const preload = await import('@/help/preload');
    vi.useFakeTimers();
    preload.preloadHelpWhenIdle();
    vi.advanceTimersByTime(10_000);
    vi.useRealTimers();
    const first = preload.loadHelpTutorial();
    expect(preload.loadHelpTutorial()).toBe(first);
    expect(typeof (await first).default).toBe('function');
  });
});
