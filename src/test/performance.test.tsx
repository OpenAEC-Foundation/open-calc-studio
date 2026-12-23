// Snelheid van grote begrotingen: een bewerking raakt alleen wat er echt
// verandert. Geen tijdmetingen (die wisselen per machine), maar wat er
// opnieuw wordt gemaakt, getekend, verstuurd of geladen.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n/config';

const m = vi.hoisted(() => ({ parserLoaded: false, rendered: [] as string[], pushes: [] as Record<string, unknown>[] }));
vi.mock('@ifc-lite/parser', () => { m.parserLoaded = true; return {}; });
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {} }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (cmd: string, payload: { changes: Record<string, unknown> }) => { if (cmd === 'api_push_state') m.pushes.push(payload.changes); } }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main' }) }));
vi.mock('@/components/grid/GridCell', async (original) => {
  const real = await original<typeof import('@/components/grid/GridCell')>();
  return { GridCell: (props: React.ComponentProps<typeof real.GridCell>) => {
    if (props.column.key === 'description') m.rendered.push(props.item.id);
    return <real.GridCell {...props} />;
  } };
});

import { useAppStore } from '@/state/appStore';
import { recalculateItems } from '@/services/calculation/calculator';
import { CostGrid } from '@/components/grid/CostGrid';
import { createExtensionApi } from '@/extensions/extensionApi';
import { initMcpBridge } from '@/services/mcp/mcpBridge';
import '@/components/common/RevisionDialog';
import type { CostItem } from '@/types/costModel';

const row = (p: Partial<CostItem> & { id: string }): CostItem => ({
  parentId: null, sortOrder: 0, code: '', description: p.id, unit: 'st', quantity: null, materialPrice: null,
  laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0, notes: '', ifcGuid: '', rowType: 'regel',
  staartPercentage: null, nr: '', normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
  resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null, ...p,
} as CostItem);
/** Twee hoofdstukken met elk een post en twee regels, en een opslag. */
const estimate = (): CostItem[] => [
  ...['a', 'b'].flatMap((c, i) => [
    row({ id: c, rowType: 'chapter', sortOrder: i }),
    row({ id: `${c}p`, rowType: 'begrotingspost', parentId: c, depth: 1, quantity: 1 }),
    row({ id: `${c}1`, parentId: `${c}p`, depth: 2, sortOrder: 0, quantity: 2, normUnitPrice: 10 }),
    row({ id: `${c}2`, parentId: `${c}p`, depth: 2, sortOrder: 1, quantity: 3, normUnitPrice: 10 }),
  ]),
  row({ id: 'ak', rowType: 'staart_ak', sortOrder: 9, staartPercentage: 5 }),
];
const changedIds = (before: CostItem[], after: CostItem[]) =>
  after.filter((item) => before.find((b) => b.id === item.id) !== item).map((item) => item.id);

const initial = useAppStore.getState();
const store = () => useAppStore.getState();
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useAppStore.setState(initial, true);
  store().addDocument({ id: 'doc', fileName: 'doc', items: estimate(), isModified: false });
});

describe('herberekenen', () => {
  it('laat een post waar niets aan verandert hetzelfde object', () => {
    const items = store().items;
    const again = recalculateItems(items);
    expect(again).not.toBe(items);
    expect(changedIds(items, again)).toEqual([]);
  });

  it('vernieuwt bij een bewerking alleen de regel, zijn ouders en de opslagen', () => {
    const before = store().items;
    store().updateItem('a1', 'quantity', 7);
    expect(changedIds(before, store().items).sort()).toEqual(['a', 'a1', 'ak', 'ap']);
    expect(before.find((i) => i.id === 'a1')!.quantity).toBe(2);
    expect(store().items.find((i) => i.id === 'a')!.total).toBe(100);
  });
});

describe('rijenlijst', () => {
  it('wordt één keer opgebouwd per stand, en opnieuw bij een andere stand', () => {
    const rows = store().getGridRows();
    store().setActiveCell(2, 2);
    expect(store().getGridRows()).toBe(rows);
    store().setGridView(store().gridView === 'st' ? 'wpcalc' : 'st');
    expect(store().getGridRows()).not.toBe(rows);
    const other = store().getGridRows();
    store().toggleCollapse('b');
    expect(store().getGridRows().length).toBeLessThan(other.length);
  });

  it('al gewijzigd is geen nieuwe tabbladenlijst', () => {
    store().updateDocument('doc', { isModified: true });
    const documents = store().documents;
    store().updateDocument('doc', { isModified: true });
    expect(store().documents).toBe(documents);
    store().updateDocument('doc', { isModified: false });
    expect(store().documents.find((d) => d.id === 'doc')!.isModified).toBe(false);
  });
});

describe('grid', () => {
  let root: Root, node: HTMLDivElement;
  beforeEach(async () => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    store().setGridView('st'); store().setViewportHeight(800); store().setActiveCell(0, 1);
    await act(async () => root.render(<CostGrid />));
    m.rendered = [];
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });
  const rendered = () => [...new Set(m.rendered)].sort();
  const text = (id: string, col: string) => node.querySelector(`[data-grid-item-id="${id}"] [data-col="${col}"]`)?.textContent;

  it('tekent na een bewerking alleen de gewijzigde rijen', async () => {
    await act(async () => store().updateItem('a1', 'quantity', 7));
    expect(rendered()).toEqual(['a', 'a1', 'ap']);
    expect(text('ap', 'unitPrice')).toMatch(/^100[.,]00$/);
  });

  it('tekent bij een andere cel alleen de oude en de nieuwe rij', async () => {
    await act(async () => store().setActiveCell(2, 1));
    expect(rendered()).toEqual(['a', 'a1']);
  });

  it('tekent niets zolang er bij het scrollen geen andere rij in beeld komt', async () => {
    await act(async () => { for (let y = 1; y <= 10; y++) store().setScrollTop(y); });
    expect(rendered()).toEqual([]);
  });

  it('een rij die niet opnieuw tekende, voegt toe aan de laatste stand van de begroting', async () => {
    await act(async () => store().updateItem('a1', 'quantity', 7));
    expect(rendered()).not.toContain('b1');
    await act(async () => node.querySelector<HTMLElement>('[data-grid-item-id="b1"] .grid-row-add-btn')!.click());
    expect(store().items.find((i) => i.id === 'a1')!.quantity).toBe(7);
    await act(async () => { const restored = store().undo(); if (restored) store().setItems(restored); });
    expect(store().items.find((i) => i.id === 'a1')!.quantity).toBe(7);
    expect(store().items).toHaveLength(estimate().length);
  });
});

describe('extensies', () => {
  it('ter plekke gewijzigde posten tellen mee bij recalculate, en niet in Ongedaan maken', () => {
    store().pushHistory(store().items, 'eerder');
    const api = createExtensionApi('test', ['data'] as never);
    api.data.getItems().find((i: CostItem) => i.id === 'a1')!.quantity = 7;
    api.data.pushHistory('extensie');
    api.data.recalculate();
    expect(store().items.find((i) => i.id === 'a1')!.quantity).toBe(7);
    for (const step of store().undoStack) expect(step.items.find((i) => i.id === 'a1')!.quantity).toBe(2);
  });
});

describe('desktop-API', () => {
  it('stuurt alleen bij een gewijzigde begroting, en alleen de gewijzigde lijsten', async () => {
    vi.useFakeTimers();
    try {
      m.pushes = [];
      const cleanup = await initMcpBridge();
      expect(m.pushes).toHaveLength(1);
      expect(m.pushes[0].items).toBe(store().items);
      store().setScrollTop(300); store().setActiveCell(1, 1);
      await vi.advanceTimersByTimeAsync(500);
      expect(m.pushes).toHaveLength(1);
      store().updateItem('a1', 'quantity', 7);
      await vi.advanceTimersByTimeAsync(500);
      expect(m.pushes).toHaveLength(2);
      expect(m.pushes[1].items).toBe(store().items);
      expect(m.pushes[1].resourceLibrary).toBeUndefined();
      cleanup();
    } finally { vi.useRealTimers(); }
  });
});

describe('opstarten', () => {
  it('het revisievenster haalt de IFC-lezer niet mee', () => {
    expect(m.parserLoaded).toBe(false);
  });
});
