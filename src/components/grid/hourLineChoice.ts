/**
 * UI-2 (#173): wordt een regel arbeid in uren met een uurloon maar zonder Per
 * eenheid, dan is dat 1 uur per uur en wordt het uurloon de prijs. Zonder
 * prijs doet de store dat zelf (costItemsSlice). Staat er wel een prijs of
 * een loonbedrag (ook een negatief), dan vervalt dat: het grid vraagt het
 * eerst, bij typen en bij dubbelklikken in een soortkolom, en zet daarna zelf
 * om. Buiten het grid (assistent, MCP) blijft een prijs altijd staan.
 */
import i18next from 'i18next';
import { useAppStore } from '@/state/appStore';
import type { CostItem, CostSchedule, CostUnit } from '@/types/costModel';
import { parseTariefInput } from '@/services/calculation/tariefInput';
import { shouldBeHourLine } from '@/services/calculation/hourLine';
import { regelHourlyRate } from '@/services/calculation/regelParts';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { formatCurrency } from '@/utils/formatting';

/**
 * De regel zoals hij na deze Soort-, Eenheid- of Uurloon-keuze wordt.
 * `undefined` = ongeldige invoer of een ander soort kolom.
 */
export function withHourLineEdit(item: CostItem, type: string, value: string): CostItem | undefined {
  if (type === 'resource-select') return { ...item, resourceType: (value || null) as CostItem['resourceType'] };
  if (type === 'unit-select') return { ...item, unit: value as CostUnit };
  if (type !== 'tarief-select') return undefined;
  const choice = parseTariefInput(value);
  if (!choice) return undefined;
  // Een uurloon op een regel zonder soort maakt hem arbeid (updateItem).
  const resourceType = item.resourceType || 'arbeid';
  if (choice.kind === 'rate') return { ...item, resourceType, labourRate: choice.rate, tariefGroep: null };
  return { ...item, resourceType, labourRate: null, tariefGroep: choice.group };
}

/** Wat de regel zonder norm per eenheid kost: prijs plus loonbedrag. */
function priceWithoutNorm(item: CostItem): number {
  return (item.normUnitPrice || item.materialPrice || 0) + (item.laborPrice || 0);
}

/** Staat er een bedrag dat bij het omzetten vervalt? Ook een negatief (creditering). */
function hasPrice(item: CostItem): boolean {
  return !!item.normUnitPrice || !!item.materialPrice || !!item.laborPrice;
}

/**
 * `convert`: de regel wordt een uurregel; na de wijziging convertToHourLine aanroepen.
 * `question`: er staat een prijs die dan vervalt; verander pas iets na OK.
 */
export function hourLineChange(
  item: CostItem,
  after: CostItem | undefined,
  schedule: Pick<CostSchedule, 'currency' | 'tarieven'>,
): { convert: boolean; question: string | false } {
  if (item.rowType !== 'regel' || !after || !shouldBeHourLine(after)) return { convert: false, question: false };
  if (!hasPrice(item)) return { convert: true, question: false };
  const question = i18next.t('grid:hourLine.priceBecomesRate', {
    price: formatCurrency(priceWithoutNorm(item), schedule.currency),
    rate: formatCurrency(regelHourlyRate(after, effectiveTarieven(schedule)) ?? 0, schedule.currency),
    column: i18next.t('grid:columns.perUnit'),
  });
  return { convert: true, question };
}

/** Prijs en loonbedrag weg, dan Per eenheid 1: het loon rekent dan uit norm × uurloon. */
export function convertToHourLine(id: string): void {
  const s = useAppStore.getState();
  const now = s.items.find((i) => i.id === id);
  if (!now || now.normQuantity != null) return;
  // Een uurloon op een regel zonder soort maakt hem arbeid (zie withHourLineEdit);
  // met een prijs erop doet de store dat niet zelf, dus hier.
  const labour = now.resourceType ? now : { ...now, resourceType: 'arbeid' as const };
  if (!shouldBeHourLine(labour)) return;
  if (!now.resourceType) s.updateItem(id, 'resourceType', 'arbeid');
  if (now.normUnitPrice != null) s.updateItem(id, 'normUnitPrice', null);
  if (now.materialPrice != null) s.updateItem(id, 'materialPrice', null);
  if (now.laborPrice != null) s.updateItem(id, 'laborPrice', null);
  if (useAppStore.getState().items.find((i) => i.id === id)?.normQuantity == null) s.updateItem(id, 'normQuantity', 1);
}
