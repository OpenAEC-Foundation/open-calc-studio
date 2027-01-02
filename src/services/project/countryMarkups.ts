// The markups an estimate starts with, per country (#161, #330). All sets are here,
// as data; order is the order of calculation.
//
// - The Netherlands, and an estimate without a country: the app's standard set
//   (defaultBudget.ts).
// - The countries in COUNTRY_MARKUPS: their own names, from local practice. They
//   are the terms of the country, so they stay in its language in every UI
//   language, like "IVA". Percentages differ per firm and per job, so they are 0,
//   except where the country has usual ones:
//   Spain: gastos generales 13 % (usual range 13-17 %) and beneficio industrial
//   6 %, both on the whole direct costs (PEM), not on each other.
//   Mexico: office overheads, financing, profit and additional charges (5 al
//   millar SFP + 2 al millar CMIC), each on the running total. Values from Juan (#161).
//   Italy: spese generali 15 % on the direct costs, utile 10 % on costs plus
//   spese generali (the usual price analysis in public works).
// - Every other country: a neutral set at 0 %, in the UI language.
//
// Overheads use staart_ak, as the BC3 import does (#191): that row takes all five
// cost columns as its base, including provisional sums and subcontracting.
// staart_abk would leave those two out.
import { createDefaultItems, createDefaultSchedule } from '@/data/defaultBudget';
import { foldCaption, isAppText } from '@/i18n/appText';
import { uiText } from '@/i18n/uiText';
import { isMarkupRow } from '@/services/calculation/markupBlocks';
import { isStagartRowType, type CostItem, type CostSchedule, type RowType } from '@/types/costModel';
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

const BRITISH: MarkupRow[] = [
  { rowType: 'staart_ak', description: 'Preliminaries:', pct: 0 },
  { rowType: 'staart_wr', description: 'Overheads and profit:', pct: 0 },
  { rowType: 'staart_risico', description: 'Risk allowance:', pct: 0 },
];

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
  DE: [
    { rowType: 'staart_ak', description: 'Baustellengemeinkosten:', pct: 0 },
    { rowType: 'staart_ak', description: 'Allgemeine Geschäftskosten:', pct: 0 },
    { rowType: 'staart_wr', description: 'Wagnis und Gewinn:', pct: 0 },
  ],
  AT: [
    { rowType: 'staart_ak', description: 'Geschäftsgemeinkosten:', pct: 0 },
    { rowType: 'staart_risico', description: 'Finanzierungskosten:', pct: 0 },
    { rowType: 'staart_wr', description: 'Wagnis und Gewinn:', pct: 0 },
  ],
  FR: [
    { rowType: 'staart_ak', description: 'Frais de chantier :', pct: 0 },
    { rowType: 'staart_ak', description: 'Frais généraux :', pct: 0 },
    { rowType: 'staart_wr', description: 'Bénéfice et aléas :', pct: 0 },
  ],
  GB: BRITISH,
  IE: BRITISH,
  IT: [
    { rowType: 'staart_ak', description: 'Spese generali:', pct: 15, basis: 'kostprijs', role: 'overhead' },
    { rowType: 'staart_wr', description: "Utile d'impresa:", pct: 10, role: 'profit' },
  ],
};

/** For a country without a set of its own: names in the UI language, at 0 %. */
const NEUTRAL = [
  { rowType: 'staart_ak', key: 'defaults.siteCosts', english: 'Site costs:' },
  { rowType: 'staart_ak', key: 'defaults.generalOverhead', english: 'General overheads:' },
  { rowType: 'staart_risico', key: 'defaults.risk', english: 'Risk:' },
  { rowType: 'staart_winst', key: 'defaults.profit', english: 'Profit:' },
] as const;

/** The names of the standard set (defaultBudget.ts), to recognise them in any language. */
const STANDARD_KEYS: Partial<Record<RowType, readonly [key: string, english: string]>> = {
  staart_ak_oa: ['defaults.subcontractOverhead', 'Overheads on subcontracting:'],
  staart_abk: ['defaults.generalOverhead', 'General overheads:'],
  staart_garanties: ['defaults.guarantees', 'Guarantees:'],
  staart_wvpm: ['defaults.preparation', 'Work preparation & project management'],
  staart_risico: ['defaults.risk', 'Risk:'],
  staart_winst: ['defaults.profit', 'Profit:'],
  staart_verzekering: ['defaults.insurance', 'Insurance:'],
};

const codeOf = (country: string | null | undefined) => country?.toUpperCase() || null;
const usesStandardSet = (country: string | null | undefined) => [null, 'NL'].includes(codeOf(country));

const standardSet = (): MarkupRow[] => createDefaultItems().filter(isMarkupRow)
  .map(({ rowType, description, staartPercentage, staartBasis }) => ({
    rowType, description, pct: staartPercentage ?? 0, ...(staartBasis === 'kostprijs' ? { basis: staartBasis } : {}),
  }));

function markupSetOf(country: string | null | undefined): MarkupRow[] {
  if (usesStandardSet(country)) return standardSet();
  return COUNTRY_MARKUPS[codeOf(country)!]
    ?? NEUTRAL.map(({ rowType, key, english }) => ({ rowType, description: uiText(key, english), pct: 0 }));
}

/** The indirect costs have a row of their own in Hours & markups in Spain and Mexico (#161). */
export function showsIndirectCosts(country: string | null | undefined): boolean {
  return ['ES', 'MX'].includes(codeOf(country) ?? '');
}

export type MarkupMirror = Pick<CostSchedule, 'uitvoeringskosten' | 'algemeneKosten' | 'winstRisico'>;

/**
 * The schedule's mirror fields for the set of `country`. The sets have no separate
 * overhead on subcontracting: that is in their overhead row, which covers all cost columns.
 */
export function countryMarkupMirror(country: string | null | undefined): MarkupMirror {
  if (usesStandardSet(country)) {
    const { uitvoeringskosten, algemeneKosten, winstRisico } = createDefaultSchedule();
    return { uitvoeringskosten, algemeneKosten, winstRisico };
  }
  const pct = (role: MarkupRole) => markupSetOf(country).find(row => row.role === role)?.pct ?? 0;
  return { uitvoeringskosten: pct('overhead'), algemeneKosten: 0, winstRisico: pct('profit') };
}

/** The items with their markup rows replaced, in place, by `rows`. */
function placeMarkups(items: CostItem[], rows: (template: CostItem) => CostItem[]): CostItem[] {
  const first = items.findIndex(isMarkupRow);
  return first < 0 ? items : items.flatMap((item, index) => (index === first ? rows(item) : isMarkupRow(item) ? [] : [item]));
}

/**
 * The items of a new estimate with the markups of `country`: the markup rows
 * (the standard set) are replaced, in place, by the rows of the country, in its
 * order. Tax and rounding rows stay. Unchanged where the standard set applies.
 */
export function withCountryMarkups(items: CostItem[], country: string | null | undefined): CostItem[] {
  return usesStandardSet(country) ? items : placeMarkups(items, rowsOf(markupSetOf(country)));
}

/** The first markup row is the template: same parent, depth and place. */
const rowsOf = (set: MarkupRow[]) => (template: CostItem): CostItem[] => set.map((row, i) => ({
  ...template,
  id: crypto.randomUUID(),
  ifcGuid: generateIfcGuid(),
  sortOrder: template.sortOrder + i,
  rowType: row.rowType,
  description: row.description,
  unit: '%',
  staartPercentage: row.pct,
  quantity: row.pct,
  staartBasis: row.basis ?? null,
}));

// ── Changing the country of an estimate that exists ──

const pctOf = (item: CostItem) => item.staartPercentage ?? 0;
const isZero = (rows: CostItem[]) => rows.every(row => pctOf(row) === 0);

/** The base as the sets write it. 'cumulatief' is the default, except on staart_ak_oa, where it is a choice of the user. */
const baseOf = (item: CostItem) => (item.staartBasis === 'cumulatief' && item.rowType !== 'staart_ak_oa' ? undefined : item.staartBasis ?? undefined);

/** True when `rows` are exactly the set of `country` as the app writes it: with its percentages, or all at 0 % (an import). */
function isSetOf(rows: CostItem[], country: string | null): boolean {
  const own = country ? COUNTRY_MARKUPS[country] : undefined;
  const set = own ?? markupSetOf(country);
  const zero = isZero(rows);
  // Until #385 every row of the standard set was on the running total; an estimate from then still has it untouched.
  const allStacked = usesStandardSet(country) && rows.every(row => baseOf(row) === undefined);
  return rows.length === set.length && rows.every((item, i) => {
    const row = set[i];
    const name: readonly [string, string] | undefined = own ? undefined : usesStandardSet(country) ? STANDARD_KEYS[row.rowType] : [NEUTRAL[i].key, NEUTRAL[i].english];
    return item.rowType === row.rowType
      && (zero || pctOf(item) === row.pct)
      && (allStacked || baseOf(item) === row.basis)
      && !item.code && !item.notes
      && (name ? isAppText(item.description, ...name) : foldCaption(item.description) === foldCaption(row.description));
  });
}

/** A country that has the neutral set. */
const ANY_OTHER = 'ZZ';
/** Every set there is, by a country that has it: NL is also the set without a country. */
const ALL_SETS = ['NL', ...Object.keys(COUNTRY_MARKUPS), ANY_OTHER];

/**
 * What choosing `country` does to the markups of an estimate: the rows of that country
 * instead of the present ones, when those are still exactly what the app put there; null
 * when they stay. One changed name, percentage, base, added or removed row makes them
 * the person's own, and those stay.
 *
 * Markups that are all at 0 % stay at 0 % once there are amounts, so a total that comes
 * from a file does not grow because of a country.
 */
export function planCountryMarkups(items: CostItem[], country: string): { items: CostItem[]; mirror: MarkupMirror } | null {
  const present = items.filter(isMarkupRow);
  if (present.length === 0 || isSetOf(present, codeOf(country)) || !ALL_SETS.some(code => isSetOf(present, code))) return null;
  const keepZero = isZero(present) && items.some(item => !isStagartRowType(item.rowType) && !!item.total);
  const set = markupSetOf(country).map(row => (keepZero ? { ...row, pct: 0 } : row));
  return {
    items: placeMarkups(items, rowsOf(set)),
    mirror: keepZero ? { uitvoeringskosten: 0, algemeneKosten: 0, winstRisico: 0 } : countryMarkupMirror(country),
  };
}

/** `items` with the markup rows of `source`: back to what was there before an earlier choice in the same step. */
export function withMarkupsOf(items: CostItem[], source: CostItem[]): CostItem[] {
  return placeMarkups(items, () => source.filter(isMarkupRow));
}
