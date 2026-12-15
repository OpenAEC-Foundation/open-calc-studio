/**
 * Wat iemand in de cel Tar. typt (#173): een tariefgroep (A, B of C) of een
 * eigen uurloon (een getal, bv. "70" of "70,50"). Leeg = geen van beide.
 * Een uurloon van 0 telt niet: dat zou de rekenregel stil omzetten (loon 0
 * is voor de calculator "geen loon"); leeg maken is de weg terug.
 */
import { parseNumericInput } from '@/utils/numericInput';

export type TariefInput =
  | { kind: 'group'; group: 'A' | 'B' | 'C' | null }
  | { kind: 'rate'; rate: number };

/** `undefined` = geen geldige invoer: er verandert niets. */
export function parseTariefInput(value: string): TariefInput | undefined {
  const text = value.trim();
  if (text === '') return { kind: 'group', group: null };
  const letter = text.toUpperCase();
  if (letter === 'A' || letter === 'B' || letter === 'C') return { kind: 'group', group: letter };
  const rate = parseNumericInput(text.replace(/^€\s*/, ''));
  if (rate === null || !Number.isFinite(rate) || rate <= 0) return undefined;
  return { kind: 'rate', rate };
}
