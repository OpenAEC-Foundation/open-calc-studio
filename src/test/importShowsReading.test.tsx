/** File › Import says that it reads the file, as File › Open did already (#190; found while testing #266). */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Backstage from '@/components/backstage/Backstage';
import i18next from '@/i18n/config';

const read = vi.hoisted(() => ({ during: [] as (string | null | undefined)[] }));
const seen = vi.hoisted(() => () => { read.during.push(document.querySelector('.busy-indicator')?.textContent); throw new Error('read'); });
vi.mock('@/services/importers/bc3Importer', async (original) => ({ ...await original<object>(), importBc3File: seen }));
vi.mock('@/services/importers/importWorkerClient', () => ({ runImportWorker: async () => seen() }));

let node: HTMLDivElement, root: Root;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  read.during = [];
  vi.stubGlobal('alert', vi.fn());
  vi.spyOn(console, 'error').mockImplementation(() => {});
  node = document.body.appendChild(document.createElement('div'));
  root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each([['FIEBDC-3 (.bc3)', 'large.bc3'], ['Excel / CSV', 'large.csv']])('%s shows the notice while it reads', async (label, name) => {
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    Object.defineProperty(this, 'files', { value: [new File(['x'], name)], configurable: true });
    this.onchange?.({ target: this } as unknown as Event);
  });
  await act(async () => root.render(<Backstage open onClose={() => {}} onOpenSettings={() => {}} />));
  await act(async () => [...node.querySelectorAll<HTMLButtonElement>('.backstage-item')]
    .find((b) => b.querySelector('.backstage-item-label')?.textContent === i18next.t('import', { ns: 'backstage' }))!.click());
  await act(async () => [...node.querySelectorAll<HTMLButtonElement>('[data-import-group="estimate"] button')].find((b) => b.textContent?.includes(label))!.click());
  await act(async () => { await vi.waitFor(() => expect(read.during).toHaveLength(1), { timeout: 5000 }); });
  expect(read.during[0]).toContain('large');
  await vi.waitFor(() => expect(document.querySelector('.busy-indicator')).toBeNull());
});
