// The name of a markup in a report (#220). A name the app wrote itself follows the
// report language; a name the person typed is printed as it is. Files carry no
// marker for this, so the app's own names are recognised by their text, as with the
// tax rows (taxCaption.ts).
import { isAppText } from '@/i18n/appText';
import type { CostItem, RowType } from '@/types/costModel';

/** Per standard markup: its key under workspace.defaults, the English fallback, and its key in the report texts. */
const STANDARD: Partial<Record<RowType, { key: string; english: string; report: string }[]>> = {
  staart_ak_oa: [{ key: 'subcontractOverhead', english: 'Overheads on subcontracting:', report: 'summary.overheadSubcontract' }],
  staart_abk: [{ key: 'generalOverhead', english: 'General overheads:', report: 'summary.generalOverhead' }],
  // The neutral set of countries without markups of their own (countryMarkups.ts).
  staart_ak: [
    { key: 'siteCosts', english: 'Site costs:', report: 'summary.siteCosts' },
    { key: 'generalOverhead', english: 'General overheads:', report: 'summary.generalOverhead' },
  ],
  staart_garanties: [{ key: 'guarantees', english: 'Guarantees:', report: 'summary.guarantees' }],
  staart_wvpm: [{ key: 'preparation', english: 'Work preparation & project management', report: 'summary.preparation' }],
  staart_risico: [{ key: 'risk', english: 'Risk:', report: 'summary.risk' }],
  staart_winst: [{ key: 'profit', english: 'Profit:', report: 'summary.profit' }],
  staart_verzekering: [{ key: 'insurance', english: 'Insurance:', report: 'summary.insurance' }],
};

/**
 * `tail`: the rows it stands between. The names of a country, such as "Allgemeine Geschäftskosten",
 * can be the same words as the app's own; those sets have a staart_wr row or count on the direct costs.
 */
export function markupCaption(item: CostItem, reportText: (key: string) => string, tail: CostItem[] = []): string {
  const own = item.description ?? '';
  const standard = STANDARD[item.rowType];
  if (!standard) return own;
  if (item.rowType === 'staart_ak' && (item.staartBasis === 'kostprijs' || tail.some(row => row.rowType === 'staart_wr'))) return own;
  // An empty name gets the standard one, where the row type has only one.
  if (!own.trim()) return standard.length === 1 ? reportText(standard[0].report) : own;
  const written = standard.find(({ key, english }) => isAppText(own, `defaults.${key}`, english));
  return written ? reportText(written.report) : own;
}
