import type { CostItem } from '@/types/costModel';

/**
 * Een regel rekent op twee manieren (calculator.ts, calcRegel):
 * - zonder loon: aantal × norm ÷ capaciteit × prijs. De norm is verbruik
 *   (2 kg lijm per m²) en de prijs geldt per eenheid van dat verbruik.
 * - met loon: aantal × (prijs + loon per eenheid). De norm is dan uren per
 *   eenheid en de prijs geldt per eenheid van de regel.
 * Een tariefgroep kiezen op een verbruiksregel schakelt ongemerkt van de
 * eerste naar de tweede manier. Daarom vraagt het grid eerst wat je bedoelt.
 */
export type TariefChoice = 'separate' | 'hours' | 'cancel';

type ChoiceFields = Pick<CostItem, 'rowType' | 'tariefGroep' | 'labourRate' | 'normQuantity' | 'resourceType' | 'laborPrice'>;

export function needsTariefChoice(item: ChoiceFields, group: string | null): boolean {
  if (group !== 'A' && group !== 'B' && group !== 'C') return false;
  return needsRateChoice(item);
}

/**
 * Zelfde vraag voor een getypt eigen uurloon (#173): ook dat zet een
 * verbruiksregel stil om naar "aantal × (prijs + norm × uurloon)".
 */
export function needsRateChoice(item: ChoiceFields): boolean {
  if (item.rowType !== 'regel') return false;
  if (item.tariefGroep || item.labourRate != null) return false;
  if (item.normQuantity == null || item.normQuantity === 0) return false;
  if (item.resourceType === 'arbeid') return false;
  // Al loon op de regel: dan rekent hij al op de tweede manier.
  if ((item.laborPrice ?? 0) > 0) return false;
  return true;
}

export interface TariefChoicePreview {
  /** Bedrag zoals de regel nu rekent (verbruik). */
  before: number;
  /** Prijsdeel als de norm uren wordt: aantal × prijs. */
  priced: number;
  /** Loon als de norm uren wordt: aantal × norm ÷ capaciteit × tarief. */
  labour: number;
  after: number;
}

export function tariefChoicePreview(
  item: Pick<CostItem, 'quantity' | 'normQuantity' | 'normFactor' | 'normUnitPrice' | 'total'>,
  rate: number,
): TariefChoicePreview {
  const qty = item.quantity ?? 0;
  const norm = item.normQuantity ?? 0;
  const cap = item.normFactor || 1;
  const priced = qty * (item.normUnitPrice ?? 0);
  const labour = qty * (norm / cap) * rate;
  return { before: item.total ?? 0, priced, labour, after: priced + labour };
}
