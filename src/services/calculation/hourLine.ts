/**
 * Arbeid met een uurloon maar zonder Per eenheid (#173). Dan telt het uurloon
 * niet mee: de app weet niet hoeveel uur er in een eenheid zit.
 *
 * - In uren is dat 1 uur per uur: de regel wordt een uurregel en de prijs is
 *   het uurloon (UI-2 vraagt eerst als er al een prijs stond).
 * - In m² of een andere eenheid valt het niet te raden: Per eenheid blijft
 *   leeg en de uitleg bij de cel zegt wat er ontbreekt.
 *
 * Materiaal of materieel met een uurloon blijft zoals het is (#165): wie
 * materieel per uur huurt, wil er geen loon bij.
 */
import type { CostItem } from '@/types/costModel';
import { hasHourlyRate } from './regelParts';
import { isHourUnit } from './labourHours';

type HourLineFields = Pick<CostItem, 'rowType' | 'resourceType' | 'unit' | 'tariefGroep' | 'labourRate' | 'normQuantity'>;

function labourWithRateNoNorm(item: HourLineFields): boolean {
  return item.rowType === 'regel' && item.resourceType === 'arbeid' && hasHourlyRate(item) && item.normQuantity == null;
}

/** Arbeid in uren met een uurloon en zonder Per eenheid: hoort 1 uur per uur te zijn. */
export function shouldBeHourLine(item: HourLineFields): boolean {
  return labourWithRateNoNorm(item) && isHourUnit(item.unit);
}

/**
 * Arbeid met een uurloon in een andere eenheid dan uren, zonder Per eenheid:
 * de uren ontbreken. Zonder eenheid valt er nog niets te zeggen.
 */
export function missingHoursPerUnit(item: HourLineFields): boolean {
  return labourWithRateNoNorm(item) && !!String(item.unit ?? '').trim() && !isHourUnit(item.unit);
}
