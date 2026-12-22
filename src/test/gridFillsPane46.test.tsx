/** On a large screen the estimate grid fills its pane: the columns share the room that is left. */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import { GridHeader } from '@/components/grid/GridHeader';
import { columnFill, getColumnsForView, getColumnWidth } from '@/components/grid/gridConstants';

const columns = getColumnsForView('st', false);
const widths = columns.map((column) => column.width);
const sum = widths.reduce((total, width) => total + width, 0);
const description = columns.findIndex((column) => column.key === 'description');
const initial = useAppStore.getState();
let node: HTMLDivElement, root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useAppStore.setState(initial, true);
  node = document.body.appendChild(document.createElement('div'));
  root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

const total = (values: number[]) => values.reduce((all, value) => all + value, 0);

describe('the columns share the room left in the pane', () => {
  it('fills the pane exactly, and every column gets wider', () => {
    const fill = columnFill(columns, widths, {}, 'st', sum + 400.6);
    expect(total(fill)).toBe(400);
    expect(fill.every((extra) => extra > 0)).toBe(true);
    const price = columns.findIndex((column) => column.key === 'normUnitPrice');
    expect(fill[price]).toBe(Math.floor((widths[price] * 400) / sum));
  });

  it('gives the rest to the description once the others have grown enough', () => {
    const fill = columnFill(columns, widths, {}, 'st', sum * 3);
    expect(total(fill)).toBe(sum * 2);
    fill.forEach((extra, index) => { if (index !== description) expect(extra).toBe(Math.floor(widths[index] * 0.6)); });
  });

  it('gives nothing when the columns fill the pane, or before the pane is measured', () => {
    expect(total(columnFill(columns, widths, {}, 'st', sum - 200))).toBe(0);
    expect(total(columnFill(columns, widths, {}, 'st', 0))).toBe(0);
  });

  it('leaves a width set by hand alone, in that view only', () => {
    expect(columnFill(columns, widths, { 'st:description': 380 }, 'st', sum + 400)[description]).toBe(0);
    expect(columnFill(columns, widths, { 'wpcalc:description': 380 }, 'st', sum + 400)[description]).toBeGreaterThan(0);
  });

  it('gives a hidden column nothing', () => {
    const shown = widths.map((width, index) => (index === description ? 0 : width));
    expect(columnFill(columns, shown, {}, 'st', sum)[description]).toBe(0);
  });

  it('is dragged from the width on screen, not from its default', async () => {
    const shown = widths.map((width, index) => (index === description ? width + 400 : width));
    const calls: boolean[] = [];
    await act(async () => { useAppStore.setState({ gridView: 'st' } as never); });
    await act(async () => root.render(<GridHeader widths={shown} onResizing={(active) => calls.push(active)} />));
    const handle = node.querySelectorAll<HTMLElement>('.grid-header-resize')[description];
    await act(async () => { handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 900 })); });
    await act(async () => { document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 870 })); });
    await act(async () => { document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });
    expect(getColumnWidth(useAppStore.getState().columnWidths, 'st', columns[description])).toBe(widths[description] + 370);
    expect(calls).toEqual([true, false]);
  });
});
