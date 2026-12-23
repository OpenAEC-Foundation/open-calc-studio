/**
 * Een begrotingspost als eigen recept (#233): de regels van een post uit een
 * moederbegroting, omgerekend naar één eenheid van die post. In een andere
 * begroting geef je alleen het aantal op; de regels volgen de post.
 *
 * Zuiver rekenwerk; kiezen en bewaren doet de app. Bij het aantal van de post
 * geeft het recept hetzelfde bedrag als de post (de rekenkern onafgerond).
 */
import { isStagartRowType, type CostItem, type CostUnit, type ResourceType } from '../../types/costModel';
import { regelParts, hasHourlyRate } from '../calculation/regelParts';
import { matchUnit } from '../importers/core';
import type { CostRecipe, RecipeComponent, RecipeLabour } from './types';

export interface PostRecipeOptions {
  id: string;
  /** Naam van het recept; zonder: de omschrijving van de post. */
  name?: string;
  /** Opschrift van het veld met het aantal, in de taal van de gebruiker. */
  quantityLabel: string;
  /** Regels met een vast aantal, zoals eenmalige aanvoer: die schalen niet mee. */
  fixedIds?: ReadonlySet<string>;
  currency?: string;
  /** Datum van de prijzen (jjjj-mm-dd). */
  priceDate?: string;
}

export type PostRecipeProblem =
  /** De rij is geen begrotingspost of bewakingspost. */
  | 'notAnItem'
  /** De post heeft geen aantal (leeg, 0 of negatief): er is geen verhouding te bepalen. */
  | 'noQuantity'
  /** Er is niets om te bewaren: geen regels en geen eigen prijs. */
  | 'noLines'
  /** Een eenheid die een recept niet kent; zie `units`. */
  | 'unknownUnit';

export type PostRecipeResult =
  | { recipe: CostRecipe; /** Per onderdeel van het recept het id van de regel waar het uit komt. */ sources: string[]; /** Omschrijving van opslagregels die een bedrag zijn geworden in plaats van een percentage. */ frozenPercentages: string[] }
  | { problem: PostRecipeProblem; units?: string[] };

const QUANTITY = 'aantal';
const isPost = (item: CostItem) => item.rowType === 'begrotingspost' || item.rowType === 'bewakingspost';
/** Zonder float-ruis: 360 ÷ 25 is 14,4. */
const clean = (value: number) => Number(value.toPrecision(12));

/**
 * `items` zijn de doorgerekende rijen die meetellen: bij een begroting met
 * varianten alleen die van de gekozen variant.
 */
export function recipeFromPost(items: readonly CostItem[], postId: string, options: PostRecipeOptions): PostRecipeResult {
  const post = items.find((item) => item.id === postId);
  if (!post || !isPost(post)) return { problem: 'notAnItem' };
  const total = post.quantity ?? 0;
  if (!(total > 0)) return { problem: 'noQuantity' };

  const children = new Map<string, CostItem[]>();
  for (const item of items) {
    if (!item.parentId) continue;
    const list = children.get(item.parentId);
    if (list) list.push(item); else children.set(item.parentId, [item]);
  }

  const units = new Set<string>();
  const unitOf = (raw: string): CostUnit => {
    const unit = matchUnit(raw);
    if (!unit) units.add(raw);
    return unit ?? 'st';
  };

  const components: RecipeComponent[] = [];
  const sources: string[] = [];
  const frozenPercentages: string[] = [];
  /** `amount` = het aantal bij het hele aantal van de post; een minregel houdt een positief aantal en een negatieve prijs. */
  const add = (item: CostItem, resourceType: ResourceType, unit: CostUnit, amount: number, cost: { price: number } | { labour: RecipeLabour & { hoursPerUnit: number } }) => {
    const fixed = options.fixedIds?.has(item.id) ?? false;
    const quantity = clean(fixed ? Math.abs(amount) : Math.abs(amount) / total);
    const sign = amount < 0 ? -1 : 1;
    sources.push(item.id);
    components.push({
      id: `r${components.length + 1}`,
      description: item.description.trim() || item.code.trim() || '-',
      resourceType, unit,
      quantity: fixed ? quantity : `${quantity} * ${QUANTITY}`,
      ...(fixed ? {} : { followsOutput: true }),
      ...('price' in cost ? { price: cost.price * sign } : { labour: { ...cost.labour, hoursPerUnit: cost.labour.hoursPerUnit * sign } }),
    });
  };

  const addLine = (line: CostItem) => {
    const amount = line.quantity ?? 0;
    // Een lege kostensoort telt in de begroting als materiaal; onderaanneming blijft één kolom, ook het loondeel.
    const type = line.resourceType ?? 'materiaal';
    const labourType = type === 'onderaannemer' ? type : 'arbeid';
    const parts = regelParts(line);
    if (line.percentageBase) {
      // Een opslag over de regels erboven kan een recept niet: het bedrag per eenheid gaat mee.
      frozenPercentages.push(line.description);
      add(line, type, unitOf(line.unit), amount, { price: parts.costPerUnit });
      return;
    }
    const nup = line.normUnitPrice ?? 0;
    if (hasHourlyRate(line) && line.normQuantity && parts.direct) {
      const rate = line.labourRate != null ? { rate: line.labourRate } : { tariefGroep: line.tariefGroep! };
      add(line, labourType, 'uur', amount, { labour: { hoursPerUnit: clean(line.normQuantity / (line.normFactor || 1)), ...rate } });
      // Een oude regel met prijs én uurloon: de prijs telt daar bij het loon op.
      if (nup) add(line, type, unitOf(line.unit), amount, { price: nup });
      return;
    }
    if (parts.direct) {
      const labour = line.laborPrice ?? 0;
      if (labour && nup && type !== labourType && type !== 'arbeid') {
        add(line, type, unitOf(line.unit), amount, { price: nup });
        add(line, 'arbeid', unitOf(line.unit), amount, { price: labour });
      } else {
        add(line, labour && !nup ? labourType : type, unitOf(line.unit), amount, { price: nup + labour });
      }
      return;
    }
    // Verbruik: aantal × norm ÷ capaciteit. Arbeid zonder uurloon is dan uren × prijs.
    if (type === 'arbeid') add(line, 'arbeid', 'uur', amount, { labour: { hoursPerUnit: clean(parts.yieldPerUnit), rate: nup } });
    else add(line, type, unitOf(line.unit), clean(amount * parts.yieldPerUnit), { price: nup });
  };

  /** Een post die op zijn eigen prijs rekent. */
  const addOwnPrice = (item: CostItem) => {
    const amount = item.quantity ?? 0;
    const type = item.resourceType ?? 'materiaal';
    const own: [ResourceType, number][] = [
      [type, (item.normUnitPrice ?? 0) + (item.materialPrice ?? 0)],
      [type === 'onderaannemer' ? type : 'arbeid', item.laborPrice ?? 0],
    ];
    for (const [type, price] of own) if (price) add(item, type, unitOf(item.unit), amount, { price });
  };

  const seen = new Set<string>();
  const walk = (item: CostItem) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    const rows = children.get(item.id) ?? [];
    // Zoals de calculator: leveren de rijen eronder niets op, dan telt de eigen prijs.
    const ownCounts = item.total !== 0 && rows.reduce((sum, row) => sum + (isStagartRowType(row.rowType) ? 0 : row.total ?? 0), 0) === 0;
    if (ownCounts) { addOwnPrice(item); return; }
    for (const row of rows) {
      if (row.rowType === 'regel') addLine(row);
      else if (isPost(row)) walk(row);
    }
  };
  walk(post);

  const unit = unitOf(post.unit);
  if (units.size > 0) return { problem: 'unknownUnit', units: [...units] };
  if (components.length === 0) return { problem: 'noLines' };
  return {
    sources,
    frozenPercentages,
    recipe: {
      id: options.id,
      version: '1',
      name: options.name?.trim() || post.description.trim() || post.code.trim() || options.id,
      unit,
      outputQuantity: QUANTITY,
      parameters: [{ key: QUANTITY, label: options.quantityLabel, type: 'number', unit, default: 1, min: 0 }],
      components,
      // De prijzen komen uit een eigen begroting; het zijn geen richtprijzen van Calc.
      priceStatus: 'verified',
      ...(options.priceDate ? { priceDate: options.priceDate } : {}),
      ...(options.currency ? { currency: options.currency } : {}),
    },
  };
}
