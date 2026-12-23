// Find and replace, and insert above/below on a blank line at the top level.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18next from '@/i18n/config';
import { freshEstimate, run, store } from './commandsHelper';
import FindReplaceDialog from '@/components/grid/FindReplaceDialog';
import { GridContextMenu } from '@/components/grid/GridContextMenu';

let node: HTMLDivElement, root: Root;
let chapter: string, first: string, second: string;
const item = (id: string) => store().items.find((i) => i.id === id)!;
const grid = (key: string): string => i18next.t(key, { ns: 'grid' });

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  freshEstimate();
  chapter = (await run('row.add', { rows: [{ kind: 'chapter', values: { description: 'H' } }] })).rows[0].id;
  [first, second] = (await run('row.add', { parentId: chapter, rows: [
    { kind: 'item', values: { description: 'beton' } }, { kind: 'item', values: { description: 'beton' } },
  ] })).rows.map((r: { id: string }) => r.id);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')]
  .find((b) => b.querySelector('span')?.textContent?.trim() === label || b.textContent?.trim() === label);
const openFind = () => act(async () => root.render(<FindReplaceDialog open onClose={() => {}} />));
async function fill(label: string, value: string) {
  const el = node.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return el;
}
const nextFrame = () => act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });

it('clicking Replace twice changes two places, also when the new text holds the old one', async () => {
  await openFind();
  await fill(grid('findReplace.searchPlaceholder'), 'beton');
  await fill(grid('findReplace.replacePlaceholder'), 'beton C30');
  await act(async () => button(grid('findReplace.replace'))!.click());
  await act(async () => button(grid('findReplace.replace'))!.click());
  expect([item(first).description, item(second).description]).toEqual(['beton C30', 'beton C30']);
});

it('the first Enter goes to the first match', async () => {
  await openFind();
  const input = await fill(grid('findReplace.searchPlaceholder'), 'beton');
  await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
  await nextFrame(); await nextFrame();
  expect(store().activeItemId).toBe(first);
});

it('insert above and below on a blank line at the top level gives no error', async () => {
  const blank = (await run('row.add', { rows: [{ kind: 'blankLine' }], afterId: chapter })).rows[0].id as string;
  expect(item(blank).parentId ?? null).toBeNull();
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  for (const key of ['insertRowAbove', 'insertRowBelow']) {
    const rowIndex = store().getGridRows().findIndex((r) => r.id === blank);
    await act(async () => root.render(<GridContextMenu key={key} x={0} y={0} rowIndex={rowIndex} itemId={blank} onClose={() => {}} />));
    // The menu is there for this row. Leaving the choice out or greying it would do as well.
    expect(button(i18next.t('delete'))).toBeTruthy();
    await act(async () => { button(i18next.t(key))?.click(); await new Promise((r) => setTimeout(r, 0)); });
  }
  expect(alert.mock.calls).toEqual([]);
  expect(store().items.filter((i) => i.parentId === blank)).toEqual([]);
});
