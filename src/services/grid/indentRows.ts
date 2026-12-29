import { withoutQuantityPerParent } from '@/services/calculation/perUnitQuantity';
import type { CostItem, CostSchedule } from '@/types/costModel';
import { variantItems } from './variantScope';

/**
 * Puts rows one level deeper, each at the end of the row before it, in the given order: the same outcome as `indentItem`
 * per row. A row without a row before it that can hold others stays. The caller calculates, which also puts the list in
 * order. Without a change the same list comes back.
 */
export function indentRows(items: CostItem[], ids: readonly string[], schedule: Pick<CostSchedule, 'branchesEnabled' | 'activeBranchId' | 'branches'>): CostItem[] {
  const byId = new Map(items.map(item => [item.id, item]));
  // Only rows of the chosen variant: below a hidden row it would disappear (knownbug 164).
  const shown = new Set(variantItems(items, schedule).map(item => item.id));
  const childrenOf = new Map<string | null, string[]>();
  for (const { id, parentId } of items) {
    const list = childrenOf.get(parentId);
    if (list) list.push(id); else childrenOf.set(parentId, [id]);
  }
  // In the order they moved: a later one comes after an earlier one in the same row.
  const moved = new Set<string>();
  for (const id of ids) {
    const item = byId.get(id);
    if (!item) continue;
    const siblings = childrenOf.get(item.parentId)!;
    const at = siblings.indexOf(id);
    let before = at - 1;
    while (before >= 0 && !shown.has(siblings[before])) before--;
    const parent = before < 0 ? undefined : byId.get(siblings[before])!;
    if (!parent || !['chapter', 'begrotingspost', 'bewakingspost'].includes(parent.rowType)) continue;
    siblings.splice(at, 1);
    const list = childrenOf.get(parent.id);
    if (list) list.push(id); else childrenOf.set(parent.id, [id]);
    // Een verhouding (#233) hoort bij de oude post; het aantal blijft staan, net als bij indentItem.
    byId.set(id, { ...withoutQuantityPerParent(item), parentId: parent.id, depth: parent.depth + 1 });
    moved.add(id);
  }
  if (!moved.size) return items;
  return [...items.filter(item => !moved.has(item.id)), ...[...moved].map(id => byId.get(id)!)];
}
