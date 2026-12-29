// The desktop report preview: one report at a time, and the last change wins.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Call = { command: string; client: string; resolve: (pdf: ArrayBuffer) => void; reject: (error: string) => void };
const m = vi.hoisted(() => ({ calls: [] as Call[] }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (command: string, args: { request: { schedule: { client: string } } }) => new Promise((resolve, reject) => {
    m.calls.push({ command, client: args.request.schedule.client, resolve, reject });
  }),
}));

import { ReportPreview } from '@/components/report/ReportPreview';
import { useAppStore } from '@/state/appStore';

let root: Root, host: HTMLDivElement;
let blobs: Blob[] = [];
const revoked: string[] = [];
const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
const pdf = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const shown = () => host.querySelector('iframe')?.getAttribute('src')?.split('#')[0] ?? null;
const busy = () => !!host.querySelector('.progress-modal');
/** Past the 300 ms delay, and until nothing is left to do. */
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(400); });
const change = async (client: string) => { act(() => useAppStore.getState().setSchedule({ client })); await settle(); };
const mount = async () => {
  root = createRoot(host);
  act(() => root.render(<ReportPreview />));
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  m.calls = []; blobs = []; revoked.length = 0;
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  URL.createObjectURL = (blob) => `blob:${blobs.push(blob as Blob)}`;
  URL.revokeObjectURL = (url) => { revoked.push(url); };
  useAppStore.setState({ reportView: 'hoofdaanneming' });
  useAppStore.getState().setSchedule({ client: 'first' });
  host = document.createElement('div');
  document.body.appendChild(host);
});
afterEach(async () => {
  act(() => root.unmount());
  // The running report is remembered outside the component: finish it for the next test.
  m.calls.forEach((call) => call.resolve(pdf('')));
  await settle();
  host.remove();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  URL.createObjectURL = original.create; URL.revokeObjectURL = original.revoke;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('shows the bytes of the report as a PDF', async () => {
  await mount();
  expect(m.calls.map((call) => call.command)).toEqual(['generate_pdf_preview']);
  expect(busy()).toBe(true);
  m.calls[0].resolve(pdf('%PDF-1.7'));
  await settle();
  expect(busy()).toBe(false);
  expect(shown()).toBe('blob:1');
  expect(blobs[0].type).toBe('application/pdf');
  expect(blobs[0].size).toBe(8);
});

it('makes one report at a time, and then only the last change', async () => {
  await mount();
  await change('second');
  await change('third');
  expect(m.calls.map((call) => call.client)).toEqual(['first']);

  m.calls[0].resolve(pdf('1'));
  await settle();
  expect(shown()).toBeNull(); // the first report is out of date
  expect(m.calls.map((call) => call.client)).toEqual(['first', 'third']);
  expect(busy()).toBe(true);

  m.calls[1].resolve(pdf('3'));
  await settle();
  expect(shown()).toBe('blob:1');
  expect(busy()).toBe(false);
  expect(m.calls).toHaveLength(2);
});

it('keeps an error of an outdated report quiet and shows one of the last report', async () => {
  await mount();
  await change('second');
  m.calls[0].reject('old error');
  await settle();
  expect(host.textContent).not.toContain('old error');
  expect(m.calls.map((call) => call.client)).toEqual(['first', 'second']);

  m.calls[1].reject('new error');
  await settle();
  expect(host.querySelector('.report-error')?.textContent).toBe('new error');
  expect(busy()).toBe(false);

  await change('third');
  expect(m.calls).toHaveLength(3); // an error does not block the next report
  expect(host.querySelector('.report-error')).toBeNull();
});

it('cancels a waiting report, and a later change still gets one', async () => {
  await mount();
  await change('second');
  act(() => host.querySelector<HTMLButtonElement>('.progress-modal-cancel')!.click());
  expect(busy()).toBe(false);
  m.calls[0].resolve(pdf('1'));
  await settle();
  expect(m.calls).toHaveLength(1);
  expect(shown()).toBeNull();

  await change('third');
  expect(m.calls.map((call) => call.client)).toEqual(['first', 'third']);
  m.calls[1].resolve(pdf('3'));
  await settle();
  expect(shown()).toBe('blob:1');
});

it('drops the running report on leaving, and waits for it on coming back', async () => {
  await mount();
  await change('second');
  act(() => root.unmount());
  await mount();
  expect(m.calls.map((call) => call.client)).toEqual(['first']);
  m.calls[0].resolve(pdf('1'));
  await settle();
  expect(blobs).toHaveLength(0);
  expect(m.calls.map((call) => call.client)).toEqual(['first', 'second']);
  m.calls[1].resolve(pdf('2'));
  await settle();
  expect(shown()).toBe('blob:1');
  act(() => root.unmount());
  expect(revoked).toEqual(['blob:1']);
});
