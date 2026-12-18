/**
 * Eén rekenregel voor een rekenregel (regel) in de begroting (#173, fase 1).
 *
 * Een regel rekent op een van twee manieren:
 *  - direct (WP-Calc): loon ingevuld, of geen norm → aantal × (prijs + loon)
 *  - verbruik (UI-1):  norm > 0 en geen loon      → aantal × norm ÷ capaciteit × prijs
 *
 * Die keuze stond op zes plekken los uitgeschreven (calculator, kostensoort-
 * kolommen, opslagen, Kosten e/d, BC3-export, tooltips). Nu staat hij hier, en
 * rekent iedereen hetzelfde. De rekenvolgorde per uitkomst is bewust dezelfde
 * als op die plekken, zodat geen bedrag een cent (of float-ruis) verschuift.
 */
import type { CostItem } from '@/types/costModel';

type RegelFields = Pick<CostItem, 'quantity' | 'normQuantity' | 'normFactor' | 'normUnitPrice' | 'laborPrice'>;

/** Direct model (aantal × (prijs + loon))? Anders het verbruiksmodel. */
export function isDirectModel(item: Pick<CostItem, 'laborPrice' | 'normQuantity'>): boolean {
  return (item.laborPrice ?? 0) > 0 || (item.normQuantity ?? 0) === 0;
}

/** Heeft de regel een uurloon: een tariefgroep of een eigen uurloon? */
export function hasHourlyRate(item: Pick<CostItem, 'tariefGroep' | 'labourRate'>): boolean {
  return !!item.tariefGroep || item.labourRate != null;
}

/**
 * UI-2 (#173): een regel die met een uurloon rekent en geen eigen prijs heeft.
 * Daar ís de Prijs het uurloon, zodat je elke regel leest als
 * Aantal × Per eenheid × Prijs. Een regel met prijs én uurloon (oude
 * begrotingen, imports) blijft zoals hij is: daar telt de prijs bij het loon op.
 */
export function priceIsHourlyRate(
  item: Pick<CostItem, 'rowType' | 'tariefGroep' | 'labourRate' | 'normQuantity' | 'normUnitPrice'>,
): boolean {
  return item.rowType === 'regel' && hasHourlyRate(item) && !!item.normQuantity && !item.normUnitPrice;
}

/** Een regel met een uurloon én een eigen prijs: die twee tellen op. */
export function priceAddsToRate(
  item: Pick<CostItem, 'rowType' | 'tariefGroep' | 'labourRate' | 'normQuantity' | 'normUnitPrice'>,
): boolean {
  return item.rowType === 'regel' && hasHourlyRate(item) && !!item.normQuantity && !!item.normUnitPrice;
}

/**
 * Uurloon van een regel: het eigen uurloon als dat er is, anders het tarief
 * van de groep. `undefined` als de regel geen van beide heeft.
 */
export function regelHourlyRate(
  item: Pick<CostItem, 'tariefGroep' | 'labourRate'>,
  rates: Record<string, number>,
): number | undefined {
  if (item.labourRate != null) return item.labourRate;
  if (item.tariefGroep) return rates[item.tariefGroep] ?? 0;
  return undefined;
}

/**
 * Loon per eenheid dat uit norm en uurloon volgt: norm ÷ capaciteit × uurloon.
 * `undefined` = niets af te leiden, het opgeslagen loon blijft staan (een regel
 * zonder norm heeft een direct ingevuld loon; norm null × tarief zou dat stil
 * wissen bij elke bewerking elders).
 */
export function derivedLaborPrice(
  item: Pick<CostItem, 'rowType' | 'tariefGroep' | 'labourRate' | 'normQuantity' | 'normFactor'>,
  rates: Record<string, number>,
): number | undefined {
  if (item.rowType !== 'regel' || item.normQuantity == null) return undefined;
  const rate = regelHourlyRate(item, rates);
  if (rate === undefined) return undefined;
  return item.normQuantity / (item.normFactor || 1) * rate;
}

export interface RegelParts {
  direct: boolean;
  /** Bedrag: aantal × (prijs + loon) of aantal × norm ÷ capaciteit × prijs. */
  total: number;
  /** Kosten per eenheid: prijs + loon, of norm ÷ capaciteit × prijs. */
  costPerUnit: number;
  /** Inkoopdeel van het bedrag (alles behalve loon). */
  purchaseAmount: number;
  /** Loondeel van het bedrag. */
  labourAmount: number;
  /** Prijs per eenheid van het middel (BC3): prijs + loon, of prijs. */
  resourcePrice: number;
  /** Hoeveelheid middel per eenheid (BC3-rendement): 1, of norm ÷ capaciteit. */
  yieldPerUnit: number;
}

/** De delen van een regel, uit de opgeslagen velden (geen tarieven nodig). */
export function regelParts(item: RegelFields): RegelParts {
  const qty = item.quantity ?? 0;
  const norm = item.normQuantity ?? 0;
  const cap = item.normFactor ?? 1;
  const nup = item.normUnitPrice ?? 0;
  const lab = item.laborPrice ?? 0;
  if (lab > 0 || norm === 0) {
    return {
      direct: true,
      total: qty * (nup + lab),
      costPerUnit: nup + lab,
      purchaseAmount: nup * qty,
      labourAmount: lab * qty,
      resourcePrice: nup + lab,
      yieldPerUnit: 1,
    };
  }
  const purchaseAmount = (qty * norm / (cap || 1)) * nup;
  return {
    direct: false,
    total: purchaseAmount,
    costPerUnit: (norm / (item.normFactor || 1)) * nup,
    purchaseAmount,
    labourAmount: 0,
    resourcePrice: nup,
    yieldPerUnit: norm / (item.normFactor || 1),
  };
}
