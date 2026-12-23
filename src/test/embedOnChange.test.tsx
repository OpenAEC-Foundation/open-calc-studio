// The host of <OpenCalcStudio> must not miss the last change.
import { act, StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OpenCalcStudio } from '@/lib/index';
import { useAppStore } from '@/state/appStore';
import type { ProjectFile } from '@/types/costModel';

vi.mock('@/App', () => ({ default: () => null }));

let root: Root, node: HTMLDivElement, got: string[];
const name = (project: ProjectFile) => project.schedule.projectName ?? '';
const edit = (projectName: string) => act(async () => { useAppStore.getState().setSchedule({ projectName }); });
const render = (element: ReactNode) => act(async () => root.render(element));
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** What a host usually writes: a new function on every render. */
const Host = ({ tag = '', delay, silent }: { tag?: string; delay?: number; silent?: boolean }) =>
  <OpenCalcStudio onChangeDelay={delay} onChange={silent ? undefined : (project) => { got.push(tag + name(project)); }} />;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  vi.useFakeTimers();
  got = [];
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove(); vi.useRealTimers(); vi.unstubAllGlobals();
});

it('a re-render with a new callback keeps the pending change, once, for the newest callback', async () => {
  await render(<Host tag="old " />);
  await edit('one');
  await render(<Host tag="new " />);
  expect(got).toEqual([]);
  await wait(1000);
  expect(got).toEqual(['new one']);
});

it('edits in quick succession with re-renders in between are still one report', async () => {
  await render(<Host />);
  for (const text of ['a', 'ab', 'abc']) { await edit(text); await wait(100); await render(<Host />); }
  await wait(1000);
  expect(got).toEqual(['abc']);
});

it('unmounting delivers the pending change, once', async () => {
  await render(<Host />);
  await edit('last');
  await render(null);
  expect(got).toEqual(['last']);
  await edit('after');
  await wait(1000);
  expect(got).toEqual(['last']);
});

it('unmounting reports nothing when nothing is pending', async () => {
  await render(<Host />);
  await wait(1000);
  await edit('done');
  await wait(1000);
  expect(got).toEqual(['done']);
  await render(null);
  await wait(1000);
  expect(got).toEqual(['done']);
});

it('another delay delivers the pending change, once', async () => {
  await render(<Host />);
  await edit('one');
  await render(<Host delay={50} />);
  await wait(1000);
  expect(got).toEqual(['one']);
});

it('StrictMode reports nothing on mount and each change once', async () => {
  await render(<StrictMode><Host /></StrictMode>);
  await wait(1000);
  expect(got).toEqual([]);
  await edit('strict');
  await wait(1000);
  await edit('strict 2');
  await render(null);
  expect(got).toEqual(['strict', 'strict 2']);
});

it('a host that takes its callback away gets no report any more', async () => {
  await render(<Host />);
  await edit('one');
  await render(<Host silent />);
  await wait(1000);
  expect(got).toEqual([]);
});
