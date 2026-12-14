import type { CostItem } from '@/types/costModel';

/**
 * Wat telt als (arbeids)uren? Eén regel voor de kolom Uren (UI-2), de som op
 * een post en een hoofdstuk, het paneel Uren & opslagen en het naar rato
 * verdelen van uren.
 *
 * | Regel                                                     | Uren                |
 * |-----------------------------------------------------------|---------------------|
 * | tariefgroep, soort arbeid of geen soort, mét norm         | aantal × norm ÷ cap |
 * | arbeid (of tariefgroep), eenheid uur, zonder norm         | aantal              |
 * | materiaal, materieel, onderaannemer, overig zonder groep  | geen                |
 *
 * Een norm is in UI-2 "uren per eenheid", maar in een BC3-begroting is het het
 * verbruik van een middel (1,05 m³ beton per m³). Zonder tariefgroep beslist
 * daarom de soort: alleen arbeid is uren. Een tariefgroep wint van de soort,
 * want een WP-Calc-import zet elke regel op materiaal + groep A, ook als de
 * norm uren zijn. Machine-uren (materieel) zijn geen arbeidsuren.
 */

/** Eenheden die uren betekenen ('uur' is de opgeslagen code; de rest komt uit imports). */
export const HOUR_UNITS: ReadonlySet<string> = new Set(['uur', 'uren', 'u', 'h', 'hr', 'hrs', 'hour', 'hours', 'std', 'manuur', 'mu']);

function isHourUnit(unit: string | null | undefined): boolean {
  return HOUR_UNITS.has((unit ?? '').trim().toLowerCase().replace(/\.$/, ''));
}

/**
 * Arbeid direct in uren ingevuld: een regel zonder norm met eenheid uur die
 * arbeid is (soort of tariefgroep), zoals "Grondwerker 14 uur". Telt met zijn
 * aantal; zijn eigen uurloon blijft staan (het groepstarief raakt alleen
 * regels met een norm, zie calculator.ts).
 */
export function isDirectHourLine(item: CostItem): boolean {
  if (item.rowType !== 'regel' || item.normQuantity) return false;
  if (!isHourUnit(item.unit)) return false;
  return item.resourceType === 'arbeid' || (!!item.tariefGroep && item.resourceType !== 'materieel');
}

/** Een regel waarvan aantal × norm uren zijn (en die dus mee schaalt bij uren verdelen). */
export function isNormHourLine(item: CostItem): boolean {
  if (item.rowType !== 'regel' || !item.normQuantity) return false;
  // BC3-percentageregels (middelen/kosten in %): de norm is een percentage.
  if (item.percentageBase || (item.unit ?? '').trim() === '%') return false;
  return !!item.tariefGroep || item.resourceType === 'arbeid' || item.resourceType == null;
}

/** Uren uit de norm: aantal × norm ÷ capaciteit, of 0 als de regel geen normuren heeft. */
export function normHours(item: CostItem): number {
  if (!isNormHourLine(item)) return 0;
  return (item.quantity ?? 0) * (item.normQuantity ?? 0) / (item.normFactor || 1);
}

/** Arbeidsuren van één rekenregel volgens de tabel hierboven. */
export function regelHours(item: CostItem): number {
  if (isDirectHourLine(item)) return item.quantity ?? 0;
  return normHours(item);
}
