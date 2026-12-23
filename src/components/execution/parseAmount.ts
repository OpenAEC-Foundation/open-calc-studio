import { currencySymbol, parseLocaleNumber } from '@/utils/formatting';
import { useAppStore } from '@/state/appStore';

/** A typed amount: as any number, also with the currency sign and as a round price ("€ 1.850", "1.850,-"). Null when it cannot be read. */
export function parseAmount(text: string): number | null {
  const symbol = currencySymbol(useAppStore.getState().schedule.currency);
  const plain = text.replace(symbol, '').replace(/[€$£]/g, '').trim();
  // A round price has no decimals: every point and comma before the dash parts the thousands.
  const round = plain.replace(/[.,][-–—]+$/, '');
  return parseLocaleNumber(round === plain || /[.,]\d{1,2}$/.test(round) ? round : round.replace(/[.,]/g, ''));
}
