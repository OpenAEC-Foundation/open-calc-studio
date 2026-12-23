// #277: places that showed or changed other rows or amounts than the grid. An
// estimate with two variants, each with its own resource under the same item.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/components/chat/ChatPanel', () => ({ ChatPanel: () => null }));
vi.mock('@/components/grid/CostGrid', () => ({ CostGrid: () => null }));

import i18next from '@/i18n/config';
import { PromptBudgetWorkspace } from '@/components/chat/PromptBudgetWorkspace';
import FindReplaceDialog from '@/components/grid/FindReplaceDialog';
import { UrenStaartView } from '@/components/grid/WpCalcBottomPanel';
import StatusBar from '@/components/layout/StatusBar';
import { WorkspaceHeader } from '@/components/layout/WorkspaceHeader';
import { PropertiesPanel } from '@/components/panels/PropertiesPanel';
import { createDefaultItems } from '@/data/defaultBudget';
import { recalculateItems } from '@/services/calculation/calculator';
import { useAppStore } from '@/state/appStore';
import { formatCurrency, formatMoneyKeepZero } from '@/utils/formatting';
import type { CostItem } from '@/types/costModel';
import { freshEstimate, refused, run, store } from './commandsHelper';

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

/** Item of 10 with a resource of 50 each in variant b1, and one of 70 each, with low VAT, in b2. */
const rows = (): CostItem[] => [
  mkItem({ id: 'h', rowType: 'chapter', description: 'Walls', sortOrder: 0 }),
  mkItem({ id: 'p', rowType: 'begrotingspost', parentId: 'h', depth: 1, description: 'Wall', quantity: 10, sortOrder: 0 }),
  mkItem({ id: 'r1', parentId: 'p', depth: 2, description: 'Brick red', quantity: 10, normUnitPrice: 50, resourceType: 'materiaal', branchId: 'b1', sortOrder: 0 }),
  mkItem({ id: 'r2', parentId: 'p', depth: 2, description: 'Brick grey', quantity: 10, normUnitPrice: 70, resourceType: 'materiaal', branchId: 'b2', btwTarief: 'laag', sortOrder: 1 }),
];

let node: HTMLDivElement, root: Root;
const render = (element: React.ReactNode) => act(async () => root.render(element));
const item = (id: string) => store().items.find((i) => i.id === id)!;
const choose = (id: string | undefined) => act(async () => {
  useAppStore.setState({ schedule: { ...store().schedule, activeBranchId: id } });
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  freshEstimate();
  useAppStore.setState({
    items: recalculateItems([...rows(), ...createDefaultItems()]),
    schedule: {
      ...store().schedule, currency: 'EUR', branchesEnabled: true, activeBranchId: 'b1',
      branches: [{ id: 'b1', name: 'Red', parentId: null }, { id: 'b2', name: 'Grey', parentId: null }],
    },
    activeItemId: null, activeRow: -1, activeContentTab: 'grid',
  });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

describe('find and replace', () => {
  const type = (input: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const replaceAll = async () => {
    await render(<FindReplaceDialog open onClose={() => {}} />);
    const [find, replace] = node.querySelectorAll('input');
    await type(find, 'Brick');
    await type(replace, 'Block');
    const count = node.querySelector('.find-replace-count')!.textContent;
    const label = i18next.t('grid:findReplace.all');
    await act(async () => [...node.querySelectorAll('button')].find((b) => b.textContent === label)!.click());
    return count;
  };

  it('leaves the rows of a hidden variant alone', async () => {
    expect(await replaceAll()).toBe('1/1');
    expect([item('r1').description, item('r2').description]).toEqual(['Block red', 'Brick grey']);
  });

  it('takes all rows when all variants are shown', async () => {
    await choose(undefined);
    expect(await replaceAll()).toBe('1/2');
    expect([item('r1').description, item('r2').description]).toEqual(['Block red', 'Block grey']);
  });
});

describe('properties', () => {
  const value = (label: string) => [...node.querySelectorAll('.prop-label')]
    .find((el) => el.textContent === i18next.t(label))!.nextElementSibling!.textContent;

  it('shows the price per unit of a resource, not its amount', async () => {
    useAppStore.setState({ activeItemId: 'r1' });
    await render(<PropertiesPanel />);
    expect(value('unitPrice')).toBe(formatCurrency(50));
    expect(value('total')).toBe(formatCurrency(500));
  });

  it('shows the total of an item over the chosen variant, as in the grid', async () => {
    useAppStore.setState({ activeItemId: 'p' });
    await render(<PropertiesPanel />);
    const inGrid = store().getGridRows().find((row) => row.id === 'p')!;
    expect(inGrid.total).toBe(500);
    expect(value('total')).toBe(formatCurrency(inGrid.total));
    expect(value('unitPrice')).toBe(formatCurrency(inGrid.unitPrice));
  });
});

describe('Prompt & Estimate', () => {
  it('shows the amount of the estimate header, and says it is without VAT', async () => {
    await render(<><WorkspaceHeader /><PromptBudgetWorkspace /></>);
    const total = () => node.querySelector('.prompt-budget-total')!.textContent!;
    const header = () => node.querySelector('.workspace-total strong')!.textContent!;
    const red = header();
    expect(total().endsWith(`${i18next.t('totalExclVat')}: ${red}`)).toBe(true);
    await choose('b2');
    expect(header()).not.toBe(red);
    expect(total().endsWith(`: ${header()}`)).toBe(true);
  });
});

describe('low VAT', () => {
  const base = () => node.querySelector<HTMLInputElement>(`input[aria-label="${i18next.t('grid:staart.basePlaceholder')}"]`)!;
  const low = () => store().items.find((i) => i.rowType === 'staart_btw_laag')!.id;

  it('its base can be filled in unless rows of the chosen variant are marked low', async () => {
    await render(<UrenStaartView />);
    expect(base().disabled).toBe(false);
    await choose('b2');
    expect(base().disabled).toBe(true);
  });

  it('the command follows the same rule', async () => {
    expect((await run('markup.set', { id: low(), values: { vatBase: 100 } })).amount).toBeCloseTo(9);
    await choose('b2');
    expect(await refused('markup.set', { id: low(), values: { vatBase: 50 } })).toContain('vatRate low');
  });
});

describe('status bar', () => {
  const values = () => [...node.querySelectorAll('.status-item-value')].map((el) => el.textContent);

  it('shows the status in the language of the app', async () => {
    await render(<StatusBar />);
    expect(node.querySelector('.status-item-label')!.textContent).toBe('Draft');
    await act(async () => { await i18next.changeLanguage('nl'); });
    expect(node.querySelector('.status-item-label')!.textContent).toBe('Concept');
  });

  it('counts the rows of the grid, also collapsed ones, without markups or hidden variants', async () => {
    await render(<StatusBar />);
    expect(values()[0]).toBe('3');
    await act(async () => store().toggleCollapse('h'));
    expect(values()[0]).toBe('3');
    await choose(undefined);
    expect(values()[0]).toBe('4');
  });

  it('shows a total of zero', async () => {
    await act(async () => useAppStore.setState({ items: createDefaultItems() }));
    await render(<StatusBar />);
    expect(values()).toContain(formatMoneyKeepZero(0, 'EUR'));
  });
});
