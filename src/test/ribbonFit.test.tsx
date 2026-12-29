// The ribbon on a narrow window: groups get small buttons, nothing disappears.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changeLanguage } from '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import Ribbon, { fitRibbon } from '@/components/ribbon/Ribbon';

const initial = useAppStore.getState();
let node: HTMLDivElement, root: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  useAppStore.setState(initial, true);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  node = document.createElement('div');
  document.body.append(node);
  root = createRoot(node);
  await act(async () => root.render(<Ribbon />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.unstubAllGlobals();
});

const panel = () => node.querySelector<HTMLElement>('.ribbon-content-panel')!;
const compact = () => [...panel().querySelectorAll('.ribbon-group[data-compact] .ribbon-group-label')].map((el) => el.textContent);
const tight = () => !!panel().querySelector('.ribbon-groups[data-tight]');
const buttons = () => [...panel().querySelectorAll('button')].map((b) => b.getAttribute('data-help-id'));

/** jsdom has no layout: 1500px wide, minus 100 per small group and 50 when tight. */
function windowOf(width: number) {
  Object.defineProperty(panel(), 'clientWidth', { configurable: true, get: () => width });
  Object.defineProperty(panel(), 'scrollWidth', {
    configurable: true,
    get: () => Math.max(width, 1500 - 100 * compact().length - (tight() ? 50 : 0)),
  });
  fitRibbon(panel());
}

describe('fitRibbon', () => {
  it('makes groups small from the right, only as many as needed, and undoes it', () => {
    const all = buttons();
    windowOf(1600);
    expect(compact()).toEqual([]);
    windowOf(1400);
    expect(compact()).toEqual(['Project']);
    windowOf(1300);
    expect(compact()).toEqual(['Prices', 'Project']);
    expect(tight()).toBe(false);
    windowOf(900);
    // Groups with one button or a full column of three gain nothing and stay as they are.
    expect(compact()).toEqual(['Clipboard', 'Prices', 'Project']);
    expect(tight()).toBe(true);
    expect(buttons()).toEqual(all);
    windowOf(1600);
    expect(compact()).toEqual([]);
    expect(tight()).toBe(false);
  });
});

describe('hover text', () => {
  const button = (id: string) => panel().querySelector<HTMLElement>(`[data-help-id="${id}"]`)!;
  it('names the shortcut, and only where there is one', () => {
    expect(button('home.paste').title).toBe('Paste (Ctrl+V)');
    expect(button('home.chapter').title).toBe('Chapter');
  });
  it('marks a button that opens a list with an arrow, outside its name', () => {
    expect(button('home.collapse').querySelector('.ribbon-caret')).not.toBeNull();
    expect(button('home.collapse').querySelector('.ribbon-btn-label')?.textContent).toBe('Collapse');
    expect(button('home.chapter').querySelector('.ribbon-caret')).toBeNull();
  });
});
