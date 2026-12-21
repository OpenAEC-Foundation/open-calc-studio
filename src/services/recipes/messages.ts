/**
 * Meldingen van de rekenkern van kostenrecepten, in het Engels en het
 * Nederlands. Andere talen krijgen (voorlopig) Engels. Fouten in een formule
 * zelf (`expression.ts`) blijven Engels: die komen alleen bij eigen recepten voor.
 */

export type RecipeLanguage = 'en' | 'nl';

/** De taal van de meldingen: Nederlands voor `nl…`, anders Engels. */
export function recipeLanguage(language: string | undefined): RecipeLanguage {
  return language?.toLowerCase().startsWith('nl') ? 'nl' : 'en';
}

const nlNumber = (n: number) => String(n).replace('.', ',');

export interface RecipeMessages {
  unknownParameter: (key: string) => string;
  notANumber: (label: string, raw: string) => string;
  belowMinimum: (label: string, n: number, min: number) => string;
  aboveMaximum: (label: string, n: number, max: number) => string;
  notAnOption: (label: string, value: string, options: string[]) => string;
  negativeQuantity: (n: number) => string;
  noHourlyRate: string;
  notInPriceList: (code: string) => string;
  noPrice: string;
  outputQuantity: string;
  indicative: string;
  outOfRange: string;
  notFeasible: string;
}

const EN: RecipeMessages = {
  unknownParameter: key => `The recipe has no parameter "${key}".`,
  notANumber: (label, raw) => `${label}: "${raw}" is not a number.`,
  belowMinimum: (label, n, min) => `${label}: ${n} is below the minimum ${min}.`,
  aboveMaximum: (label, n, max) => `${label}: ${n} is above the maximum ${max}.`,
  notAnOption: (label, value, options) => `${label}: "${value}" is not one of ${options.join(', ')}.`,
  negativeQuantity: n => `the quantity is negative (${n}).`,
  noHourlyRate: 'no hourly rate.',
  notInPriceList: code => `article ${code} is not in the price list.`,
  noPrice: 'no price.',
  outputQuantity: 'Output quantity',
  indicative: 'Some prices or labour norms are indicative (from the recipe or a reference price). Supply your own before using the amounts in a quotation.',
  outOfRange: 'The amount is outside the numeric range.',
  notFeasible: 'This variant does not pass its structural checks.',
};

const NL: RecipeMessages = {
  unknownParameter: key => `Het recept heeft geen maat "${key}".`,
  notANumber: (label, raw) => `${label}: "${raw}" is geen getal.`,
  belowMinimum: (label, n, min) => `${label}: ${nlNumber(n)} is kleiner dan het minimum ${nlNumber(min)}.`,
  aboveMaximum: (label, n, max) => `${label}: ${nlNumber(n)} is groter dan het maximum ${nlNumber(max)}.`,
  notAnOption: (label, value, options) => `${label}: "${value}" is geen van ${options.join(', ')}.`,
  negativeQuantity: n => `de hoeveelheid is negatief (${nlNumber(n)}).`,
  noHourlyRate: 'geen uurloon.',
  notInPriceList: code => `artikel ${code} staat niet in de prijslijst.`,
  noPrice: 'geen prijs.',
  outputQuantity: 'Hoeveelheid',
  indicative: 'Sommige prijzen of arbeidsnormen zijn richtwaarden (uit het recept of een referentieprijs). Geef je eigen prijzen voordat je de bedragen in een aanbieding gebruikt.',
  outOfRange: 'Het bedrag valt buiten het rekenbereik.',
  notFeasible: 'Deze variant voldoet niet aan de constructieve toetsing.',
};

export function recipeMessages(language: string | undefined): RecipeMessages {
  return recipeLanguage(language) === 'nl' ? NL : EN;
}
