import type { CostItem, CostSchedule } from '@/types/costModel';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { uuidOfGlobalId } from './ifcHelpers';
import type { TakeoffElement, TakeoffModel } from './ifcTakeoff';

/**
 * Begrotingsposten in het gedeelde OpenAEC-kostenprofiel (`openaec::cost::estimateItem`
 * met `openaec::quantity`, issue #69), voor beide IFCX-exports.
 *
 * Eén `estimateItem` per post met een bedrag: de bovenste kostenrij onder de hoofdstukken
 * (begrotingspost, bewakingspost of een losse rekenregel). Zo telt een lezer die alle
 * `estimateItem`s optelt niets dubbel. Alleen de gekozen variant en alleen directe kosten.
 *
 * - `unit` op de post is de tariefeenheid (`EUR/m³`); de hoeveelheidseenheid staat bij de
 *   hoeveelheid.
 * - `total` is het regelbedrag afgerond op centen; `rate` is het oorspronkelijke brontarief
 *   als dat nog klopt, anders bedrag ÷ hoeveelheid.
 * - Een post zonder hoeveelheid maar met een bedrag wordt 1 `post`.
 */
export interface SharedEstimate {
  item: CostItem;
  label: string;
  quantity: { value: number; unit: string; formula: string; status: string };
  /** Alles van `estimateItem` behalve `quantity`: dat is een verwijzing die de schrijver invult. */
  estimate: { rate: number; total: number; currency: string; unit: string; status: string; assumption: string };
  /** Pad van de hoeveelheid in het IFCX-model waar de post uit komt. */
  quantityPath?: string;
  /** Gekoppelde modelobjecten. */
  targets: string[];
  /** Het werk van deze post, alleen als hij aan objecten uit een model hangt; zie `ifcx/work.ts`. */
  work?: { name: string; elements: string[] };
}

/** Pad van een object uit een ingelezen IFC-model: de UUID in zijn GlobalId. Alle OpenAEC-tools doen dat zo, dus het is overal hetzelfde object. */
export const modelObjectPath = (model: TakeoffModel, element: TakeoffElement): string =>
  uuidOfGlobalId(element.globalId) ?? `${model.id}-${element.expressId}`;

function takeoffObjects(item: CostItem, schedule: CostSchedule): string[] {
  const link = item.quantityLink;
  const entry = link?.source === 'ifc' ? schedule.ifcTakeoff?.entries.find((e) => e.fragmentId === link.fragmentId) : undefined;
  const model = entry && schedule.ifcTakeoff?.models.find((m) => m.id === entry.modelId);
  if (!entry || !model) return [];
  const ids = new Set(entry.elementIds);
  return model.elements.filter((element) => ids.has(element.expressId)).map((element) => modelObjectPath(model, element));
}

const isCost = (item: CostItem) => item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost' || item.rowType === 'regel';
const cents = (n: number) => Math.round(n * 100) / 100;

/** Leesbare naam van een regel: nummer of code en omschrijving. */
export const itemLabel = (item: CostItem): string => [item.nr || item.code, item.description].filter(Boolean).join(' ').trim();

export function sharedEstimates(schedule: CostSchedule, allItems: CostItem[]): SharedEstimate[] {
  const items = variantCalculatedItems(allItems, schedule);
  const currency = (schedule.currency || 'EUR').toUpperCase();
  const byId = new Map(items.map((item) => [item.id, item]));
  const parentOf = (item: CostItem) => (item.parentId ? byId.get(item.parentId) : undefined);
  const hasCostAncestor = (item: CostItem) => {
    const seen = new Set<string>();
    for (let parent = parentOf(item); parent && !seen.has(parent.id); parent = parentOf(parent)) {
      seen.add(parent.id);
      if (isCost(parent)) return true;
    }
    return false;
  };

  const out: SharedEstimate[] = [];
  for (const item of items) {
    if (!isCost(item) || hasCostAncestor(item)) continue;
    const total = cents(item.total ?? 0);
    const hasQuantity = item.quantity != null && item.quantity !== 0;
    if (!hasQuantity && total === 0) continue;
    const value = hasQuantity ? item.quantity! : 1;
    const unit = hasQuantity ? item.unit || 'st' : 'post';
    const notes = parseNotes(item.notes);
    const sourceRate = typeof notes.sourceRate === 'number' && Number.isFinite(notes.sourceRate) ? notes.sourceRate : null;
    const rate = sourceRate != null && notes.sourceRateUnit === `${currency}/${unit}` && Math.round(value * sourceRate * 100) === Math.round(total * 100)
      ? sourceRate : total / value;
    const sources = item.quantityOrigin?.sources ?? [];
    const quantityPath = hasQuantity ? sources.find((source) => source.name === 'IFCX' && source.quantityKey === 'openaec::quantity.value')?.id : undefined;
    const label = itemLabel(item);
    const targets = sources.filter((source) => source.name === 'IFCX model reference').map((source) => source.id);
    const elements = [...new Set(targets.length ? targets : takeoffObjects(item, schedule))];
    out.push({
      item,
      label,
      quantity: { value, unit, formula: item.quantityOrigin?.formula || '', status: quantityPath ? 'linked' : item.quantityOrigin || item.quantityLink ? 'measured' : 'entered' },
      estimate: {
        rate, total, currency, unit: `${currency}/${unit}`,
        status: typeof notes.status === 'string' ? notes.status : (schedule.status || 'DRAFT').toLowerCase(),
        assumption: typeof notes.assumption === 'string' ? notes.assumption : '',
      },
      ...(quantityPath ? { quantityPath } : {}),
      targets,
      ...(elements.length ? { work: { name: label || item.id, elements } } : {}),
    });
  }
  return out;
}

function parseNotes(notes: string | undefined): Record<string, unknown> {
  if (!notes || !notes.trimStart().startsWith('{')) return {};
  try { const parsed = JSON.parse(notes); return parsed && typeof parsed === 'object' ? parsed : {}; } catch { return {}; }
}
