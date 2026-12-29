import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import { uiText } from '@/i18n/uiText';
import { confirmThen } from '@/utils/confirmDialog';
import { intoContract, readExecution } from '@/services/execution/executionStatement';
import { canRelayBaseline, extraQuantities, nextVariationNumber, orderItemPatches, setVariations } from '@/services/execution/variations';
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

/**
 * Where extra work can be added to the contract: 'post' is more of that post,
 * 'chapter' a post of its own in that chapter. Null for any other row, inside
 * extra work, which is extra already, and in a chapter that is dropped.
 */
export function extraPlace(itemId: string): 'post' | 'chapter' | null {
  const state = useAppStore.getState();
  if (!state.schedule.execution?.baseline) return null;
  const data = storedExecution();
  if (data.baseline?.posts[itemId]) return 'post';
  const byId = new Map(state.items.map(item => [item.id, item]));
  if (byId.get(itemId)?.rowType !== 'chapter') return null;
  const taken = new Set((data.variations ?? []).map(order => order.chapterId ?? order.droppedId));
  const seen = new Set<string>();
  for (let at = byId.get(itemId); at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
    if (taken.has(at.id)) return null;
    seen.add(at.id);
  }
  return 'chapter';
}

/**
 * More of a post of the contract: an order that names it. How much more is
 * filled in on its line. What the post was raised by already goes to that line,
 * and the post back to the quantity of the contract, unless that quantity is
 * measured or linked. Gives the id of the order.
 */
export function moreOfPost(itemId: string): string | null {
  const data = storedExecution();
  const item = useAppStore.getState().items.find(candidate => candidate.id === itemId);
  if (!item) return null;
  const orders = data.variations ?? [];
  const agreed = data.baseline?.posts[itemId]?.quantity;
  const raised = agreed === undefined ? 0 : Math.round(((item.quantity ?? 0) - agreed - (extraQuantities(orders).get(itemId) ?? 0)) * 1e6) / 1e6;
  const order: VariationOrder = { id: crypto.randomUUID(), number: nextVariationNumber(orders, i18next.t('execution.variationPrefix')), description: item.description, extraOf: itemId, ...(raised > 0 ? { extraQuantity: raised } : {}) };
  commitExecution(setVariations(data, [...orders, order]));
  if (raised > 0 && !item.measurementLines?.length && !item.quantityLink && !item.excelLink) useAppStore.getState().updateItems([{ id: itemId, field: 'quantity', value: agreed! }]);
  return order.id;
}

/**
 * Extra work in a chapter: a post of its own at the end of it, and the order
 * that holds it. An order that is there already gets the post, and keeps the
 * amount it comes with. One step to undo. Gives the id of the post.
 */
export function extraPostIn(chapterId: string, order?: VariationOrder): string {
  const state = useAppStore.getState();
  const data = storedExecution();
  const orders = data.variations ?? [];
  const { extraOf: _of, extraQuantity: _quantity, ...own } = order ?? { id: crypto.randomUUID(), number: nextVariationNumber(orders, i18next.t('execution.variationPrefix')), description: '' };
  state.pushHistory(state.items, uiText('shell.execution', 'Execution'), undefined, { execution: state.schedule.execution ?? null });
  const siblings = state.items.filter(item => item.parentId === chapterId);
  const postId = state.addItem(chapterId, siblings.length > 0 ? siblings.length - 1 : undefined);
  const description = own.description.trim() || i18next.t('execution.moreWork');
  // The rows of an estimate that was read from a file can be numbered with gaps.
  const place = Math.max(-1, ...siblings.map(item => item.sortOrder)) + 1;
  state.updateItems([{ id: postId, field: 'sortOrder', value: place }, { id: postId, field: 'code', value: own.number.trim() }, { id: postId, field: 'description', value: description }]);
  const next: VariationOrder = { ...own, description, chapterId: postId };
  state.setSchedule({ execution: setVariations(data, orders.some(other => other.id === next.id) ? orders.map(other => (other.id === next.id ? next : other)) : [...orders, next]) });
  state.updateDocument(state.activeDocumentId, { isModified: true });
  return postId;
}

/**
 * A chapter of its own for an order, at the end of the estimate, with a first
 * post in it. `data` holds the contract that the order comes on top of. One
 * step to undo. Gives the id of the post.
 */
export function chapterForOrder(order: VariationOrder, data: ExecutionData): string {
  const state = useAppStore.getState();
  state.pushHistory(state.items, uiText('shell.execution', 'Execution'), undefined, { execution: state.schedule.execution ?? null });
  const name = order.description.trim() || i18next.t('execution.moreWork');
  const chapterId = state.addChapter(null, state.items.filter(item => item.parentId === null && item.rowType === 'chapter').pop()?.id);
  const postId = state.addItem(chapterId);
  state.updateItems([
    { id: chapterId, field: 'code', value: order.number.trim() },
    { id: chapterId, field: 'description', value: name },
    { id: postId, field: 'description', value: name },
  ]);
  // Agreed already: that amount stands, and the estimate shows what it is made of. Otherwise the work sets the amount.
  const { amount, worth: _worth, prices: _prices, extraOf: _of, extraQuantity: _extra, ...open } = order;
  const rest = order.approvedOn && amount !== undefined ? { ...open, amount } : open;
  state.setSchedule({ execution: setVariations(data, (data.variations ?? []).map(other => (other.id === order.id ? { ...rest, description: name, chapterId } : other))) });
  state.updateDocument(state.activeDocumentId, { isModified: true });
  return postId;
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
