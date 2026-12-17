import type { CostItem } from '@/types/costModel';
import { formatDecimals } from '@/utils/formatting';

/**
 * UI-2 "Per eenheid" (#173): de norm zoals de regel er echt mee rekent.
 *
 * UI-1 kent naast de norm een capaciteit (Prod.cap.) waar de norm door
 * gedeeld wordt; UI-2 heeft die kolom niet. Toont UI-2 de kale norm, dan
 * staat er "Per eenheid 1" op een regel die met 0,1 rekent. Daarom toont
 * UI-2 norm ÷ capaciteit, en vraagt hij eerst voordat een getypt getal de
 * deler weghaalt (useGridEditing).
 */
type NormFields = Pick<CostItem, 'normQuantity' | 'normFactor'>;

/** De deler uit UI-1; 0 of leeg telt als 1, zoals in de berekening (regelParts). */
export function normDivisor(item: NormFields): number {
  return item.normFactor || 1;
}

/** Deelt deze regel zijn norm door iets anders dan 1? */
export function hasNormDivisor(item: NormFields): boolean {
  return normDivisor(item) !== 1;
}

/**
 * Norm ÷ deler, afgerond op 6 decimalen zodat 1 ÷ 3 in de cel-editor geen
 * zestien cijfers wordt. Leeg blijft leeg.
 */
export function perUnitNorm(item: NormFields): number | null {
  if (item.normQuantity == null) return null;
  return Math.round(item.normQuantity / normDivisor(item) * 1e6) / 1e6;
}

/**
 * Per eenheid in de cel: 2 tot 4 decimalen. Na delen door de capaciteit
 * komt 0,0625 vaak voor; met de gewone 2 decimalen stond daar 0,06.
 */
export function formatPerUnit(value: number | null): string {
  return formatDecimals(value, 2, 4);
}

/** Getallen in de uitleg ("1 ÷ 10 = 0,1"): zonder overbodige nullen. */
export function formatPerUnitPlain(value: number | null): string {
  return formatDecimals(value, 0, 4);
}
