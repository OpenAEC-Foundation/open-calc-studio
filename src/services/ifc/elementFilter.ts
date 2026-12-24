import type { CostItem } from '@/types/costModel';
import type { IfcTakeoff, TakeoffElement, TakeoffModel } from './ifcTakeoff';

/** An estimate row whose quantity comes from (among others) this IFC element. */
export interface IfcLinkedItem { itemId: string; nr: string; description: string }
/** Per express ID: the rows that took their quantity from that element. */
export type IfcLinks = ReadonlyMap<number, readonly IfcLinkedItem[]>;
export const EMPTY_IFC_LINKS: IfcLinks = new Map();
/** Filter value for elements that no row uses yet. */
export const UNLINKED_IFC_ELEMENTS = 'unlinked';

export interface IfcElementFilter { search?: string; type?: string; /** '' = all, UNLINKED_IFC_ELEMENTS, or an item id. */ link?: string }

/**
 * Which rows use which elements of this model: a row linked to an IFC quantity
 * (quantityLink, #161) points to a takeoff entry, and that entry lists its elements.
 */
export function indexIfcLinks(model: TakeoffModel, items: readonly CostItem[], takeoff: IfcTakeoff | undefined): IfcLinks {
  const entries = new Map((takeoff?.entries ?? []).filter(entry => entry.modelId === model.id).map(entry => [entry.fragmentId, entry]));
  if (!entries.size) return EMPTY_IFC_LINKS;
  const known = new Set(model.elements.map(element => element.expressId));
  const links = new Map<number, IfcLinkedItem[]>();
  for (const item of items) {
    const link = item.quantityLink;
    if (link?.source !== 'ifc') continue;
    const entry = entries.get(link.fragmentId);
    if (!entry) continue;
    const linked: IfcLinkedItem = { itemId: item.id, nr: item.nr ?? '', description: item.description ?? '' };
    for (const id of new Set(entry.elementIds)) {
      if (!known.has(id)) continue;
      const list = links.get(id);
      if (list) list.push(linked); else links.set(id, [linked]);
    }
  }
  return links;
}

/** Search matches type, name, #express ID and GlobalId; type and link filters are exact. */
export function filterIfcElements(elements: TakeoffElement[], search: string, filter: Omit<IfcElementFilter, 'search'> = {}, links: IfcLinks = EMPTY_IFC_LINKS): TakeoffElement[] {
  const query = search.trim().toLocaleLowerCase();
  const { type = '', link = '' } = filter;
  if (!query && !type && !link) return elements;
  return elements.filter(element => (!type || element.type === type)
    && (!link || (link === UNLINKED_IFC_ELEMENTS
      ? !links.get(element.expressId)?.length
      : !!links.get(element.expressId)?.some(item => item.itemId === link)))
    && (!query || `${element.type} ${element.name} #${element.expressId} ${element.globalId}`.toLocaleLowerCase().includes(query)));
}
