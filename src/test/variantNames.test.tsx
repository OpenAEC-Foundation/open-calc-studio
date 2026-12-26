/** Which option set an option belongs to, and no option set with a name that exists already (#325). */
import { act, type ComponentProps } from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GridCell } from '@/components/grid/GridCell';
import { useCellView } from '@/components/grid/useCellView';
import { GridContextMenu } from '@/components/grid/GridContextMenu';
import { getColumnsForView } from '@/components/grid/gridConstants';
import StatusBar from '@/components/layout/StatusBar';
import HomeTab from '@/components/ribbon/HomeTab';
import i18next, { changeLanguage } from '@/i18n/config';
import { freeVariantName, variantPath } from '@/services/grid/variantNames';
import { makeCostItem } from '@/services/importers/core';
import { useAppStore } from '@/state/appStore';
import type { Branch } from '@/types/costModel';

const LONG = 'Renovatie van de daken aan de achterzijde van het hele woonblok';
const tree: Branch[] = [
  { id: 'main', name: 'main', parentId: null },
  { id: 'plain', name: 'With extension', parentId: 'main' },
  { id: 's1', name: 'Option set 1', parentId: 'main' },
  { id: 'a1', name: 'Option A', parentId: 's1' },
  { id: 'deep', name: 'Slate', parentId: 'a1' },
  { id: 's2', name: LONG, parentId: 'main' },
  { id: 'a2', name: 'Option A', parentId: 's2' },
];
const labels = ['main', 'With extension', 'Option set 1', 'Option set 1 › Option A', 'Option set 1 › Option A › Slate', LONG, `${LONG} › Option A`];
const named = (...names: string[]): Branch[] => [tree[0], ...names.map((name, i) => ({ id: `v${i}`, name, parentId: 'main' }))];

/** A cell gets what all cells share from the grid; here straight from the store. */
function Cell(props: Omit<ComponentProps<typeof GridCell>, 'cellView'>) { return <GridCell {...props} cellView={useCellView()} />; }

describe('variantPath', () => {
  it('puts the variants above it in front, without main', () => {
    expect(tree.map(branch => variantPath(tree, branch))).toEqual(labels);
  });
  it('survives a missing parent and a circle in a damaged file', () => {
    const lost: Branch = { id: 'x', name: 'X', parentId: 'gone' };
    expect(variantPath([tree[0], lost], lost)).toBe('X');
    const p: Branch = { id: 'p', name: 'P', parentId: 'q' }, q: Branch = { id: 'q', name: 'Q', parentId: 'p' };
    expect(variantPath([p, q], p)).toBe('Q › P');
  });
});

describe('freeVariantName', () => {
  const set = (n: number) => `Option set ${n}`;
  it.each([
    [named(), 'Option set 1'],
    [named('Option set 1', 'Option set 2'), 'Option set 3'],
    [named('Option set 2'), 'Option set 3'],
    [named('Option set 1', 'Option set 9'), 'Option set 10'],
    // Changed by the user: other names do not count, the same name in other letters does.
    [named('Roof', 'Facade 2026', 'Option set'), 'Option set 1'],
    [named(' option SET 4 '), 'Option set 5'],
    [named('Option set 99999999999999999999'), 'Option set 1'],
  ])('%#: gives the number after the highest one', (branches, expected) => {
    expect(freeVariantName(branches, set)).toBe(expected);
  });

  it('never repeats a name after a removal, in any language', () => {
    const locales = join(__dirname, '..', 'i18n', 'locales');
    for (const lang of readdirSync(locales)) {
      const pattern: string = JSON.parse(readFileSync(join(locales, lang, 'ribbon.json'), 'utf8')).home.optionSetName;
      const name = (n: number) => pattern.replace('{{n}}', String(n));
      expect(freeVariantName(named(name(2)), name), lang).toBe(name(3));
    }
  });
});

describe('on the screen', () => {
  const initial = useAppStore.getState();
  const state = () => useAppStore.getState();
  let node: HTMLDivElement, root: Root;
  const render = (el: React.ReactNode) => act(async () => root.render(el));
  const options = () => [...node.querySelectorAll('option')].slice(1);

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await changeLanguage('en');
    useAppStore.setState(initial, true);
    state().addDocument({ id: 'variant-names', items: [] });
    state().setSchedule({ branchesEnabled: true, branches: tree, activeBranchId: 'a2' });
    state().setItems([makeCostItem({ id: 'h', rowType: 'chapter', branchId: 'a2' })]);
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

  it('shows the option set in the status bar, and the whole name of the chosen one on hover', async () => {
    await render(<StatusBar />);
    expect(options().map(o => o.textContent)).toEqual(labels);
    expect(node.querySelector<HTMLSelectElement>('.status-variant-select')!.title).toBe(`${LONG} › Option A`);
  });

  it('shows the option set under "Assign to variant"', async () => {
    await render(<GridContextMenu x={0} y={0} rowIndex={0} itemId="h" onClose={() => {}} />);
    expect(options().map(o => o.textContent)).toEqual(labels);
    expect(options().map(o => o.title)).toEqual(labels);
  });

  it('keeps the short name in the grid column, with the option set on hover', async () => {
    const column = getColumnsForView('st', true).find(c => c.key === 'branch')!;
    await render(<Cell item={state().items[0]} column={column} colWidth={100} rowIndex={0} isActive={false} hideTotal={false} />);
    const cell = node.querySelector<HTMLElement>('.grid-cell')!;
    expect(cell.textContent).toBe('Option A');
    expect(cell.title).toBe(`${LONG} › Option A`);
  });

  it('gives a new option set a new number after an earlier one was removed', async () => {
    state().setSchedule({ branches: [tree[0]], activeBranchId: undefined });
    await render(<HomeTab />);
    const label = i18next.t('home.optionSet', { ns: 'ribbon' });
    const button = [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === label)!;
    const sets = () => state().schedule.branches!.filter(b => b.parentId === 'main');
    await act(async () => button.click());
    await act(async () => button.click());
    await act(async () => state().removeBranch(sets()[0].id));
    await act(async () => button.click());
    expect(sets().map(b => b.name)).toEqual(['Option set 2', 'Option set 3']);
  });
});
