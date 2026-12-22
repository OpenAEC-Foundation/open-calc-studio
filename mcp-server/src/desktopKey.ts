/**
 * The key of the open desktop app (#236). The app makes a new one at every start and writes it to its settings folder,
 * one file per port (src-tauri/src/local_key.rs). So this reads the file at every call and keeps nothing.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

type Env = Record<string, string | undefined>;

/** The same folder as `folder()` in local_key.rs. The app names it in the MCP config as OCS_API_KEY_DIR. */
export function keyFolder(env: Env = process.env, platform: string = process.platform): string {
  if (env.OCS_API_KEY_DIR) return env.OCS_API_KEY_DIR;
  const home = env.HOME || homedir();
  const base = platform === 'win32' ? join(env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'OpenAEC')
    : platform === 'darwin' ? join(home, 'Library', 'Application Support', 'OpenAEC')
    : join(env.XDG_CONFIG_HOME || join(home, '.config'), 'openaec');
  return join(base, 'open-calc-studio');
}

/** The header for the app on this port. Without a key file (an older app) it is OCS_API_TOKEN, or nothing. */
export function desktopAuthorization(port: number, env: Env = process.env): Record<string, string> {
  let key: string | undefined;
  try { key = readFileSync(join(keyFolder(env), `api-${port}.key`), 'utf8').trim(); } catch { /* the app is closed or older */ }
  key ||= env.OCS_API_TOKEN;
  return key ? { authorization: `Bearer ${key}` } : {};
}
