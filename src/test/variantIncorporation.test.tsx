import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { planIncorporation } from '@/services/grid/branchIncorporation';
import { BranchTreeEditor } from '@/components/panels/BranchTreeEditor';
import { changeLanguage } from '@/i18n/config';
import { makeCostItem } from '@/services/importers/core';
import { useAppStore } from '@/state/appStore';
import type { Branch, CostItem } from '@/types/costModel';

// "Adopt" in the variant tree: an option becomes final (#161, idea and first version by Juan).

const branches: Branch[] = [
  { id: 'main', name: 'main', parentId: null },
  { id: 'set', name: 'Roof', parentId: 'main' },
  { id: 'a', name: 'Tiles', parentId: 'set' },
  { id: 'b', name: 'Slate', parentId: 'set' },
  { id: 'b1', name: 'Slate grey', parentId: 'b' },
  { id: 'ext', name: 'Extension', parentId: 'main' },
];
const row = (id: string, branchId: string, parentId: string | null = null): CostItem =>
  makeCostItem({ id, rowType: parentId ? 'regel' : 'begrotingspost', branchId, parentId });
const items = [row('base', 'main'), row('setRow', 'set'), row('aRow', 'a'), row('bRow', 'b'), row('bChild', 'main', 'bRow'), row('b1Row', 'b1'), row('extRow', 'ext')];

describe('planIncorporation', () => {
  it('moves the option and its set to main and drops the other options with all rows below them', () => {
    const plan = planIncorporation(items, branches, 'a')!;
    expect(plan.incorporated).toEqual(['a', 'set']);
    expect(plan.discarded.sort()).toEqual(['b', 'b1']);
    expect(plan.movedIds.sort()).toEqual(['aRow', 'setRow']);
    expect(plan.deletedIds.sort()).toEqual(['b1Row', 'bChild', 'bRow']);
    expect(plan.items.map(item => item.id)).toEqual(['base', 'setRow', 'aRow', 'extRow']);
    expect(plan.items.find(item => item.id === 'aRow')!.branchId).toBe('main');
    expect(plan.branches.map(branch => branch.id)).toEqual(['main', 'ext']);
  });

  it('refuses main, unknown variants and a variant with options on top of it', () => {
    expect(planIncorporation(items, branches, 'main')).toBeNull();
    expect(planIncorporation(items, branches, 'nope')).toBeNull();
    expect(planIncorporation(items, branches, 'set')).toBeNull();
    expect(planIncorporation(items, branches, 'b')).toBeNull();
  });

  it('leaves the other variants on main alone', () => {
    const plan = planIncorporation(items, branches, 'ext')!;
    expect(plan.discarded).toEqual([]);
    expect(plan.deletedIds).toEqual([]);
    expect(plan.branches.map(branch => branch.id)).toEqual(['main', 'set', 'a', 'b', 'b1']);
  });

  it('takes the whole chain for a nested option', () => {
    const plan = planIncorporation(items, branches, 'b1')!;
    expect(plan.incorporated).toEqual(['b1', 'b', 'set']);
    expect(plan.discarded).toEqual(['a']);
    expect(plan.deletedIds).toEqual(['aRow']);
  });
});

describe('Adopt button in the variant tree', () => {
  const initial = useAppStore.getState();
  let root: Root | undefined, node: HTMLDivElement;
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await changeLanguage('en'); useAppStore.setState(initial, true);
    const state = useAppStore.getState();
    state.addDocument({ id: 'adopt-doc', items });
    state.setSchedule({ branchesEnabled: true, branches, activeBranchId: 'b1' });
  });
  afterEach(async () => { if (root) await act(async () => root!.unmount()); root = undefined; node?.remove(); vi.restoreAllMocks(); });

  it('is there for options only, asks first, and adopts in one undo step', async () => {
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    await act(async () => root!.render(<BranchTreeEditor />));
    const adopt = () => [...node.querySelectorAll('button')].filter(button => button.textContent === 'Adopt');
    // Tiles, Slate grey and Extension; not main, Roof or Slate, which have options on top of them.
    expect(adopt()).toHaveLength(3);

    const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await act(async () => adopt()[0].click());
    expect(ask.mock.calls[0][0]).toContain("Add 'Tiles' to the estimate? Rows that move to main: 2.");
    expect(ask.mock.calls[0][0]).toContain("Removed with their rows: 'Slate'. Rows deleted: 3.");
    expect(useAppStore.getState().schedule.branches).toHaveLength(6);

    const steps = useAppStore.getState().undoStack.length;
    await act(async () => adopt()[0].click());
    const state = useAppStore.getState();
    expect(state.schedule.branches!.map(branch => branch.id)).toEqual(['main', 'ext']);
    expect(state.schedule.activeBranchId).toBe('main');
    // A new estimate also has its markup rows; only ours count here.
    expect(state.items.map(item => item.id).filter(id => items.some(own => own.id === id))).toEqual(['base', 'setRow', 'aRow', 'extRow']);
    expect(state.undoStack).toHaveLength(steps + 1);
    expect(state.undoStack[state.undoStack.length - 1].description).toBe('Add option to the estimate');
  });
});
