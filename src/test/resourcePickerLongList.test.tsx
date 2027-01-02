import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changeLanguage } from '@/i18n/config';
import { ResourcePicker } from '@/components/library/ResourcePicker';
import { useAppStore } from '@/state/appStore';
import { createDefaultSchedule } from '@/data/defaultBudget';
import type { ResourceLibraryItem } from '@/types/costModel';

const library = (size: number): ResourceLibraryItem[] => Array.from({ length: size }, (_, i) => ({
  id: `r${i}`, code: `M.${i}`, description: i % 10 ? `Resource ${i}` : `Brick ${i}`, unit: 'st', resourceType: 'materiaal', defaultUnitPrice: 1, category: 'All',
}));

let container: HTMLDivElement, root: Root, scrolledTo: (string | null)[];
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  scrolledTo = [];
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) { scrolledTo.push(this.getAttribute('data-index')); });
  useAppStore.setState({ schedule: createDefaultSchedule(), items: [], resourcePickerOpen: true });
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

const show = async (size: number) => {
  useAppStore.setState({ resourceLibrary: library(size) });
  await act(async () => root.render(<ResourcePicker />));
};
const rows = () => [...document.body.querySelectorAll<HTMLElement>('.resource-picker-row')];
const drawn = () => rows().map(r => Number(r.dataset.index));
const list = () => document.body.querySelector<HTMLElement>('.resource-picker-list')!;
const search = () => document.body.querySelector<HTMLInputElement>('.resource-picker-search input')!;
const press = (key: string) => act(async () => { search().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); });
const scroll = (row: number) => act(async () => { list().scrollTop = row * 34; list().dispatchEvent(new Event('scroll')); });
const type = (value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search(), value);
  search().dispatchEvent(new Event('input', { bubbles: true }));
});
/** The search field points to a row that is really there, and that row is the selected one. */
const activeRow = () => {
  const row = document.getElementById(search().getAttribute('aria-activedescendant')!)!;
  expect(row.getAttribute('aria-selected')).toBe('true');
  expect(document.body.querySelectorAll('[aria-selected="true"]')).toHaveLength(1);
  return Number(row.dataset.index);
};

describe('a long list of resources', () => {
  it('draws only the rows in view, at their own place, and says how long the list is', async () => {
    await show(5000);
    expect(rows().length).toBeLessThan(100);
    expect(drawn()[0]).toBe(0);
    await scroll(2500);
    expect(rows().length).toBeLessThan(100);
    expect(drawn()).toContain(2500);
    const row = rows().find(r => r.dataset.index === '2500')!;
    expect(row.style.top).toBe(`${2500 * 34}px`);
    expect(row.textContent).toContain('Brick 2500');
    expect(row.getAttribute('aria-posinset')).toBe('2501');
    expect(row.getAttribute('aria-setsize')).toBe('5000');
    await scroll(4999);
    expect(drawn().pop()).toBe(4999);
  });

  it('keeps the selected row while scrolling, and the arrow keys go on from there', async () => {
    await show(5000);
    await press('ArrowDown'); await press('ArrowDown');
    expect(activeRow()).toBe(2);
    expect(scrolledTo[scrolledTo.length - 1]).toBe('2');
    await scroll(3000);
    expect(activeRow()).toBe(2);
    await press('ArrowDown');
    expect(activeRow()).toBe(3);
    expect(scrolledTo[scrolledTo.length - 1]).toBe('3');
    await act(async () => rows().find(r => r.dataset.index === '3005')!.click());
    await scroll(0);
    expect(activeRow()).toBe(3005);
    await press('ArrowUp');
    expect(activeRow()).toBe(3004);
  });

  it('shows the result of a search, also when the list was scrolled far down', async () => {
    await show(5000);
    await scroll(4900);
    await type('brick'); // 500 rows: still a long list, and the browser has not scrolled back yet
    expect(drawn()).toContain(499);
    expect(activeRow()).toBe(0);
    await type('brick 499');
    expect(rows().map(r => r.querySelector('.rp-desc-text')!.textContent)).toEqual(['Brick 4990']);
    expect(rows()[0].style.position).toBe('');
  });

  it('draws a short list in full, as before', async () => {
    await show(300);
    expect(rows()).toHaveLength(300);
    expect(rows()[299].hasAttribute('aria-setsize')).toBe(false);
  });
});
