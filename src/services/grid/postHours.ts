import type { CostItem } from '@/types/costModel';
import { regelHours } from '@/services/calculation/labourHours';
import { variantCalculatedItems, type VariantScope } from '@/services/grid/variantTotals';

const cache = new WeakMap<CostItem[], Map<string, number>>();

/**
 * Arbeidsuren per post en per hoofdstuk: de som van de uren (regelHours) van
 * alle rekenregels eronder, ook onder een subpost. Dit is wat de kolom Uren
 * (UI-2) op een post toont; vroeger stond daar het aantal van de post (bijv.
 * 28 m²), alsof dat uren waren (#165).
 *
 * Eén keer per items-array berekend: elke postcel vraagt hierom.
 */
export function getPostHours(items: CostItem[]): Map<string, number> {
  const cached = cache.get(items);
  if (cached) return cached;
  const byId = new Map(items.map((it) => [it.id, it]));
  const hours = new Map<string, number>();
  for (const it of items) {
    if (it.rowType !== 'regel') continue;
    const h = regelHours(it);
    if (!h) continue;
    let parentId = it.parentId;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      hours.set(parent.id, (hours.get(parent.id) ?? 0) + h);
      parentId = parent.parentId;
    }
  }
  cache.set(items, hours);
  return hours;
}

/**
 * Uren per post binnen de actieve variant: dezelfde regels die het grid, de
 * posttotalen en het urenoverzicht gebruiken. variantCalculatedItems is per
 * items-array gecachet, dus ook dit blijft een berekening per wijziging.
 */
export function getScopedPostHours(items: CostItem[], schedule: VariantScope): Map<string, number> {
  return getPostHours(variantCalculatedItems(items, schedule));
}
