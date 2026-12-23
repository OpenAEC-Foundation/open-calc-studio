// #278: kleine ergernissen bij kopiëren en typen in de tabel. Elk punt uit de
// melding heeft hier een test, en elke handeling is één stap ongedaan maken.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CostGrid } from '@/components/grid/CostGrid';
import { getColumnsForView } from '@/components/grid/gridConstants';
import HomeTab from '@/components/ribbon/HomeTab';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useAppStore } from '@/state/appStore';
import { setNumberLocale } from '@/utils/formatting';
import i18next from '@/i18n/config';

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
const item = (id: string) => s().items.find((i) => i.id === id)!;
const rowOf = (id: string) => s().getGridRows().findIndex((r) => r.id === id);
const colOf = (key: string) => getColumnsForView(s().gridView, !!s().schedule.branchesEnabled).findIndex((c) => c.key === key);
const childrenOf = (parentId: string) => s().getGridRows().filter((r) => r.parentId === parentId && !r.id.startsWith('footer:')).map((r) => r.description);

let node: HTMLDivElement, root: Root;
let written = '';
let chapter: string, post: string, a: string, b: string, c: string;

function App() { useKeyboardShortcuts(); return <><HomeTab /><CostGrid /></>; }

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('nl');
  setNumberLocale('nl');
  written = '';
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async (text: string) => { written = text; }) } });
  useAppStore.setState(initial, true);
  s().addDocument({ id: 'copy-typing', items: [] });
  useAppStore.setState({ gridView: 'st', viewportHeight: 600, scrollTop: 0, activeContentTab: 'grid' });
  chapter = s().addChapter(null); s().updateItem(chapter, 'description', 'H1');
  post = s().addItem(chapter); s().updateItem(post, 'description', 'P');
  a = s().addRegel(post); s().updateItem(a, 'description', 'A');
  b = s().addRegel(post, a); s().updateItem(b, 'description', 'B');
  c = s().addRegel(post, b); s().updateItem(c, 'description', 'C');
  for (const [id, quantity, price] of [[a, 1.23456, 1234.5], [b, 2, 20], [c, 3, 30]] as const) {
    s().updateItem(id, 'quantity', quantity);
    s().updateItem(id, 'normUnitPrice', price);
  }
  useAppStore.setState({ undoStack: [], redoStack: [] });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<App />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  setNumberLocale('nl');
  vi.restoreAllMocks();
});

const grid = () => node.querySelector<HTMLElement>('.cost-grid')!;
const editor = () => node.querySelector<HTMLInputElement>('input.grid-cell-editor');
const press = async (key: string, init: KeyboardEventInit = {}, el: Element = grid()) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  await act(async () => { el.dispatchEvent(event); });
  return event;
};
const ctrl = (key: string, el?: Element) => press(key, { ctrlKey: true }, el);
const alt = (key: string, el?: Element) => press(key, { altKey: true }, el);
const select = (id: string, col: string) => act(async () => s().setActiveCell(rowOf(id), colOf(col), id));
/** Een blok cellen slepen. */
const drag = (from: [string, string], to: [string, string]) => act(async () =>
  s().setCellSelection({ row: rowOf(from[0]), col: colOf(from[1]) }, { row: rowOf(to[0]), col: colOf(to[1]) }));
const type = (text: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(editor()!, text);
  editor()!.dispatchEvent(new Event('input', { bubbles: true }));
});
const quantities = () => [a, b, c].map((id) => item(id).quantity);
const steps = () => s().undoStack.length;

describe('copy and paste', () => {
  it('after copying a block of cells Ctrl+V pastes that block, not the rows copied before', async () => {
    await select(c, 'description');
    await ctrl('c');
    expect(s().clipboardItems.map((i) => i.id)).toEqual([c]);
    await drag([a, 'quantity'], [a, 'normUnitPrice']);
    await ctrl('c');
    await select(b, 'quantity');
    await ctrl('v');
    expect(childrenOf(post)).toEqual(['A', 'B', 'C']); // geen regel erbij
    expect(item(b)).toMatchObject({ quantity: 1.23456, normUnitPrice: 1234.5, description: 'B' });
    expect(steps()).toBe(1);
    await act(async () => { s().setItems(s().undo()!); });
    expect(item(b)).toMatchObject({ quantity: 2, normUnitPrice: 20 });
  });

  it('copying rows afterwards makes Ctrl+V paste rows again', async () => {
    await drag([a, 'quantity'], [b, 'quantity']);
    await ctrl('c');
    await select(c, 'description');
    await ctrl('c');
    expect(s().clipboardCells).toBeNull();
    await ctrl('v');
    expect(childrenOf(post)).toEqual(['A', 'B', 'C', 'C']);
  });

  it('a block pasted in an open cell spreads over the cells', async () => {
    await drag([a, 'quantity'], [b, 'quantity']);
    await ctrl('c');
    await select(b, 'quantity');
    await act(async () => s().startEditing());
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.assign(paste, { clipboardData: { getData: () => written.replace('\n', '\r\n') } });
    await act(async () => { editor()!.dispatchEvent(paste); });
    expect(paste.defaultPrevented).toBe(true);
    expect(editor()).toBeNull();
    expect(quantities()).toEqual([1.23456, 1.23456, 2]);
    expect(steps()).toBe(1);
  });

  it('text does not go into a number and the last rows are the end', async () => {
    await drag([a, 'description'], [b, 'description']);
    await ctrl('c');
    await select(c, 'quantity');
    await ctrl('v');
    expect(quantities()).toEqual([1.23456, 2, 3]);
    expect(steps()).toBe(0);
    await select(c, 'description');
    await ctrl('v');
    expect(childrenOf(post)).toEqual(['A', 'B', 'A']);
  });

  it('a block goes to a spreadsheet with full numbers', async () => {
    await drag([a, 'quantity'], [b, 'normUnitPrice']);
    await ctrl('c');
    const [first, second] = written.split('\n').map((line) => line.split('\t'));
    expect(first[0]).toBe('1,23456');
    expect(first[first.length - 1]).toBe('1234,5');
    expect(second[0]).toBe('2');
    expect(second[second.length - 1]).toBe('20');
  });

  it('the ribbon button Copy also fills the system clipboard, with headers in your language', async () => {
    const copyButton = () => [...node.querySelectorAll('button')].find((x) => x.textContent?.trim() === i18next.t('home.copy', { ns: 'ribbon' }))!;
    await select(a, 'description');
    await act(async () => copyButton().click());
    expect(s().clipboardItems.map((i) => i.id)).toEqual([a]);
    expect(written.split('\n')[0]).toBe('Nr\tCode\tOmschrijving\tEenheid\tHoeveelheid\tEenheidsprijs\tTotaal');
    expect(written.split('\n')[1]).toContain('1,23456');
    await act(async () => { await i18next.changeLanguage('en'); });
    await act(async () => copyButton().click());
    expect(written.split('\n')[0]).toBe('No.\tCode\tDescription\tUnit\tQuantity\tUnit price\tTotal');
  });
});

describe('typing', () => {
  it('the first letter in an empty estimate stays, as one undo step', async () => {
    await act(async () => useAppStore.setState({ items: [], undoStack: [], redoStack: [] }));
    await press('B');
    expect(editor()!.value).toBe('B');
    expect(s().activeCol).toBe(colOf('description'));
    await type('Beton');
    await press('Enter', {}, editor()!);
    expect(s().getGridRows().map((r) => r.description)).toEqual(['Beton']);
    expect(steps()).toBe(1);
    await act(async () => { s().setItems(s().undo()!); });
    expect(s().getGridRows()).toHaveLength(0);
  });

  it('Backspace opens the cell empty; Escape keeps the value, Enter clears it', async () => {
    await select(b, 'quantity');
    await press('Backspace');
    expect(editor()!.value).toBe('');
    await press('Escape', {}, editor()!);
    expect(item(b).quantity).toBe(2);
    await press('Backspace');
    await press('Enter', {}, editor()!);
    expect(item(b).quantity).toBeNull();
    expect(steps()).toBe(1);
    // Daarna opent F2 de cel weer met zijn waarde.
    await select(c, 'quantity');
    await press('F2');
    expect(editor()!.value).toBe('3');
  });

  it('a cut-off text is there in full on hover, a text that fits is not', async () => {
    const cell = [...node.querySelectorAll('[data-col="description"] span')].find((x) => x.textContent === 'A')!;
    const hover = () => act(async () => { cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
    const leave = () => act(async () => { cell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })); });
    Object.defineProperty(cell, 'scrollWidth', { configurable: true, value: 300 });
    await hover();
    expect(cell.getAttribute('title')).toBe('A');
    await leave();
    Object.defineProperty(cell, 'scrollWidth', { configurable: true, value: 0 });
    await hover();
    expect(cell.hasAttribute('title')).toBe(false);
  });
});

describe('Ctrl+D fills down', () => {
  it('the top cell of a block goes down, per column, in one step', async () => {
    await drag([a, 'quantity'], [c, 'normUnitPrice']);
    const event = await ctrl('d');
    expect(event.defaultPrevented).toBe(true); // geen bladwijzer in de browser
    expect(quantities()).toEqual([1.23456, 1.23456, 1.23456]);
    expect(item(c).normUnitPrice).toBe(1234.5);
    expect(steps()).toBe(1);
  });

  it('selected rows: only the column of the cursor, and a post in between keeps what it cannot hold', async () => {
    await select(a, 'unit');
    await act(async () => { s().updateItem(a, 'unit', 'm³'); useAppStore.setState({ undoStack: [] }); });
    await act(async () => s().setSelectionRange(rowOf(a), rowOf(c)));
    await ctrl('d');
    expect([a, b, c].map((id) => item(id).unit)).toEqual(['m³', 'm³', 'm³']);
    expect(quantities()).toEqual([1.23456, 2, 3]);
    expect(steps()).toBe(1);
  });

  it('one row takes the value of the row above, also while the cell is open', async () => {
    await select(c, 'quantity');
    await act(async () => s().startEditing());
    const event = await ctrl('d', editor()!);
    expect(event.defaultPrevented).toBe(true);
    expect(quantities()).toEqual([1.23456, 2, 2]);
    expect(editor()).toBeNull();
    expect(document.activeElement).toBe(grid());
  });

  it('nothing to change leaves no undo step', async () => {
    await act(async () => { s().updateItem(b, 'quantity', 1.23456); useAppStore.setState({ undoStack: [] }); });
    await select(b, 'quantity');
    await ctrl('d');
    expect(steps()).toBe(0);
  });

  it('asks before measurement lines go away', async () => {
    const other = s().addItem(chapter);
    await act(async () => {
      s().updateItem(post, 'quantity', 9);
      s().setMeasurementLines(other, [{ id: 'm1', description: '', count: 2, length: 3, width: null, height: null }] as never);
      useAppStore.setState({ undoStack: [] });
    });
    // Post P en de andere post, met de regels ertussen ingeklapt.
    await act(async () => s().toggleCollapse(post));
    await act(async () => { s().setActiveCell(rowOf(other), colOf('quantity'), other); });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await ctrl('d');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(item(other).measurementLines).toHaveLength(1);
    expect(steps()).toBe(0);
    confirm.mockReturnValue(true);
    await ctrl('d');
    expect(item(other)).toMatchObject({ quantity: 9 });
    expect(item(other).measurementLines).toBeUndefined();
    expect(steps()).toBe(1);
  });
});

describe('Alt+arrow moves rows', () => {
  it('one row up and down within its item, one step each, and the cursor goes along', async () => {
    await select(c, 'description');
    await alt('ArrowUp');
    expect(childrenOf(post)).toEqual(['A', 'C', 'B']);
    expect(s().activeItemId).toBe(c);
    expect(s().activeRow).toBe(rowOf(c));
    expect(steps()).toBe(1);
    await alt('ArrowUp');
    await alt('ArrowUp'); // staat al bovenaan
    expect(childrenOf(post)).toEqual(['C', 'A', 'B']);
    expect(item(c).parentId).toBe(post);
    expect(steps()).toBe(2);
    await alt('ArrowDown');
    expect(childrenOf(post)).toEqual(['A', 'C', 'B']);
  });

  it('several rows together', async () => {
    await select(b, 'description');
    await act(async () => s().setSelectionRange(rowOf(b), rowOf(c)));
    await alt('ArrowUp');
    expect(childrenOf(post)).toEqual(['B', 'C', 'A']);
    expect(steps()).toBe(1);
  });

  it('while a cell is open: what you typed is stored first', async () => {
    await select(a, 'description');
    await act(async () => s().startEditing());
    await type('Beton');
    await alt('ArrowDown', editor()!);
    expect(childrenOf(post)).toEqual(['B', 'Beton', 'C']);
    expect(editor()).toBeNull();
    expect(s().activeItemId).toBe(a);
  });
});
