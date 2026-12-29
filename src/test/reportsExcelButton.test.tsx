import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import RapportageTab from '@/components/ribbon/RapportageTab';
import i18next from '@/i18n/config';
import { useAppStore } from '@/state/appStore';

/** With the real exporter: reportButtonAudit.test.tsx mocks the exporter, so it cannot see whether a file comes out. */

const initial = useAppStore.getState();
let node: HTMLDivElement, root: Root, downloads: string[], messages: string[];

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  const s = useAppStore.getState();
  s.addDocument({ id: 'excel-button', items: [] });
  s.addItem(s.addChapter(null));
  downloads = []; messages = [];
  if (!URL.createObjectURL) URL.createObjectURL = () => '';
  if (!URL.revokeObjectURL) URL.revokeObjectURL = () => {};
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloads.push(this.download); });
  vi.spyOn(window, 'alert').mockImplementation(text => { messages.push(String(text)); });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

it('the Excel button on the Reports tab downloads a workbook', async () => {
  await act(async () => root.render(<RapportageTab />));
  const title = i18next.t('rapportage.excelExport', { ns: 'ribbon' });
  const button = [...node.querySelectorAll('button')].find(b => b.title === title);
  expect(button, title).toBeTruthy();
  await act(async () => button!.click());
  await vi.waitFor(() => expect(downloads.length + messages.length).toBeGreaterThan(0), { timeout: 10000 });
  expect(messages).toEqual([]);
  expect(downloads).toEqual([expect.stringMatching(/\.xlsx$/)]);
});
