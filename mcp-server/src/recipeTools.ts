/**
 * Kostenrecepten als MCP-tools: de kostenopbouw van één bouwdeel uit zijn
 * maten, en varianten naast elkaar. Rekent headless met dezelfde kern als de
 * app; er hoeft geen begroting open te staan.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { compareRecipeVariants, evaluateRecipe, getRecipe, listRecipes, validateRecipe } from '../../src/services/recipes';
import type { CostRecipe, RecipeContext, RecipeEvaluation } from '../../src/services/recipes';

const ok = (result: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] });
const error = (e: unknown) => ({ content: [{ type: 'text' as const, text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true as const });

const parameters = z.record(z.string(), z.union([z.number().finite(), z.string()])).optional()
  .describe('Parameter values that differ from the recipe defaults, e.g. {"b": 71, "h": 196, "hoh": 600}.');
const shared = {
  recipeId: z.string().optional().describe('Id of a built-in recipe (see list_cost_recipes). Use this or "recipe".'),
  recipe: z.record(z.string(), z.unknown()).optional().describe('An own recipe in the same form as the built-in ones.'),
  prices: z.record(z.string(), z.number().finite()).optional().describe('Own prices per unit, by price-list article code or by component id. Without these the indicative prices of the recipe are used.'),
  tarieven: z.record(z.string(), z.number().finite()).optional().describe('Hourly rates per tariff group (A, B, C).'),
  amountDecimals: z.number().int().min(0).max(6).optional().describe('Round line amounts half-up to this many decimals. Omitted: not rounded.'),
};

function recipeOf(args: { recipeId?: string; recipe?: Record<string, unknown> }): CostRecipe {
  if ((args.recipeId == null) === (args.recipe == null)) throw Error('Give either recipeId or recipe.');
  if (args.recipeId != null) {
    const found = getRecipe(args.recipeId);
    if (!found) throw Error(`Unknown cost recipe "${args.recipeId}". Known: ${listRecipes().map(r => r.id).join(', ')}.`);
    return found;
  }
  const errors = validateRecipe(args.recipe);
  if (errors.length) throw Error(`Invalid recipe: ${errors.slice(0, 10).join(' ')}`);
  return args.recipe as unknown as CostRecipe;
}

function contextOf(args: { prices?: Record<string, number>; tarieven?: Record<string, number>; amountDecimals?: number }): RecipeContext {
  return { prices: args.prices, tarieven: args.tarieven, amountDecimals: args.amountDecimals };
}

function withoutItems(evaluation: RecipeEvaluation, keep: boolean) {
  if (keep) return evaluation;
  const { items: _items, ...rest } = evaluation;
  return rest;
}

export function registerRecipeTools(server: McpServer) {
  server.tool('list_cost_recipes', 'List the built-in cost recipes (timber joist floor, precast concrete pile, steel tube pile) with their parameters, formulas and components. Their prices and labour norms are indicative.', {}, async () => ok({ recipes: listRecipes() }));

  server.tool('evaluate_cost_recipe', 'Calculate the direct cost of one building element from its dimensions: lines per resource, labour hours, total and cost per unit. No budget needs to be open. "valid" is false when a price is missing, a formula fails or a constraint is not met; such a result must not be used.', {
    ...shared, parameters,
    includeItems: z.boolean().optional().describe('Also return the result as estimate rows (a post with its lines).'),
  }, async args => {
    try { return ok(withoutItems(evaluateRecipe(recipeOf(args), args.parameters ?? {}, contextOf(args)), args.includeItems === true)); }
    catch (e) { return error(e); }
  });

  server.tool('compare_cost_variants', 'Calculate several design variants of the same building element and rank them by cost. Pass "feasible": false for a variant that fails its structural checks; it is then never the cheapest. Returns the cheapest valid variant that passes.', {
    ...shared,
    variants: z.array(z.object({
      name: z.string().min(1),
      parameters,
      feasible: z.boolean().optional().describe('Does this variant pass its structural checks? Omitted: not checked.'),
    })).min(1).max(500),
    rankBy: z.enum(['costPerUnit', 'total']).optional(),
  }, async args => {
    try {
      if (new Set(args.variants.map(v => v.name)).size !== args.variants.length) throw Error('Each variant needs a unique name.');
      const comparison = compareRecipeVariants(recipeOf(args), args.variants.map(v => ({ ...v, parameters: v.parameters ?? {} })), contextOf(args), args.rankBy ?? 'costPerUnit');
      return ok({ ...comparison, variants: comparison.variants.map(v => ({ ...v, evaluation: withoutItems(v.evaluation, false) })) });
    } catch (e) { return error(e); }
  });
}
