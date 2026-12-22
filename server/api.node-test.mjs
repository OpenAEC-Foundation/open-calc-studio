import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createApi, executeTool } from '../dist-server/server.mjs';
// Compare the service with the public UI/library core built independently.
const coreBuild = await build({ entryPoints: ['src/lib/core.ts'], bundle: true, platform: 'node', format: 'esm', write: false });
const core = await import('data:text/javascript;base64,' + Buffer.from(coreBuild.outputFiles[0].text).toString('base64'));
const token = 'test-only-token-with-at-least-32-characters';
const logs = [];
const server = createApi({ keyHashes: [createHash('sha256').update(token).digest('hex')], log: record => logs.push(record) });
let base;
before(async () => { server.listen(0, '127.0.0.1'); await once(server, 'listening'); base = `http://127.0.0.1:${server.address().port}`; });
after(() => new Promise(resolve => server.close(resolve)));
const project = JSON.parse(readFileSync(new URL('../test/fixtures/legacy/voorbeeld.ifcCalc', import.meta.url), 'utf8'));
const calculate = body => fetch(base + '/v1/tools/calculate_project', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
test('health is public; calculations require authentication', async () => {
  assert.equal((await fetch(base + '/v1/health')).status, 200);
  assert.equal((await fetch(base + '/v1/tools/calculate_project', { method: 'POST' })).status, 401);
});
test('a real project is recalculated without a desktop or browser', async () => {
  const response = await calculate({ project }); assert.equal(response.status, 200);
  const result = await response.json(); assert.deepEqual(result, executeTool('calculate_project', { project })); assert.ok(result.totals.aanneemsomAfgerond > 0);
  const expected = core.calculateProject(project);
  assert.deepEqual(result.project, expected);
  assert.deepEqual(result.totals, core.getStaartBreakdown(expected.items));
  assert.equal(result.project.items.length, project.items.length);
  assert.ok(logs.every(record => !('headers' in record) && !('body' in record) && !('token' in record)));
});
test('invalid requests and cyclic trees are rejected with structured errors', async () => {
  assert.equal((await calculate({ project: {} })).status, 400);
  assert.equal((await calculate({ project: { schedule: [], items: [] } })).status, 400);
  const invalidParent = structuredClone(project); invalidParent.items[0].parentId = 123;
  assert.equal((await calculate({ project: invalidParent })).status, 400);
  const cyclic = structuredClone(project); cyclic.items[0].parentId = cyclic.items[0].id;
  const response = await calculate({ project: cyclic }); assert.equal(response.status, 400);
  assert.equal((await response.json()).error_code, 'INVALID_TREE');
});
test('requests cannot grow beyond the configured body limit', async () => {
  const response = await fetch(base + '/v1/tools/calculate_project', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: ' '.repeat(5 * 1024 * 1024 + 1) });
  assert.equal(response.status, 413);
});

const tool = (name, body) => fetch(base + '/v1/tools/' + name, { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
test('cost recipes are listed and calculated like the library does', async () => {
  const listed = await (await tool('list_cost_recipes', {})).json();
  assert.deepEqual(listed.recipes.map(recipe => recipe.id), ['houten-balklaag', 'prefab-betonpaal', 'stalen-buispaal']);
  assert.deepEqual(listed.recipes, core.listRecipes());
  const response = await tool('evaluate_cost_recipe', { recipeId: 'houten-balklaag', parameters: { hoh: 400 }, prices: { balken: 600 }, amountDecimals: 2 });
  assert.equal(response.status, 200);
  const { result } = await response.json();
  const { items, ...expected } = core.evaluateRecipe(core.getRecipe('houten-balklaag'), { hoh: 400 }, { prices: { balken: 600 }, amountDecimals: 2 });
  assert.deepEqual(result, JSON.parse(JSON.stringify(expected)));
  assert.ok(result.valid && result.total > 0 && !('items' in result));
  const withItems = (await (await tool('evaluate_cost_recipe', { recipeId: 'houten-balklaag', includeItems: true })).json()).result;
  assert.equal(withItems.items[0].rowType, 'begrotingspost');
  const own = (await (await tool('evaluate_cost_recipe', { recipe: core.getRecipe('stalen-buispaal'), parameters: { vulling: 'nee' } })).json()).result;
  assert.ok(own.valid && !own.lines.some(line => line.id === 'beton'));
});
test('the cheapest variant is one that passes; a failing or invalid variant never is', async () => {
  const variants = [
    { name: 'licht', parameters: { b: 59, h: 156, hoh: 400 }, feasible: false },
    { name: 'midden', parameters: { b: 71, h: 196, hoh: 600 }, feasible: true },
    { name: 'zwaar', parameters: { b: 96, h: 246, hoh: 600 }, feasible: true },
    { name: 'fout', parameters: { hoh: 1 }, feasible: true },
  ];
  const { result } = await (await tool('compare_cost_variants', { recipeId: 'houten-balklaag', variants })).json();
  assert.equal(result.cheapest, 'midden');
  assert.equal(result.variants.find(variant => variant.name === 'licht').rank, null);
  assert.equal(result.variants.find(variant => variant.name === 'fout').rank, null);
  assert.equal(result.variants.find(variant => variant.name === 'zwaar').rank, 2);
});
test('recipe requests with wrong input are rejected with structured errors', async () => {
  const code = async (name, body) => { const response = await tool(name, body); return [response.status, (await response.json()).error_code]; };
  assert.deepEqual(await code('evaluate_cost_recipe', { recipeId: 'bestaat-niet' }), [404, 'UNKNOWN_RECIPE']);
  assert.deepEqual(await code('evaluate_cost_recipe', {}), [400, 'INVALID_ARGUMENTS']);
  assert.deepEqual(await code('evaluate_cost_recipe', { recipeId: 'houten-balklaag', path: '/etc/passwd' }), [400, 'INVALID_ARGUMENTS']);
  assert.deepEqual(await code('evaluate_cost_recipe', { recipeId: 'houten-balklaag', prices: { balken: 'gratis' } }), [400, 'INVALID_PRICE']);
  assert.deepEqual(await code('evaluate_cost_recipe', { recipe: { id: 'x' } }), [400, 'INVALID_RECIPE']);
  assert.deepEqual(await code('compare_cost_variants', { recipeId: 'houten-balklaag', variants: [] }), [400, 'INVALID_VARIANTS']);
  assert.deepEqual(await code('compare_cost_variants', { recipeId: 'houten-balklaag', variants: [{ name: 'a' }, { name: 'a' }] }), [400, 'INVALID_VARIANTS']);
  const hostile = core.getRecipe('prefab-betonpaal'); hostile.components[0].quantity = 'constructor.constructor("return process")()';
  const { result } = await (await tool('evaluate_cost_recipe', { recipe: hostile })).json();
  assert.equal(result.valid, false);
});
test('OpenAPI and tool discovery expose the same input schemas', async () => {
  const spec = await (await fetch(base + '/v1/openapi.json')).json();
  const catalog = await (await fetch(base + '/v1/tools', { headers: { authorization: 'Bearer ' + token } })).json();
  assert.equal(spec.openapi, '3.1.0');
  for (const tool of catalog.tools) assert.deepEqual(spec.paths['/v1/tools/' + tool.name].post.requestBody.content['application/json'].schema, tool.inputSchema);
});
test('server paths and untrusted browser origins are refused', async () => {
  const response = await calculate({ project, path: '/etc/passwd' }); assert.equal(response.status, 400);
  const body = await response.json(); assert.ok(body.error_code && body.melding && body.remedie);
  assert.ok(!JSON.stringify(body).includes('/etc/passwd'));
  const denied = await fetch(base + '/mcp', { method: 'POST', headers: { authorization: 'Bearer ' + token, origin: 'https://untrusted.example' } });
  assert.equal(denied.status, 403);
});
test('an external MCP SDK client can initialize, discover and calculate without a desktop', async () => {
  const client = new Client({ name: 'cloud-parity', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(base + '/mcp'), { requestInit: { headers: { authorization: 'Bearer ' + token } } });
  try {
    await client.connect(transport);
    const catalog = await client.listTools(); assert.equal(catalog.tools.length, 5);
    const result = await client.callTool({ name: 'calculate_project', arguments: { project } });
    assert.ok(!result.isError); assert.deepEqual(JSON.parse(result.content[0].text), executeTool('calculate_project', { project }));
    const compared = await client.callTool({ name: 'compare_cost_variants', arguments: { recipeId: 'prefab-betonpaal', variants: [{ name: '250', parameters: { schacht: '250' }, feasible: true }, { name: '220', parameters: { schacht: '220' }, feasible: false }] } });
    assert.ok(!compared.isError); assert.equal(JSON.parse(compared.content[0].text).result.cheapest, '250');
  } finally { await client.close(); }
});
test('a full calculation slot returns 503 with Retry-After, and timeouts return 504', async () => {
  const hashes = [createHash('sha256').update(token).digest('hex')];
  const limited = createApi({ keyHashes: hashes, maxConcurrent: 1, log: () => {} });
  limited.listen(0, '127.0.0.1'); await once(limited, 'listening');
  const call = port => fetch(`http://127.0.0.1:${port}/v1/tools/calculate_project`, { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ project }) });
  try {
    const results = await Promise.all([call(limited.address().port), call(limited.address().port)]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 503]);
    assert.equal(results.find(r => r.status === 503).headers.get('Retry-After'), '1');
  } finally { await new Promise(resolve => limited.close(resolve)); }
  const slow = createApi({ keyHashes: hashes, timeoutMs: 1, log: () => {} });
  slow.listen(0, '127.0.0.1'); await once(slow, 'listening');
  try { assert.equal((await call(slow.address().port)).status, 504); }
  finally { await new Promise(resolve => slow.close(resolve)); }
});
test('the service refuses to start without valid key digests', () => {
  assert.throws(() => createApi({ keyHashes: [] }), /OPENAEC_API_SLEUTELS/);
  assert.throws(() => createApi({ keyHashes: ['plain-text-key'] }), /OPENAEC_API_SLEUTELS/);
});
