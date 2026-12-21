// Kostenrecept in de app: de dialoog rekent zoals de library, zet een recept
// als post met regels in de begroting en zet varianten als begrotingsvarianten.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import CostRecipeDialog from '@/components/recipes/CostRecipeDialog';
import { useAppStore } from '@/state/appStore';
import { makeCostItem } from '@/services/importers/core';
import { evaluateRecipe, getRecipe, recipeEstimateItems, recipePlacementFor } from '@/services/recipes';
import { loadOwnRecipes, parseRecipeFile, recipeFileText, removeOwnRecipe, saveOwnRecipe } from '@/services/recipes/ownRecipes';
import i18next from '@/i18n/config';

const initial = useAppStore.getState();
const store = () => useAppStore.getState();
let root: Root, node: HTMLDivElement;
let closed = 0;

const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;
const field = (label: string) => {
  const el = [...document.querySelectorAll<HTMLLabelElement>('.cost-recipe-field label')].find((l) => l.textContent?.startsWith(label))!;
  return document.getElementById(el.htmlFor) as HTMLInputElement | HTMLSelectElement;
};
const type = (el: HTMLInputElement | HTMLSelectElement, value: string) => act(async () => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
});
const click = (el: HTMLElement) => act(async () => { el.click(); });

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  store().setItems([
    makeCostItem({ id: 'h1', rowType: 'chapter', description: 'Vloeren' }),
    makeCostItem({ id: 'p1', rowType: 'begrotingspost', parentId: 'h1', depth: 1, description: 'Bestaand', quantity: 1, normUnitPrice: 100 }),
    makeCostItem({ id: 'h2', rowType: 'chapter', description: 'Fundering' }),
  ]);
  closed = 0;
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<CostRecipeDialog open onClose={() => { closed++; }} />));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

describe('kostenrecept: services', () => {
  it('zet een recept als post met regels onder het hoofdstuk van de gekozen rij', () => {
    const recipe = getRecipe('houten-balklaag')!;
    const evaluation = evaluateRecipe(recipe);
    const items = store().items;
    expect(recipePlacementFor(items, 'p1')).toEqual({ parentId: 'h1', depth: 1 });
    expect(recipePlacementFor(items, 'h2')).toEqual({ parentId: 'h2', depth: 1 });
    expect(recipePlacementFor(items, null)).toEqual({ parentId: null, depth: 0 });
    expect(recipePlacementFor(items, 'bestaat-niet')).toEqual({ parentId: null, depth: 0 });

    let n = 0;
    const rows = recipeEstimateItems(evaluation, { parentId: 'h1', depth: 1, description: 'Balklaag begane grond', branchId: 'v1' }, { id: () => `nieuw${n++}` });
    expect(rows).toHaveLength(1 + evaluation.lines.length);
    expect(rows[0]).toMatchObject({ id: 'nieuw0', parentId: 'h1', depth: 1, rowType: 'begrotingspost', description: 'Balklaag begane grond', branchId: 'v1' });
    for (const regel of rows.slice(1)) expect(regel).toMatchObject({ parentId: 'nieuw0', depth: 2, rowType: 'regel', branchId: 'v1' });
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);

    // In de begroting komt hetzelfde bedrag uit als in het recept.
    store().setItems([...items, ...rows]);
    const post = store().items.find((i) => i.id === 'nieuw0')!;
    expect(post.total).toBeCloseTo(evaluation.total, 6);
    expect(store().items.find((i) => i.id === 'h1')!.total).toBeCloseTo(100 + evaluation.total, 6);
  });

  it('leest, bewaart en verwijdert een eigen recept; een fout bestand geeft een melding', () => {
    const own = { ...getRecipe('prefab-betonpaal')!, id: 'eigen-paal', name: 'Eigen paal' };
    expect(parseRecipeFile('geen json').errors).toHaveLength(1);
    expect(parseRecipeFile('{"id":"x"}').errors.length).toBeGreaterThan(0);
    expect(parseRecipeFile(recipeFileText(getRecipe('prefab-betonpaal')!)).errors[0]).toContain('built-in');
    const parsed = parseRecipeFile(recipeFileText(own));
    expect(parsed.errors).toEqual([]);
    expect(saveOwnRecipe(parsed.recipe!).map((r) => r.id)).toEqual(['eigen-paal']);
    expect(saveOwnRecipe({ ...own, name: 'Eigen paal 2' })).toHaveLength(1);
    expect(loadOwnRecipes()[0].name).toBe('Eigen paal 2');
    expect(removeOwnRecipe('eigen-paal')).toEqual([]);
    localStorage.setItem('ocs-own-cost-recipes', '[{"id":"kapot"}, 5]');
    expect(loadOwnRecipes()).toEqual([]);
  });
});

describe('kostenrecept: dialoog', () => {
  it('toont de kostenopbouw van het gekozen recept en volgt de maten', async () => {
    const recipe = getRecipe('houten-balklaag')!;
    const text = () => document.querySelector('.cost-recipe-result')!.textContent!;
    expect(text()).toContain('1,063.62');
    expect(text()).toContain('54.71');
    await type(field('Joist depth'), '221');
    const hoger = evaluateRecipe(recipe, { h: 221 });
    expect(hoger.total).toBeCloseTo(1101.69, 2);
    expect(text()).toContain('1,101.69');
  });

  it('een ongeldige maat geeft een melding en blokkeert het invoegen', async () => {
    await type(field('Joist depth'), 'x');
    expect(document.querySelector('.cost-recipe-result [role="alert"]')!.textContent).toContain('not a number');
    expect(button('Place in estimate').disabled).toBe(true);
    await type(field('Joist width'), '300');
    await type(field('Joist depth'), '196');
    expect(document.querySelector('.cost-recipe-result [role="alert"]')!.textContent).toContain('the width is greater than the depth');
  });

  it('zet het recept in het hoofdstuk van de cursor, als één ongedaan-stap', async () => {
    const before = store().items;
    await act(async () => store().setActiveCell(1, 0));
    await click(button('Place in estimate'));
    expect(closed).toBe(1);
    const post = store().items.find((i) => i.description === 'Timber joist floor')!;
    expect(post).toMatchObject({ rowType: 'begrotingspost', parentId: 'h1' });
    expect(post.total).toBeCloseTo(1063.615, 3);
    expect(store().items.filter((i) => i.parentId === post.id)).toHaveLength(5);
    // De nieuwe post staat vóór het volgende hoofdstuk.
    const order = store().items.map((i) => i.id);
    expect(order.indexOf(post.id)).toBeLessThan(order.indexOf('h2'));
    expect(store().undo()).toBe(before);
  });

  it('vergelijkt varianten en zet ze als varianten van de begroting', async () => {
    await click(button('Add these dimensions as a variant'));
    await type(field('Joist depth'), '221');
    await click(button('Add these dimensions as a variant'));
    const rows = [...document.querySelectorAll('.cost-recipe-variants tbody tr')].map((r) => r.textContent!);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Cheapest');
    expect(rows[0]).toContain('54.71');
    expect(rows[0]).toContain('Standard dimensions');
    expect(rows[1]).toContain('Joist depth 221 mm');
    expect(rows[1]).toContain('+ 3.6%');

    await click(button('Place variants as estimate variants'));
    const { schedule, items } = store();
    expect(schedule.branchesEnabled).toBe(true);
    const names = (schedule.branches ?? []).map((b) => b.name);
    expect(names).toContain('Joist depth 221 mm');
    const posts = items.filter((i) => i.rowType === 'begrotingspost' && i.description.startsWith('Timber joist floor: '));
    expect(posts).toHaveLength(2);
    for (const post of posts) {
      expect((schedule.branches ?? []).some((b) => b.id === post.branchId)).toBe(true);
      for (const regel of items.filter((i) => i.parentId === post.id)) expect(regel.branchId).toBe(post.branchId);
    }

    // Ongedaan maken haalt ook de gemaakte varianten weg en zet varianten weer uit; opnieuw zet ze terug.
    const withVariants = schedule.branches;
    store().setItems(store().undo()!);
    expect(store().schedule.branchesEnabled).toBe(false);
    expect(store().schedule.branches ?? []).toEqual([]);
    expect(store().items.some((i) => i.description.startsWith('Timber joist floor: '))).toBe(false);
    store().setItems(store().redo()!);
    expect(store().schedule.branchesEnabled).toBe(true);
    expect(store().schedule.branches).toEqual(withVariants);
  });

  it('meldt het als de begroting een andere valuta heeft dan het recept', async () => {
    const note = () => [...document.querySelectorAll('.cost-recipe-result [role="note"]')].map((n) => n.textContent).join(' ');
    expect(note()).not.toContain('MXN');
    await act(async () => store().setSchedule({ currency: 'MXN' }));
    expect(note()).toContain('in EUR; the estimate is in MXN');
  });

  it('toont de meegeleverde recepten en meldingen in het Nederlands of anders Engels', async () => {
    const text = () => document.querySelector('.cost-recipe')!.textContent!;
    expect(text()).toContain('Timber joist floor');
    await type(field('Joist depth'), '20');
    expect(document.querySelector('.cost-recipe-result [role="alert"]')!.textContent).toBe('Joist depth: 20 is below the minimum 50.');
    await act(async () => { await i18next.changeLanguage('nl'); });
    expect(text()).toContain('Houten balklaag');
    expect(document.querySelector('.cost-recipe-result [role="alert"]')!.textContent).toBe('Balkhoogte: 20 is kleiner dan het minimum 50.');
    await act(async () => { await i18next.changeLanguage('de'); });
    expect(text()).toContain('Timber joist floor');
  });

  it('markeert elke regel met een richtwaarde', () => {
    const marks = document.querySelectorAll('.cost-recipe-result tbody .cost-recipe-mark');
    expect(marks).toHaveLength(evaluateRecipe(getRecipe('houten-balklaag')!).lines.length);
  });
});
