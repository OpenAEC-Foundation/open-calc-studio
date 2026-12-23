/**
 * Tellingen over de begroting voor de overzichten (#291): de middelen bij
 * elkaar, en de posten van groot naar klein. Alleen rekenen, geen opmaak.
 * De rijen zijn al gefilterd op de gekozen variant en doorgerekend.
 */
import type { CostItem, CostSchedule } from '@/types/costModel';
import { regelParts } from '@/services/calculation/regelParts';
import { toCents } from './amountInWordsEs';

export type ResourceGroup = 'labour' | 'equipment' | 'material' | 'other';

export function resourceGroup(item: CostItem): ResourceGroup {
  switch (item.resourceType) {
    case 'arbeid': return 'labour';
    case 'materieel': return 'equipment';
    case 'materiaal': return 'material';
    default: return 'other';
  }
}

export interface ResourceUse { group: ResourceGroup; labourPart: boolean; quantity: number; price: number; amount: number }

/**
 * Welke middelen een regel in totaal gebruikt, met hoeveelheid en prijs;
 * samen precies het regelbedrag, ook als dat is afgerond (#83). Een regel met
 * zowel een prijs als loon is twee middelen: het materiaal (of materieel) en
 * de arbeid. Heeft het loon een norm, dan telt de arbeid in uren tegen het
 * uurloon.
 */
export function resourceUses(item: CostItem): ResourceUse[] {
  const group = resourceGroup(item);
  if (item.rowType !== 'regel') {
    return [{ group, labourPart: false, quantity: item.quantity ?? 0, price: item.unitPrice, amount: item.total }];
  }
  const parts = regelParts(item);
  const quantity = item.quantity ?? 0;
  if (!parts.direct) return [{ group, labourPart: false, quantity: quantity * parts.yieldPerUnit, price: parts.resourcePrice, amount: item.total }];
  const price = item.normUnitPrice ?? 0;
  const wage = item.laborPrice ?? 0;
  const norm = (item.normQuantity ?? 0) / (item.normFactor || 1);
  // Een arbeidsregel is één middel: met een norm in uren, de prijs per uur volgt uit het bedrag.
  if (group === 'labour') {
    const hours = norm && wage ? quantity * norm : quantity;
    return [{ group, labourPart: false, quantity: hours, price: hours ? item.total / hours : price + wage, amount: item.total }];
  }
  const uses: ResourceUse[] = [];
  const purchase = price ? (wage ? parts.purchaseAmount : item.total) : 0;
  if (price) uses.push({ group, labourPart: false, quantity, price, amount: purchase });
  if (wage) {
    uses.push(norm
      ? { group: 'labour', labourPart: true, quantity: quantity * norm, price: wage / norm, amount: item.total - purchase }
      : { group: 'labour', labourPart: true, quantity, price: wage, amount: item.total - purchase });
  }
  return uses;
}

/** Eén middel met wat de hele begroting ervan gebruikt. */
export interface ResourceTotal {
  group: ResourceGroup;
  code: string;
  description: string;
  unit: string;
  /** Op centen, zoals afgedrukt. */
  price: number;
  quantity: number;
  /** Niet afgerond. */
  amount: number;
}

/**
 * Wanneer regels hetzelfde middel zijn: soort, code, omschrijving, eenheid en
 * prijs gelijk. De overzichten geven de prijs op centen, prijzen wijzigen
 * (#292) de prijs zoals hij is opgeslagen. Zonder code én omschrijving is niet
 * te zien of twee regels hetzelfde zijn; die blijven apart.
 */
export function resourceKey(kind: string, { id, code, description }: Pick<CostItem, 'id' | 'code' | 'description'>, unit: string, price: number | null): string {
  return [kind, code, description, unit, price, code || description ? '' : id].join('\u0000');
}

/**
 * Alle middelen van de begroting. Gelijke middelen (soort, code, omschrijving,
 * eenheid en prijs, zie `resourceKey`) tellen op. Opslagregels (medios
 * auxiliares, costes indirectos) zijn geen middel en tellen niet mee.
 */
export function resourceTotals(items: readonly CostItem[]): ResourceTotal[] {
  const totals = new Map<string, ResourceTotal>();
  for (const item of items) {
    if (item.rowType !== 'regel' || item.percentageBase || item.total === 0) continue;
    for (const { group, labourPart, quantity, price: exact, amount } of resourceUses(item)) {
      if (!amount) continue;
      const price = toCents(exact);
      const unit = labourPart ? 'uur' : item.unit;
      const { code, description } = item;
      const key = resourceKey(group, item, unit, price);
      const total = totals.get(key) ?? { group, code, description, unit, price, quantity: 0, amount: 0 };
      total.quantity += quantity;
      total.amount += amount;
      totals.set(key, total);
    }
  }
  return [...totals.values()];
}

/** Aandeel in procenten; null als het totaal nul is. */
export function shareOf(amount: number, total: number): number | null {
  return toCents(total) === 0 ? null : amount / total * 100;
}

export interface ItemShare { item: CostItem; share: number | null; cumulative: number | null }

/** Posten van groot naar klein, met aandeel en opgeteld aandeel; posten zonder bedrag vallen weg. */
export function largestItems(posts: readonly CostItem[]): ItemShare[] {
  const total = posts.reduce((sum, item) => sum + item.total, 0);
  let running = 0;
  return posts.filter((item) => item.total !== 0)
    .sort((a, b) => b.total - a.total)
    .map((item) => {
      running += item.total;
      return { item, share: shareOf(item.total, total), cumulative: shareOf(running, total) };
    });
}

/** Het vloeroppervlak (BVO) uit Projectgegevens in m²; null als het niet is ingevuld. */
export function floorAreaOf(schedule: Pick<CostSchedule, 'projectProperties'>): number | null {
  const value = schedule.projectProperties?.find((property) => property.name === 'BVO')?.value;
  return value && value > 0 ? value : null;
}
