import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { GridContextMenu } from '@/components/grid/GridContextMenu';
import { assignBranch } from '@/services/grid/branchAssignment';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { makeCostItem } from '@/services/importers/core';
import { serializeProject, deserializeProject } from '@/services/file/fileService';
import { executeDesktopCommand } from '@/services/mcp/desktopCommand';
import { changeLanguage } from '@/i18n/config';

const initial = useAppStore.getState();
const state = () => useAppStore.getState();
let node: HTMLDivElement | undefined, root: Root | undefined;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useAppStore.setState(initial, true);
  await changeLanguage('en');
  state().addDocument({ id: 'variants-150', items: [] });
  state().setSchedule({ branchesEnabled: true, activeBranchId: undefined, branches: [
    { id: 'main', name: 'Main', parentId: null },
    { id: 'a', name: 'Alternative A', parentId: 'main' },
    { id: 'b', name: 'Alternative B', parentId: 'main' },
  ] });
  state().setItems([
    makeCostItem({ id: 'h', rowType: 'chapter' }),
    makeCostItem({ id: 'p', rowType: 'begrotingspost', parentId: 'h', quantity: 1 }),
    makeCostItem({ id: 'r', rowType: 'regel', parentId: 'p', quantity: 2, normUnitPrice: 10 }),
    makeCostItem({ id: 'q', rowType: 'begrotingspost', parentId: 'h', quantity: 1, normUnitPrice: 30 }),
  ]);
  state().updateDocument('variants-150', { isModified: false });
  useAppStore.setState({ undoStack: [], redoStack: [], gridView: 'st', selectionStart: null, selectionEnd: null });
});
afterEach(async () => { if (root) await act(async () => root!.unmount()); node?.remove(); root = undefined; node = undefined; });

describe('assign rows to an estimate variant (#150)', () => {
  it('moves complete subtrees with one undo step, marks dirty and retains native round-trip', () => {
    state().assignItemsToBranch(['p'], 'a');
    expect(state().items.filter(i => i.branchId === 'a').map(i => i.id)).toEqual(['p', 'r']);
    expect(state().undoStack).toHaveLength(1);
    expect(state().documents.find(d => d.id === 'variants-150')?.isModified).toBe(true);
    const saved = deserializeProject(serializeProject(state().schedule, state().items));
    expect(saved.items.find(i => i.id === 'r')?.branchId).toBe('a');
    const previous = state().undo(); if (previous) state().setItems(previous);
    expect(state().items.find(i => i.id === 'r')?.branchId).toBeUndefined();
    const next = state().redo(); if (next) state().setItems(next);
    expect(state().items.find(i => i.id === 'r')?.branchId).toBe('a');
  });
  it('recalculates the chosen variant without counting its sibling', () => {
    state().assignItemsToBranch(['p'], 'a'); state().assignItemsToBranch(['q'], 'b');
    state().setActiveBranch('a');
    expect(variantCalculatedItems(state().items, state().schedule).find(i => i.id === 'h')?.total).toBe(20);
    state().setActiveBranch('b');
    expect(variantCalculatedItems(state().items, state().schedule).find(i => i.id === 'h')?.total).toBe(30);
  });
  it('rejects invisible parents, unknown rows/branches and closing rows without mutation or undo', () => {
    state().assignItemsToBranch(['p'], 'a');
    const items = state().items, undo = state().undoStack;
    expect(() => state().assignItemsToBranch(['r'], 'b')).toThrow('parent');
    expect(() => state().assignItemsToBranch(['missing'], 'a')).toThrow();
    expect(() => state().assignItemsToBranch(['p'], 'missing')).toThrow();
    expect(() => assignBranch([makeCostItem({ id: 'vat', rowType: 'staart_btw' })], state().schedule, ['vat'], 'a')).toThrow();
    expect(state().items).toBe(items); expect(state().undoStack).toBe(undo);
  });
  it('keeps assigning the same variant a no-op', () => {
    state().assignItemsToBranch(['p'], 'a');
    const items = state().items, undo = state().undoStack;
    state().assignItemsToBranch(['p', 'r'], 'a');
    expect(state().items).toBe(items); expect(state().undoStack).toBe(undo);
  });
  it('clears stale selection when assigning a top-level row out of the active view', () => {
    state().setActiveBranch('main'); state().setActiveCell(0, 1, 'h');
    state().assignItemsToBranch(['h'], 'a');
    expect(state().getGridRows()).toHaveLength(0);
    expect(state().activeItemId).toBeNull();
    expect(state().selectionStart).toBeNull();
  });
  it('is callable through the live MCP catalogue with one undo step', async () => {
    await executeDesktopCommand('assignItemsToBranch', { ids: ['p'], branchId: 'a' });
    expect(state().items.find(i => i.id === 'r')?.branchId).toBe('a');
    expect(state().undoStack).toHaveLength(1);
  });
  it.each(['st', 'wpcalc', 'simple', 'inschrijfstaat'] as const)('offers multi-row assignment in %s, skipping synthetic footers', async gridView => {
    useAppStore.setState({ gridView, selectionStart: 1, selectionEnd: 3 });
    const expected = state().getGridRows().slice(1, 4).filter(i => !i.id.startsWith('footer:')).map(i => i.id);
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    await act(async () => root!.render(<GridContextMenu x={10} y={10} rowIndex={1} itemId="p" onClose={() => {}} />));
    const select = node.querySelector('select')!;
    expect(select).not.toBeNull();
    await act(async () => { select.value = 'a'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    for (const id of expected) expect(state().items.find(i => i.id === id)?.branchId).toBe('a');
    expect(state().undoStack).toHaveLength(1);
  });
});
