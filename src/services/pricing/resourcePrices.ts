/**
 * De prijs van een middel één keer wijzigen voor de hele begroting (#292).
 * Alleen rekenen: het venster en de opdrachten `resourcePrice.*` gebruiken
 * allebei dit, met dezelfde regels.
 *
 * Een middel is hier exact: dezelfde soort, code, omschrijving, eenheid en
 * dezelfde prijs zoals hij is opgeslagen. Op centen zouden 0,012 en 0,014 één
 * prijs worden.
 */
import { hasHourlyRate, regelParts } from '@/services/calculation/regelParts';
import { variantItems } from '@/services/grid/variantScope';
import { resourceKey } from '@/services/report/costOverviews';
import type { ItemPatch, ScaleScope } from '@/state/slices/costItemsSlice';
import type { CostItem, CostSchedule } from '@/types/costModel';

type Scope = Pick<CostSchedule, 'branchesEnabled' | 'activeBranchId' | 'branches'>;

export interface PricedResource {
  /** Volgt uit wat het middel is, ook uit de prijs: met een andere prijs is het een ander middel. */
  id: string;
  resourceType: CostItem['resourceType'];
  code: string;
  description: string;
  unit: CostItem['unit'];
  /** Niet afgerond; null als er nog geen prijs is. */
  price: number | null;
  /** Hoeveel er in totaal van nodig is, met de norm als verbruik meegerekend. */
  quantity: number;
  rowIds: string[];
}

/** Kort en vast (cyrb53): een middel kan een lange omschrijving hebben, en een assistent moet het id teruggeven. */
function shortId(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `r${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/**
 * Een regel met alleen loon: daar is het uurloon de prijs, en dat wijzig je bij
 * Uren & opslagen of op de regel. Met een eigen prijs hoort hij er wel bij, ook
 * met een tariefgroep: de WP-Calc-import zet die op bijna elke regel. Dan gaat
 * het om die prijs; het loon ernaast blijft staan.
 */
function isWageLine(item: CostItem): boolean {
  return !item.normUnitPrice && (hasHourlyRate(item) || (item.laborPrice ?? 0) > 0);
}

/**
 * De middelen van de gekozen variant met hun regels: de meeste regels eerst, dan op code en omschrijving.
 * Niet erbij: regels met alleen loon (`wageLines` telt ze), en opslagregels
 * (hulpmiddelen, indirecte kosten): hun prijs volgt uit de regels erboven.
 * Een post met een eigen prijs is geen middel.
 */
export function pricedResources(items: CostItem[], schedule: Scope): { resources: PricedResource[]; wageLines: number } {
  const found = new Map<string, PricedResource>();
  let wageLines = 0;
  for (const item of variantItems(items, schedule)) {
    if (item.rowType !== 'regel' || item.percentageBase) continue;
    if (isWageLine(item)) { wageLines++; continue; }
    const { resourceType, code, description, unit } = item;
    const price = item.normUnitPrice ?? null;
    // Een lege regel is nog geen middel.
    if (!code && !description && price === null) continue;
    const key = resourceKey(resourceType ?? '', item, unit, price);
    let resource = found.get(key);
    if (!resource) {
      resource = { id: shortId(key), resourceType, code, description, unit, price, quantity: 0, rowIds: [] };
      found.set(key, resource);
    }
    resource.quantity += (item.quantity ?? 0) * regelParts(item).yieldPerUnit;
    resource.rowIds.push(item.id);
  }
  const order = new Intl.Collator(undefined, { numeric: true }).compare;
  const resources = [...found.values()].sort((a, b) => b.rowIds.length - a.rowIds.length || order(a.code, b.code) || order(a.description, b.description) || (a.price ?? 0) - (b.price ?? 0));
  return { resources, wageLines };
}

/** Voor een percentage over wat niet in de lijst staat: prijzen op posten van de gekozen variant, en met `wages` de uurlonen. */
export function outsideList(items: CostItem[], schedule: Scope, wages: boolean): ScaleScope {
  return {
    rowIds: new Set(variantItems(items, schedule).map(({ id }) => id)),
    keepPriceOf: new Set(pricedResources(items, schedule).resources.flatMap(({ rowIds }) => rowIds)),
    keepWages: !wages,
  };
}

export interface ResourcePriceChange {
  id: string;
  price: number;
  /** Alleen deze regels van het middel, zoals getoond; zonder is het elke regel. */
  rowIds?: string[];
}

export interface ResourcePricePlan {
  patches: ItemPatch[];
  /** Gevraagde regels die niet (meer) dit middel met deze prijs zijn; die blijven zoals ze zijn. */
  skippedRowIds: string[];
  /** Middelen waarvan geen enkele regel (meer) bestaat. */
  unknownIds: string[];
}

/**
 * Welke regels een nieuwe prijs krijgen. Het id bevat de oude prijs, dus een
 * regel die intussen is veranderd, hoort er niet meer bij en blijft staan.
 * De store zet de prijs met de gewone regels: een prijs uit een bibliotheek
 * wordt een eigen prijs, zoals bij typen in het raster.
 */
export function planResourcePrices(items: CostItem[], schedule: Scope, changes: readonly ResourcePriceChange[]): ResourcePricePlan {
  const byId = new Map(pricedResources(items, schedule).resources.map((resource) => [resource.id, resource]));
  const plan: ResourcePricePlan = { patches: [], skippedRowIds: [], unknownIds: [] };
  for (const { id, price, rowIds } of changes) {
    const resource = byId.get(id);
    if (!resource) plan.unknownIds.push(id);
    const now = new Set(resource?.rowIds);
    const wanted = [...new Set(rowIds ?? now)];
    plan.skippedRowIds.push(...wanted.filter((rowId) => !now.has(rowId)));
    if (!resource || price === resource.price) continue;
    plan.patches.push(...wanted.filter((rowId) => now.has(rowId)).map((rowId) => ({ id: rowId, field: 'normUnitPrice', value: price })));
  }
  return plan;
}
