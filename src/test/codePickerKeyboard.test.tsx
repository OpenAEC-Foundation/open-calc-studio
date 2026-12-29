import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18next from '@/i18n/config';
import { CodePickerModal } from '@/components/grid/CodePickerModal';

// Issue #279: arrow keys and Enter in the window that picks a code.

let node: HTMLDivElement, root: Root;
const onPick = vi.fn(), onClose = vi.fn();
const field = () => document.querySelector<HTMLInputElement>('[role="combobox"]')!;
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
const chosen = () => options().findIndex((option) => option.getAttribute('aria-selected') === 'true');
const code = (index: number) => options()[index].querySelector('span')!.textContent;
const key = (name: string) => act(async () => { field().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })); });
const type = (value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), value);
  field().dispatchEvent(new Event('input', { bubbles: true }));
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  onPick.mockReset(); onClose.mockReset();
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<CodePickerModal open onClose={onClose} onPick={onPick} />));
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

describe('CodePickerModal with the keyboard', () => {
  it('starts on the first code, walks with the arrows and stops at both ends', async () => {
    expect(chosen()).toBe(0);
    await key('ArrowUp');
    expect(chosen()).toBe(0);
    await key('ArrowDown'); await key('ArrowDown'); await key('ArrowUp');
    expect(chosen()).toBe(1);
    expect(field().getAttribute('aria-activedescendant')).toBe(options()[1].id);
    const second = code(1);
    await key('Enter');
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ code: second }));
    expect(onClose).toHaveBeenCalled();
  });

  it('a new search starts at the top again, and stops at the last result', async () => {
    await key('ArrowDown');
    await type(code(5)!);
    expect(chosen()).toBe(0);
    for (let i = options().length; i >= 0; i--) await key('ArrowDown');
    expect(chosen()).toBe(options().length - 1);
  });

  it('does nothing without results', async () => {
    await type('no such code');
    expect(options()).toHaveLength(0);
    await key('ArrowDown'); await key('Enter');
    expect(onPick).not.toHaveBeenCalled();
  });

  it('Enter picks the code under the mouse', async () => {
    await act(async () => { options()[3].dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); });
    const fourth = code(3);
    await key('Enter');
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ code: fourth }));
  });
});
