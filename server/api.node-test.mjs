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
const project = JSON.parse(readFileSync(new URL('../public/data/voorbeeld.ifcCalc', import.meta.url), 'utf8'));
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
  assert.equal((await calculate({ project: {} })).status, 422);
  assert.equal((await calculate({ project: { schedule: [], items: [] } })).status, 422);
  const invalidParent = structuredClone(project); invalidParent.items[0].parentId = 123;
  assert.equal((await calculate({ project: invalidParent })).status, 422);
  const cyclic = structuredClone(project); cyclic.items[0].parentId = cyclic.items[0].id;
  const response = await calculate({ project: cyclic }); assert.equal(response.status, 422);
  assert.equal((await response.json()).error_code, 'INVALID_TREE');
});
test('a body above 2 MB is refused with a readable error, with and without a stated length', async () => {
  const options = { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' } };
  const streamed = () => new ReadableStream({ start(controller) { for (let i = 0; i < 48; i++) controller.enqueue(new Uint8Array(64 * 1024).fill(32)); controller.close(); } });
  for (const path of ['/v1/tools/calculate_project', '/mcp']) for (const extra of [{ body: ' '.repeat(2 * 1024 * 1024 + 1) }, { body: ' '.repeat(8 * 1024 * 1024) }, { body: streamed(), duplex: 'half' }]) {
    const response = await fetch(base + path, { ...options, ...extra });
    assert.equal(response.status, 413);
    assert.equal((await response.json()).error_code, 'BODY_TOO_LARGE');
  }
  assert.equal((await calculate({ project })).status, 200);
});
test('no key, a wrong key and the hash itself all give 401; only health and openapi are public', async () => {
  const digest = createHash('sha256').update(token).digest('hex');
  const routes = [['GET', '/v1/tools'], ['POST', '/v1/tools/calculate_project'], ['POST', '/v1/tools/bestaat-niet'], ['POST', '/mcp'], ['GET', '/mcp'], ['GET', '/'], ['GET', '/v1/onbekend'], ['POST', '/v1/health']];
  for (const [method, path] of routes) for (const authorization of [undefined, '', 'Bearer', 'Bearer verkeerde-sleutel', 'Bearer ' + digest, 'Bearer ' + token + 'x', 'Basic ' + token, token]) {
    const response = await fetch(base + path, { method, headers: authorization === undefined ? {} : { authorization } });
    assert.equal(response.status, 401, `${method} ${path} ${authorization}`);
    const text = await response.text(), body = JSON.parse(text);
    assert.equal(body.error_code, 'UNAUTHORIZED'); assert.ok(body.melding && body.remedie);
    assert.ok(!text.includes('verkeerde-sleutel') && !text.includes(digest));
  }
  for (const path of ['/v1/health', '/v1/openapi.json']) assert.equal((await fetch(base + path)).status, 200);
});
test('invalid JSON is a 400, incomplete input a 422 that says what is missing', async () => {
  const send = (path, body, type = 'application/json') => fetch(base + path, { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': type }, body });
  for (const body of ['', '{', '{"project":', 'geen json']) {
    const response = await send('/v1/tools/calculate_project', body);
    assert.deepEqual([response.status, (await response.json()).error_code], [400, 'INVALID_JSON']);
  }
  assert.equal((await send('/mcp', '{')).status, 400);
  assert.equal((await send('/v1/tools/calculate_project', '{}', 'text/plain')).status, 415);
  const items = [{ id: 'a', rowType: 'begrotingspost' }];
  for (const [body, code, hint] of [
    [null, 'INVALID_ARGUMENTS', ''], [[], 'INVALID_ARGUMENTS', ''], [{}, 'INVALID_PROJECT', 'schedule and items'],
    [{ project: { items } }, 'INVALID_PROJECT', 'schedule and items'], [{ project: { schedule: {} } }, 'INVALID_PROJECT', 'schedule and items'],
    [{ project: { schedule: {}, items: [...items, { id: 'b' }] } }, 'INVALID_ITEM', 'items[1]'],
    [{ project: { schedule: {}, items: [{ rowType: 'regel' }] } }, 'INVALID_ITEM', 'items[0]'],
    [{ project: { schedule: {}, items: [{ ...items[0], quantity: '3' }] } }, 'INVALID_NUMBER', 'items[0].quantity'],
    [{ project: { schedule: {}, items: [{ ...items[0], measurementLines: [null] }] } }, 'INVALID_MEASUREMENT', 'items[0]'],
    [{ project: { schedule: { branches: 'x' }, items } }, 'INVALID_BRANCHES', 'branches'],
  ]) for (const name of ['calculate_project', 'get_project_totals']) {
    const response = await tool(name, body), error = await response.json();
    assert.deepEqual([response.status, error.error_code], [422, code]);
    assert.ok(error.melding.includes(hint) && error.remedie && error.request_id);
  }
  const deep = await send('/v1/tools/calculate_project', '{"project":{"schedule":{"x":' + '['.repeat(200000) + ']'.repeat(200000) + '},"items":[]}}');
  assert.equal(deep.status, 422);
});
test('unknown routes and tools are a 404, GET on /mcp a 405', async () => {
  const headers = { authorization: 'Bearer ' + token };
  assert.equal((await fetch(base + '/v1/onbekend', { headers })).status, 404);
  assert.equal((await fetch(base + '/v1/onbekend', { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: '{}' })).status, 404);
  const unknown = await tool('save_to_disk', {});
  assert.deepEqual([unknown.status, (await unknown.json()).error_code], [404, 'UNKNOWN_TOOL']);
  const stream = await fetch(base + '/mcp', { headers });
  assert.deepEqual([stream.status, stream.headers.get('allow')], [405, 'POST']);
});
test('the log holds no key, no estimate data and no text from the caller', async () => {
  const secret = 'Geheime klantnaam';
  await tool('calculate_project', { project: { schedule: { name: secret }, items: [{ id: secret, rowType: secret }] } });
  await tool('calculate_project', { project: { schedule: { name: secret }, items: [] } });
  await fetch(base + '/v1/' + token + '?key=' + token, { headers: { authorization: 'Bearer ' + token } });
  const text = JSON.stringify(logs);
  assert.ok(!text.includes(token) && !text.includes(secret));
  assert.ok(logs.some(record => record.path === '(unknown)') && logs.some(record => record.errorCode === 'INVALID_ITEM'));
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
  assert.deepEqual(await code('evaluate_cost_recipe', {}), [422, 'INVALID_ARGUMENTS']);
  assert.deepEqual(await code('evaluate_cost_recipe', { recipeId: 'houten-balklaag', path: '/etc/passwd' }), [422, 'INVALID_ARGUMENTS']);
  assert.deepEqual(await code('evaluate_cost_recipe', { recipeId: 'houten-balklaag', prices: { balken: 'gratis' } }), [422, 'INVALID_PRICE']);
  assert.deepEqual(await code('evaluate_cost_recipe', { recipe: { id: 'x' } }), [422, 'INVALID_RECIPE']);
  assert.deepEqual(await code('compare_cost_variants', { recipeId: 'houten-balklaag', variants: [] }), [422, 'INVALID_VARIANTS']);
  assert.deepEqual(await code('compare_cost_variants', { recipeId: 'houten-balklaag', variants: [{ name: 'a' }, { name: 'a' }] }), [422, 'INVALID_VARIANTS']);
  const hostile = core.getRecipe('prefab-betonpaal'); hostile.components[0].quantity = 'constructor.constructor("return process")()';
  const { result } = await (await tool('evaluate_cost_recipe', { recipe: hostile })).json();
  assert.equal(result.valid, false);
});
test('OpenAPI and tool discovery expose the same input schemas', async () => {
  const spec = await (await fetch(base + '/v1/openapi.json')).json();
  const catalog = await (await fetch(base + '/v1/tools', { headers: { authorization: 'Bearer ' + token } })).json();
  assert.equal(spec.openapi, '3.1.0');
  for (const route of ['/v1/health', '/v1/tools', '/mcp']) assert.ok(spec.paths[route]);
  assert.ok(spec.components.schemas.Error.required.includes('remedie') && spec.paths['/v1/tools/calculate_project'].post.responses[422]);
  for (const tool of catalog.tools) assert.deepEqual(spec.paths['/v1/tools/' + tool.name].post.requestBody.content['application/json'].schema, tool.inputSchema);
});
test('server paths and untrusted browser origins are refused', async () => {
  const response = await calculate({ project, path: '/etc/passwd' }); assert.equal(response.status, 422);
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
test('by default two calculations run at once and the third gets a 503', async () => {
  // Enough rows to keep both slots occupied while the third request arrives.
  const items = Array.from({ length: 3000 }, (_, i) => ({ id: 'p' + i, rowType: 'begrotingspost', quantity: 2, materialPrice: 3 }));
  const responses = await Promise.all([1, 2, 3].map(() => tool('get_project_totals', { project: { schedule: {}, items } })));
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 200, 503]);
  const refused = responses.find(response => response.status === 503);
  assert.equal(refused.headers.get('retry-after'), '1'); assert.equal((await refused.json()).error_code, 'BUSY');
  assert.equal((await (await tool('get_project_totals', { project: { schedule: {}, items } })).json()).totals.kostprijs, 18000);
});
test('API_KEY_SHA256 and OPENAEC_API_SLEUTELS are both accepted, also together', async () => {
  const hash = value => createHash('sha256').update(value).digest('hex');
  const saved = { OPENAEC_API_SLEUTELS: process.env.OPENAEC_API_SLEUTELS, API_KEY_SHA256: process.env.API_KEY_SHA256 };
  const status = async (environment, key) => {
    for (const name of Object.keys(saved)) { delete process.env[name]; if (environment[name]) process.env[name] = environment[name]; }
    const service = createApi({ log: () => {} }); service.listen(0, '127.0.0.1'); await once(service, 'listening');
    try { return (await fetch(`http://127.0.0.1:${service.address().port}/v1/tools`, { headers: { authorization: 'Bearer ' + key } })).status; }
    finally { await new Promise(resolve => service.close(resolve)); }
  };
  try {
    assert.equal(await status({ API_KEY_SHA256: hash('nieuw') }, 'nieuw'), 200);
    assert.equal(await status({ API_KEY_SHA256: hash('nieuw') }, 'oud'), 401);
    assert.equal(await status({ OPENAEC_API_SLEUTELS: hash('oud') }, 'oud'), 200);
    for (const key of ['oud', 'nieuw']) assert.equal(await status({ OPENAEC_API_SLEUTELS: hash('oud'), API_KEY_SHA256: hash('nieuw').toUpperCase() }, key), 200);
    await assert.rejects(status({}, 'oud'), /API_KEY_SHA256/);
  } finally { for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value; }
});
test('the service refuses to start without valid key digests', () => {
  assert.throws(() => createApi({ keyHashes: [] }), /OPENAEC_API_SLEUTELS/);
  assert.throws(() => createApi({ keyHashes: ['plain-text-key'] }), error => /OPENAEC_API_SLEUTELS/.test(error.message) && !error.message.includes('plain-text-key'));
});
test('the totals of an .ifcx file are given over HTTP; a file that cannot be used says why', async () => {
  const ifcx = JSON.parse(readFileSync(new URL('../src/test/fixtures/ifcx/full-project-2026.52.0.ifcx', import.meta.url), 'utf8'));
  const response = await tool('get_project_totals', { project: ifcx }), body = await response.json();
  assert.equal(response.status, 200); assert.ok(body.totals.aanneemsomAfgerond > 0); assert.deepEqual(Object.keys(body), ['totals']);
  for (const [name, project, code] of [['calculate_project', ifcx, 'IFCX_TOTALS_ONLY'], ['get_project_totals', { data: [] }, 'IFCX_WITHOUT_ESTIMATE']]) {
    const refused = await tool(name, { project }), error = await refused.json();
    assert.deepEqual([refused.status, error.error_code], [422, code]); assert.ok(error.melding.includes('.ifcx'));
  }
});
