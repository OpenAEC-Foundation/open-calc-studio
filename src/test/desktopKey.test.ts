// @vitest-environment node
// #236: programs outside the app show the key of this start. The app writes it, the MCP server looks it up.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { desktopRequest } from '../../mcp-server/src/appTools';
import { desktopAuthorization, keyFolder } from '../../mcp-server/src/desktopKey';

let folder = '';
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'ocs-key-')); });
afterEach(() => { rmSync(folder, { recursive: true, force: true }); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('the key of the open app', () => {
  it('is read again at every call, so the app may restart in between', async () => {
    vi.stubEnv('OCS_API_KEY_DIR', folder);
    vi.stubEnv('OCS_API_TOKEN', '');
    vi.stubEnv('OCS_DESKTOP_API_URL', 'http://127.0.0.1:19742');
    const seen: unknown[] = [];
    vi.stubGlobal('fetch', async (_url: URL, init: RequestInit) => {
      seen.push((init.headers as Record<string, string>).authorization);
      return { ok: true, json: async () => ({ success: true }) };
    });
    await desktopRequest('getState');
    writeFileSync(join(folder, 'api-19742.key'), 'first');
    writeFileSync(join(folder, 'api-9742.key'), 'another app');
    await desktopRequest('getState');
    writeFileSync(join(folder, 'api-19742.key'), 'second');
    await desktopRequest('getState');
    expect(seen).toEqual([undefined, 'Bearer first', 'Bearer second']);
  });

  it('goes before OCS_API_TOKEN, which still works with an app that has no key file', () => {
    const env = { OCS_API_KEY_DIR: folder, OCS_API_TOKEN: 'mine' };
    expect(desktopAuthorization(9742, env)).toEqual({ authorization: 'Bearer mine' });
    writeFileSync(join(folder, 'api-9742.key'), 'fresh');
    expect(desktopAuthorization(9742, env)).toEqual({ authorization: 'Bearer fresh' });
  });

  it('is in the folder where the app writes it', () => {
    const app = readFileSync('src-tauri/src/local_key.rs', 'utf8');
    expect(app).toContain('format!("api-{port}.key")');
    for (const [platform, env, base] of [
      ['win32', { APPDATA: 'A' }, ['A', 'OpenAEC']],
      ['darwin', { HOME: 'H' }, ['H', 'Library', 'Application Support', 'OpenAEC']],
      ['linux', { HOME: 'H' }, ['H', '.config', 'openaec']],
      ['linux', { HOME: 'H', XDG_CONFIG_HOME: 'X' }, ['X', 'openaec']],
    ] as const) expect(keyFolder(env, platform)).toBe(join(...base, 'open-calc-studio'));
  });

  it('is asked for by every address of the REST API except health and the description', () => {
    const api = readFileSync('src-tauri/src/api.rs', 'utf8');
    const routes = api.slice(api.indexOf('Router::new()'), api.indexOf('.with_state(state)'));
    const handlers = new Set([...routes.matchAll(/(?:get|post|put|patch|delete)\((\w+)\)/g)].map(match => match[1]));
    expect(handlers.size).toBeGreaterThan(30);
    const open = [...handlers].filter(name => {
      const start = api.indexOf(`async fn ${name}(`);
      return !api.slice(start, api.indexOf('\n}', start)).includes('check_auth(&state, &headers)?');
    });
    expect(open.sort()).toEqual(['health', 'openapi_spec']);
  });
});
