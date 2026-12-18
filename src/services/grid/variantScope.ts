import type { CostItem, CostSchedule } from '@/types/costModel';
/**
 * De rijen van de gekozen variant. Een rij is verborgen als zijn eigen variant
 * niet bij de keuze hoort, of die van een ouder: het filter werkt per deelboom,
 * zodat een rij onder een verborgen ouder niet los in het blok erboven
 * terechtkomt (knownbug 163). Een ouder die niet in `items` staat (deellijst)
 * verbergt niets.
 */
export function variantItems(items: CostItem[], schedule: Pick<CostSchedule, 'branchesEnabled' | 'activeBranchId' | 'branches'>): CostItem[] {
  if (!schedule.branchesEnabled || !schedule.activeBranchId) return items;
  const branches = new Map((schedule.branches ?? []).map(branch => [branch.id, branch]));
  const allowed = new Set<string>(['main']);
  const visited = new Set<string>();
  let id: string | null | undefined = schedule.activeBranchId;
  while (id && !visited.has(id)) { visited.add(id); allowed.add(id); id = branches.get(id)?.parentId; }
  const byId = new Map(items.map(item => [item.id, item]));
  const hidden = new Map<string, boolean>();
  const isHidden = (item: CostItem): boolean => {
    // De keten omhoog tot een rij waarvan het antwoord al bekend is.
    const chain: CostItem[] = [];
    const seen = new Set<string>();
    let result = false;
    for (let cur: CostItem | undefined = item; cur && !seen.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
      const known = hidden.get(cur.id);
      if (known !== undefined) { result = known; break; }
      seen.add(cur.id);
      chain.push(cur);
    }
    for (let i = chain.length - 1; i >= 0; i--) {
      result = result || !allowed.has(chain[i].branchId ?? 'main');
      hidden.set(chain[i].id, result);
    }
    return result;
  };
  return items.filter(item => !isHidden(item));
}
