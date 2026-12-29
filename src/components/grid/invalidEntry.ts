import { priceIsHourlyRate } from '@/services/calculation/regelParts';
import { parseTariefInput } from '@/services/calculation/tariefInput';
import { parseNumericInput } from '@/utils/numericInput';
import type { CostItem, GridColumn } from '@/types/costModel';

/**
 * Waarom een getypte celwaarde niet kan (#276), als vertaalsleutel; null als
 * hij kan. Het zijn precies de waarden die commitEdit (useGridEditing) weigert:
 * daar verandert dan niets, dus zonder melding verdween de invoer stil.
 * Leeg is altijd goed: dat maakt de cel leeg.
 */
export function invalidEntry(item: CostItem, column: GridColumn, value: string, gridView: string): string | null {
  const text = value.trim();
  if (!text) return null;

  if (column.type === 'tarief-select') {
    if (parseTariefInput(text) !== undefined) return null;
    const rate = parseNumericInput(text.replace(/^€\s*/, ''));
    return rate === null ? 'common:mobile.invalidNumber' : 'grid:wageAboveZero';
  }

  const isNumber = column.type === 'number' || column.type === 'currency'
    // Het bedrag van de afronding: een berekende kolom die daar wel in te vullen is.
    || (item.rowType === 'staart_afronding' && column.key === 'total');
  if (!isNumber) return null;
  const typed = parseNumericInput(text);
  if (typed === null) return 'common:mobile.invalidNumber';
  // UI-2 Prijs die het uurloon is (#173): 0 of minder telt niet, zoals in de kolom Uurloon.
  if (gridView === 'wpcalc' && column.key === 'normUnitPrice' && priceIsHourlyRate(item) && Math.round(typed * 100) / 100 <= 0) {
    return 'grid:wageAboveZero';
  }
  return null;
}
