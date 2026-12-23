import { createServer } from 'node:http';
import { createHash, timingSafeEqual, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { tools, ApiError } from './tools.mjs';
export { executeTool } from './tools.mjs';

const VERSION = __APP_VERSION__;
const errorSchema = { type: 'object', required: ['error_code', 'melding', 'remedie', 'request_id'], properties: {
  error_code: { type: 'string', description: 'Fixed code to act on.' }, melding: { type: 'string', description: 'What is wrong.' },
  remedie: { type: 'string', description: 'What to do about it.' }, request_id: { type: 'string', description: 'The same id as in the server log and the x-request-id header.' } } };
export function apiDescription() {
  const failure = description => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } });
  const denied = { 401: failure('Missing or invalid bearer key'), 403: failure('Browser origin not permitted') };
  const posted = { ...denied, 400: failure('The body is not valid JSON'), 413: failure('Body exceeds the limit, or too many items'), 415: failure('The body is not application/json') };
  const responses = { 200: { description: 'Calculation result' }, ...posted, 404: failure('Unknown recipe'), 422: failure('Incomplete or incorrect input'),
    500: failure('The service failed'), 503: failure('Busy; retry after Retry-After'), 504: failure('Calculation timeout') };
  return { openapi: '3.1.0', info: { title: 'Open Calc Studio API', version: VERSION },
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } }, schemas: { Error: errorSchema } },
    paths: Object.fromEntries([
      ['/v1/health', { get: { security: [], responses: { 200: { description: 'Health and product version' } } } }],
      ['/v1/openapi.json', { get: { security: [], responses: { 200: { description: 'This schema, generated from the tool definitions' } } } }],
      ['/v1/tools', { get: { security: [{ bearer: [] }], responses: { 200: { description: 'Tools and their JSON input schemas' }, ...denied } } }],
      ...tools.map(tool => ['/v1/tools/' + tool.name, { post: { operationId: tool.name, description: tool.description, security: [{ bearer: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: tool.inputSchema } } }, responses } }]),
      ['/mcp', { post: { description: 'Stateless MCP Streamable HTTP (JSON responses). A failed tool call is a 200 with isError and the Error object as text.', security: [{ bearer: [] }],
        responses: { 200: { description: 'MCP JSON-RPC response' }, 202: { description: 'MCP notification accepted' }, ...posted } } }],
    ]),
  };
}
function authorized(header, hashes) {
  const bearer = /^Bearer (\S+)$/i.exec(header ?? '');
  if (!bearer) return false;
  const digest = createHash('sha256').update(bearer[1]).digest();
  // Compare with every hash, so the time does not tell which one matched.
  return hashes.reduce((found, hash) => timingSafeEqual(digest, hash) || found, false);
}
const remedies = {
  400: 'Send the tool input as one valid JSON document.',
  401: 'Send the header "Authorization: Bearer <key>" with the key you received from the administrator.',
  403: 'Call the service from a server, not from a web page.',
  404: 'See GET /v1/tools for the available tools.',
  405: 'Use POST for this route.',
  413: 'Send a smaller project.',
  415: 'Send the header "Content-Type: application/json".',
  422: 'Complete or correct the input; GET /v1/tools gives the input schema of each tool.',
  503: 'Retry after the Retry-After interval.',
  504: 'Use a smaller project or contact the host.',
};
/** An error that is not an ApiError never reaches the caller with its own text: it can hold paths or input. */
function errorBody(error, requestId) {
  const known = error instanceof ApiError;
  return { error_code: known ? error.code : 'INTERNAL_ERROR',
    melding: known ? error.message : 'Calculation failed.',
    remedie: known && remedies[error.status] || 'Contact the host if the error persists and mention the request_id.',
    request_id: requestId };
}
function readJson(request, limit) {
  const tooLarge = () => new ApiError(413, 'BODY_TOO_LARGE', `Request exceeds the limit of ${limit} bytes.`);
  return new Promise((resolve, reject) => {
    if (Number(request.headers['content-length']) > limit) return reject(tooLarge());
    let size = 0; const chunks = [];
    const onData = chunk => {
      size += chunk.length;
      if (size <= limit) return void chunks.push(chunk);
      // Keep the connection and drop the rest: breaking it off would lose the 413. requestTimeout bounds this.
      request.off('data', onData); chunks.length = 0; request.resume(); reject(tooLarge());
    };
    request.on('data', onData);
    request.once('error', () => reject(new ApiError(400, 'INCOMPLETE_BODY', 'The request body was not received completely.')));
    request.once('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new ApiError(400, 'INVALID_JSON', 'Request is not valid JSON.')); }
    });
  });
}

/** Permitted key digests: OPENAEC_API_SLEUTELS and API_KEY_SHA256 mean the same; keys in either one are accepted. */
const configuredHashes = () => [process.env.OPENAEC_API_SLEUTELS, process.env.API_KEY_SHA256].filter(Boolean).join(',');
// Memory per calculation. Two of them and the service itself stay below 1 GB.
const WORKER_LIMITS = { maxOldGenerationSizeMb: 320 };
const knownPaths = new Set(['/v1/health', '/v1/openapi.json', '/v1/tools', '/mcp', ...tools.map(tool => '/v1/tools/' + tool.name)]);

export function createApi({ keyHashes = configuredHashes(), maxBytes = 2 * 1024 * 1024,
  maxConcurrent = 2, timeoutMs = 300000, allowedOrigins = [], log = record => console.log(JSON.stringify(record)) } = {}) {
  const digests = Array.isArray(keyHashes) ? keyHashes : (keyHashes ?? '').split(/[\s,;]+/).filter(Boolean);
  // Never show the value: someone may have filled in the key itself.
  if (!digests.length || digests.some(hash => !/^[a-f0-9]{64}$/i.test(hash))) throw new Error('OPENAEC_API_SLEUTELS or API_KEY_SHA256 must contain SHA-256 digests of the permitted bearer keys.');
  const hashes = digests.map(hash => Buffer.from(hash, 'hex'));
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || !Number.isFinite(timeoutMs) || timeoutMs < 1 || !Number.isFinite(maxBytes) || maxBytes < 1) throw new Error('Invalid API limits.');
  const workers = new Set();
  const busy = () => workers.size >= maxConcurrent ? new ApiError(503, 'BUSY', 'All calculation slots are occupied.') : null;
  function runTool(name, args) {
    if (!tools.some(tool => tool.name === name)) return Promise.reject(new ApiError(404, 'UNKNOWN_TOOL', 'Unknown calculation tool.'));
    if (busy()) return Promise.reject(busy());
    return new Promise((resolve, reject) => {
      let worker;
      try { worker = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { name, args }, resourceLimits: WORKER_LIMITS }); }
      catch { return reject(new ApiError(422, 'INPUT_TOO_COMPLEX', 'The input is nested too deeply.')); }
      workers.add(worker); let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; reject(new ApiError(504, 'TIMEOUT', 'Calculation exceeded its time limit.')); void worker.terminate(); } }, timeoutMs);
      worker.once('message', message => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        // Answer once the worker is gone: a caller that sends the next request right away then finds its slot free.
        worker.once('exit', () => {
          if (message.error) reject(new ApiError(message.error.status, message.error.code, message.error.message));
          else resolve(message.result);
        });
      });
      worker.once('error', error => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        reject(error?.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new ApiError(422, 'INPUT_TOO_COMPLEX', 'The calculation needs more memory than allowed.')
          : new ApiError(500, 'WORKER_FAILED', 'Calculation worker failed.'));
      });
      worker.once('exit', () => { workers.delete(worker); clearTimeout(timer); if (!settled) reject(new ApiError(500, 'WORKER_EXITED', 'Calculation worker stopped.')); });
    });
  }
  const server = createServer(async (request, response) => {
    const requestId = randomUUID(); const path = (request.url ?? '').split('?')[0];
    response.setHeader('cache-control', 'no-store'); response.setHeader('x-content-type-options', 'nosniff'); response.setHeader('x-request-id', requestId);
    let errorCode;
    const failed = error => { const body = errorBody(error, requestId); errorCode = body.error_code; if (error.status === 503 && !response.headersSent) response.setHeader('Retry-After', '1'); return body; };
    // An unknown path is text from the caller: it does not go into the log.
    response.once('finish', () => log({ requestId, method: request.method, path: knownPaths.has(path) ? path : '(unknown)', status: response.statusCode, ...(errorCode ? { errorCode } : {}) }));
    const reply = (status, body) => { const text = JSON.stringify(body); response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); response.end(text); };
    try {
      if (request.method === 'GET' && path === '/v1/health') return reply(200, { status: 'ok', version: VERSION });
      if (request.method === 'GET' && path === '/v1/openapi.json') return reply(200, apiDescription());
      if (!authorized(request.headers.authorization, hashes)) throw new ApiError(401, 'UNAUTHORIZED', 'A valid bearer key is required.');
      if (request.headers.origin && !allowedOrigins.includes(request.headers.origin)) throw new ApiError(403, 'ORIGIN_DENIED', 'This browser origin is not permitted.');
      if (request.method === 'GET' && path === '/v1/tools') return reply(200, { tools });
      if (path === '/mcp' && request.method !== 'POST') { response.setHeader('Allow', 'POST'); throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'This MCP endpoint has no event stream or sessions.'); }
      if (request.method !== 'POST') throw new ApiError(404, 'NOT_FOUND', 'Unknown route or method.');
      if (!String(request.headers['content-type']).toLowerCase().startsWith('application/json')) throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use application/json.');
      const match = /^\/v1\/tools\/([a-z_]+)$/.exec(path);
      if (!match && path !== '/mcp') throw new ApiError(404, 'NOT_FOUND', 'Unknown route.');
      // Refuse before reading the body, so waiting requests do not take up memory.
      if (match && busy()) throw busy();
      const payload = await readJson(request, maxBytes);
      if (path === '/mcp') {
        const mcp = new Server({ name: 'open-calc-studio', version: VERSION }, { capabilities: { tools: {} } });
        mcp.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
        mcp.setRequestHandler(CallToolRequestSchema, async message => {
          try { const result = await runTool(message.params.name, message.params.arguments); return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result }; }
          catch (error) { return { isError: true, content: [{ type: 'text', text: JSON.stringify(failed(error)) }] }; }
        });
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        response.once('close', () => { void mcp.close(); });
        await mcp.connect(transport); await transport.handleRequest(request, response, payload);
        return;
      }
      reply(200, await runTool(match[1], payload));
    } catch (error) {
      if (!response.headersSent) reply(error instanceof ApiError ? error.status : 500, failed(error));
    }
  });
  server.requestTimeout = 15000; server.headersTimeout = 10000;
  server.on('close', () => { for (const worker of workers) void worker.terminate(); });
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createApi({ maxConcurrent: Number(process.env.OPENAEC_API_MAX_CONCURRENT || 2), timeoutMs: Number(process.env.OPENAEC_API_TIMEOUT_MS || 300000),
    maxBytes: Number(process.env.OPENAEC_API_MAX_BODY_BYTES || 2 * 1024 * 1024),
    allowedOrigins: (process.env.OPENAEC_ALLOWED_ORIGINS || '').split(',').filter(Boolean) });
  server.listen(Number(process.env.PORT || 8080), process.env.HOST || '0.0.0.0');
  const stop = () => { server.close(() => process.exit(0)); setTimeout(() => server.closeAllConnections(), 30000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
