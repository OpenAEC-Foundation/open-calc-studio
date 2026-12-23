import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { getActivePlugins, loadAllExtensions } from '@/extensions/extensionLoader';
import { installFromJsFile, removeExtension } from '@/extensions/extensionService';
import { useAppStore } from '@/state/appStore';

// Installing a newer version of a .js extension kept the old code running.
const w = window as unknown as { __loaded: string[] };
const code = (version: string, onLoadEnd = '') => `/* @manifest {"id":"upg","name":"Upg","version":"${version}","main":"main.js","permissions":["ribbon"]} */
module.exports = {
  onLoad(api) { api.ui.addRibbonButton({ tab: 'home', group: 'T', label: 'Button ${version}', onClick() {} }); window.__loaded.push('${version}'); ${onLoadEnd} },
  onUnload() { window.__loaded.push('stop ${version}'); },
};`;
async function install(source: string) {
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    Object.defineProperty(this, 'files', { value: [{ name: 'upg.js', text: async () => source }] });
    this.onchange!({ target: this } as never);
  });
  try { return await installFromJsFile(); } finally { click.mockRestore(); }
}
const extension = () => useAppStore.getState().installedExtensions.upg;
const buttons = () => useAppStore.getState().extensionRibbonButtons.filter(b => b.extensionId === 'upg').map(b => b.label);

afterEach(async () => { vi.restoreAllMocks(); await removeExtension('upg'); });

it('runs the newer code and stops the old one', async () => {
  w.__loaded = [];
  expect(await install(code('1.0.0'))).toEqual({ ok: true });
  expect(await install(code('2.0.0'))).toEqual({ ok: true });
  expect(w.__loaded).toEqual(['1.0.0', 'stop 1.0.0', '2.0.0']);
  expect(buttons()).toEqual(['Button 2.0.0']);
  expect(extension()).toMatchObject({ status: 'enabled', manifest: { version: '2.0.0' } });
});

it('leaves nothing running when the newer version fails, and a repaired one works', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  w.__loaded = [];
  await install(code('1.0.0'));
  await install(code('2.0.0', "throw new Error('broken');"));
  expect(getActivePlugins().has('upg')).toBe(false);
  expect(buttons()).toEqual([]);
  expect(extension()).toMatchObject({ status: 'error', manifest: { version: '2.0.0' } });
  await install(code('3.0.0'));
  expect(buttons()).toEqual(['Button 3.0.0']);
  expect(extension().status).toBe('enabled');
});

it('keeps the running version when the newer one cannot be stored', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  w.__loaded = [];
  await install(code('1.0.0'));
  const put = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: { manifest: { version: string } }) {
    if (value.manifest.version === '2.0.0') throw new Error('disk full');
    return put.call(this, value);
  });
  expect(await install(code('2.0.0'))).toEqual({ ok: false, error: 'disk full' });
  expect(buttons()).toEqual(['Button 1.0.0']);
  expect(extension()).toMatchObject({ status: 'enabled', manifest: { version: '1.0.0' } });
  // After a restart too.
  getActivePlugins().clear();
  useAppStore.getState().unregisterExtension('upg');
  await loadAllExtensions();
  expect(extension()).toMatchObject({ status: 'enabled', manifest: { version: '1.0.0' } });
});
