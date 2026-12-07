import type { CostItem, CostSchedule } from '@/types/costModel';
import { variantItems } from './variantScope';

/** Assign complete subtrees; reject targets which would hide an unchanged parent. */
export function assignBranch(items: CostItem[], schedule: CostSchedule, ids: string[], branchId: string): CostItem[] {
  if (!schedule.branchesEnabled || !(schedule.branches ?? []).some(b => b.id === branchId)) {
    throw new Error('Choose an existing, enabled estimate variant.');
  }
  if (!Array.isArray(ids) || !ids.length) throw new Error('Select at least one estimate row.');
  const byId = new Map(items.map(item => [item.id, item]));
  const moved = new Set(ids);
  for (const id of moved) {
    const item = byId.get(id);
    if (!item || item.rowType.startsWith('staart_')) throw new Error('Select estimate rows, not closing calculation rows.');
  }
  const children = new Map<string, string[]>();
  for (const item of items) if (item.parentId) {
    const list = children.get(item.parentId) ?? [];
    list.push(item.id); children.set(item.parentId, list);
  }
  const queue = [...moved];
  for (let n = 0; n < queue.length; n++) for (const id of children.get(queue[n]) ?? []) {
    if (!moved.has(id)) { moved.add(id); queue.push(id); }
  }
  const visible = new Set(variantItems(items, { ...schedule, activeBranchId: branchId }).map(item => item.id));
  for (const id of moved) {
    const seen = new Set<string>([id]);
    let parentId = byId.get(id)?.parentId;
    while (parentId) {
      if (seen.has(parentId) || !byId.has(parentId)) throw new Error('The selected row has an invalid parent hierarchy.');
      seen.add(parentId);
      if (!moved.has(parentId) && !visible.has(parentId)) throw new Error('Select the parent row too: it is not visible in the target variant.');
      parentId = byId.get(parentId)?.parentId;
    }
  }
  if (![...moved].some(id => (byId.get(id)?.branchId ?? 'main') !== branchId)) return items;
  return items.map(item => moved.has(item.id) ? { ...item, branchId } : item);
}
