import { allowsExternalServices } from '@/services/buildFlags';
import { isTauriEnvironment } from '@/services/file/nativeFileService';
import { localStore } from '@/utils/browserStorage';

const REPO = 'OpenAEC-Foundation/open-calc-studio';
const LATEST_KEY = 'ocs-update-latest-v1';
const SHOWN_KEY = 'ocs-update-shown-v1';
/** One question to GitHub per six hours, like the release notes. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** `2026.53.0`; a test or preview version (`-dev`, `-beta`) is never offered. */
function versionOf(tag: unknown): string | null {
  const match = typeof tag === 'string' ? /^v?(\d+(?:\.\d+){1,3})$/.exec(tag.trim()) : null;
  return match ? match[1] : null;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const parts = (version: string) => version.replace(/^v/i, '').split(/[-+]/)[0].split('.').map((n) => Number(n) || 0);
  const a = parts(candidate), b = parts(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}

/** The page of one release, with the installers. Built here, so no address from the network is ever opened. */
export const releasePage = (version: string): string => `https://github.com/${REPO}/releases/tag/v${version}`;

/** Snap and Flatpak update the app themselves, and a version may reach them later. */
async function updatedByStore(): Promise<boolean> {
  try {
    const { resourceDir } = await import('@tauri-apps/api/path');
    return /^\/(snap|app)\//.test(await resourceDir());
  } catch { return false; }
}

/**
 * The newer version that is out, or null. Desktop only: the web version is always the
 * newest. Calc only tells; it does not download, install or start another program (#331).
 */
export async function findUpdate(current: string = __APP_VERSION__): Promise<string | null> {
  if (!allowsExternalServices() || !isTauriEnvironment() || await updatedByStore()) return null;
  let known: { version?: unknown; checked?: unknown } = {};
  try { known = JSON.parse(localStore.getItem(LATEST_KEY) ?? '{}') ?? {}; } catch { /* asked again below */ }
  let latest = versionOf(known.version);
  const age = Date.now() - Number(known.checked ?? NaN);
  if (!(age >= 0 && age < CHECK_EVERY_MS)) {
    try {
      const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
      if (!response.ok) throw new Error(`GitHub API ${response.status}`);
      latest = versionOf((await response.json())?.tag_name) ?? latest;
      localStore.setItem(LATEST_KEY, JSON.stringify({ version: latest, checked: Date.now() }));
    } catch (error) {
      // Offline or past the limit of GitHub: what was known before still holds.
      console.warn('[update] check failed', error);
    }
  }
  return latest && isNewerVersion(latest, current) ? latest : null;
}

/** The window opens by itself once per version; the text in the title bar stays. */
export const wasUpdateShown = (version: string): boolean => localStore.getItem(SHOWN_KEY) === version;
export const markUpdateShown = (version: string): void => localStore.setItem(SHOWN_KEY, version);

export async function openReleasePage(version: string): Promise<void> {
  const url = releasePage(version);
  try {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
  } catch { window.open(url, '_blank', 'noopener'); }
}
