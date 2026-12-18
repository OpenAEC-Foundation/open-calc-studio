// Kostenrecepten via de gebundelde stdio-MCP-server, zonder app of begroting.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const client = new Client({ name: 'recipe-check', version: '1' });
await client.connect(new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('../dist/ocs-mcp.mjs', import.meta.url))],
  env: { ...process.env, OCS_DISABLE_BRIDGE: '1' },
}));
const call = async (name, args = {}) => {
  const result = await client.callTool({ name, arguments: args });
  return { isError: !!result.isError, text: result.content[0].text, data: result.isError ? null : JSON.parse(result.content[0].text) };
};
try {
  const names = (await client.listTools()).tools.map(tool => tool.name);
  for (const name of ['list_cost_recipes', 'evaluate_cost_recipe', 'compare_cost_variants']) assert.ok(names.includes(name), name);
  assert.deepEqual((await call('get_capabilities')).data.costRecipes, ['list_cost_recipes', 'evaluate_cost_recipe', 'compare_cost_variants']);

  const listed = (await call('list_cost_recipes')).data.recipes;
  assert.deepEqual(listed.map(recipe => recipe.id), ['houten-balklaag', 'prefab-betonpaal', 'stalen-buispaal']);

  // Handberekening: 20 palen 250×250 van 12 m = 10080 + 2793 + 700 + 2500 = 16073.
  const pile = (await call('evaluate_cost_recipe', { recipeId: 'prefab-betonpaal' })).data;
  assert.equal(pile.valid, true);
  assert.ok(Math.abs(pile.total - 16073) < 1e-6);
  assert.ok(Math.abs(pile.costPerUnit - 803.65) < 1e-6);
  assert.ok(!('items' in pile));

  const compared = (await call('compare_cost_variants', {
    recipeId: 'houten-balklaag', amountDecimals: 2,
    variants: [
      { name: 'licht', parameters: { b: 59, h: 156, hoh: 400 }, feasible: false },
      { name: 'midden', parameters: { b: 71, h: 196, hoh: 600 }, feasible: true },
      { name: 'zwaar', parameters: { b: 96, h: 246, hoh: 600 }, feasible: true },
    ],
  })).data;
  assert.equal(compared.cheapest, 'midden');
  assert.equal(compared.variants.find(variant => variant.name === 'licht').rank, null);

  assert.ok((await call('evaluate_cost_recipe', { recipeId: 'bestaat-niet' })).isError);
  assert.ok((await call('evaluate_cost_recipe', {})).isError);
  assert.ok((await call('evaluate_cost_recipe', { recipe: { id: 'x' } })).isError);
  console.log('PASS cost recipes over stdio MCP: discovery, evaluation against a hand calculation, variant ranking and rejected input');
} finally { await client.close(); }
