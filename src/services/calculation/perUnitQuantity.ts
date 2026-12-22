/**
 * Regels die het aantal van hun post volgen met een vaste verhouding (#233):
 * 0,6 m² bekisting per m¹ balk. De regel bewaart de verhouding
 * (`quantityPerParent`); `recalculateItems` zet het aantal. Zo werkt het voor
 * elke weg waarlangs het aantal van een post wijzigt (typen, meetregels, een
 * koppeling, een opdracht), en blijft de verhouding staan als de post even
 * leeg of 0 is.
 */
import type { CostItem } from '../../types/costModel';

type PerUnitFields = Pick<CostItem, 'rowType' | 'quantityPerParent'>;

export function hasQuantityPerParent<T extends PerUnitFields>(item: T): item is T & { quantityPerParent: number } {
  return item.rowType === 'regel' && typeof item.quantityPerParent === 'number' && Number.isFinite(item.quantityPerParent);
}

/** Verhouding × aantal, zonder float-ruis (0,1 × 3 is 0,3). */
export function quantityFromPost(perUnit: number, postQuantity: number | null | undefined): number {
  return Number((perUnit * (postQuantity ?? 0)).toPrecision(12));
}

/** De verhouding vervalt: de regel houdt zijn aantal en volgt niet meer. */
export function withoutQuantityPerParent<T extends Pick<CostItem, 'quantityPerParent'>>(item: T): T {
  if (item.quantityPerParent === undefined) return item;
  const { quantityPerParent: _gone, ...rest } = item;
  return rest as T;
}

/** De regels met een verhouding op het aantal van hun post; zonder wijziging komt dezelfde lijst terug. */
export function applyQuantityPerParent(items: CostItem[]): CostItem[] {
  if (!items.some(hasQuantityPerParent)) return items;
  const byId = new Map(items.map((item) => [item.id, item]));
  let changed = false;
  const next = items.map((item) => {
    if (!hasQuantityPerParent(item)) return item;
    const post = item.parentId ? byId.get(item.parentId) : undefined;
    if (post?.rowType !== 'begrotingspost' && post?.rowType !== 'bewakingspost') return item;
    const quantity = quantityFromPost(item.quantityPerParent, post.quantity);
    if (quantity === item.quantity) return item;
    changed = true;
    return { ...item, quantity };
  });
  return changed ? next : items;
}

const perUnitPosts = new WeakMap<readonly CostItem[], ReadonlySet<string>>();
/**
 * Posten met minstens één regel met een verhouding. Daar geldt de oude afspraak
 * "een regel met precies het aantal van de post gaat mee" niet: een regel
 * zonder verhouding is er bewust vast, ook als zijn aantal toevallig gelijk is.
 */
export function perUnitPostIds(items: readonly CostItem[]): ReadonlySet<string> {
  let ids = perUnitPosts.get(items);
  if (!ids) {
    ids = new Set(items.filter((item) => item.parentId && hasQuantityPerParent(item)).map((item) => item.parentId!));
    perUnitPosts.set(items, ids);
  }
  return ids;
}
