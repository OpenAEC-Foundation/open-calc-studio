import { recalculateItems } from '@/services/calculation/calculator';
import { variantItems } from './variantScope';
import type { CostItem, CostSchedule, PriceRounding } from '@/types/costModel';

/**
 * Variantkeuze plus de afrondingsregel van de begroting (#83), zodat ook de
 * variant-totalen afronden. Ofwel de hele begroting (die draagt zijn regel
 * altijd mee), ofwel een zelf samengestelde scope; daarin is `priceRounding`
 * verplicht, zodat wie hem vergeet een compileerfout krijgt in plaats van
 * stil onafgeronde bedragen. Geen regel: geef expliciet `undefined` of `null`.
 * Hetzelfde voor de decimalen van de afmetingenstaat (#139): `undefined` = 3.
 */
export type VariantScope =
  | CostSchedule
  | (Pick<CostSchedule, 'branchesEnabled' | 'activeBranchId' | 'branches'> & {
    priceRounding: PriceRounding | null | undefined;
    measurementDecimals: number | undefined;
  });

type CacheEntry = { branchId: string; branches: CostSchedule['branches']; rounding: PriceRounding | null; decimals: number | undefined; result: CostItem[] };
const cache = new WeakMap<CostItem[], CacheEntry>();

/**
 * De rijen van de gekozen variant, met totalen die alleen over díé variant
 * zijn berekend.
 *
 * In de store staan de totalen over álle varianten: een post telde zo ook de
 * regels van een niet-gekozen variant mee, terwijl het grid die regels niet
 * toont en de controle ze niet ziet. Zonder actieve variant is er niets
 * weggefilterd en zijn de opgeslagen totalen al juist; dan komt dezelfde
 * array terug. Het uurloon wordt niet opnieuw uit de tarieven afgeleid
 * (geen `tarieven`-argument), zodat alleen de optelling verschilt.
 */
export function variantCalculatedItems(items: CostItem[], schedule: VariantScope): CostItem[] {
  if (!schedule.branchesEnabled || !schedule.activeBranchId) return items;
  const { activeBranchId: branchId, branches, measurementDecimals: decimals } = schedule;
  const rounding = schedule.priceRounding ?? null;
  const hit = cache.get(items);
  if (hit && hit.branchId === branchId && hit.branches === branches && hit.rounding === rounding && hit.decimals === decimals) return hit.result;
  const scoped = variantItems(items, schedule);
  const result = scoped.length === items.length ? items
    : recalculateItems(scoped, undefined, schedule.priceRounding, schedule.measurementDecimals);
  cache.set(items, { branchId, branches, rounding, decimals, result });
  return result;
}

/** Vervang rijen door hun variant-berekende versie (zelfde volgorde, zelfde ids). */
export function withVariantTotals(rows: CostItem[], items: CostItem[], schedule: VariantScope): CostItem[] {
  const calculated = variantCalculatedItems(items, schedule);
  if (calculated === items) return rows;
  const byId = new Map(calculated.map(item => [item.id, item]));
  return rows.map(row => byId.get(row.id) ?? row);
}

/**
 * Als `withVariantTotals`, maar elke rij houdt haar eigen Nr. De assistent
 * wijst rijen met het Nr uit de opgeslagen lijst aan; het Nr binnen een
 * variant slaat verborgen rijen over en zou een andere rij aanwijzen.
 */
export function withVariantAmounts(rows: CostItem[], items: CostItem[], schedule: VariantScope): CostItem[] {
  return withVariantTotals(rows, items, schedule).map((row, i) => (row === rows[i] ? row : { ...row, nr: rows[i].nr }));
}
