import type { Branch, CostItem } from '@/types/costModel';

/**
 * Wat "In de begroting opnemen" met een variant doet (#161, idee en eerste
 * versie van Juan). De gekozen optie wordt definitief: haar rijen gaan naar
 * main, en de andere opties van dezelfde keuze vallen af, met hun rijen.
 */
export interface IncorporationPlan {
  /** Varianten die opgaan in main: de gekozen optie en de keuzes waar ze in zit. */
  incorporated: string[];
  /** Varianten die afvallen: de andere opties van elke keuze, met wat erop staat. */
  discarded: string[];
  /** Rijen die naar main gaan. */
  movedIds: string[];
  /** Rijen die verdwijnen: die van de afgevallen opties, met alles eronder. */
  deletedIds: string[];
  items: CostItem[];
  branches: Branch[];
}

/**
 * Null als het niet kan: main zelf, een onbekende variant, of een variant met
 * opties erop (een optieset). Daarvan kies je eerst één optie.
 *
 * Een variant direct op main staat los van zijn broers: die vallen niet af.
 * Hoger in de boom sluiten broers elkaar uit (optie A of optie B van een set).
 */
export function planIncorporation(items: CostItem[], branches: Branch[], branchId: string): IncorporationPlan | null {
  if (branchId === 'main') return null;
  const byId = new Map(branches.map(branch => [branch.id, branch]));
  if (!byId.has(branchId)) return null;
  const childrenOf = new Map<string, string[]>();
  for (const branch of branches) if (branch.parentId) {
    const list = childrenOf.get(branch.parentId) ?? [];
    list.push(branch.id); childrenOf.set(branch.parentId, list);
  }
  if (childrenOf.get(branchId)?.length) return null;

  const incorporated: string[] = [];
  const discardRoots: string[] = [];
  const seen = new Set<string>();
  for (let id: string | null | undefined = branchId; id && id !== 'main' && byId.has(id) && !seen.has(id); id = byId.get(id)?.parentId) {
    seen.add(id);
    incorporated.push(id);
    const parent: string | null | undefined = byId.get(id)?.parentId;
    if (parent && parent !== 'main') for (const sibling of (childrenOf.get(parent) ?? []) as string[]) if (sibling !== id) discardRoots.push(sibling);
  }
  const discarded = new Set<string>();
  const stack = [...discardRoots];
  while (stack.length) {
    const id = stack.pop()!;
    if (discarded.has(id)) continue;
    discarded.add(id);
    stack.push(...(childrenOf.get(id) ?? []));
  }

  // Rijen van afgevallen opties, en alles wat eronder hangt.
  const rowChildren = new Map<string, string[]>();
  for (const item of items) if (item.parentId) {
    const list = rowChildren.get(item.parentId) ?? [];
    list.push(item.id); rowChildren.set(item.parentId, list);
  }
  const deleted = new Set<string>();
  const rows = items.filter(item => item.branchId && discarded.has(item.branchId)).map(item => item.id);
  while (rows.length) {
    const id = rows.pop()!;
    if (deleted.has(id)) continue;
    deleted.add(id);
    rows.push(...(rowChildren.get(id) ?? []));
  }

  const into = new Set(incorporated);
  const movedIds: string[] = [];
  const nextItems = items.filter(item => !deleted.has(item.id)).map(item => {
    if (!item.branchId || !into.has(item.branchId)) return item;
    movedIds.push(item.id);
    return { ...item, branchId: 'main' };
  });
  const nextBranches = branches
    .filter(branch => !into.has(branch.id) && !discarded.has(branch.id))
    .map(branch => branch.parentId && into.has(branch.parentId) ? { ...branch, parentId: 'main' } : branch);

  return { incorporated, discarded: [...discarded], movedIds, deletedIds: [...deleted], items: nextItems, branches: nextBranches };
}
