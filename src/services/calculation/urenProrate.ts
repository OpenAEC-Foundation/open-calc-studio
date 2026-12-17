import { hasHourlyRate } from './regelParts';
import type { CostItem } from '@/types/costModel';
import { canHaveNormHours, isDirectHourLine, normHours } from '@/services/calculation/labourHours';

/**
 * Uren naar rato verdelen: een nieuw totaal aantal uren (per tariefgroep, per
 * hoofdstuk of voor de hele begroting) schaalt de productienorm van de regels
 * met `newTotal / currentTotal`. Zo houdt elke regel zijn aandeel en blijft de
 * relatie met de fysieke hoeveelheid (m², m³) kloppen.
 *
 * Alleen regels waarvan de norm uren is, schalen mee (labourHours.ts): een
 * tariefgroep of soort arbeid. Een BC3-betonregel (1,05 m³/m³,
 * materiaal) of een percentageregel blijft staan. Arbeid die direct in uren is
 * ingevuld (zonder norm) heeft niets om te schalen: die uren tellen als vast
 * deel en gaan van het doel af. Een doel onder dat vaste deel doet niets.
 *
 * visibleIds: met varianten aan alleen de regels van de actieve variant,
 * dezelfde die het grid en het urenoverzicht tonen.
 *
 * Randgevallen:
 * - geen regels → ongewijzigd
 * - huidig totaal 0 → gelijk verdelen over de regels met aantal > 0
 * - doel 0 → alle normen 0
 * - schalen en doel 0 raken alleen regels die al een norm hebben: een lege
 *   norm wordt geen 0, anders wist de calculator het eigen uurloon van een
 *   regel met tariefgroep (loon = 0 × tarief)
 * - negatief doel → 0
 */

function directHours(items: CostItem[], inScope: (it: CostItem) => boolean): number {
  let total = 0;
  for (const it of items) if (inScope(it) && isDirectHourLine(it)) total += it.quantity ?? 0;
  return total;
}

function prorate(items: CostItem[], scope: (it: CostItem) => boolean, newTotal: number, visibleIds?: ReadonlySet<string>): CostItem[] {
  const inScope = visibleIds ? (it: CostItem) => visibleIds.has(it.id) && scope(it) : scope;
  const matching = items.filter((it) => inScope(it) && canHaveNormHours(it));
  if (matching.length === 0) return items;
  const ids = new Set(matching.map((it) => it.id));
  const fixed = directHours(items, inScope);
  if (fixed > 0 && newTotal < fixed) return items;
  const target = Math.max(0, newTotal - fixed);
  const currentTotal = matching.reduce((s, it) => s + normHours(it), 0);

  if (target === 0) {
    return items.map((it) => (ids.has(it.id) && it.normQuantity != null ? { ...it, normQuantity: 0 } : it));
  }
  if (currentTotal > 0) {
    const factor = target / currentTotal;
    return items.map((it) => (ids.has(it.id) && it.normQuantity != null ? { ...it, normQuantity: it.normQuantity * factor } : it));
  }
  // Huidig totaal 0 → gelijk verdelen: uren = aantal × norm / cap ⇒ norm = (doel/n) × cap / aantal.
  // Alleen over regels die aantoonbaar arbeid zijn (groep of soort arbeid):
  // een losse materiaalregel zonder soort krijgt geen norm.
  const usable = matching.filter((it) => (it.quantity ?? 0) > 0 && (hasHourlyRate(it) || it.resourceType === 'arbeid'));
  if (usable.length === 0) return items;
  const perRegel = target / usable.length;
  const usableIds = new Set(usable.map((it) => it.id));
  return items.map((it) => {
    if (!usableIds.has(it.id)) return it;
    return { ...it, normQuantity: (perRegel * (it.normFactor || 1)) / (it.quantity ?? 1) };
  });
}

function sumNormHours(items: CostItem[], inScope: (it: CostItem) => boolean): number {
  let total = 0;
  for (const it of items) if (it.rowType === 'regel' && inScope(it)) total += normHours(it);
  return total;
}

const inGroup = (tariefGroep: 'A' | 'B' | 'C' | null) => (it: CostItem) => (it.tariefGroep ?? null) === tariefGroep;

/** Collect ids of all descendant items under a parent (flat array with parentId). */
function descendantIds(items: CostItem[], parentId: string): Set<string> {
  const childrenByParent = new Map<string, CostItem[]>();
  for (const it of items) {
    if (!it.parentId) continue;
    const list = childrenByParent.get(it.parentId) ?? [];
    list.push(it);
    childrenByParent.set(it.parentId, list);
  }
  const out = new Set<string>();
  const stack = [parentId];
  while (stack.length) {
    const pid = stack.pop()!;
    for (const child of childrenByParent.get(pid) ?? []) {
      out.add(child.id);
      stack.push(child.id);
    }
  }
  return out;
}

/** Normuren van een tariefgroep (`null` = regels zonder groep). */
export function totalUrenForTariefGroep(items: CostItem[], tariefGroep: 'A' | 'B' | 'C' | null): number {
  return sumNormHours(items, inGroup(tariefGroep));
}

/** Normuren van de hele begroting. */
export function totalUrenAll(items: CostItem[]): number {
  return sumNormHours(items, () => true);
}

/** Normuren onder een hoofdstuk (of een andere ouder). */
export function totalUrenForChapter(items: CostItem[], chapterId: string): number {
  const desc = descendantIds(items, chapterId);
  return sumNormHours(items, (it) => desc.has(it.id));
}

/** De regel "totaal aantal uren" in het urenoverzicht: alle groepen samen. */
export function prorateUrenAll(items: CostItem[], newTotal: number, visibleIds?: ReadonlySet<string>): CostItem[] {
  return prorate(items, () => true, newTotal, visibleIds);
}

/**
 * Vaste uren onder een hoofdstuk: arbeid direct in uren, zonder norm. Die
 * schalen niet mee; een doel daaronder doet niets, dus de grid meldt het.
 */
export function fixedUrenForChapter(items: CostItem[], chapterId: string, visibleIds?: ReadonlySet<string>): number {
  const desc = descendantIds(items, chapterId);
  return directHours(items, (it) => desc.has(it.id) && (!visibleIds || visibleIds.has(it.id)));
}

/** De urensom op de hoofdstuk-footerrij in UI-2. */
export function prorateUrenForChapter(items: CostItem[], chapterId: string, newTotal: number, visibleIds?: ReadonlySet<string>): CostItem[] {
  const desc = descendantIds(items, chapterId);
  return prorate(items, (it) => desc.has(it.id), newTotal, visibleIds);
}

/** Een tariefgroep in het urenoverzicht. */
export function prorateUrenForTariefGroep(items: CostItem[], tariefGroep: 'A' | 'B' | 'C' | null, newTotal: number, visibleIds?: ReadonlySet<string>): CostItem[] {
  return prorate(items, inGroup(tariefGroep), newTotal, visibleIds);
}
