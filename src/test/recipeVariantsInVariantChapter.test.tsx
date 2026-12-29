// Recipe variants placed in a chapter of one variant are variants of that variant.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import CostRecipeDialog from '@/components/recipes/CostRecipeDialog';
import { useAppStore } from '@/state/appStore';
import { makeCostItem } from '@/services/importers/core';
import { recipeVariantParent } from '@/services/recipes';
import i18next from '@/i18n/config';

const initial = useAppStore.getState();
const store = () => useAppStore.getState();
let root: Root, node: HTMLDivElement;

const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;
const click = (el: HTMLElement) => act(async () => { el.click(); });

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  store().setSchedule({ branchesEnabled: true, activeBranchId: undefined, branches: [
    { id: 'main', name: 'main', parentId: null },
    { id: 'x', name: 'X', parentId: 'main' },
  ] });
  store().setItems([
    makeCostItem({ id: 'h1', rowType: 'chapter', description: 'Shared' }),
    makeCostItem({ id: 'hx', rowType: 'chapter', description: 'Only in X', branchId: 'x' }),
  ]);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<CostRecipeDialog open onClose={() => {}} />));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

describe('recipe variants in a chapter of a variant', () => {
  it('a recipe variant placed in a chapter of variant X is visible when its own variant is chosen', async () => {
    const row = store().getGridRows().findIndex((r) => r.id === 'hx');
    expect(row).toBeGreaterThanOrEqual(0);
    await act(async () => store().setActiveCell(row, 0));
    await click(button('Add these dimensions as a variant'));
    await click(button('Place variants as estimate variants'));

    const post = store().items.find((i) => i.rowType === 'begrotingspost')!;
    expect(post).toMatchObject({ parentId: 'hx' });
    expect(post.branchId).toBeTruthy();
    await act(async () => store().setActiveBranch(post.branchId ?? undefined));
    expect(store().getGridRows().map((r) => r.id)).toContain(post.id);
  });

  it('in a shared chapter they belong to no other variant; a chapter below one of X counts as X', () => {
    const items = [...store().items, makeCostItem({ id: 'sub', rowType: 'chapter', parentId: 'hx', depth: 1 }),
      makeCostItem({ id: 'main', rowType: 'chapter', branchId: 'main' })];
    expect(['h1', 'main', 'hx', 'sub', null].map((id) => recipeVariantParent(items, id))).toEqual([null, null, 'x', 'x', null]);
  });
});
