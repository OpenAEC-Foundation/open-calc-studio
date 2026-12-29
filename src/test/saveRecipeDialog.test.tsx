// Bewaren als recept (#233): het menu-item bij een post met regels, en het venster.
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SaveRecipeDialog from '@/components/recipes/SaveRecipeDialog';
import { GridContextMenu } from '@/components/grid/GridContextMenu';
import { useAppStore } from '@/state/appStore';
import { makeCostItem } from '@/services/importers/core';
import { evaluateRecipe } from '@/services/recipes';
import { getQuantityOrigin } from '@/services/quantity/quantityOrigin';
import { loadOwnRecipes } from '@/services/recipes/ownRecipes';
import type { CostItem } from '@/types/costModel';
import i18next from '@/i18n/config';

const initial = useAppStore.getState();
const store = () => useAppStore.getState();
const post = () => store().items.find((i) => i.id === 'balk')!;
let root: Root, node: HTMLDivElement;

const render = async (element: ReactElement) => {
  await act(async () => root.render(element));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
};
const click = (el: HTMLElement) => act(async () => { el.click(); });
const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
const cells = () => [...document.querySelectorAll('.save-recipe tbody tr')].map((tr) => [...tr.querySelectorAll('td')].slice(0, 3).map((td) => td.textContent));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  await i18next.changeLanguage('nl');
  useAppStore.setState(initial, true);
  store().setItems([
    makeCostItem({ id: 'h1', rowType: 'chapter', description: 'Fundering' }),
    makeCostItem({ id: 'balk', rowType: 'begrotingspost', parentId: 'h1', depth: 1, description: 'Funderingsbalk', quantity: 25, unit: 'm' }),
    makeCostItem({ id: 'bekisting', rowType: 'regel', parentId: 'balk', depth: 2, description: 'Bekisting', quantity: 15, unit: 'm²', normUnitPrice: 10, resourceType: 'materiaal' }),
    makeCostItem({ id: 'aanvoer', rowType: 'regel', parentId: 'balk', depth: 2, description: 'Aanvoer', quantity: 1, unit: 'st', normUnitPrice: 75, resourceType: 'materieel' }),
    makeCostItem({ id: 'kaal', rowType: 'begrotingspost', parentId: 'h1', depth: 1, description: 'Zonder regels', quantity: 1 }),
  ]);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); await i18next.changeLanguage('en'); });

describe('Bewaren als recept', () => {
  it.each([['balk', true], ['kaal', false], ['h1', false], ['bekisting', false]])('menu van %s heeft het item: %s', async (id, shown) => {
    const onSaveRecipe = vi.fn();
    await render(<GridContextMenu x={0} y={0} rowIndex={0} itemId={id} onClose={() => {}} onSaveRecipe={onSaveRecipe} />);
    const item = button('Bewaren als recept…');
    expect(!!item).toBe(shown);
    if (item) { await click(item); expect(onSaveRecipe.mock.calls[0][0].id).toBe(id); }
  });

  it('toont de verhouding, laat een regel vast zetten en bewaart het recept', async () => {
    await render(<SaveRecipeDialog post={post()} onClose={() => {}} />);
    expect(cells()).toEqual([['Bekisting', '15 m²', '0,6 m² per m'], ['Aanvoer', '1 st', '0,04 st per m']]);
    const select = document.querySelectorAll<HTMLSelectElement>('.save-recipe-follows select')[1];
    await act(async () => { select.value = 'fixed'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(cells()[1]).toEqual(['Aanvoer', '1 st', '1 st']);

    await click(button('Opslaan')!);
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Eigen recepten');
    expect(button('Opslaan')).toBeUndefined();
    const [recipe] = loadOwnRecipes();
    expect(recipe.name).toBe('Funderingsbalk');
    expect(evaluateRecipe(recipe, { aantal: 50 }).lines.map((l) => l.quantity)).toEqual([30, 1]);
  });

  it('nog eens bewaren onder dezelfde naam vervangt het recept, met een melding vooraf', async () => {
    await render(<SaveRecipeDialog key="1" post={post()} onClose={() => {}} />);
    expect(document.querySelector('[role="note"]')).toBeNull();
    await click(button('Opslaan')!);
    await render(<SaveRecipeDialog key="2" post={post()} onClose={() => {}} />);
    expect(document.querySelector('[role="note"]')?.textContent).toContain('vervangt');
    await click(button('Opslaan')!);
    expect(loadOwnRecipes()).toHaveLength(1);
  });

  it('zegt niet dat het bewaard is als de opslag weigert', async () => {
    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    await render(<SaveRecipeDialog post={post()} onClose={() => {}} />);
    await click(button('Opslaan')!);
    refuse.mockRestore();
    expect(document.querySelector('[role="status"]')).toBeNull();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Niet bewaard');
    expect(button('Opslaan')).toBeDefined();
  });

  it('een dubbelklik op Opslaan sluit het venster niet', async () => {
    const onClose = vi.fn();
    await render(<SaveRecipeDialog post={post()} onClose={onClose} />);
    await click(button('Opslaan')!);
    const close = [...document.querySelectorAll<HTMLButtonElement>('.save-recipe-footer button')][0];
    await act(async () => { close.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })); });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { close.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('procentregels als bedrag, een regel met prijs en loon als twee delen met één keuze, een minregel negatief', async () => {
    store().setItems([
      ...store().items,
      makeCostItem({ id: 'mix', rowType: 'regel', parentId: 'balk', depth: 2, description: 'Metselen', quantity: 25, unit: 'm', normUnitPrice: 2, laborPrice: 3, resourceType: 'materiaal' }),
      makeCostItem({ id: 'min', rowType: 'regel', parentId: 'balk', depth: 2, description: 'Aftrek', quantity: -5, unit: 'm', normUnitPrice: 1, resourceType: 'materiaal' }),
      makeCostItem({ id: 'pct', rowType: 'regel', parentId: 'balk', depth: 2, description: 'Opslag', quantity: 25, unit: '%', normQuantity: 0.1, percentageBase: 'running', resourceType: 'materiaal' }),
    ]);
    await render(<SaveRecipeDialog post={post()} onClose={() => {}} />);
    const rows = cells();
    expect(rows.slice(2, 5).map((r) => [r[0], r[1]])).toEqual([['Metselen (Materiaal)', '25 m'], ['Metselen (Arbeid)', '25 m'], ['Aftrek', '-5 m']]);
    expect(rows[5][1]).toContain('€');
    expect(rows[5][2]).toMatch(/€.*per m/);
    expect(document.querySelectorAll('.save-recipe-follows select')).toHaveLength(5);
    expect(document.querySelector('[role="note"]')?.textContent).toContain('Opslag');
  });

  it('de herkomst van een regel die volgt toont de verhouding', () => {
    const items = store().items.map((i) => (i.id === 'bekisting' ? { ...i, quantityPerParent: 0.6 } : i));
    expect(getQuantityOrigin(items.find((i) => i.id === 'bekisting')!, { schedule: store().schedule, subSheets: [], items }).formula).toBe('0,6 m² per m');
  });

  it('zegt wat er moet als de post geen aantal heeft', async () => {
    store().updateItem('balk', 'quantity', null as CostItem['quantity']);
    await render(<SaveRecipeDialog post={post()} onClose={() => {}} />);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('geen aantal');
    expect(button('Opslaan')).toBeUndefined();
  });
});
