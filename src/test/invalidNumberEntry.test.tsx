// #276: een getal dat niet klopt verdween zonder melding: de cel ging dicht
// en de oude waarde stond er weer. Enter, Tab en de pijltjes houden de cel nu
// open, met een rode rand en een korte uitleg. Escape en wegklikken zetten de
// oude waarde terug, zoals altijd.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CostGrid } from '@/components/grid/CostGrid';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { invalidEntry } from '@/components/grid/invalidEntry';
import type { GridView } from '@/state/slices/uiSlice';
import { useAppStore } from '@/state/appStore';
import type { CostItem } from '@/types/costModel';
import i18next from '@/i18n/config';

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'st', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'regel', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

const colOf = (key: string, view: GridView = 'st') => getColumnsForView(view, false).findIndex((c) => c.key === key);
const s = () => useAppStore.getState();
let node: HTMLDivElement, root: Root;

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('nl');
  useAppStore.setState({
    gridView: 'st', viewportHeight: 600, scrollTop: 0, undoStack: [], redoStack: [],
    schedule: { ...s().schedule, branchesEnabled: false },
    items: [
      mkItem({ id: 'h1', rowType: 'chapter', description: 'Hoofdstuk' }),
      mkItem({ id: 'p', parentId: 'h1', depth: 1, rowType: 'begrotingspost', description: 'Post' }),
      mkItem({ id: 'a', parentId: 'p', depth: 2, description: 'Beton', quantity: 7 }),
      mkItem({ id: 'b', parentId: 'p', depth: 2, description: 'Staal', quantity: 3, sortOrder: 1 }),
    ],
  } as never);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<CostGrid />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
});

const editor = () => node.querySelector<HTMLInputElement>('input.grid-cell-editor');
const hint = () => node.querySelector('.grid-cell-problem');
const quantityOf = (id: string) => s().items.find((i) => i.id === id)!.quantity;
const nextFrame = () => act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });
const press = (key: string, init: KeyboardEventInit = {}) => act(async () => {
  editor()!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
});
const type = (text: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(editor()!, text);
  editor()!.dispatchEvent(new Event('input', { bubbles: true }));
});
/** Het aantal van regel a (rij 2) openen. */
const openQuantity = async () => {
  await act(async () => { s().setActiveCell(2, colOf('quantity'), 'a'); s().startEditing(); });
  expect(editor()!.value).toBe('7');
};

describe('a wrong number keeps the cell open (#276)', () => {
  it.each([['Enter', {}], ['Tab', {}], ['Tab', { shiftKey: true }], ['ArrowDown', {}], ['ArrowUp', {}]] as const)(
    '%s %o: red, with a hint, and nothing is lost', async (key, init) => {
      await openQuantity();
      const field = editor();
      await type('12,5x');
      expect(field!.getAttribute('aria-invalid')).toBeNull(); // niet al tijdens het typen
      await press(key, init);
      await nextFrame();
      expect(editor()).toBe(field);
      expect(field!.value).toBe('12,5x');
      expect(s().activeItemId).toBe('a');
      expect(field!.getAttribute('aria-invalid')).toBe('true');
      expect(hint()!.textContent).toBe('Vul een geldig getal in.');
      expect(hint()!.getAttribute('role')).toBe('alert');
      expect(field!.getAttribute('aria-describedby')).toBe(hint()!.id);
      expect(quantityOf('a')).toBe(7);
      expect(s().undoStack).toHaveLength(0);
    });

  it('the red goes away while you correct the number, and Enter then stores it', async () => {
    await openQuantity();
    await type('12,5x');
    await press('Enter');
    await type('12,5');
    expect(editor()!.getAttribute('aria-invalid')).toBeNull();
    expect(hint()).toBeNull();
    await press('Enter');
    expect(quantityOf('a')).toBe(12.5);
    expect(s().activeItemId).toBe('b');
    expect(s().undoStack).toHaveLength(1);
  });

  it('Escape puts the old value back', async () => {
    await openQuantity();
    await type('12,5x');
    await press('Enter');
    await press('Escape');
    expect(editor()).toBeNull();
    expect(quantityOf('a')).toBe(7);
    expect(s().undoStack).toHaveLength(0);
  });

  it('clicking elsewhere puts the old value back', async () => {
    const other = document.createElement('input');
    document.body.append(other);
    await openQuantity();
    await type('12,5x');
    await press('Enter');
    await act(async () => other.focus());
    expect(editor()).toBeNull();
    expect(document.activeElement).toBe(other);
    expect(quantityOf('a')).toBe(7);
  });

  it.each([['=12,5*3', 37.5], ['1.234,5', 1234.5], ['', null]] as const)('"%s" is stored as before', async (text, value) => {
    await openQuantity();
    await type(text);
    await press('Enter');
    expect(quantityOf('a')).toBe(value);
    expect(s().activeItemId).toBe('b');
  });

  it('text in a description is never wrong', async () => {
    await act(async () => { s().setActiveCell(2, colOf('description'), 'a'); s().startEditing(); });
    await type('12,5x');
    await press('Enter');
    expect(s().items.find((i) => i.id === 'a')!.description).toBe('12,5x');
  });
});

describe('invalidEntry: what the cell refuses', () => {
  const column = (key: string, view: GridView = 'st') => getColumnsForView(view, false)[colOf(key, view)];
  const line = mkItem({ id: 'r' });

  it('an unfinished sum and a division by zero', () => {
    for (const text of ['12*', '=3*(4', '10/0', 'abc']) {
      expect(invalidEntry(line, column('quantity'), text, 'st'), text).toBe('common:mobile.invalidNumber');
    }
    expect(invalidEntry(line, column('quantity'), '=3*(4+1)', 'st')).toBeNull();
    expect(invalidEntry(line, column('quantity'), '-2,5', 'st')).toBeNull();
  });

  it('the amount of the rounding row', () => {
    const rounding = mkItem({ id: 's', rowType: 'staart_afronding' });
    expect(invalidEntry(rounding, column('total'), 'x', 'st')).toBe('common:mobile.invalidNumber');
    expect(invalidEntry(rounding, column('total'), '100', 'st')).toBeNull();
  });

  it('the hourly wage: a group or an amount above 0', () => {
    const wage = column('tarief', 'wpcalc');
    for (const text of ['a', 'B', '70', '70,50', '€ 70', '']) expect(invalidEntry(line, wage, text, 'wpcalc'), text).toBeNull();
    expect(invalidEntry(line, wage, 'D', 'wpcalc')).toBe('common:mobile.invalidNumber');
    expect(invalidEntry(line, wage, '0', 'wpcalc')).toBe('grid:wageAboveZero');
    expect(i18next.t('grid:wageAboveZero')).toBe('Vul een uurloon boven 0 in.');
  });
});
