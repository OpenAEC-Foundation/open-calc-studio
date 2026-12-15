/**
 * De som van één regel in gewone woorden, voor de regel onder het grid
 * (UI-2, #173 stap 1). Rekent niets zelf uit: de stukken komen uit
 * regelParts, dezelfde rekenregel als de calculator. Zo ziet iedereen welke
 * som er voor een regel gebruikt is, ook als Prijs en uurloon samen tellen.
 */
import type { TFunction } from 'i18next';
import type { CostItem } from '@/types/costModel';
import { regelParts, regelHourlyRate, hasHourlyRate } from '@/services/calculation/regelParts';
import { isNormHourLine, HOUR_UNITS } from '@/services/calculation/labourHours';
import { formatUnit } from '@/i18n/formatUnit';
import { formatDecimals, formatMoneyKeepZero } from '@/utils/formatting';

export interface SumPart {
  text: string;
  /** Uitkomst van de hele regel. */
  strong?: boolean;
  /** Grijs label, zoals "Loon" of "Prijs". */
  muted?: boolean;
  /** Opmerking naast de som, klein en tussen haakjes. */
  aside?: boolean;
}

const isHourUnit = (unit: string | null | undefined) =>
  HOUR_UNITS.has((unit ?? '').trim().toLowerCase().replace(/\.$/, ''));

/** Getal zonder overbodige nullen: 40, 0,5, 1,05. */
const num = (v: number) => formatDecimals(v, 0, 3);

export function regelSum(
  item: CostItem,
  rates: Record<string, number>,
  currency: string | undefined,
  t: TFunction,
): SumPart[] {
  const money = (v: number) => formatMoneyKeepZero(v, currency);
  const unit = formatUnit(item.unit, t);
  const qty = item.quantity ?? 0;
  const qtyText = unit ? `${num(qty)} ${unit}` : num(qty);

  if (item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost') {
    if (!item.quantity) return [{ text: `= ${money(item.total ?? 0)}`, strong: true }];
    return [{ text: `${qtyText} × ${money(item.unitPrice ?? 0)} =` }, { text: money(item.total ?? 0), strong: true }];
  }
  if (item.rowType !== 'regel') return [];

  const p = regelParts(item);
  const norm = item.normQuantity ?? 0;
  const perUnit = norm / (item.normFactor || 1);
  const hours = (h: number) => t('grid:sumBar.hours', { n: num(h) });
  const total = money(item.total ?? p.total);
  // Uren per eenheid: "0,5 u/m²". Staat het aantal al in uren met norm 1,
  // dan valt die stap weg: "20 u × € 60".
  const hourStep = (): string => {
    if (isHourUnit(item.unit) && perUnit === 1) return qtyText;
    return `${qtyText} × ${t('grid:normHoursPer', { norm: num(perUnit), unit })} = ${hours(qty * perUnit)}`;
  };

  if (!p.direct) {
    // Verbruik (of uren zonder uurloon): aantal × norm × prijs.
    const used = isNormHourLine(item) ? hourStep() : `${qtyText} × ${num(perUnit)} = ${num(qty * perUnit)}`;
    return [{ text: `${used} × ${money(item.normUnitPrice ?? 0)} =` }, { text: total, strong: true }];
  }

  const lab = item.laborPrice ?? 0;
  const nup = item.normUnitPrice ?? 0;
  const rate = regelHourlyRate(item, rates);
  const parts: SumPart[] = [];
  if (lab > 0) {
    // Loon uit norm × uurloon, of een vast loon per eenheid (import).
    const labour = rate !== undefined && norm > 0
      ? `${hourStep()} × ${money(rate)}`
      : `${qtyText} × ${money(lab)}`;
    if (nup === 0) return [{ text: `${labour} =` }, { text: total, strong: true }];
    // Prijs én loon op één regel: laat beide stukken zien, dan zie je dat ze optellen.
    parts.push({ text: t('grid:columns.labour'), muted: true }, { text: `${labour} = ${money(p.labourAmount)}` });
    parts.push({ text: '+' }, { text: t('grid:columns.price'), muted: true }, { text: `${qtyText} × ${money(nup)} = ${money(p.purchaseAmount)}` });
    parts.push({ text: '=' }, { text: total, strong: true });
    return parts;
  }
  parts.push({ text: `${qtyText} × ${money(nup)} =` }, { text: total, strong: true });
  // Een uurloon zonder norm rekent niet: zeg het, anders lijkt het mee te tellen.
  if (hasHourlyRate(item) && !norm) parts.push({ text: t('grid:sumBar.rateUnused'), aside: true });
  return parts;
}
