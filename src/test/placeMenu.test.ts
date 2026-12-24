import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { placeMenu } from '@/utils/placeMenu';

/** jsdom has no layout: give the menu and the title bar the size they have in the app. */
const sized = (width: number, height: number, bottom = height) => {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => ({ width, height, left: 0, top: 0, right: width, bottom, x: 0, y: 0, toJSON: () => ({}) });
  document.body.appendChild(el);
  return el;
};
const at = (el: HTMLElement) => [parseFloat(el.style.left), parseFloat(el.style.top)];

describe('placeMenu', () => {
  beforeEach(() => {
    vi.stubGlobal('innerWidth', 1093);
    vi.stubGlobal('innerHeight', 614);
    sized(1093, 32).className = 'titlebar';
  });
  afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

  it('opens at the pointer when there is room', () => {
    const menu = sized(200, 300);
    placeMenu(menu, 100, 150);
    expect(at(menu)).toEqual([100, 150]);
    expect(menu.style.maxHeight).toBe('');
  });

  it('opens upwards and to the left in the bottom right corner (cell menu of a sheet)', () => {
    const menu = sized(180, 201);
    placeMenu(menu, 1040, 541);
    expect(at(menu)).toEqual([860, 340]);
  });

  it('never ends above the title bar when it fits neither below nor above (column menu)', () => {
    const menu = sized(220, 391);
    placeMenu(menu, 1035, 262);
    expect(at(menu)).toEqual([815, 215]);
  });

  it('scrolls inside a window that is lower than the menu', () => {
    const menu = sized(220, 700);
    placeMenu(menu, 300, 200);
    expect(at(menu)).toEqual([300, 40]);
    expect(menu.style.maxHeight).toBe('566px');
    expect(menu.style.overflowY).toBe('auto');
  });
});
