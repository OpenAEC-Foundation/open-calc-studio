// In the desktop app the Tauri dialog plugin replaces window.confirm by a function
// that answers with a Promise. Code that did not wait went on after Cancel too:
// a chapter was deleted, measurement lines were lost.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { useGridEditing } from '@/components/grid/useGridEditing';
import { SchedulePanel } from '@/components/panels/SchedulePanel';
import { changeLanguage } from '@/i18n/config';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import { chooseProjectCountry, projectCountryOf } from '@/services/project/projectCountry';
import { useAppStore } from '@/state/appStore';
import { confirmDialog, confirmThen } from '@/utils/confirmDialog';
import type { CostItem } from '@/types/costModel';
import { freshEstimate, store } from './commandsHelper';

/** As in the desktop app: the answer comes later. */
const answer = (ok: boolean) => vi.spyOn(window, 'confirm').mockImplementation((async () => ok) as never);

const item = (partial: Partial<CostItem> & { id: string }): CostItem => ({
  parentId: null, sortOrder: 0, code: '', description: '', unit: 'st', quantity: null,
  materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
  notes: '', ifcGuid: '', rowType: 'regel', staartPercentage: null, nr: '',
  normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
  resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
  ...partial,
} as CostItem);
const post = () => store().items.find((i) => i.id === 'post');

let node: HTMLDivElement, root: Root;

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await changeLanguage('en');
  freshEstimate();
  useAppStore.setState({
    gridView: 'st',
    items: [
      item({ id: 'chapter', rowType: 'chapter', description: 'Walls' }),
      item({
        id: 'post', parentId: 'chapter', depth: 1, rowType: 'begrotingspost', description: 'Bricks', quantity: 30,
        measurementLines: [newMeasurementLine({ id: 'line', count: 1, length: 10, height: 3 })],
      }),
    ],
    undoStack: [], redoStack: [],
  });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.restoreAllMocks();
});

describe('an answer that comes later', () => {
  it('Cancel, or a question that fails, never runs the action', async () => {
    const yes = vi.fn(), no = vi.fn();
    answer(false);
    confirmThen('Sure?', yes, no);
    expect(await confirmDialog('Sure?')).toBe(false);
    expect([yes.mock.calls.length, no.mock.calls.length]).toEqual([0, 1]);

    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(window, 'confirm').mockImplementation((async () => { throw Error('no dialog'); }) as never);
    confirmThen('Sure?', yes, no);
    expect(await confirmDialog('Sure?')).toBe(false);
    expect([yes.mock.calls.length, no.mock.calls.length]).toEqual([0, 2]);
  });

  it('OK runs it once; in the browser at once, without waiting', async () => {
    const yes = vi.fn();
    const ask = answer(true);
    confirmThen('Sure?', yes);
    expect(yes).not.toHaveBeenCalled();
    expect(await confirmDialog('Sure?')).toBe(true);
    expect(yes).toHaveBeenCalledOnce();

    ask.mockReturnValue(true);
    confirmThen('Sure?', yes);
    expect(yes).toHaveBeenCalledTimes(2);
  });

  it('without a question the action runs at once', () => {
    const ask = answer(false), yes = vi.fn();
    confirmThen(false, yes);
    expect(yes).toHaveBeenCalledOnce();
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('in the desktop app', () => {
  it('typing a quantity over measurement lines: Cancel keeps them, OK replaces them in one step', async () => {
    let commit!: ReturnType<typeof useGridEditing>['commitEdit'];
    const Probe = () => { commit = useGridEditing().commitEdit; return null; };
    await act(async () => root.render(<Probe />));
    const column = getColumnsForView('st', false).findIndex((c) => c.key === 'quantity');

    const ask = answer(false);
    await act(async () => { commit(post()!, column, '50'); });
    expect(ask).toHaveBeenCalledOnce();
    expect(post()!.quantity).toBe(30);
    expect(post()!.measurementLines).toHaveLength(1);
    expect(store().undoStack).toHaveLength(0);

    ask.mockClear();
    answer(true);
    await act(async () => { commit(post()!, column, '50'); });
    expect(ask).toHaveBeenCalledOnce();
    expect(post()!.quantity).toBe(50);
    expect(post()!.measurementLines).toBeUndefined();
    expect(store().undoStack).toHaveLength(1);
  });

  it('Delete in the structure tree: Cancel keeps the chapter, OK removes it', async () => {
    localStorage.setItem('ocs.structureTree.depth', 'all');
    await act(async () => root.render(<SchedulePanel />));
    const remove = async () => {
      await act(async () => {
        node.querySelector('[data-tree-id="chapter"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }));
      });
      await act(async () => node.querySelector<HTMLButtonElement>('[role=menuitem][data-action="delete"]')!.click());
    };
    const ask = answer(false);
    await remove();
    expect(ask).toHaveBeenCalledOnce();
    expect(store().items).toHaveLength(2);

    answer(true);
    await remove();
    expect(store().items).toHaveLength(0);
    localStorage.removeItem('ocs.structureTree.depth');
  });

  it('choosing a country: Cancel keeps the own currency, OK replaces it', async () => {
    store().setSchedule({ currency: 'GBP' });
    answer(false);
    chooseProjectCountry('BE');
    await vi.waitFor(() => expect(projectCountryOf(store().schedule)).toBe('BE'));
    expect(store().schedule.currency).toBe('GBP');

    answer(true);
    chooseProjectCountry('DE');
    await vi.waitFor(() => expect(projectCountryOf(store().schedule)).toBe('DE'));
    expect(store().schedule.currency).toBe('EUR');
  });
});

it('nothing in src asks with window.confirm itself; utils/confirmDialog.ts does it for all', () => {
  const src = join(process.cwd(), 'src');
  const found = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replace(/\\/g, '/'))
    .filter((file) => /\.tsx?$/.test(file) && !file.startsWith('test/') && file !== 'utils/confirmDialog.ts')
    .filter((file) => /\b(window|globalThis|self)\s*\.\s*confirm\b|(?<![\w$.])confirm\s*\(/.test(readFileSync(join(src, file), 'utf8')));
  expect(found).toEqual([]);
});
