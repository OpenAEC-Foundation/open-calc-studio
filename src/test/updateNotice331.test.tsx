import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '@/i18n/config';
import { localStore } from '@/utils/browserStorage';

const openUrl = vi.fn(async (_url: string) => {});
const place = vi.hoisted(() => ({ dir: 'C:\\Program Files\\Open Calc Studio' }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: (url: string) => openUrl(url) }));
vi.mock('@tauri-apps/api/path', () => ({ resourceDir: async () => place.dir }));

import { findUpdate, isNewerVersion } from '@/services/system/updateNotice';
import { UpdateNotice } from '@/components/layout/UpdateNotice';

const github = (tag: string) => vi.fn(async () => ({ ok: true, json: async () => ({ tag_name: tag, html_url: 'https://example.com/other' }) }));
const newer = '9999.1.0';
let root: Root | null = null;
const cleanup = () => { act(() => root?.unmount()); root = null; document.body.innerHTML = ''; };
const dialog = () => document.querySelector('.update-dialog');
const click = (selector: string) => act(() => document.querySelector<HTMLButtonElement>(selector)!.click());

beforeEach(() => {
  localStore.clear();
  openUrl.mockClear();
  place.dir = 'C:\\Program Files\\Open Calc Studio';
  (window as any).__TAURI_INTERNALS__ = {};
  vi.stubGlobal('fetch', github(`v${newer}`));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (window as any).__TAURI_INTERNALS__;
});

describe('finding a newer version (#331)', () => {
  it('compares part by part', () => {
    expect(isNewerVersion('2026.53.0', '2026.52.0')).toBe(true);
    expect(isNewerVersion('2027.1.0', '2026.52.3')).toBe(true);
    expect(isNewerVersion('2026.9.0', '2026.52.0')).toBe(false);
    expect(isNewerVersion('2026.52.0', '2026.52.0')).toBe(false);
  });

  it('gives the newer version, and nothing when this is the newest', async () => {
    expect(await findUpdate('2026.52.0')).toBe(newer);
    expect(await findUpdate(newer)).toBeNull();
  });

  it('asks GitHub once per six hours', async () => {
    await findUpdate('2026.52.0');
    await findUpdate('2026.52.0');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('never offers a test version or a strange name', async () => {
    vi.stubGlobal('fetch', github('v9999.1.0-dev'));
    expect(await findUpdate('2026.52.0')).toBeNull();
    localStore.clear();
    vi.stubGlobal('fetch', github('../../evil'));
    expect(await findUpdate('2026.52.0')).toBeNull();
  });

  it('stays quiet offline, but keeps what it knew', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await findUpdate('2026.52.0')).toBeNull();
    localStore.setItem('ocs-update-latest-v1', JSON.stringify({ version: newer, checked: 1 }));
    expect(await findUpdate('2026.52.0')).toBe(newer);
  });

  it('does not ask in the web version, a Snap or a Flatpak', async () => {
    for (const dir of ['/snap/open-calc-studio/12/usr/lib', '/app/lib']) {
      place.dir = dir;
      expect(await findUpdate('2026.52.0')).toBeNull();
    }
    delete (window as any).__TAURI_INTERNALS__;
    expect(await findUpdate('2026.52.0')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('the notice (#331)', () => {
  const start = async () => {
    vi.useFakeTimers();
    const el = document.body.appendChild(document.createElement('div'));
    root = createRoot(el);
    act(() => root!.render(<UpdateNotice />));
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  };

  it('opens the window once per version; the text in the title bar stays', async () => {
    await start();
    expect(dialog()).not.toBeNull();
    cleanup();
    await start();
    expect(dialog()).toBeNull();
    expect(document.querySelector('.titlebar-update-btn')?.textContent).toContain(newer);
    click('.titlebar-update-btn');
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(dialog()).not.toBeNull();
  });

  it('opens the release page of our own repository', async () => {
    await start();
    click('.update-dialog button.primary');
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(openUrl).toHaveBeenCalledWith(`https://github.com/OpenAEC-Foundation/open-calc-studio/releases/tag/v${newer}`);
  });

  it('waits for the next start when another dialog is open', async () => {
    const other = document.createElement('div');
    other.setAttribute('aria-modal', 'true');
    document.body.append(other);
    await start();
    expect(dialog()).toBeNull();
    other.remove();
    cleanup();
    await start();
    expect(dialog()).not.toBeNull();
  });

  it('shows nothing when this is the newest version', async () => {
    vi.stubGlobal('fetch', github('v0.1.0'));
    await start();
    expect(document.querySelector('.titlebar-update-btn')).toBeNull();
  });
});
