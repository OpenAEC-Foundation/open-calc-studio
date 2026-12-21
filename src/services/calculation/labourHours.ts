import { hasHourlyRate } from './regelParts';
import type { CostItem } from '@/types/costModel';

/**
 * Wat telt als (arbeids)uren? Eén regel voor de kolom Uren (UI-2), de som op
 * een post en een hoofdstuk, het paneel Uren & opslagen en het naar rato
 * verdelen van uren.
 *
 * | Regel                                                     | Uren                |
 * |-----------------------------------------------------------|---------------------|
 * | mét norm en een tariefgroep (welke soort ook)             | aantal × norm ÷ cap |
 * | mét norm, zonder groep, soort arbeid                      | aantal × norm ÷ cap |
 * | zonder norm, eenheid uur, arbeid (of groep zonder soort)  | aantal              |
 * | al het andere                                             | geen                |
 *
 * Een norm is in UI-2 "uren per eenheid", maar in een BC3-begroting is het het
 * verbruik van een middel (1,05 m³ beton per m³). Zonder tariefgroep beslist
 * daarom de soort: alleen arbeid is uren. Ook een regel zonder soort telt
 * niet: een UI-1-norm (25 kg/m²) is geen uur, en zou bij uren verdelen het
 * materiaalbedrag stil mee schalen. Typ je in UI-2 een norm op een regel
 * zonder soort en groep, dan wordt hij arbeid (costItemsSlice.updateItem). Met een tariefgroep wint de groep:
 * de calculator rekent dan loon = norm × tarief (calculator.ts), dus de norm
 * is uren. Een WP-Calc-import zet elke regel op materiaal + groep A.
 *
 * Zonder norm rekent de groep geen loon. Dan telt alleen echte arbeid in uur:
 * een geimporteerde "Huur steiger 40 uur" (materiaal, groep A) of machine-uren
 * (materieel) zijn geen arbeidsuren. Norm 0 is een norm (0 uur), geen "zonder
 * norm": anders sprong een regel na "0 uur verdelen" terug naar zijn aantal.
 */

/** Eenheden die uren betekenen ('uur' is de opgeslagen code; de rest komt uit imports). */
export const HOUR_UNITS: ReadonlySet<string> = new Set(['uur', 'uren', 'u', 'h', 'hr', 'hrs', 'hour', 'hours', 'std', 'manuur', 'mu']);

export function isHourUnit(unit: string | null | undefined): boolean {
  return HOUR_UNITS.has((unit ?? '').trim().toLowerCase().replace(/\.$/, ''));
}

/**
 * Arbeid direct in uren ingevuld: een regel zonder norm met eenheid uur die
 * arbeid is (soort of tariefgroep), zoals "Grondwerker 14 uur". Telt met zijn
 * aantal; zijn eigen uurloon blijft staan (het groepstarief raakt alleen
 * regels met een norm, zie calculator.ts).
 */
export function isDirectHourLine(item: CostItem): boolean {
  if (item.rowType !== 'regel' || item.normQuantity != null) return false;
  if (!isHourUnit(item.unit)) return false;
  return item.resourceType === 'arbeid' || (hasHourlyRate(item) && item.resourceType == null);
}

/**
 * Kan de norm van deze regel uren zijn? Ook als hij nu nog leeg of 0 is: dit
 * zijn de regels die bij uren verdelen mee schalen.
 */
export function canHaveNormHours(item: CostItem): boolean {
  if (item.rowType !== 'regel' || isDirectHourLine(item)) return false;
  // BC3-percentageregels (middelen/kosten in %): de norm is een percentage.
  if (item.percentageBase || (item.unit ?? '').trim() === '%') return false;
  return hasHourlyRate(item) || item.resourceType === 'arbeid';
}

/** Een regel waarvan aantal × norm uren zijn. */
export function isNormHourLine(item: CostItem): boolean {
  return !!item.normQuantity && canHaveNormHours(item);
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
