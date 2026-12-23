import { COST_ROW_TYPES } from '../src/types/costModel.ts';
import { FILE_FORMAT_VERSION } from '../src/services/file/fileService.ts';
import { variantCalculatedItems } from '../src/services/grid/variantTotals.ts';
import { calculateProject, deserializeProject, getStaartBreakdown, listRecipes, getRecipe, validateRecipe, evaluateRecipe, compareRecipeVariants } from '../src/lib/core.ts';
const rowTypes = new Set(COST_ROW_TYPES);
const numberFields = ['quantity','normQuantity','normFactor','normDivisor','normUnitPrice','laborPrice','materialPrice','unitPrice','total','staartPercentage','staartDoelbedrag','staartVastBedrag','staartAfrondingStap','staartBtwBasis'];
class ApiError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
const isObjectList = value => Array.isArray(value) && value.every(entry => entry && typeof entry === 'object' && !Array.isArray(entry));
function validateProject(project) {
  if (!project || typeof project !== 'object' || Array.isArray(project) || !project.schedule || typeof project.schedule !== 'object' || Array.isArray(project.schedule) || !Array.isArray(project.items)) throw new ApiError(422, 'INVALID_PROJECT', 'Expected a project with schedule and items.');
  if (project.items.length > 20000) throw new ApiError(413, 'TOO_MANY_ITEMS', 'At most 20,000 items are accepted.');
  const parents = new Map();
  for (const [index, item] of project.items.entries()) {
    if (!item || typeof item.id !== 'string' || !item.id || parents.has(item.id) || !rowTypes.has(item.rowType)) throw new ApiError(422, 'INVALID_ITEM', `items[${index}] needs a unique id and a supported rowType.`);
    if (item.parentId != null && typeof item.parentId !== 'string') throw new ApiError(422, 'INVALID_PARENT', `items[${index}].parentId must be a string or null.`);
    for (const field of numberFields) if (item[field] != null && (typeof item[field] !== 'number' || !Number.isFinite(item[field]) || Math.abs(item[field]) > 1e15)) throw new ApiError(422, 'INVALID_NUMBER', `items[${index}].${field} must be a finite number.`);
    if (item.measurementLines != null && !isObjectList(item.measurementLines)) throw new ApiError(422, 'INVALID_MEASUREMENT', `items[${index}].measurementLines must be a list of objects.`);
    parents.set(item.id, item.parentId ?? null);
  }
  for (const id of parents.keys()) {
    const seen = new Set(); let parent = id;
    while (parent != null && parents.has(parent)) {
      if (seen.has(parent) || seen.size > 256) throw new ApiError(422, 'INVALID_TREE', 'The project tree has a cycle or exceeds 256 levels.');
      seen.add(parent); parent = parents.get(parent);
    }
  }
  if (project.schedule.tarieven && (typeof project.schedule.tarieven !== 'object' || Array.isArray(project.schedule.tarieven) || Object.values(project.schedule.tarieven).some(value => typeof value !== 'number' || !Number.isFinite(value)))) throw new ApiError(422, 'INVALID_TARIFF', 'Tariffs must be finite numbers.');
  const { branches } = project.schedule;
  if (branches != null && (!isObjectList(branches) || branches.some(branch => typeof branch.id !== 'string'))) throw new ApiError(422, 'INVALID_BRANCHES', 'schedule.branches must be a list of design variants with an id.');
  return project;
}

export const projectSchema = {
  type: 'object', required: ['schedule', 'items'], additionalProperties: true,
  properties: {
    version: { type: 'string' },
    schedule: { type: 'object', additionalProperties: true, properties: { tarieven: { type: 'object', additionalProperties: { type: 'number' } },
      branches: { type: ['array', 'null'], items: { type: 'object', required: ['id'], additionalProperties: true, properties: { id: { type: 'string' } } } } } },
    items: { type: 'array', maxItems: 20000, items: {
      type: 'object', required: ['id', 'rowType'], additionalProperties: true,
      properties: { id: { type: 'string', minLength: 1 }, parentId: { type: ['string', 'null'] }, rowType: { type: 'string', enum: [...COST_ROW_TYPES] },
        measurementLines: { type: ['array', 'null'], items: { type: 'object', additionalProperties: true } },
        ...Object.fromEntries(numberFields.map(field => [field, { type: ['number', 'null'], minimum: -1e15, maximum: 1e15 }])) },
    } },
  },
};
// Cost recipes: the cost build-up of one building element as a function of its dimensions.
const parameterValues = { type: 'object', additionalProperties: { type: ['number', 'string'] }, maxProperties: 100, description: 'Parameter values that differ from the recipe defaults.' };
const recipeArguments = {
  recipeId: { type: 'string', description: 'Id of a built-in recipe (see list_cost_recipes). Use this or "recipe".' },
  recipe: { type: 'object', additionalProperties: true, description: 'An own recipe in the same form as the built-in ones.' },
  prices: { type: 'object', additionalProperties: { type: 'number' }, maxProperties: 5000, description: 'Own prices per unit, by price-list article code or by component id. Without these the indicative prices of the recipe are used.' },
  tarieven: { type: 'object', additionalProperties: { type: 'number' }, maxProperties: 26, description: 'Hourly rates per tariff group (A, B, C).' },
  amountDecimals: { type: 'integer', minimum: 0, maximum: 6, description: 'Round line amounts half-up to this many decimals. Omitted: not rounded.' },
};
const projectTools = ['calculate_project', 'get_project_totals'];
export const tools = [
  { name: 'calculate_project', description: 'Recalculate an inline native estimate with the same calculator as the desktop; returns project and totals.',
    inputSchema: { type: 'object', properties: { project: projectSchema }, required: ['project'], additionalProperties: false } },
  { name: 'get_project_totals', description: 'Calculate and summarize an inline estimate without changing it.',
    inputSchema: { type: 'object', properties: { project: projectSchema }, required: ['project'], additionalProperties: false } },
  { name: 'list_cost_recipes', description: 'List the built-in cost recipes (timber joist floor, precast concrete pile, steel tube pile) with their parameters, formulas and components.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'evaluate_cost_recipe', description: 'Calculate the direct cost of one building element from its dimensions: lines per resource, labour hours, total and cost per unit. "valid" is false when a price is missing, a formula fails or a constraint is not met; such a result must not be used.',
    inputSchema: { type: 'object', properties: { ...recipeArguments, parameters: parameterValues, includeItems: { type: 'boolean', description: 'Also return the result as estimate rows (a post with its lines).' } }, additionalProperties: false } },
  { name: 'compare_cost_variants', description: 'Calculate several design variants of the same building element and rank them by cost. Pass "feasible": false for a variant that fails its structural checks; it is then never the cheapest. Returns the cheapest valid variant that passes.',
    inputSchema: { type: 'object', required: ['variants'], additionalProperties: false, properties: { ...recipeArguments,
      variants: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'object', required: ['name'], additionalProperties: false,
        properties: { name: { type: 'string', minLength: 1 }, parameters: parameterValues, feasible: { type: 'boolean' } } } },
      rankBy: { type: 'string', enum: ['costPerUnit', 'total'] } } } },
];
function finiteNumbers(value, code, what) {
  if (value == null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value) || Object.values(value).some(v => typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e15)) throw new ApiError(422, code, `${what} must be finite numbers.`);
  return value;
}
function parametersOf(value) {
  if (value == null) return {};
  if (typeof value !== 'object' || Array.isArray(value) || Object.values(value).some(v => (typeof v !== 'number' || !Number.isFinite(v)) && typeof v !== 'string')) throw new ApiError(422, 'INVALID_PARAMETERS', 'Parameters must be numbers or text.');
  return value;
}
function recipeOf(args) {
  if ((args.recipeId == null) === (args.recipe == null)) throw new ApiError(422, 'INVALID_ARGUMENTS', 'Give either recipeId or recipe.');
  if (args.recipeId != null) {
    const recipe = typeof args.recipeId === 'string' ? getRecipe(args.recipeId) : undefined;
    if (!recipe) throw new ApiError(404, 'UNKNOWN_RECIPE', 'Unknown cost recipe.');
    return recipe;
  }
  const errors = validateRecipe(args.recipe);
  if (errors.length) throw new ApiError(422, 'INVALID_RECIPE', errors.slice(0, 10).join(' '));
  return args.recipe;
}
function contextOf(args) {
  if (args.amountDecimals != null && (!Number.isInteger(args.amountDecimals) || args.amountDecimals < 0 || args.amountDecimals > 6)) throw new ApiError(422, 'INVALID_ARGUMENTS', 'amountDecimals must be 0 to 6.');
  return { prices: finiteNumbers(args.prices, 'INVALID_PRICE', 'Prices'), tarieven: finiteNumbers(args.tarieven, 'INVALID_TARIFF', 'Tariffs'), amountDecimals: args.amountDecimals };
}
function withoutItems(evaluation, keep) {
  if (keep) return evaluation;
  const { items, ...rest } = evaluation;
  return rest;
}
function executeRecipeTool(name, args) {
  const allowed = new Set(Object.keys(tools.find(tool => tool.name === name).inputSchema.properties));
  if (Object.keys(args).some(key => !allowed.has(key))) throw new ApiError(422, 'INVALID_ARGUMENTS', 'Unknown argument.');
  if (name === 'list_cost_recipes') return { recipes: listRecipes() };
  const recipe = recipeOf(args), context = contextOf(args);
  if (name === 'evaluate_cost_recipe') return { result: withoutItems(evaluateRecipe(recipe, parametersOf(args.parameters), context), args.includeItems === true) };
  if (!Array.isArray(args.variants) || args.variants.length < 1 || args.variants.length > 500) throw new ApiError(422, 'INVALID_VARIANTS', 'Give 1 to 500 variants.');
  if (args.rankBy != null && args.rankBy !== 'costPerUnit' && args.rankBy !== 'total') throw new ApiError(422, 'INVALID_ARGUMENTS', 'rankBy must be costPerUnit or total.');
  const names = new Set();
  const variants = args.variants.map(v => {
    if (!v || typeof v !== 'object' || typeof v.name !== 'string' || !v.name || names.has(v.name) || (v.feasible != null && typeof v.feasible !== 'boolean')) throw new ApiError(422, 'INVALID_VARIANTS', 'Each variant needs a unique name; feasible is true or false.');
    names.add(v.name);
    return { name: v.name, parameters: parametersOf(v.parameters), ...(v.feasible == null ? {} : { feasible: v.feasible }) };
  });
  const comparison = compareRecipeVariants(recipe, variants, context, args.rankBy ?? 'costPerUnit');
  return { result: { ...comparison, variants: comparison.variants.map(v => ({ ...v, evaluation: withoutItems(v.evaluation, false) })) } };
}
export function executeTool(name, args) {
  if (!tools.some(tool => tool.name === name)) throw new ApiError(404, 'UNKNOWN_TOOL', 'Unknown calculation tool.');
  try { return calculate(name, args); }
  catch (error) {
    if (error instanceof ApiError) throw error;
    // The calculator depends on its input alone, so an exception means it cannot handle this input.
    // Its own text stays inside: it can hold input or code locations.
    throw new ApiError(422, 'CALCULATION_REJECTED', 'The calculator cannot process this input; a field has an unexpected form.');
  }
}
function calculate(name, args) {
  if (!projectTools.includes(name)) {
    if (args == null) args = {};
    if (typeof args !== 'object' || Array.isArray(args)) throw new ApiError(422, 'INVALID_ARGUMENTS', 'Arguments must be an object.');
    return executeRecipeTool(name, args);
  }
  if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some(key => key !== 'project')) throw new ApiError(422, 'INVALID_ARGUMENTS', 'Only inline project data is accepted; server paths and desktop commands are not available.');
  const calculated = calculateProject(validateProject(args.project));
  for (const item of calculated.items) if (!Number.isFinite(item.total) || !Number.isFinite(item.unitPrice)) throw new ApiError(422, 'CALCULATION_OVERFLOW', 'The calculated amount is outside the numeric range.');
  const totals = totalsOf(calculated);
  const result = name === 'get_project_totals' ? { totals } : { project: calculated, totals };
  const warnings = formatWarnings(args.project, totals);
  return warnings.length ? { ...result, warnings } : result;
}
/** Like the app: with a chosen design variant the totals are those of that variant, not of all variants together. */
function totalsOf(calculated) {
  return getStaartBreakdown(variantCalculatedItems(calculated.items, calculated.schedule));
}
/**
 * The service calculates the rows as sent. The app converts a file in an older format first, and then adds
 * the standard markup and VAT rows when they are missing. Say so when that gives another amount.
 */
function formatWarnings(project, totals) {
  if (project.version == null || project.version === FILE_FORMAT_VERSION) return [];
  let inApp;
  try { inApp = totalsOf(calculateProject(deserializeProject(JSON.stringify(project)))); }
  catch { return [{ code: 'UNSUPPORTED_FORMAT', message: 'The app of this version cannot open this file format; check the amounts.' }]; }
  if (Math.abs(inApp.aanneemsomAfgerond - totals.aanneemsomAfgerond) < 0.005) return [];
  return [{ code: 'OLD_FILE_FORMAT', message: 'This file has an older format. The app converts it when opening, for example by adding the standard markups and VAT, and then shows another total. Open and save it in the app first to get that total here.' }];
}
export { ApiError };
