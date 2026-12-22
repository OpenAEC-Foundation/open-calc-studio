// The name of a markup in a report (#220). A name the app wrote itself follows the
// report language; a name the person typed is printed as it is. Files carry no
// marker for this, so the app's own names are recognised by their text, as with the
// tax rows (taxCaption.ts).
import i18next from 'i18next';
import type { CostItem, RowType } from '@/types/costModel';

/** Per standard markup: its key under workspace.defaults, the English fallback, and its key in the report texts. */
const STANDARD: Partial<Record<RowType, { key: string; english: string; report: string }>> = {
  staart_ak_oa: { key: 'subcontractOverhead', english: 'Overheads on subcontracting:', report: 'summary.overheadSubcontract' },
  staart_abk: { key: 'generalOverhead', english: 'General overheads:', report: 'summary.generalOverhead' },
  staart_garanties: { key: 'guarantees', english: 'Guarantees:', report: 'summary.guarantees' },
  staart_wvpm: { key: 'preparation', english: 'Work preparation & project management', report: 'summary.preparation' },
  staart_risico: { key: 'risk', english: 'Risk:', report: 'summary.risk' },
  staart_winst: { key: 'profit', english: 'Profit:', report: 'summary.profit' },
  staart_verzekering: { key: 'insurance', english: 'Insurance:', report: 'summary.insurance' },
};

const fold = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').replace(/\s*:\s*$/, '').trim().toLocaleLowerCase();

export function markupCaption(item: CostItem, reportText: (key: string) => string): string {
  const own = item.description ?? '';
  const standard = STANDARD[item.rowType];
  if (!standard) return own;
  const languages = i18next.isInitialized ? Object.keys(i18next.store?.data ?? {}) : [];
  const appNames = [
    standard.english,
    ...languages.map((language) => i18next.getResource(language, 'common', `workspace.defaults.${standard.key}`)),
  ];
  const text = fold(own);
  const written = appNames.some((name) => typeof name === 'string' && fold(name) === text);
  return !text || written ? reportText(standard.report) : own;
}
