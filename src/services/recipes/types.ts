/**
 * Kostenrecept: de kostenopbouw van één bouwdeel (een houten balklaag, een
 * prefab betonpaal, een stalen buispaal) als functie van zijn maten.
 *
 * Een recept is gegevens, geen code: parameters, afgeleide waarden en
 * onderdelen met een formule voor de hoeveelheid. Daardoor is het als JSON op
 * te slaan, over de API te sturen en door een ander programma (een
 * constructieberekening) te vullen met de maten van een ontwerpvariant.
 */
import type { CostItem, CostUnit, ResourceLibraryItem, ResourceType } from '../../types/costModel';
import type { RecipeValue } from './expression';

export interface RecipeParameterOption {
  value: string;
  label?: string;
  /**
   * Waarden die bij deze keuze horen en in formules als naam bruikbaar zijn,
   * bv. de sterkteklasse C24 zet `prijs_hout` op de m³-prijs van C24.
   */
  values?: Record<string, number>;
}

export interface RecipeParameter {
  key: string;
  label: string;
  type: 'number' | 'select';
  /** Eenheid waarin de waarde verwacht wordt, bv. `mm` of `m`. Alleen ter informatie. */
  unit?: string;
  default: number | string;
  min?: number;
  max?: number;
  options?: RecipeParameterOption[];
}

export interface RecipeDerived {
  key: string;
  label?: string;
  unit?: string;
  formula: string;
}

export interface RecipeLabour {
  /** Uren per eenheid van `quantity` (getal of formule). */
  hoursPerUnit: number | string;
  /** Tariefgroep van de begroting (A, B of C) … */
  tariefGroep?: 'A' | 'B' | 'C';
  /** … of een eigen uurloon. Een eigen uurloon wint van de groep. */
  rate?: number;
}

export interface RecipeComponent {
  id: string;
  description: string;
  resourceType: ResourceType;
  unit: CostUnit;
  /** Hoeveelheid (formule over parameters en afgeleide waarden). */
  quantity: string | number;
  /** Afval- of verliestoeslag in procenten, bovenop de hoeveelheid. Niet op arbeid. */
  wastePct?: number | string;
  /** Code van een artikel in de prijslijst. Wint van `price`. */
  priceRef?: string;
  /** Prijs per eenheid als de prijslijst het artikel niet heeft (getal of formule). */
  price?: number | string;
  /** Alleen bij arbeid: de regel wordt uren × uurloon. */
  labour?: RecipeLabour;
  /** Het onderdeel doet alleen mee als deze formule waar is. */
  condition?: string;
  /**
   * De hoeveelheid is recht evenredig met `outputQuantity` (0,6 m² per m¹). In
   * de begroting volgt de regel dan het aantal van zijn post. Niet zetten bij
   * een vaste hoeveelheid of bij afronden op hele stuks: vermenigvuldigen
   * klopt daar niet.
   */
  followsOutput?: boolean;
}

export interface RecipeConstraint {
  /** Moet waar zijn; anders is de variant ongeldig en nooit de goedkoopste. */
  expression: string;
  message: string;
}

export interface RecipeClassification {
  system: string;
  code: string;
}

export interface CostRecipe {
  id: string;
  version: string;
  name: string;
  description?: string;
  /** Eenheid waarin de kosten per eenheid worden uitgedrukt, bv. m² vloer of st paal. */
  unit: CostUnit;
  /** Aantal van die eenheden (formule). Bedrag ÷ dit = kosten per eenheid. */
  outputQuantity: string | number;
  classification?: RecipeClassification[];
  parameters: RecipeParameter[];
  derived?: RecipeDerived[];
  components: RecipeComponent[];
  constraints?: RecipeConstraint[];
  /**
   * Waar de prijzen in het recept vandaan komen. `indicative` = richtprijzen
   * zonder bron: bruikbaar om varianten te vergelijken, niet om aan te bieden.
   */
  priceStatus?: 'indicative' | 'verified';
  priceDate?: string;
  /** Valuta van de prijzen en bedragen in het recept (ISO 4217); zonder: EUR. */
  currency?: string;
}

/** Prijzen en tarieven waarmee een recept gerekend wordt. */
export interface RecipeContext {
  /** Prijs per artikelcode. Wint van de prijzen in het recept. */
  prices?: Record<string, number>;
  /** Prijsbibliotheek (artikelen met `code`); `prices` wint hiervan. */
  priceLibrary?: readonly Pick<ResourceLibraryItem, 'code' | 'defaultUnitPrice' | 'referenceUnitPrice'>[];
  /** Uurlonen per tariefgroep; zonder gelden de standaardtarieven van de begroting. */
  tarieven?: Record<string, number>;
  /**
   * Regelbedragen half-up afronden op zoveel decimalen (2 = centen); het
   * totaal is dan de som van de afgeronde regels. Zonder: onafgerond, zoals
   * een begroting zonder afrondingsregel. `items` blijft altijd onafgerond:
   * een begroting rondt die af volgens haar eigen regel.
   */
  amountDecimals?: number;
  /** Taal van de meldingen: `nl` = Nederlands, anders Engels. */
  language?: string;
}

export type RecipeIssueCode =
  | 'UNKNOWN_PARAMETER' | 'INVALID_PARAMETER' | 'FORMULA_ERROR'
  | 'MISSING_PRICE' | 'CONSTRAINT' | 'NEGATIVE_QUANTITY' | 'INDICATIVE_PRICE' | 'NOT_FEASIBLE';

export interface RecipeIssue {
  code: RecipeIssueCode;
  /** `error` maakt de uitkomst ongeldig; `warning` niet. */
  severity: 'error' | 'warning';
  message: string;
  component?: string;
}

export interface RecipeLine {
  id: string;
  description: string;
  resourceType: ResourceType;
  /** Hoeveelheid inclusief afval; bij arbeid de uren. */
  quantity: number;
  unit: CostUnit;
  unitPrice: number;
  amount: number;
  /** Uren van deze regel (0 als het geen arbeid is). */
  hours: number;
  priceSource: 'override' | 'priceList' | 'recipe' | 'tariff';
  /**
   * Richtwaarde: de prijs komt uit het recept of is een referentieprijs uit de
   * prijsbibliotheek, of (arbeid) de uren per eenheid komen uit het recept.
   * Geldt niet als het recept `priceStatus: 'verified'` heeft.
   */
  indicative: boolean;
  priceRef?: string;
}

export interface RecipeEvaluation {
  recipeId: string;
  recipeVersion: string;
  /** Waar: alle formules gerekend, alle prijzen bekend, alle voorwaarden voldaan. */
  valid: boolean;
  issues: RecipeIssue[];
  /** De gebruikte parameterwaarden, standaardwaarden ingevuld. */
  parameters: Record<string, number | string>;
  derived: Record<string, RecipeValue>;
  lines: RecipeLine[];
  /** Directe kosten (zonder opslagen en btw). */
  total: number;
  perResourceType: Record<ResourceType, number>;
  labourHours: number;
  unit: CostUnit;
  outputQuantity: number;
  /** Directe kosten per eenheid; `null` als de hoeveelheid 0 is of de uitkomst ongeldig. */
  costPerUnit: number | null;
  /** Dezelfde uitkomst als begrotingspost met regels, klaar om in een begroting te zetten. */
  items: CostItem[];
}

export interface RecipeVariantInput {
  name: string;
  parameters?: Record<string, number | string>;
  /**
   * Voldoet de variant constructief? Komt van de berekening die de variant
   * heeft getoetst. `false` = doet niet mee voor de goedkoopste. Weggelaten =
   * niet getoetst: de variant rekent mee, de vergelijking meldt het.
   */
  feasible?: boolean;
}

export interface RecipeVariantResult {
  name: string;
  feasible: boolean | null;
  /** Plaats in de rangorde (1 = goedkoopst); `null` als de variant niet meedoet. */
  rank: number | null;
  /** Verschil met de goedkoopste, in het vergeleken getal. */
  difference: number | null;
  evaluation: RecipeEvaluation;
}

export interface RecipeComparison {
  recipeId: string;
  rankedBy: 'costPerUnit' | 'total';
  /** Naam van de goedkoopste geldige variant die voldoet, of `null`. */
  cheapest: string | null;
  /** Onwaar als een of meer varianten niet constructief getoetst zijn. */
  allChecked: boolean;
  variants: RecipeVariantResult[];
}
