/**
 * UI-2 Prijs = uurloon (#173): op een regel die met een uurloon rekent en geen
 * eigen prijs heeft, toont Prijs het uurloon en is een getypt bedrag een eigen
 * uurloon. Een regel met prijs én uurloon en UI-1 blijven zoals ze waren.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { useGridEditing } from '@/components/grid/useGridEditing';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { GridCell } from '@/components/grid/GridCell';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { priceAddsToRate, priceIsHourlyRate, regelParts } from '@/services/calculation/regelParts';
import type { CostItem } from '@/types/costModel';
import i18next from '@/i18n/config';

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
const item = (id: string) => s().items.find((i) => i.id === id)!;
const columns = () => getColumnsForView(s().gridView, !!s().schedule.branchesEnabled);
const colOf = (key: string) => columns().findIndex((c) => c.key === key);
const groupA = () => effectiveTarieven(s().schedule).A;

let node: HTMLDivElement, root: Root;
let line: string;
let commit: (item: CostItem, col: number, value: string) => void = () => {};
function EditHarness() { commit = useGridEditing().commitEdit; return null; }

/** De Prijs-cel van de regel: tekst en uitleg. */
async function priceCell(): Promise<{ text: string; title: string }> {
  const cellNode = document.createElement('div'); document.body.append(cellNode);
  const cellRoot = createRoot(cellNode);
  const column = columns()[colOf('normUnitPrice')];
  await act(async () => cellRoot.render(
    <GridCell item={item(line)} column={column} colWidth={70} rowIndex={0} isActive={false} hideTotal={false} />,
  ));
  const cell = cellNode.querySelector('[title]') ?? cellNode.firstElementChild!;
  const out = { text: cellNode.textContent ?? '', title: cell.getAttribute('title') ?? '' };
  await act(async () => cellRoot.unmount()); cellNode.remove();
  return out;
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  useAppStore.setState(initial, true);
  s().addDocument({ id: 'price-rate', items: [] });
  s().setGridView('wpcalc');
  const chapter = s().addChapter(null);
  const post = s().addItem(chapter);
  line = s().addRegel(post)!;
  // Arbeid in uren: groep A en norm 1 komen vanzelf.
  s().updateItem(line, 'resourceType', 'arbeid');
  s().updateItem(line, 'unit', 'uur');
  s().updateItem(line, 'quantity', 20);
  useAppStore.setState({ undoStack: [], redoStack: [] });
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<EditHarness />));
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

describe('priceIsHourlyRate', () => {
  const base = { rowType: 'regel' as const, tariefGroep: 'A' as const, labourRate: null, normQuantity: 1, normUnitPrice: null };
  it('a line with a wage, a norm and no price of its own', () => {
    expect(priceIsHourlyRate(base)).toBe(true);
    expect(priceIsHourlyRate({ ...base, tariefGroep: null, labourRate: 50 })).toBe(true);
    expect(priceIsHourlyRate({ ...base, normUnitPrice: 5 })).toBe(false);
    expect(priceIsHourlyRate({ ...base, normQuantity: null })).toBe(false);
    expect(priceIsHourlyRate({ ...base, tariefGroep: null })).toBe(false);
    expect(priceIsHourlyRate({ ...base, rowType: 'begrotingspost' as const })).toBe(false);
  });
  it('price and wage together add up', () => {
    expect(priceAddsToRate({ ...base, normUnitPrice: 5 })).toBe(true);
    expect(priceAddsToRate(base)).toBe(false);
  });
});

describe('UI-2 Price on a line with an hourly wage', () => {
  it('the setup is a group A hours line without a price', () => {
    expect(item(line).tariefGroep).toBe('A');
    expect(item(line).normQuantity).toBe(1);
    expect(item(line).normUnitPrice ?? null).toBeNull();
  });

  it('the Price cell shows the wage of group A and says where it comes from', async () => {
    const cell = await priceCell();
    expect(cell.text).toContain(groupA().toFixed(2));
    expect(cell.title).toContain('hourly wage of group A');
  });

  it('typing an amount makes it the own wage; no second price is added', async () => {
    await act(async () => commit(item(line), colOf('normUnitPrice'), '50'));
    const it = item(line);
    expect(it.labourRate).toBe(50);
    expect(it.tariefGroep ?? null).toBeNull();
    expect(it.normUnitPrice ?? null).toBeNull();
    expect(regelParts(it).total).toBe(20 * 50);
    expect(s().undoStack).toHaveLength(1);
    const cell = await priceCell();
    expect(cell.text).toContain('50.00');
    expect(cell.title).toContain('own hourly wage');
  });

  it('the amount it already shows changes nothing', async () => {
    await act(async () => commit(item(line), colOf('normUnitPrice'), String(groupA())));
    expect(item(line).tariefGroep).toBe('A');
    expect(item(line).labourRate ?? null).toBeNull();
    expect(s().undoStack).toHaveLength(0);
  });

  it('0 is no wage and changes nothing, as in the Hourly wage column', async () => {
    await act(async () => commit(item(line), colOf('normUnitPrice'), '0'));
    expect(item(line).tariefGroep).toBe('A');
    expect(s().undoStack).toHaveLength(0);
  });

  it('emptying the cell removes the wage, so the line costs nothing', async () => {
    await act(async () => commit(item(line), colOf('normUnitPrice'), ''));
    const it = item(line);
    expect(it.tariefGroep ?? null).toBeNull();
    expect(it.labourRate ?? null).toBeNull();
    expect(regelParts(it).total).toBe(0);
    expect(s().undoStack).toHaveLength(1);
  });

  it('a line with a price and a wage keeps the price, and the tooltip warns that they add up', async () => {
    s().updateItem(line, 'normUnitPrice', 5);
    expect(regelParts(item(line)).total).toBe(20 * (5 + groupA()));
    const cell = await priceCell();
    expect(cell.text).toContain('5.00');
    expect(cell.title).toContain('added to the hourly wage');
    await act(async () => commit(item(line), colOf('normUnitPrice'), '6'));
    expect(item(line).normUnitPrice).toBe(6);
    expect(item(line).tariefGroep).toBe('A');
  });
});

describe('UI-1 is unchanged', () => {
  it('Price is the resource price there, also on a line with a wage', async () => {
    s().setGridView('st');
    await act(async () => root.render(<EditHarness />));
    await act(async () => commit(item(line), colOf('normUnitPrice'), '7'));
    expect(item(line).normUnitPrice).toBe(7);
    expect(item(line).tariefGroep).toBe('A');
    expect(item(line).labourRate ?? null).toBeNull();
  });
});
