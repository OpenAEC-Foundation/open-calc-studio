// knownbugs 200: het kolomkopmenu en het rijkleurmenu van een rekenblad zijn met het toetsenbord te openen.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CostGrid } from '@/components/grid/CostGrid';
import { SubSheetEditor } from '@/components/grid/SubSheetEditor';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { useAppStore } from '@/state/appStore';

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
let node: HTMLDivElement, root: Root;
beforeAll(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useAppStore.setState(initial, true);
  s().addDocument({ id: 'doc', items: [] });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

const show = (ui: ReactNode) => act(async () => root.render(ui));
const press = (key: string, init: KeyboardEventInit = {}) => act(async () => {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
});
/** Wat de browser na de menutoets stuurt, op het element met de focus. */
const menuKey = async () => {
  await press('ContextMenu');
  await act(async () => { document.activeElement!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 0 })); });
};

describe('kolomkop van het grid', () => {
  const columns = getColumnsForView('st', false);
  const at = columns.findIndex(c => c.key === 'description');
  const heads = () => [...node.querySelectorAll<HTMLElement>('.grid-header-cell')];
  const menu = () => node.querySelector<HTMLElement>('.column-header-menu');
  beforeEach(async () => {
    useAppStore.setState({ gridView: 'st', viewportHeight: 600, scrollTop: 0 });
    const chapter = s().addChapter(null); s().addItem(chapter);
    await show(<CostGrid />);
    await act(async () => { s().setActiveCell(0, at, chapter); node.querySelector<HTMLElement>('.cost-grid')!.focus(); });
  });

  it('pijl omhoog gaat naar de kop, Shift+F10 opent het menu en Escape geeft de focus terug', async () => {
    await press('ArrowUp');
    expect(document.activeElement).toBe(heads()[at]);
    await press('F10', { shiftKey: true });
    expect(menu()?.getAttribute('aria-label')).toBe(columns[at].label);
    expect(menu()!.contains(document.activeElement)).toBe(true);
    await press('Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(heads()[at]);
    await press('ArrowDown');
    expect(document.activeElement).toBe(node.querySelector('.cost-grid'));
    expect(heads()[at].hasAttribute('tabindex')).toBe(false); // een klik geeft de focus weer aan het grid
    expect(s().activeRow).toBe(0);
  });

  it('een letter op de kop begint gewoon te typen in de actieve cel', async () => {
    await press('ArrowUp');
    await press('Shift');
    expect(document.activeElement).toBe(heads()[at]);
    await press('b');
    expect(document.activeElement).not.toBe(heads()[at]);
    expect(s().isEditing).toBe(true);
    expect(s().editValue).toBe('b');
  });

  it('de menutoets opent alleen het menu van de kop, ook na een pijl opzij', async () => {
    await press('ArrowUp');
    await press('ArrowRight');
    const head = document.activeElement as HTMLElement, index = heads().indexOf(head);
    expect(index).toBeGreaterThan(at);
    await menuKey();
    expect(menu()?.getAttribute('aria-label')).toBe(columns[index].label);
    expect(node.querySelectorAll('.grid-context-menu')).toHaveLength(1);
    expect(s().activeCol).toBe(at);
  });

  it('na het verbergen van de kolom staat de focus weer op het grid', async () => {
    await press('ArrowUp');
    await press('ArrowRight');
    const head = document.activeElement!;
    await press('F10', { shiftKey: true });
    await act(async () => { menu()!.querySelectorAll<HTMLElement>('button')[1].click(); });
    expect(head.getAttribute('aria-hidden')).toBe('true');
    expect(document.activeElement).toBe(node.querySelector('.cost-grid'));
  });
});

describe('rijkop van een rekenblad', () => {
  const menu = () => node.querySelector<HTMLElement>('.subsheet-row-menu');
  const head = (row: number) => node.querySelector<HTMLElement>(`[data-row-header="${row}"]`)!;
  let sheetId = '';
  beforeEach(async () => {
    sheetId = s().addSubSheet('Blad');
    await show(<SubSheetEditor sheetId={sheetId} />);
    await act(async () => { node.querySelector('[data-ref="A2"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); });
    await act(async () => { node.querySelector<HTMLElement>('.subsheet-container')!.focus(); });
  });

  it('pijl links in kolom A gaat naar de rijkop; daar kies je een kleur met het toetsenbord', async () => {
    await press('ArrowLeft');
    expect(document.activeElement).toBe(head(2));
    await press('ArrowDown');
    expect(document.activeElement).toBe(head(3));
    await press('F10', { shiftKey: true });
    await press('ArrowDown');
    await act(async () => (document.activeElement as HTMLElement).click());
    expect(s().subSheets.find(x => x.id === sheetId)!.rowColors?.[2]).toBe('#fff3e0');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(head(3));
    await press('ArrowRight');
    expect(document.activeElement).toBe(node.querySelector('.subsheet-container'));
  });

  it('een letter op de rijkop begint gewoon te typen in de cel ernaast', async () => {
    await press('ArrowLeft');
    await press('7');
    const input = node.querySelector<HTMLInputElement>('[data-ref="A2"] input');
    expect(input?.value).toBe('7');
  });

  it('de menutoets werkt ook; het menu blijft open als de muis eruit gaat en sluit bij een klik ernaast', async () => {
    await press('ArrowLeft');
    await menuKey();
    expect(menu()).not.toBeNull();
    expect(node.querySelector('.subsheet-context-menu')).toBeNull();
    await act(async () => { menu()!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })); });
    expect(menu()).not.toBeNull();
    await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(menu()).toBeNull();
  });
});
