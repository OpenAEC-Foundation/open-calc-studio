/**
 * UI-2 "Per eenheid" (#173): de kolom toont norm ÷ capaciteit, en een getypt
 * getal op een regel met een deler uit UI-1 haalt die deler pas weg na een vraag.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { useGridEditing } from '@/components/grid/useGridEditing';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { formatPerUnit, perUnitNorm } from '@/services/grid/perUnit';
import type { CostItem } from '@/types/costModel';
import i18next from '@/i18n/config';

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
const item = (id: string) => s().items.find((i) => i.id === id)!;
const colOf = (key: string) => getColumnsForView(s().gridView, !!s().schedule.branchesEnabled).findIndex((c) => c.key === key);

let node: HTMLDivElement, root: Root;
let line: string;
let commit: (item: CostItem, col: number, value: string) => void = () => {};
function EditHarness() { commit = useGridEditing().commitEdit; return null; }

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  s().addDocument({ id: 'per-unit', items: [] });
  s().setGridView('wpcalc');
  const chapter = s().addChapter(null);
  const post = s().addItem(chapter);
  line = s().addRegel(post)!;
  s().updateItem(line, 'resourceType', 'arbeid');
  s().updateItem(line, 'unit', 'm2');
  s().updateItem(line, 'quantity', 5);
  s().updateItem(line, 'normQuantity', 1);
  s().updateItem(line, 'normFactor', 10);
  useAppStore.setState({ undoStack: [], redoStack: [] });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<EditHarness />));
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

describe('perUnitNorm', () => {
  it('divides by the capacity, empty or 0 counts as 1', () => {
    expect(perUnitNorm({ normQuantity: 1, normFactor: 10 })).toBe(0.1);
    expect(perUnitNorm({ normQuantity: 2, normFactor: null })).toBe(2);
    expect(perUnitNorm({ normQuantity: 2, normFactor: 0 })).toBe(2);
    expect(perUnitNorm({ normQuantity: null, normFactor: 10 })).toBeNull();
    expect(perUnitNorm({ normQuantity: 1, normFactor: 3 })).toBe(0.333333);
  });
  it('shows up to 4 decimals, so 0.5 ÷ 8 is not rounded to 0.06', () => {
    expect(formatPerUnit(0.0625)).toBe('0.0625');
    expect(formatPerUnit(2)).toBe('2.00');
  });
});

describe('UI-2 Per unit on a line with a divisor from UI-1', () => {
  it('the column is called Per unit', () => {
    expect(getColumnsForView('wpcalc', false)[colOf('productienorm')].label).toBe('Per unit');
  });

  it('typing a new number asks first; yes drops the divisor', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => commit(item(line), colOf('productienorm'), '0.2'));
    expect(ask).toHaveBeenCalledOnce();
    expect(ask.mock.calls[0][0]).toContain('1 ÷ 10 = 0.1 per');
    expect(item(line).normQuantity).toBe(0.2);
    expect(item(line).normFactor ?? 1).toBe(1);
    expect(s().undoStack).toHaveLength(1);
  });

  it('no keeps the line as it was, without an undo step', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await act(async () => commit(item(line), colOf('productienorm'), '0.2'));
    expect(item(line).normQuantity).toBe(1);
    expect(item(line).normFactor).toBe(10);
    expect(s().undoStack).toHaveLength(0);
  });

  it('the value it already shows changes nothing and asks nothing', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => commit(item(line), colOf('productienorm'), '0.1'));
    expect(ask).not.toHaveBeenCalled();
    expect(item(line).normFactor).toBe(10);
    expect(s().undoStack).toHaveLength(0);
  });

  it('a line without a divisor keeps the plain behaviour', async () => {
    s().updateItem(line, 'normFactor', null);
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => commit(item(line), colOf('productienorm'), '0.5'));
    expect(ask).not.toHaveBeenCalled();
    expect(item(line).normQuantity).toBe(0.5);
  });
});
