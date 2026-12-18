/**
 * UI-2 (#173): wordt een regel arbeid in uren met een uurloon maar zonder Per
 * eenheid, dan is dat 1 uur per uur en wordt het uurloon de prijs. Zonder
 * prijs doet de store dat zelf (costItemsSlice). Staat er wel een prijs of
 * een loonbedrag, dan vervalt dat: het grid vraagt het eerst, bij typen en
 * bij dubbelklikken in een soortkolom, en zet daarna zelf om.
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

/**
 * 'none': de regel wordt geen uurregel, niets te doen.
 * 'convert': wordt een uurregel; na de wijziging convertToHourLine aanroepen.
 * 'cancel': er stond een prijs en je koos Annuleren; verander niets.
 */
export function askHourLine(
  item: CostItem,
  after: CostItem | undefined,
  schedule: Pick<CostSchedule, 'currency' | 'tarieven'>,
): 'none' | 'convert' | 'cancel' {
  if (item.rowType !== 'regel' || !after || !shouldBeHourLine(after)) return 'none';
  const price = priceWithoutNorm(item);
  if (price <= 0) return 'convert';
  const ok = window.confirm(i18next.t('grid:hourLine.priceBecomesRate', {
    price: formatCurrency(price, schedule.currency),
    rate: formatCurrency(regelHourlyRate(after, effectiveTarieven(schedule)) ?? 0, schedule.currency),
    column: i18next.t('grid:columns.perUnit'),
  }));
  return ok ? 'convert' : 'cancel';
}

/** Prijs en loonbedrag weg, dan Per eenheid 1: het loon rekent dan uit norm × uurloon. */
export function convertToHourLine(id: string): void {
  const s = useAppStore.getState();
  const now = s.items.find((i) => i.id === id);
  if (!now || now.normQuantity != null || !shouldBeHourLine(now)) return;
  if (now.normUnitPrice != null) s.updateItem(id, 'normUnitPrice', null);
  if (now.materialPrice != null) s.updateItem(id, 'materialPrice', null);
  if (now.laborPrice != null) s.updateItem(id, 'laborPrice', null);
  s.updateItem(id, 'normQuantity', 1);
}
