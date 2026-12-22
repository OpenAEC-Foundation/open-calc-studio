// Markups a new estimate starts with in Spain and Mexico (#161). Other
// countries keep the standard set (defaultBudget.ts). Only for new estimates:
// choosing a country on an existing estimate leaves its markups alone.
//
// Spain: gastos generales 13 % and beneficio industrial 6 %, both on the
// whole direct costs (PEM), not on each other. Usual range for GG is 13-17 %.
// Mexico: office overheads, financing, profit and additional charges
// (5 al millar SFP + 2 al millar CMIC), each on the running total.
// Values from Juan (issue #161); the names are the legal terms of the country,
// so they stay in Spanish in every UI language, like "IVA".
//
// Overheads use staart_ak and Spanish profit staart_wr, as the BC3 import
// does (#191): those rows take all five cost columns as their base, including
// provisional sums and subcontracting. staart_abk would leave those two out.
import type { CostItem, RowType } from '@/types/costModel';
import { generateIfcGuid } from '@/services/ifc/ifcHelpers';

/** What a row stands for; the schedule's mirror fields follow it. */
type MarkupRole = 'overhead' | 'profit';

interface MarkupRow {
  rowType: RowType;
  description: string;
  pct: number;
  /** 'kostprijs' = on the direct costs; undefined = on the running total. */
  basis?: 'kostprijs';
  role?: MarkupRole;
}

const COUNTRY_MARKUPS: Record<string, MarkupRow[]> = {
  ES: [
    { rowType: 'staart_ak', description: 'Gastos generales:', pct: 13, basis: 'kostprijs', role: 'overhead' },
    { rowType: 'staart_wr', description: 'Beneficio industrial:', pct: 6, basis: 'kostprijs', role: 'profit' },
  ],
  MX: [
    { rowType: 'staart_ak', description: 'Indirectos de oficina central:', pct: 6, role: 'overhead' },
    { rowType: 'staart_risico', description: 'Financiamiento:', pct: 1 },
    { rowType: 'staart_winst', description: 'Utilidad:', pct: 10, role: 'profit' },
    { rowType: 'staart_verzekering', description: 'Cargos adicionales:', pct: 0.7 },
  ],
};

/** Markup rows that are not tax or rounding: the ones a country preset replaces. */
const isMarkupRow = (item: CostItem) =>
  item.rowType.startsWith('staart_') &&
  item.rowType !== 'staart_btw' && item.rowType !== 'staart_btw_laag' && item.rowType !== 'staart_afronding';

const presetOf = (country: string | null | undefined) =>
  country ? COUNTRY_MARKUPS[country.toUpperCase()] : undefined;

/** True when `country` has its own markup preset. */
export function hasCountryMarkups(country: string | null | undefined): boolean {
  return !!presetOf(country);
}

/** Percentage of the preset row with `role` (0 when the preset has none). */
export function countryMarkupPct(country: string | null | undefined, role: MarkupRole): number {
  return presetOf(country)?.find((row) => row.role === role)?.pct ?? 0;
}

/**
 * The items of a new estimate with the markups of `country`: the markup rows
 * (the Dutch set) are replaced, in place, by the rows of the preset, in its
 * order. Tax and rounding rows stay. Unchanged for other countries.
 */
export function withCountryMarkups(items: CostItem[], country: string | null | undefined): CostItem[] {
  const preset = presetOf(country);
  if (!preset) return items;
  const out: CostItem[] = [];
  let placed = false;
  for (const item of items) {
    if (!isMarkupRow(item)) { out.push(item); continue; }
    if (placed) continue;
    placed = true;
    // The first markup row is the template: same parent, depth and place.
    preset.forEach((row, i) => out.push({
      ...item,
      id: crypto.randomUUID(),
      ifcGuid: generateIfcGuid(),
      sortOrder: item.sortOrder + i,
      rowType: row.rowType,
      description: row.description,
      unit: '%',
      staartPercentage: row.pct,
      quantity: row.pct,
      staartBasis: row.basis ?? null,
    }));
  }
  return out;
}
