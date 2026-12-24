import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import { uiText } from '@/i18n/uiText';
import { confirmThen } from '@/utils/confirmDialog';
import { intoContract, readExecution } from '@/services/execution/executionStatement';
import { canRelayBaseline, nextVariationNumber, orderItemPatches, setVariations } from '@/services/execution/variations';
import type { ExecutionData, VariationOrder } from '@/types/costModel';

/** What the execution and the estimate share: storing the terms, and the work of the estimate that a variation order is about. */

export const storedExecution = () => readExecution(useAppStore.getState().schedule.execution);

/** Stores the terms as one undoable step and marks the document modified. The work of an order in the estimate takes over its number and name. */
export function commitExecution(next: ExecutionData) {
  const state = useAppStore.getState();
  const before = storedExecution();
  const patches = orderItemPatches(before, next, state.items);
  // The same as is stored (a space typed after a name): nothing to undo, nothing changed.
  if (patches.length === 0 && JSON.stringify(before) === JSON.stringify(next)) return;
  state.pushHistory(state.items, uiText('shell.execution', 'Execution'), undefined, { execution: state.schedule.execution ?? null });
  // Without terms the orders and the contract laid down stay too.
  state.setSchedule({ execution: next.terms.length > 0 || next.milestones?.length || next.variations?.length || next.baseline ? next : undefined });
  state.updateItems(patches);
  state.updateDocument(state.activeDocumentId, { isModified: true });
}

/**
 * What can be done with a row of the estimate: it is extra work, it came after
 * the contract and can become it ('new', also a chapter that is still empty),
 * or it is work of the contract that can be dropped ('contract').
 */
export function orderChoice(itemId: string): { order: VariationOrder; locked: boolean } | 'new' | 'contract' | null {
  const state = useAppStore.getState();
  const stored = state.schedule.execution;
  if (!stored?.variations && !stored?.baseline) return null;
  const data = storedExecution();
  const order = data.variations?.find(candidate => candidate.chapterId === itemId);
  if (order) return { order, locked: !canRelayBaseline(data) };
  const byId = new Map(state.items.map(item => [item.id, item]));
  const item = byId.get(itemId);
  const parent = item?.parentId ? byId.get(item.parentId) : undefined;
  // What is measured is the top-most post; a line inside it is part of its price.
  if (!data.baseline || !item || !(item.rowType === 'chapter' || (item.rowType === 'begrotingspost' && parent?.rowType === 'chapter'))) return null;
  // Work belongs to one order: what is above the row and what is below it count.
  const above = new Set<string>([itemId]);
  for (let at = parent; at && !above.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) above.add(at.id);
  const below = new Set<string>([itemId]);
  for (const candidate of state.items) if (candidate.parentId && below.has(candidate.parentId)) below.add(candidate.id);
  const taken = (data.variations ?? []).map(candidate => candidate.chapterId ?? candidate.droppedId);
  if (taken.some(id => id && (above.has(id) || below.has(id)))) return null;
  const { posts, chapters } = data.baseline;
  return posts[itemId] || chapters?.[itemId] || [...below].some(id => posts[id]) ? 'contract' : 'new';
}

/** An order for a row of the estimate, which the client still has to agree to: extra work, or work that is dropped. */
export function orderForItem(itemId: string, less: boolean) {
  const data = storedExecution();
  const item = useAppStore.getState().items.find(candidate => candidate.id === itemId);
  if (!item) return;
  const orders = data.variations ?? [];
  const order: VariationOrder = {
    id: crypto.randomUUID(), number: nextVariationNumber(orders, i18next.t('execution.variationPrefix')), description: item.description, ...(less ? { less: true as const, droppedId: itemId } : { chapterId: itemId }),
  };
  commitExecution(setVariations(data, [...orders, order]));
}

/** Extra work becomes a line like any other: the order goes, and the work is part of what the contract sum pays for. */
export function makeContractWork(itemId: string) {
  const data = storedExecution();
  const order = data.variations?.find(candidate => candidate.chapterId === itemId);
  if (!order || !canRelayBaseline(data)) return;
  const items = useAppStore.getState().items;
  const name = [order.number, items.find(item => item.id === itemId)?.description || order.description].filter(Boolean).join(' ');
  confirmThen(i18next.t('execution.makeContractWorkConfirm', { name }), () => {
    // The number of the order goes with it (see `orderItemPatches`): the contract does not keep it as a code.
    const plain = items.map(item => (item.id === itemId && item.code?.trim() === order.number.trim() ? { ...item, code: '' } : item));
    commitExecution(intoContract(setVariations(data, data.variations!.filter(other => other.id !== order.id)), plain, itemId));
  });
}
