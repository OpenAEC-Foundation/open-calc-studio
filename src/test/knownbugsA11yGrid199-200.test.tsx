// knownbugs 199: het hoofdgrid meldt zijn rollen (grid, row, gridcell), het
// aantal rijen, de actieve cel en een naam voor de editor.
// knownbugs 200: het contextmenu opent met het toetsenbord op de actieve rij
// en is met pijltjes en Escape te bedienen; de focus gaat terug naar het grid.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CostGrid } from '@/components/grid/CostGrid';
import { SubSheetRowContextMenu } from '@/components/grid/SubSheetRowContextMenu';
import { getColumnsForView } from '@/components/grid/gridConstants';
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

const columns = getColumnsForView('st', false);
const descCol = columns.findIndex((c) => c.key === 'description');
let node: HTMLDivElement, root: Root;
const s = () => useAppStore.getState();

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState({
    gridView: 'st', viewportHeight: 600, scrollTop: 0,
    schedule: { ...s().schedule, branchesEnabled: false },
    items: [
      mkItem({ id: 'h1', rowType: 'chapter', description: 'Chapter', sortOrder: 0 }),
      mkItem({ id: 'a', parentId: 'h1', depth: 1, description: 'Beton', quantity: 7, sortOrder: 0 }),
      mkItem({ id: 'b', parentId: 'h1', depth: 1, description: 'Staal', quantity: 3, sortOrder: 1 }),
    ],
  } as never);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});

afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  document.body.innerHTML = '';
});

const gridEl = () => node.querySelector<HTMLElement>('.cost-grid')!;
const menu = () => node.querySelector<HTMLElement>('.grid-context-menu');
const press = (el: Element, key: string, init: KeyboardEventInit = {}) =>
  act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })); });

describe('knownbug 199: rollen en aria in het hoofdgrid', () => {
  beforeEach(async () => { await act(async () => root.render(<CostGrid />)); });

  it('grid, rijen en cellen hebben een rol en een positie', () => {
    const grid = gridEl();
    const rows = s().getGridRows().length;
    expect(grid.getAttribute('role')).toBe('grid');
    expect(grid.getAttribute('aria-label')).toBeTruthy();
    expect(grid.getAttribute('aria-rowcount')).toBe(String(rows + 1));
    const header = node.querySelector('.grid-header')!;
    expect(header.getAttribute('role')).toBe('row');
    expect(header.querySelectorAll('[role="columnheader"]').length).toBe(columns.length);
    const row = node.querySelector('[data-row-index="1"]')!;
    expect(row.getAttribute('role')).toBe('row');
    expect(row.getAttribute('aria-rowindex')).toBe('3');
    const cells = row.querySelectorAll('[role="gridcell"]');
    expect(cells.length).toBe(columns.length);
    expect(cells[descCol].getAttribute('aria-colindex')).toBe(String(descCol + 1));
    expect(cells[descCol].textContent).toContain('Beton');
  });

  it('de actieve cel is de aria-activedescendant van het grid', async () => {
    await act(async () => { s().setActiveCell(2, descCol, 'b'); });
    const id = gridEl().getAttribute('aria-activedescendant');
    expect(id).toBeTruthy();
    const cell = document.getElementById(id!)!;
    expect(cell.getAttribute('role')).toBe('gridcell');
    expect(cell.textContent).toContain('Staal');
    expect(cell.getAttribute('aria-selected')).toBe('true');
  });

  it('de editor heeft de kolomnaam als label', async () => {
    await act(async () => { s().setActiveCell(1, descCol, 'a'); s().startEditing(); });
    const editor = node.querySelector<HTMLElement>('.grid-cell-editor')!;
    expect(editor.getAttribute('aria-label')).toBe(columns[descCol].label);
  });
});

describe('knownbug 200: contextmenu met het toetsenbord', () => {
  beforeEach(async () => { await act(async () => root.render(<CostGrid />)); });

  async function openWithKeyboard() {
    await act(async () => { s().setActiveCell(1, descCol, 'a'); gridEl().focus(); });
    await press(gridEl(), 'F10', { shiftKey: true });
  }

  it('Shift+F10 opent het menu op de actieve rij, met de focus op het eerste item', async () => {
    await openWithKeyboard();
    const m = menu()!;
    expect(m).not.toBeNull();
    expect(m.getAttribute('role')).toBe('menu');
    const items = [...m.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.length).toBeGreaterThan(3);
    expect(document.activeElement).toBe(items[0]);
  });

  it('een contextmenu-gebeurtenis zonder rij onder de muis (toets) gebruikt de actieve rij', async () => {
    await act(async () => { s().setActiveCell(2, descCol, 'b'); gridEl().focus(); });
    await act(async () => { gridEl().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 0 })); });
    expect(menu()).not.toBeNull();
    expect(s().activeRow).toBe(2);
  });

  it('pijltjes lopen door de items zonder de gridcursor te verplaatsen; Escape sluit en geeft de focus terug', async () => {
    await openWithKeyboard();
    const items = [...menu()!.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter((el) => !(el as HTMLButtonElement).disabled);
    await press(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(items[1]);
    await press(document.activeElement!, 'End');
    expect(document.activeElement).toBe(items[items.length - 1]);
    await press(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(items[0]);
    expect(s().activeRow).toBe(1);
    await press(document.activeElement!, 'Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(gridEl());
  });

  it('het submenu Verplaats naar opent met de focus erin; Escape sluit eerst alleen het submenu', async () => {
    await act(async () => { useAppStore.setState({ items: [...s().items, mkItem({ id: 'h2', rowType: 'chapter', description: 'Second', sortOrder: 1 })] } as never); });
    await openWithKeyboard();
    const opener = menu()!.querySelector<HTMLElement>('[aria-haspopup="menu"]')!;
    expect(opener.getAttribute('aria-expanded')).toBe('false');
    await act(async () => { opener.focus(); opener.click(); });
    const sub = menu()!.querySelector<HTMLElement>('.grid-context-submenu')!;
    expect(sub.getAttribute('role')).toBe('menu');
    expect(opener.getAttribute('aria-expanded')).toBe('true');
    expect(sub.contains(document.activeElement)).toBe(true);
    expect(document.activeElement!.textContent).toContain('Second');
    await press(document.activeElement!, 'Escape');
    expect(menu()).not.toBeNull();
    expect(menu()!.querySelector('.grid-context-submenu')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('het kolomkopmenu heeft de rol menu en luistert naar pijltjes en Escape', async () => {
    const head = node.querySelectorAll<HTMLElement>('.grid-header-cell')[descCol];
    await act(async () => { head.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })); });
    const m = node.querySelector<HTMLElement>('.column-header-menu')!;
    expect(m.getAttribute('role')).toBe('menu');
    const first = document.activeElement as HTMLElement;
    expect(m.contains(first)).toBe(true);
    await press(first, 'ArrowDown');
    expect(document.activeElement).not.toBe(first);
    expect(m.contains(document.activeElement)).toBe(true);
    await press(document.activeElement!, 'Escape');
    expect(node.querySelector('.column-header-menu')).toBeNull();
  });
});

describe('knownbug 200: rijkleurmenu van een rekenblad', () => {
  it('sluit met Escape en heeft menurollen', async () => {
    const onClose = vi.fn();
    await act(async () => root.render(<SubSheetRowContextMenu sheetId="s" rowIndex={0} x={10} y={10} onClose={onClose} />));
    const m = node.querySelector<HTMLElement>('.subsheet-row-menu')!;
    expect(m.getAttribute('role')).toBe('menu');
    expect(m.getAttribute('aria-label')).toBeTruthy();
    const items = m.querySelectorAll<HTMLElement>('[role="menuitem"]');
    expect(document.activeElement).toBe(items[0]);
    await press(items[0], 'Escape');
    expect(onClose).toHaveBeenCalled();
  });
});
