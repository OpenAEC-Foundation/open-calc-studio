// What the assistant and the status bar say has to be what the grid shows.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import StatusBar from '@/components/layout/StatusBar';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { changeLanguage } from '@/i18n/config';
import { buildBudgetContext } from '@/services/assistant/assistantActions';
import { stageAssistantProposal } from '@/services/assistant/assistantProposal';
import { createSiteAppTools } from '@/services/mcp/siteAppTools';
import { localStore } from '@/utils/browserStorage';

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
const app = createSiteAppTools();
let node: HTMLDivElement, root: Root;
let chapter: string, hidden: string, shown: string;
const nrOf = (id: string) => s().items.find(i => i.id === id)!.nr;
const post = (parent: string, description: string, price: number) => {
  const id = s().addItem(parent);
  s().updateItem(id, 'description', description);
  s().updateItem(id, 'quantity', 1);
  s().updateItem(id, 'normUnitPrice', price);
  return id;
};

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  useAppStore.setState({ ...initial, chats: {}, accountsUser: null }, true);
  s().addDocument({ id: 'doc', items: [] });
  s().setItems([]);
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  // One chapter with two alternatives of 100. The hidden one comes first, so the numbers in the grid differ from the stored ones.
  chapter = s().addChapter(null);
  hidden = post(chapter, 'Option one', 100);
  shown = post(chapter, 'Option two', 100);
  s().setSchedule({ branchesEnabled: true, activeBranchId: 'v2', branches: [{ id: 'main', name: 'Main', parentId: null }, { id: 'v1', name: 'V1', parentId: 'main' }, { id: 'v2', name: 'V2', parentId: 'main' }] } as never);
  s().assignItemsToBranch([hidden], 'v1');
  s().assignItemsToBranch([shown], 'v2');
});
afterEach(async () => {
  await act(async () => root.unmount()); node.remove();
  localStore.removeItem('ocs-anthropic-key'); vi.unstubAllGlobals();
});

it('the assistant reads the rows and amounts of the active variant', () => {
  expect(s().getGridRows().find(i => i.id === chapter)!.total).toBe(100);
  const context = buildBudgetContext(s().schedule, s().items);
  expect(context).toMatch(/^Kostprijs .*: 100$/m);
  expect(context).toContain('Variant: V2');
  expect(context).not.toContain('Option one');
  expect(context).toContain('totaal=100');
  expect(context).not.toContain('totaal=200');
});

it('with all variants on the screen the assistant reads everything', () => {
  s().setSchedule({ activeBranchId: null } as never);
  const context = buildBudgetContext(s().schedule, s().items);
  expect(context).toMatch(/^Kostprijs .*: 200$/m);
  expect(context).toContain('Option one');
  expect(context).not.toContain('Variant:');
});

it('the numbers in the context point at the same rows as the actions', () => {
  const line = buildBudgetContext(s().schedule, s().items).split('\n').find(row => row.includes('Option two'))!;
  const nr = line.split(' | ')[0];
  const proposal = stageAssistantProposal([{ type: 'update', nr, veld: 'prijs', waarde: 150 }]);
  expect(proposal.changes.map(change => change.id)).toContain(shown);
  expect(proposal.changes.map(change => change.id)).not.toContain(hidden);
});

it('a proposal shows the totals of the active variant and keeps the stored rows whole', () => {
  const proposal = stageAssistantProposal([{ type: 'update', nr: nrOf(shown), veld: 'prijs', waarde: 150 }]);
  expect([proposal.beforeTotals.direct, proposal.afterTotals.direct]).toEqual([100, 150]);
  const change = proposal.changes.find(entry => entry.id === chapter)!;
  expect([change.before!.total, change.after!.total]).toEqual([100, 150]);
  expect(proposal.afterItems.find(i => i.id === chapter)!.total).toBe(250);
  expect(proposal.afterItems.some(i => i.id === hidden)).toBe(true);
});

it('the site tools report the amounts of the active variant with the numbers of the actions', async () => {
  const summary = await app.run('calc_get_budget_summary') as { chapters: { total: number }[]; breakdown: { kostprijs: number } };
  expect(summary.chapters.map(entry => entry.total)).toEqual([100]);
  expect(summary.breakdown.kostprijs).toBe(100);
  const { items } = await app.run('calc_get_items') as { items: { id: string; nr: string; total: number; variantId?: string }[] };
  expect(items.find(i => i.id === chapter)!.total).toBe(100);
  expect(items.find(i => i.id === shown)).toMatchObject({ nr: nrOf(shown), variantId: 'v2' });
  const made = await app.run('calc_create_budget_structure', { chapters: [{ description: 'New' }] }) as { grandTotal: number };
  expect(made.grandTotal).toBe(100);
});

it('the local answers in the chat use the active variant', async () => {
  s().updateItem(chapter, 'description', 'Walls');
  await act(async () => root.render(<ChatPanel embedded />));
  const area = node.querySelector<HTMLTextAreaElement>('.chat-input')!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(area, 'What is the total cost?'); area.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => node.querySelector<HTMLButtonElement>('.chat-send')!.click());
  const answer = () => s().chats.doc[s().chats.doc.length - 1];
  await vi.waitFor(() => expect(answer().status).toBe('done'));
  expect(answer().content).toContain('100');
  expect(answer().content).not.toContain('200');
});

it('the status bar in UI-2 adds up only the amounts you see', async () => {
  s().setSchedule({ activeBranchId: null } as never);
  s().setGridView('wpcalc');
  const control = s().addBewakingspost(post(chapter, 'With one control item', 0));
  s().updateItem(control, 'quantity', 1);
  s().updateItem(control, 'normUnitPrice', 50);
  const col = getColumnsForView('wpcalc', true).findIndex(c => c.key === 'total');
  useAppStore.setState({ cellSelectionStart: { row: 0, col }, cellSelectionEnd: { row: s().getGridRows().length - 1, col } } as never);
  await act(async () => root.render(<StatusBar />));
  const [sum, count] = [...node.querySelectorAll('.status-selection .status-item-value')].map(el => el.textContent);
  // 100 + 100 + 50; not the empty chapter row, nor the item that repeats its control item.
  expect(sum).toContain('250');
  expect(count).toBe('3');
});
