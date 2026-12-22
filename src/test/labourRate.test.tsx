/**
 * Eigen uurloon per regel (#173, fase 3). In de cel Tar. typ je een groep
 * (A/B/C) of een eigen uurloon. Een eigen uurloon gaat boven het groepstarief
 * en blijft staan bij elke herberekening; een WP-Calc-import houdt zo het
 * tarief van de regel.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { useGridEditing } from '@/components/grid/useGridEditing';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { recalculateItems } from '@/services/calculation/calculator';
import { regelHours } from '@/services/calculation/labourHours';
import { parseTariefInput } from '@/services/calculation/tariefInput';
import { makeCostItem } from '@/services/importers/core';
import { importWpCalcFile } from '@/services/importers/wpcalcImporter';
import type { CostItem } from '@/types/costModel';
import i18next from '@/i18n/config';

const mdb = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));
vi.mock('mdb-reader', () => ({
  default: class {
    getTableNames() { return Object.keys(mdb.tables); }
    getTable(name: string) { return { getData: () => mdb.tables[name] ?? [] }; }
  },
}));

const RATES = { A: 64, B: 43, C: 82 };
const regel = (f: Partial<CostItem>) => makeCostItem({ id: 'r', rowType: 'regel', parentId: null, description: 'r', ...f });

describe('rekenen met een eigen uurloon', () => {
  it('gaat boven het groepstarief en blijft staan bij herberekenen', () => {
    const [r] = recalculateItems([regel({ quantity: 10, normQuantity: 0.5, tariefGroep: 'A', labourRate: 70, resourceType: 'arbeid' })], RATES);
    expect(r.laborPrice).toBe(35);
    expect(r.total).toBe(350);
    const [again] = recalculateItems([r], RATES);
    expect(again.laborPrice).toBe(35);
  });

  it('werkt ook zonder groep, en de uren tellen mee', () => {
    const [r] = recalculateItems([regel({ quantity: 4, unit: 'm²', normQuantity: 2, labourRate: 50 })], RATES);
    expect(r.total).toBe(400);
    expect(regelHours(r)).toBe(8);
  });

  it('zonder eigen uurloon verandert er niets', () => {
    const [r] = recalculateItems([regel({ quantity: 10, normQuantity: 0.5, tariefGroep: 'A', resourceType: 'arbeid' })], RATES);
    expect(r.laborPrice).toBe(32);
    expect(r.total).toBe(320);
  });
});

describe('wat je in Tar. typt', () => {
  it('leest een groep, een bedrag of leeg', () => {
    expect(parseTariefInput('a')).toEqual({ kind: 'group', group: 'A' });
    expect(parseTariefInput(' C ')).toEqual({ kind: 'group', group: 'C' });
    expect(parseTariefInput('')).toEqual({ kind: 'group', group: null });
    expect(parseTariefInput('70')).toEqual({ kind: 'rate', rate: 70 });
    expect(parseTariefInput('€ 70,50')).toEqual({ kind: 'rate', rate: 70.5 });
    expect(parseTariefInput('D')).toBeUndefined();
    expect(parseTariefInput('-5')).toBeUndefined();
    // 0 zou de rekenregel stil omzetten (loon 0 = geen loon): niet als uurloon.
    expect(parseTariefInput('0')).toBeUndefined();
  });
});

const initial = useAppStore.getState();
const s = () => useAppStore.getState();
const item = (id: string) => s().items.find((i) => i.id === id)!;
const colOf = (key: string) => getColumnsForView(s().gridView, !!s().schedule.branchesEnabled).findIndex((c) => c.key === key);
let node: HTMLDivElement, root: Root, line: string;
let commit: (item: CostItem, col: number, value: string) => void = () => {};
function EditHarness() { commit = useGridEditing().commitEdit; return null; }
const typeTarief = (value: string) => act(async () => commit(item(line), colOf('tarief'), value));

describe('de cel Tar. in UI-2', () => {
  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await i18next.changeLanguage('en');
    useAppStore.setState(initial, true);
    s().addDocument({ id: 'labour-rate', items: [] });
    useAppStore.setState({ gridView: 'wpcalc' });
    const chapter = s().addChapter(null);
    const post = s().addItem(chapter);
    line = s().addRegel(post);
    s().updateItem(line, 'resourceType', 'arbeid');
    s().updateItem(line, 'unit', 'm²');
    s().updateItem(line, 'quantity', 10);
    s().updateItem(line, 'tariefGroep', 'A');
    s().updateItem(line, 'normQuantity', 0.5);
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    await act(async () => root.render(<EditHarness />));
  });
  afterEach(async () => { await act(async () => root.unmount()); node.remove(); });

  it('een bedrag typen wordt het eigen uurloon, de groep gaat weg', async () => {
    expect(item(line).total).toBe(320);
    await typeTarief('70');
    expect(item(line)).toMatchObject({ labourRate: 70, tariefGroep: null, laborPrice: 35, total: 350 });
    expect(regelHours(item(line))).toBe(5);
  });

  it('een letter typen zet de groep terug en wist het eigen uurloon', async () => {
    await typeTarief('70');
    await typeTarief('b');
    expect(item(line)).toMatchObject({ labourRate: null, tariefGroep: 'B' });
    expect(item(line).total).toBeCloseTo(10 * 0.5 * 43);
  });

  it('leegmaken haalt het loon weg', async () => {
    await typeTarief('70');
    await typeTarief('');
    expect(item(line)).toMatchObject({ labourRate: null, tariefGroep: null, laborPrice: null });
  });

  it('ongeldige invoer verandert niets en maakt geen undo-stap', async () => {
    useAppStore.setState({ undoStack: [] });
    await typeTarief('xyz');
    await typeTarief('D');
    await typeTarief('0');
    expect(item(line)).toMatchObject({ tariefGroep: 'A', total: 320 });
    expect(s().undoStack).toHaveLength(0);
  });

  it('een tweede eigen uurloon rekent meteen opnieuw (70 → 75)', async () => {
    await typeTarief('70');
    await typeTarief('75');
    expect(item(line)).toMatchObject({ labourRate: 75, laborPrice: 37.5, total: 375 });
    // Ook via de store direct (MCP, paneel), zonder groep op de regel.
    act(() => s().updateItem(line, 'labourRate', 80));
    expect(item(line)).toMatchObject({ laborPrice: 40, total: 400 });
  });

  it('uurloon op een arbeidsregel in uren zonder norm vervangt de prijs', async () => {
    const post = item(line).parentId!;
    let hours = '';
    // In act(): anders werkt de grid-hook nog met de regels van vóór deze regel (undo-snapshot).
    await act(async () => {
      hours = s().addRegel(post);
      s().updateItem(hours, 'normUnitPrice', 60);
      s().updateItem(hours, 'resourceType', 'arbeid');
      s().updateItem(hours, 'unit', 'uur');
      s().updateItem(hours, 'quantity', 20);
    });
    expect(item(hours)).toMatchObject({ normQuantity: null, total: 1200 });
    useAppStore.setState({ undoStack: [] });
    // De prijs vervalt: sinds #173 stap 3 vraagt het grid dat eerst.
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => commit(item(hours), colOf('tarief'), 'A'));
    expect(ask).toHaveBeenCalledOnce();
    ask.mockRestore();
    expect(item(hours)).toMatchObject({ tariefGroep: 'A', normQuantity: 1, normUnitPrice: null, total: 20 * 64 });
    act(() => { const restored = s().undo(); if (restored) s().setItems(restored); });
    expect(item(hours)).toMatchObject({ normUnitPrice: 60, normQuantity: null, total: 1200 });
  });

  it('materieel in uren en arbeid in m² zonder norm houden hun prijs', async () => {
    const post = item(line).parentId!;
    const crane = s().addRegel(post);
    s().updateItem(crane, 'resourceType', 'materieel');
    s().updateItem(crane, 'unit', 'uur');
    s().updateItem(crane, 'quantity', 8);
    s().updateItem(crane, 'normUnitPrice', 85);
    await act(async () => commit(item(crane), colOf('tarief'), 'A'));
    expect(item(crane)).toMatchObject({ normUnitPrice: 85, normQuantity: null });
    const area = s().addRegel(post);
    s().updateItem(area, 'resourceType', 'arbeid');
    s().updateItem(area, 'unit', 'm²');
    s().updateItem(area, 'quantity', 40);
    s().updateItem(area, 'normUnitPrice', 30);
    await act(async () => commit(item(area), colOf('tarief'), 'B'));
    expect(item(area)).toMatchObject({ normUnitPrice: 30, normQuantity: null, total: 1200 });
  });

  it('prijzen schalen schaalt het eigen uurloon mee', async () => {
    await typeTarief('70');
    act(() => s().scaleAllPrices(1.1));
    expect(item(line).labourRate).toBe(77);
    expect(item(line).total).toBeCloseTo(385);
  });
});

describe('WP-Calc-import', () => {
  beforeEach(() => { mdb.tables = {}; });
  const row = (recnr: number, f: Record<string, unknown>) => ({ recnr, docnr: 1, groep: 1, paragraaf: 0, volgnr: recnr, tabs: 1, rectype: 0,
    omschrijving: `r${recnr}`, eenheid: 'm2', aantal: 10, prijs: 0, norm: 0.5, ...f });

  it('houdt een afwijkend tarief van de regel, en alleen dat', () => {
    mdb.tables = {
      tarieven: [{ tariefgroep: 'A', tarief: 64 }, { tariefgroep: 'D', tarief: 90 }],
      data: [
        { recnr: 1, docnr: 1, groep: 1, paragraaf: 0, volgnr: 0, tabs: 0, rectype: 8, omschrijving: 'H' },
        row(2, { tariefgroep: 'A', tarief: 64, kosteneh: 32 }),
        row(3, { tariefgroep: 'A', tarief: 70, kosteneh: 35 }),
        row(4, { tariefgroep: 'D', tarief: 0, kosteneh: 45 }),
      ],
    };
    const { schedule, items } = importWpCalcFile(new ArrayBuffer(8));
    const lines = items.filter((i) => i.rowType === 'regel');
    expect(lines.map((l) => [l.tariefGroep, l.labourRate])).toEqual([['A', null], ['A', 70], [null, 90]]);
    // Na herberekening blijft elk regelbedrag gelijk aan aantal × kosteneh uit WP-Calc.
    const calc = recalculateItems(items, { ...RATES, ...(schedule.tarieven ?? {}) }).filter((i) => i.rowType === 'regel');
    expect(calc.map((l) => l.total)).toEqual([320, 350, 450]);
    expect(regelHours(calc[2])).toBe(5);
  });
});

describe('kopiëren', () => {
  it('neemt een eigen uurloon als getal mee, anders de groep', async () => {
    const { getGridCellDisplayValue } = await import('@/services/clipboard/excelClipboard');
    expect(getGridCellDisplayValue(regel({ labourRate: 70, tariefGroep: 'A' }), 'tarief')).toBe('70.00');
    expect(getGridCellDisplayValue(regel({ tariefGroep: 'B' }), 'tarief')).toBe('B');
  });
});
