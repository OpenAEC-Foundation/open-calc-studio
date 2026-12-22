// Issue #46: the day the client agreed, on the row of a variation order.
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgreedDate } from '@/components/execution/AgreedDate';
import * as entryKeys from '@/components/execution/entryKeys';
import i18next from '@/i18n/config';

describe('the day the client agreed (issue #46)', () => {
  let host: HTMLDivElement;
  let root: Root;
  const stored = vi.fn();
  /** What the one who asks says: false keeps the day there was. */
  let accepts = true;
  const Row = () => {
    const [value, setValue] = useState('2026-12-22');
    return (
      <table><tbody className="exec-order"><tr><td>
        <input id="before" />
        <AgreedDate value={value} label="Akkoord" onCommit={(next) => { stored(next); if (accepts) setValue(next); return accepts; }} />
        <input id="after" />
      </td></tr></tbody></table>
    );
  };
  const field = () => host.querySelector<HTMLInputElement>('input[type="date"]')!;
  const shown = () => field().parentElement!.querySelector('span')!.textContent;
  const isTyping = () => field().parentElement!.classList.contains('is-typing');
  const focus = () => act(async () => field().focus());
  const press = async (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    await act(async () => { field().dispatchEvent(event); });
    return event;
  };
  const enterDate = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), value);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
  /** A date of which only a part is typed: the browser says it has no value. */
  const halfTyped = async () => {
    await enterDate('');
    Object.defineProperty(field(), 'validity', { configurable: true, value: { badInput: true } });
  };
  const click = async () => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => { field().dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    await act(async () => { field().dispatchEvent(event); });
    return event;
  };
  const picker = (showPicker: unknown) => Object.defineProperty(field(), 'showPicker', { configurable: true, value: showPicker });

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('nl');
    stored.mockClear();
    accepts = true;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<Row />));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  it('reads as text in the date format of the app, over a field with a name', () => {
    expect(shown()).toBe('22 dec 2026');
    expect([field().getAttribute('aria-label'), field().disabled, field().value, isTyping()]).toEqual(['Akkoord', false, '2026-12-22', false]);
  });

  it('a click opens the calendar; the day picked there is stored at once', async () => {
    const show = vi.fn();
    picker(show);
    expect((await click()).defaultPrevented).toBe(true);
    expect(show).toHaveBeenCalledTimes(1);
    expect([document.activeElement === field(), isTyping()]).toEqual([true, false]);
    await enterDate('2026-12-24');
    expect(stored.mock.calls).toEqual([['2026-12-24']]);
    expect(shown()).toBe('24 dec 2026');
  });

  it('leaves the click to the browser where the calendar cannot be opened', async () => {
    picker(undefined);
    expect((await click()).defaultPrevented).toBe(false);
    picker(() => { throw new Error('not allowed'); });
    expect((await click()).defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(field());
  });

  it('the space bar and Alt+Down open the calendar too', async () => {
    const show = vi.fn();
    picker(show);
    await focus();
    expect((await press(' ')).defaultPrevented).toBe(true);
    await press('ArrowDown', { altKey: true });
    expect(show).toHaveBeenCalledTimes(2);
    await press('ArrowDown');
    expect(show).toHaveBeenCalledTimes(2);
  });

  it('typed, it is stored on leaving the field and not before', async () => {
    await focus();
    expect(isTyping()).toBe(true);
    await press('5');
    await enterDate('2026-12-05');
    expect(stored).not.toHaveBeenCalled();
    await act(async () => field().blur());
    expect(stored.mock.calls).toEqual([['2026-12-05']]);
    expect([isTyping(), shown()]).toEqual([false, '5 dec 2026']);
  });

  it('after a click it can be typed as well', async () => {
    picker(vi.fn());
    await click();
    await press('5');
    expect(isTyping()).toBe(true);
    await enterDate('2026-12-05');
    expect(stored).not.toHaveBeenCalled();
  });

  it('Enter stores and goes to the next field, Shift+Enter to the one before', async () => {
    await focus();
    await press('5');
    await enterDate('2026-12-05');
    await press('Enter');
    expect(stored.mock.calls).toEqual([['2026-12-05']]);
    expect(document.activeElement?.id).toBe('after');
    await focus();
    await press('Enter', { shiftKey: true });
    expect(document.activeElement?.id).toBe('before');
    expect(stored).toHaveBeenCalledTimes(1);
  });

  it('a date that is not whole puts back what was there', async () => {
    await focus();
    await press('5');
    await halfTyped();
    await act(async () => field().blur());
    expect(stored).not.toHaveBeenCalled();
    expect([field().value, shown()]).toEqual(['2026-12-22', '22 dec 2026']);
  });

  it('so does a year of two digits, which the browser reads as the year 26', async () => {
    await focus();
    await press('5');
    await enterDate('0026-12-22');
    await act(async () => field().blur());
    expect(stored).not.toHaveBeenCalled();
    expect([field().value, shown()]).toEqual(['2026-12-22', '22 dec 2026']);
  });

  it('not stored after all, it shows the day there was and does not ask again', async () => {
    accepts = false;
    await focus();
    await press('Delete');
    await enterDate('');
    await press('Enter');
    expect(stored.mock.calls).toEqual([['']]);
    expect([field().value, shown()]).toEqual(['2026-12-22', '22 dec 2026']);
  });

  it('Ctrl+Z and Ctrl+Y go to the history of the app when nothing is half typed; Ctrl+S stores first', async () => {
    const step = vi.spyOn(entryKeys, 'stepHistory').mockImplementation(() => {});
    await focus();
    expect((await press('z', { ctrlKey: true })).defaultPrevented).toBe(true);
    await press('y', { ctrlKey: true });
    expect(step.mock.calls).toEqual([['undo'], ['redo']]);
    await press('5');
    await enterDate('2026-12-05');
    expect((await press('z', { ctrlKey: true })).defaultPrevented).toBe(false);
    expect(step).toHaveBeenCalledTimes(2);
    expect((await press('s', { ctrlKey: true })).defaultPrevented).toBe(false);
    expect(stored.mock.calls).toEqual([['2026-12-05']]);
  });
});
