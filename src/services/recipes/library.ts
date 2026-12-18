/**
 * Meegeleverde kostenrecepten.
 *
 * De prijzen en arbeidsnormen hierin zijn RICHTWAARDEN zonder bron
 * (`priceStatus: 'indicative'`). Ze zijn bedoeld om varianten van hetzelfde
 * bouwdeel onderling te vergelijken. Voor een aanbieding geeft de aanroeper
 * eigen prijzen mee: per artikelcode (`priceRef`) of per onderdeel (`id`).
 *
 * Waar de Nederlandse prijsbibliotheek een artikel heeft, verwijst het
 * onderdeel ernaar met `priceRef`; de prijs in het recept is dan dezelfde
 * referentieprijs en geldt alleen als er geen prijslijst wordt meegegeven.
 */
import type { CostRecipe } from './types';

const PRICE_DATE = '2026-12-18';

/** Houten balklaag: balken, oplegging en (naar keuze) vloerbeplating, per m² vloer. */
const HOUTEN_BALKLAAG: CostRecipe = {
  id: 'houten-balklaag',
  version: '1',
  name: 'Houten balklaag',
  description: 'Balken op twee steunpunten met bevestiging en naar keuze vloerbeplating. Kosten per m² vloer.',
  unit: 'm²',
  outputQuantity: 'A_vloer',
  classification: [{ system: 'NL-SfB', code: '23' }, { system: 'STABU', code: '24' }],
  priceStatus: 'indicative',
  priceDate: PRICE_DATE,
  parameters: [
    { key: 'L', label: 'Overspanning', type: 'number', unit: 'm', default: 3.6, min: 0.5, max: 12 },
    { key: 'B', label: 'Vloerbreedte haaks op de balken', type: 'number', unit: 'm', default: 5.4, min: 0.5, max: 100 },
    { key: 'b', label: 'Balkbreedte', type: 'number', unit: 'mm', default: 71, min: 20, max: 400 },
    { key: 'h', label: 'Balkhoogte', type: 'number', unit: 'mm', default: 196, min: 50, max: 1200 },
    { key: 'hoh', label: 'Hart-op-hartafstand', type: 'number', unit: 'mm', default: 600, min: 200, max: 1500 },
    { key: 'a_opl', label: 'Opleglengte per zijde', type: 'number', unit: 'mm', default: 100, min: 0, max: 500 },
    {
      key: 'sterkteklasse', label: 'Sterkteklasse', type: 'select', default: 'C24',
      options: [
        { value: 'C18', values: { prijs_hout: 500 } },
        { value: 'C24', values: { prijs_hout: 550 } },
        { value: 'C30', values: { prijs_hout: 640 } },
        { value: 'GL24h', values: { prijs_hout: 950 } },
        { value: 'GL28h', values: { prijs_hout: 1050 } },
      ],
    },
    {
      key: 'plaat', label: 'Vloerbeplating', type: 'select', default: 'plaat18',
      options: [{ value: 'geen', label: 'Geen' }, { value: 'plaat18', label: 'Plaat 18 mm' }],
    },
  ],
  derived: [
    { key: 'A_vloer', label: 'Vloeroppervlak', unit: 'm²', formula: 'L * B' },
    { key: 'n_balk', label: 'Aantal balken', formula: 'ceil(B * 1000 / hoh) + 1' },
    { key: 'L_balk', label: 'Balklengte met oplegging', unit: 'm', formula: 'L + 2 * a_opl / 1000' },
    // Hout wordt in handelslengten van 0,30 m geleverd.
    { key: 'L_handel', label: 'Handelslengte', unit: 'm', formula: 'roundup(L_balk, 0.3)' },
    { key: 'V_hout', label: 'Houtvolume', unit: 'm³', formula: 'n_balk * L_handel * b * h / 1000000' },
  ],
  components: [
    { id: 'balken', description: 'Balken', resourceType: 'materiaal', unit: 'm³', quantity: 'V_hout', price: 'prijs_hout' },
    { id: 'bevestiging', description: 'Bevestiging oplegging', resourceType: 'materiaal', unit: 'st', quantity: '2 * n_balk', price: 4.5 },
    { id: 'plaat', description: 'Vloerbeplating 18 mm', resourceType: 'materiaal', unit: 'm²', quantity: 'A_vloer', wastePct: 8, priceRef: 'NL.BOUW.H.002', price: 14, condition: "plaat == 'plaat18'" },
    { id: 'arbeid-balken', description: 'Balken stellen en bevestigen', resourceType: 'arbeid', unit: 'uur', quantity: 'n_balk * L_balk', labour: { hoursPerUnit: 0.08, tariefGroep: 'A' } },
    { id: 'arbeid-plaat', description: 'Vloerbeplating leggen', resourceType: 'arbeid', unit: 'uur', quantity: 'A_vloer', labour: { hoursPerUnit: 0.15, tariefGroep: 'A' }, condition: "plaat == 'plaat18'" },
  ],
  constraints: [
    { expression: 'b <= h', message: 'De balk ligt op zijn kant: de breedte is groter dan de hoogte.' },
    { expression: 'hoh > b', message: 'De hart-op-hartafstand is niet groter dan de balkbreedte.' },
  ],
};

/** Prefab betonpaal: paal, heien en koppen snellen, per paal. */
const PREFAB_BETONPAAL: CostRecipe = {
  id: 'prefab-betonpaal',
  version: '1',
  name: 'Prefab betonpaal',
  description: 'Geheide prefab betonpaal met vierkante schacht: leveren, heien en koppen snellen. Kosten per paal.',
  unit: 'st',
  outputQuantity: 'n',
  classification: [{ system: 'NL-SfB', code: '17' }, { system: 'STABU', code: '14' }],
  priceStatus: 'indicative',
  priceDate: PRICE_DATE,
  parameters: [
    {
      key: 'schacht', label: 'Schacht', type: 'select', default: '250',
      options: [
        { value: '220', label: '220 × 220', values: { b_paal: 220, prijs_m: 34 } },
        { value: '250', label: '250 × 250', values: { b_paal: 250, prijs_m: 42 } },
        { value: '290', label: '290 × 290', values: { b_paal: 290, prijs_m: 54 } },
        { value: '320', label: '320 × 320', values: { b_paal: 320, prijs_m: 64 } },
        { value: '350', label: '350 × 350', values: { b_paal: 350, prijs_m: 76 } },
        { value: '400', label: '400 × 400', values: { b_paal: 400, prijs_m: 96 } },
      ],
    },
    { key: 'L', label: 'Paallengte', type: 'number', unit: 'm', default: 12, min: 2, max: 36 },
    { key: 'n', label: 'Aantal palen', type: 'number', unit: 'st', default: 20, min: 1, max: 100000 },
    { key: 'aanvoer', label: 'Aan- en afvoer heistelling', type: 'number', unit: 'EUR', default: 2500, min: 0 },
  ],
  derived: [
    { key: 'L_tot', label: 'Totale paallengte', unit: 'm', formula: 'n * L' },
    // Heitijd per paal: stellen en verplaatsen, plus een deel per meter.
    { key: 'uur_paal', label: 'Heitijd per paal', unit: 'uur', formula: '0.25 + 0.02 * L' },
  ],
  components: [
    { id: 'paal', description: 'Prefab betonpaal', resourceType: 'materiaal', unit: 'm', quantity: 'L_tot', price: 'prijs_m' },
    { id: 'heien', description: 'Heistelling met bemanning', resourceType: 'materieel', unit: 'uur', quantity: 'n * uur_paal', price: 285 },
    { id: 'snellen', description: 'Paalkoppen snellen', resourceType: 'onderaannemer', unit: 'st', quantity: 'n', price: 35 },
    { id: 'aanvoer', description: 'Aan- en afvoer heistelling', resourceType: 'materieel', unit: 'post', quantity: 1, price: 'aanvoer' },
  ],
};

/** Stalen buispaal: buis, voetplaat, lassen, inbrengen en (naar keuze) betonvulling, per paal. */
const STALEN_BUISPAAL: CostRecipe = {
  id: 'stalen-buispaal',
  version: '1',
  name: 'Stalen buispaal',
  description: 'Stalen buispaal met voetplaat, naar keuze gevuld met beton: leveren, lassen en inbrengen. Kosten per paal.',
  unit: 'st',
  outputQuantity: 'n',
  classification: [{ system: 'NL-SfB', code: '17' }, { system: 'STABU', code: '14' }],
  priceStatus: 'indicative',
  priceDate: PRICE_DATE,
  parameters: [
    { key: 'D', label: 'Buitendiameter', type: 'number', unit: 'mm', default: 219.1, min: 60, max: 1500 },
    { key: 't', label: 'Wanddikte', type: 'number', unit: 'mm', default: 8, min: 2, max: 40 },
    { key: 'L', label: 'Paallengte', type: 'number', unit: 'm', default: 12, min: 1, max: 60 },
    { key: 'n', label: 'Aantal palen', type: 'number', unit: 'st', default: 20, min: 1, max: 100000 },
    { key: 'L_buis', label: 'Leverlengte buis', type: 'number', unit: 'm', default: 12, min: 1, max: 24 },
    {
      key: 'vulling', label: 'Betonvulling', type: 'select', default: 'ja',
      options: [{ value: 'ja', label: 'Gevuld met beton' }, { value: 'nee', label: 'Ongevuld' }],
    },
    { key: 'aanvoer', label: 'Aan- en afvoer stelling', type: 'number', unit: 'EUR', default: 2500, min: 0 },
  ],
  derived: [
    // Massa per meter van een ronde buis, staal 7850 kg/m³: π × (D − t) × t × 7850 / 10⁶.
    { key: 'G_m', label: 'Massa per meter', unit: 'kg/m', formula: 'pi * (D - t) * t * 7850 / 1000000' },
    { key: 'G_staal', label: 'Staalgewicht', unit: 'kg', formula: 'G_m * L * n' },
    { key: 'V_beton', label: 'Betonvolume', unit: 'm³', formula: 'pi / 4 * ((D - 2 * t) / 1000) ^ 2 * L * n' },
    { key: 'n_las', label: 'Koppellassen per paal', formula: 'max(0, ceil(L / L_buis) - 1)' },
    { key: 'uur_paal', label: 'Inbrengtijd per paal', unit: 'uur', formula: '0.4 + 0.03 * L' },
  ],
  components: [
    { id: 'buis', description: 'Stalen buis', resourceType: 'materiaal', unit: 'kg', quantity: 'G_staal', price: 1.6 },
    { id: 'voetplaat', description: 'Voetplaat aangelast', resourceType: 'materiaal', unit: 'st', quantity: 'n', price: 45 },
    { id: 'koppellas', description: 'Koppellas', resourceType: 'onderaannemer', unit: 'st', quantity: 'n * n_las', price: 180, condition: 'n_las > 0' },
    { id: 'inbrengen', description: 'Stelling met bemanning', resourceType: 'materieel', unit: 'uur', quantity: 'n * uur_paal', price: 240 },
    { id: 'beton', description: 'Betonvulling C30/37', resourceType: 'materiaal', unit: 'm³', quantity: 'V_beton', wastePct: 5, priceRef: 'NL.BOUW.B.002', price: 110, condition: "vulling == 'ja'" },
    { id: 'aanvoer', description: 'Aan- en afvoer stelling', resourceType: 'materieel', unit: 'post', quantity: 1, price: 'aanvoer' },
  ],
  constraints: [
    { expression: '2 * t < D', message: 'De wanddikte is te groot voor de diameter.' },
  ],
};

const BUILT_IN: readonly CostRecipe[] = [HOUTEN_BALKLAAG, PREFAB_BETONPAAL, STALEN_BUISPAAL];

/** De meegeleverde recepten. */
export function listRecipes(): CostRecipe[] {
  return BUILT_IN.map(r => structuredClone(r));
}

/** Eén meegeleverd recept, of `undefined`. */
export function getRecipe(id: string): CostRecipe | undefined {
  const recipe = BUILT_IN.find(r => r.id === id);
  return recipe ? structuredClone(recipe) : undefined;
}
