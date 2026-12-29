/**
 * Rekent een kostenrecept door en vergelijkt varianten.
 *
 * Zuiver: geen DOM, geen store, geen bestanden. De bedragen komen uit dezelfde
 * rekenkern als de begroting (`recalculateItems`), dus een recept dat in een
 * begroting wordt gezet rekent daar tot op de cent hetzelfde.
 *
 * Uitgangspunt: een fout wordt nooit stil een nul. Een onbekende prijs, een
 * formule die niet rekent of een voorwaarde die niet voldoet maakt de uitkomst
 * ongeldig, en een ongeldige variant is nooit "de goedkoopste".
 */
import type { CostItem, ResourceType } from '../../types/costModel';
import { DEFAULT_TARIEVEN, recalculateItems } from '../calculation/calculator';
import { isValidDecimals, roundHalfUp } from '../calculation/priceRounding';
import { evaluateFormula, evaluateNumber, type RecipeValue } from './expression';
import { recipeMessages, type RecipeMessages } from './messages';
import type {
  CostRecipe, RecipeComparison, RecipeComponent, RecipeContext, RecipeEvaluation,
  RecipeIssue, RecipeLine, RecipeVariantInput, RecipeVariantResult,
} from './types';

const RESOURCE_TYPES: readonly ResourceType[] = ['arbeid', 'materiaal', 'materieel', 'onderaannemer', 'overig'];

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Vult de parameters aan met standaardwaarden en controleert ze. */
function resolveParameters(
  recipe: CostRecipe,
  given: Record<string, number | string>,
  issues: RecipeIssue[],
  m: RecipeMessages,
): { values: Record<string, number | string>; scope: Record<string, RecipeValue> } {
  const values: Record<string, number | string> = {};
  const scope: Record<string, RecipeValue> = {};
  const known = new Set(recipe.parameters.map(p => p.key));
  for (const key of Object.keys(given)) {
    if (!known.has(key)) issues.push({ code: 'UNKNOWN_PARAMETER', severity: 'error', message: m.unknownParameter(key) });
  }
  for (const p of recipe.parameters) {
    const raw = Object.prototype.hasOwnProperty.call(given, p.key) ? given[p.key] : p.default;
    if (p.type === 'number') {
      const n = typeof raw === 'number' ? raw : Number(raw);
      if (typeof raw === 'string' && raw.trim() === '' || !Number.isFinite(n)) {
        issues.push({ code: 'INVALID_PARAMETER', severity: 'error', message: m.notANumber(p.label, String(raw)) });
        continue;
      }
      if (p.min != null && n < p.min) issues.push({ code: 'INVALID_PARAMETER', severity: 'error', message: m.belowMinimum(p.label, n, p.min) });
      if (p.max != null && n > p.max) issues.push({ code: 'INVALID_PARAMETER', severity: 'error', message: m.aboveMaximum(p.label, n, p.max) });
      values[p.key] = n;
      scope[p.key] = n;
    } else {
      const s = String(raw);
      const option = p.options?.find(o => o.value === s);
      if (p.options && !option) {
        issues.push({ code: 'INVALID_PARAMETER', severity: 'error', message: m.notAnOption(p.label, s, p.options.map(o => o.value)) });
        continue;
      }
      values[p.key] = s;
      scope[p.key] = s;
      for (const [k, v] of Object.entries(option?.values ?? {})) scope[k] = v;
    }
  }
  return { values, scope };
}

/**
 * Prijs uit `prices` of de prijsbibliotheek. Een referentieprijs (geen eigen
 * prijs in de bibliotheek) is een richtprijs: `indicative`.
 */
function priceFromList(ctx: RecipeContext, code: string): { price: number; indicative: boolean } | undefined {
  const direct = ctx.prices?.[code];
  if (typeof direct === 'number' && Number.isFinite(direct)) return { price: direct, indicative: false };
  const article = ctx.priceLibrary?.find(a => a.code === code);
  const own = article?.defaultUnitPrice;
  if (typeof own === 'number' && Number.isFinite(own)) return { price: own, indicative: false };
  const reference = article?.referenceUnitPrice;
  return typeof reference === 'number' && Number.isFinite(reference) ? { price: reference, indicative: true } : undefined;
}

function baseItem(id: string, parentId: string | null, sortOrder: number, depth: number): CostItem {
  return {
    id, parentId, sortOrder, depth,
    code: '', description: '', unit: 'st', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0,
    isCollapsed: false, notes: '', ifcGuid: '', rowType: 'regel',
    staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
  };
}

interface PricedComponent {
  component: RecipeComponent;
  quantity: number;
  unitPrice: number;
  hours: number;
  priceSource: RecipeLine['priceSource'];
  indicative: boolean;
}

/**
 * Rekent één recept door voor één set maten.
 *
 * `parameters` hoeft alleen te bevatten wat afwijkt van de standaardwaarden.
 */
export function evaluateRecipe(
  recipe: CostRecipe,
  parameters: Record<string, number | string> = {},
  context: RecipeContext = {},
): RecipeEvaluation {
  const issues: RecipeIssue[] = [];
  const m = recipeMessages(context.language);
  const { values, scope } = resolveParameters(recipe, parameters, issues, m);
  const derived: Record<string, RecipeValue> = {};
  const blocked = issues.some(i => i.severity === 'error');

  if (!blocked) {
    for (const d of recipe.derived ?? []) {
      try {
        derived[d.key] = evaluateFormula(d.formula, scope);
        scope[d.key] = derived[d.key];
      } catch (e) {
        issues.push({ code: 'FORMULA_ERROR', severity: 'error', message: `${d.label ?? d.key}: ${message(e)}` });
      }
    }
    for (const c of recipe.constraints ?? []) {
      try {
        const ok = evaluateFormula(c.expression, scope);
        if (ok === false || ok === 0 || ok === '') issues.push({ code: 'CONSTRAINT', severity: 'error', message: c.message });
      } catch (e) {
        issues.push({ code: 'FORMULA_ERROR', severity: 'error', message: `${c.message}: ${message(e)}` });
      }
    }
  }

  const tarieven = { ...DEFAULT_TARIEVEN, ...(context.tarieven ?? {}) };
  const priced: PricedComponent[] = [];
  // Prijzen en arbeidsnormen uit een recept zonder geverifieerde prijzen zijn richtwaarden.
  const recipeIndicative = recipe.priceStatus !== 'verified';

  if (!issues.some(i => i.code === 'FORMULA_ERROR' || i.code === 'INVALID_PARAMETER' || i.code === 'UNKNOWN_PARAMETER')) {
    for (const component of recipe.components) {
      const fail = (code: RecipeIssue['code'], text: string) =>
        issues.push({ code, severity: 'error', message: `${component.description}: ${text}`, component: component.id });
      try {
        if (component.condition != null) {
          const on = evaluateFormula(component.condition, scope);
          if (on === false || on === 0 || on === '') continue;
        }
        const base = evaluateNumber(component.quantity, scope);
        if (base < 0) { fail('NEGATIVE_QUANTITY', m.negativeQuantity(base)); continue; }

        if (component.labour) {
          const hours = base * evaluateNumber(component.labour.hoursPerUnit, scope);
          const override = context.prices?.[component.id];
          const rate = typeof override === 'number' ? override
            : component.labour.rate ?? (component.labour.tariefGroep ? tarieven[component.labour.tariefGroep] : undefined);
          if (rate == null || !Number.isFinite(rate)) { fail('MISSING_PRICE', m.noHourlyRate); continue; }
          const priceSource = typeof override === 'number' ? 'override' : component.labour.rate != null ? 'recipe' : 'tariff';
          priced.push({
            component, quantity: hours, unitPrice: rate, hours, priceSource,
            // De uren per eenheid komen altijd uit het recept, ook met een eigen uurloon.
            indicative: recipeIndicative,
          });
          continue;
        }

        const waste = component.wastePct != null ? evaluateNumber(component.wastePct, scope) : 0;
        const quantity = base * (1 + waste / 100);
        const override = context.prices?.[component.id];
        let unitPrice: number | undefined;
        let priceSource: RecipeLine['priceSource'] = 'recipe';
        let indicative = false;
        const listed = component.priceRef ? priceFromList(context, component.priceRef) : undefined;
        if (typeof override === 'number' && Number.isFinite(override)) {
          unitPrice = override; priceSource = 'override';
        } else if (listed) {
          unitPrice = listed.price; priceSource = 'priceList'; indicative = listed.indicative;
        } else if (component.price != null) {
          unitPrice = evaluateNumber(component.price, scope); indicative = recipeIndicative;
        }
        if (unitPrice === undefined) {
          fail('MISSING_PRICE', component.priceRef ? m.notInPriceList(component.priceRef) : m.noPrice);
          continue;
        }
        priced.push({ component, quantity, unitPrice, hours: 0, priceSource, indicative });
      } catch (e) {
        fail('FORMULA_ERROR', message(e));
      }
    }
  }

  let outputQuantity = 0;
  try {
    // Na een fout in de maten of een tussenwaarde ontbreken namen; dan geen tweede, verwarrende fout.
    if (!blocked && !issues.some(i => i.code === 'FORMULA_ERROR' && !i.component)) outputQuantity = evaluateNumber(recipe.outputQuantity, scope);
  } catch (e) {
    issues.push({ code: 'FORMULA_ERROR', severity: 'error', message: `${m.outputQuantity}: ${message(e)}` });
  }

  if (priced.some(p => p.indicative)) {
    issues.push({
      code: 'INDICATIVE_PRICE', severity: 'warning',
      message: m.indicative,
    });
  }

  // De bedragen via de rekenkern van de begroting: post + regels.
  const postId = `recipe:${recipe.id}`;
  const post: CostItem = {
    ...baseItem(postId, null, 0, 0),
    rowType: 'begrotingspost', description: recipe.name, unit: recipe.unit,
    quantity: outputQuantity > 0 ? outputQuantity : null,
  };
  // Bij aantal 0 is er niets te delen. Is het aantal van de post gewoon een maat van het recept, dan komt de
  // verhouding uit dezelfde berekening bij 1, zodat de regels gaan meetellen zodra de post een aantal krijgt.
  const outputKey = String(recipe.outputQuantity);
  const atOne = outputQuantity === 0 && values[outputKey] === 0 && priced.some(p => p.component.followsOutput)
    ? new Map(evaluateRecipe(recipe, { ...values, [outputKey]: 1 }, context).lines.map(l => [l.id, l.quantity]))
    : null;
  const perOutput = (p: PricedComponent) => (outputQuantity > 0 ? p.quantity / outputQuantity : atOne?.get(p.component.id));
  const regels: CostItem[] = priced.map((p, index) => ({
    ...baseItem(`${postId}:${p.component.id}`, postId, index + 1, 1),
    description: p.component.description,
    unit: p.component.labour ? 'uur' : p.component.unit,
    quantity: p.quantity,
    // Arbeid als elke arbeidsregel in uren: norm 1 en geen eigen prijs. De rekenkern haalt
    // het loon dan uit de groep, zodat een later gewijzigd tarief meetelt.
    ...(p.component.labour ? { normQuantity: 1 } : { normUnitPrice: p.unitPrice }),
    ...(p.component.followsOutput && perOutput(p) !== undefined ? { quantityPerParent: Number(perOutput(p)!.toPrecision(12)) } : {}),
    resourceType: p.component.resourceType,
    tariefGroep: p.priceSource === 'tariff' ? p.component.labour?.tariefGroep ?? null : null,
    labourRate: p.component.labour && p.priceSource !== 'tariff' ? p.unitPrice : undefined,
  }));
  // Een recept hoort niet bij een begroting, en de afrondingsregel van een begroting schaalt de
  // regels naar de hoeveelheid van de post. Afronden gaat hier met `amountDecimals`.
  // priceRounding: n.v.t. — een recept heeft geen begroting met een afrondingsregel
  const items = recalculateItems([post, ...regels], tarieven);
  const decimals = isValidDecimals(context.amountDecimals) ? context.amountDecimals : null;
  const byId = new Map(items.map(i => [i.id, i]));

  const perResourceType = Object.fromEntries(RESOURCE_TYPES.map(t => [t, 0])) as Record<ResourceType, number>;
  let labourHours = 0;
  const lines: RecipeLine[] = priced.map(p => {
    const item = byId.get(`${postId}:${p.component.id}`)!;
    const amount = decimals == null ? item.total : roundHalfUp(item.total, decimals);
    perResourceType[p.component.resourceType] += amount;
    labourHours += p.hours;
    return {
      id: p.component.id,
      description: p.component.description,
      resourceType: p.component.resourceType,
      quantity: p.quantity,
      unit: item.unit,
      unitPrice: p.unitPrice,
      amount,
      hours: p.hours,
      priceSource: p.priceSource,
      indicative: p.indicative,
      ...(p.component.priceRef ? { priceRef: p.component.priceRef } : {}),
    };
  });
  const total = lines.reduce((sum, l) => sum + l.amount, 0);
  if (!Number.isFinite(total)) issues.push({ code: 'FORMULA_ERROR', severity: 'error', message: m.outOfRange });
  const valid = !issues.some(i => i.severity === 'error');

  return {
    recipeId: recipe.id,
    recipeVersion: recipe.version,
    valid,
    issues,
    parameters: values,
    derived,
    lines,
    total,
    perResourceType,
    labourHours,
    unit: recipe.unit,
    outputQuantity,
    costPerUnit: valid && outputQuantity > 0 ? total / outputQuantity : null,
    items,
  };
}

/**
 * Rekent meerdere varianten van hetzelfde recept en zet ze op volgorde van
 * kosten. Goedkoopst is alleen een variant die geldig is én niet als "voldoet
 * niet" is aangeleverd.
 */
export function compareRecipeVariants(
  recipe: CostRecipe,
  variants: readonly RecipeVariantInput[],
  context: RecipeContext = {},
  rankBy: 'costPerUnit' | 'total' = 'costPerUnit',
): RecipeComparison {
  const results: RecipeVariantResult[] = variants.map(v => {
    const evaluation = evaluateRecipe(recipe, v.parameters ?? {}, context);
    if (v.feasible === false) {
      evaluation.issues.push({ code: 'NOT_FEASIBLE', severity: 'warning', message: recipeMessages(context.language).notFeasible });
    }
    return { name: v.name, feasible: v.feasible ?? null, rank: null, difference: null, evaluation };
  });
  const score = (r: RecipeVariantResult) => rankBy === 'total' ? r.evaluation.total : r.evaluation.costPerUnit;
  const ranked = results
    .filter(r => r.evaluation.valid && r.feasible !== false && score(r) != null)
    .sort((a, b) => (score(a) as number) - (score(b) as number));
  ranked.forEach((r, index) => {
    // Gelijke kosten krijgen dezelfde plaats.
    const previous = ranked[index - 1];
    r.rank = previous && Math.abs((score(previous) as number) - (score(r) as number)) < 0.005 ? previous.rank : index + 1;
    r.difference = (score(r) as number) - (score(ranked[0]) as number);
  });
  return {
    recipeId: recipe.id,
    rankedBy: rankBy,
    cheapest: ranked[0]?.name ?? null,
    allChecked: results.every(r => r.feasible !== null),
    variants: results,
  };
}
