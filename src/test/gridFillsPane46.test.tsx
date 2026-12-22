// @vitest-environment happy-dom
/** On a large screen the estimate grid fills its pane: the description takes the room that is left. */
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import '@/i18n/config';
import { useAppStore } from '@/state/appStore';
import { GridHeader } from '@/components/grid/GridHeader';
import { descriptionFill, getColumnsForView, getColumnWidth } from '@/components/grid/gridConstants';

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

describe('the description takes the room left in the pane', () => {
  it('gets exactly what is left, in whole pixels', () => {
    expect(descriptionFill(columns, widths, {}, 'st', sum + 400.6)).toBe(400);
  });

  it('gets nothing when the columns fill the pane, or before the pane is measured', () => {
    expect(descriptionFill(columns, widths, {}, 'st', sum - 200)).toBe(0);
    expect(descriptionFill(columns, widths, {}, 'st', 0)).toBe(0);
  });

  it('leaves a width set by hand alone, in that view only', () => {
    expect(descriptionFill(columns, widths, { 'st:description': 250 }, 'st', sum + 400)).toBe(0);
    expect(descriptionFill(columns, widths, { 'wpcalc:description': 250 }, 'st', sum + 400)).toBe(400);
  });

  it('gets nothing when the description is hidden', () => {
    expect(descriptionFill(columns, widths.map((width, index) => (index === description ? 0 : width)), {}, 'st', sum + 400)).toBe(0);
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
