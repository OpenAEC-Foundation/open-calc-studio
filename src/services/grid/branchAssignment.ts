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

/**
 * Pasted rows, already under their new parent, with the variant they get there.
 * A row keeps its variant if this estimate has it and the row can be seen: a top
 * row in the active variant, a row below it wherever the row above it is shown
 * (a copied chapter keeps the alternatives in it). Otherwise it goes, with all
 * rows below it, to the variant of its new parent, or else to the active one.
 */
export function withPastedBranches(pasted: CostItem[], items: CostItem[], schedule: CostSchedule): CostItem[] {
  if (!pasted.some(item => item.branchId && item.branchId !== 'main')) return pasted;
  const branches = schedule.branches ?? [];
  const known = new Set(['main', ...branches.map(branch => branch.id)]);
  const active = schedule.branchesEnabled ? schedule.activeBranchId : undefined;
  const own = new Map(pasted.map(item => [item.id, item]));
  const byId = new Map([...items, ...pasted].map(item => [item.id, item]));
  /** The new variant per row; `keep` when the row keeps its own. */
  const found = new Map<string, { keep: boolean; branchId?: string }>();
  const variantOf = (item: CostItem): { keep: boolean; branchId?: string } => {
    const earlier = found.get(item.id);
    if (earlier) return earlier;
    found.set(item.id, { keep: true }); // cycle guard
    const parentRow = item.parentId ? own.get(item.parentId) : undefined;
    const above = parentRow && variantOf(parentRow);
    let result = above;
    if (!above || above.keep) {
      const chain: CostItem[] = [];
      const seen = new Set<string>();
      for (let cur: CostItem | undefined = item; cur && !seen.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
        seen.add(cur.id);
        chain.push(cur);
      }
      const shownIn = (branchId: string) => variantItems(chain, { branchesEnabled: true, branches, activeBranchId: branchId }).includes(item);
      const keep = known.has(item.branchId ?? 'main')
        && (active && !above ? shownIn(active) : chain.some(row => shownIn(row.branchId ?? 'main')));
      const parent = item.parentId ? byId.get(item.parentId) : undefined;
      result = keep ? { keep } : { keep, branchId: [parent?.branchId, active].find(id => id && id !== 'main') ?? undefined };
    }
    found.set(item.id, result!);
    return result!;
  };
  return pasted.map(item => {
    const { keep, branchId } = variantOf(item);
    if (keep) return item;
    const { branchId: _old, ...rest } = item;
    return branchId ? { ...rest, branchId } : rest;
  });
}
