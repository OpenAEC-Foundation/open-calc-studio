/**
 * UI-2 Prijs = uurloon (#173): op een regel die met een uurloon rekent en geen
 * eigen prijs heeft, toont Prijs het uurloon en is een getypt bedrag een eigen
 * uurloon. Een regel met prijs én uurloon en UI-1 blijven zoals ze waren.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/appStore';
import { useGridEditing } from '@/components/grid/useGridEditing';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { GridCell } from '@/components/grid/GridCell';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { priceAddsToRate, priceIsHourlyRate, regelParts } from '@/services/calculation/regelParts';
import type { CostItem } from '@/types/costModel';
import { askHourLine, convertToHourLine, withHourLineEdit } from '@/components/grid/hourLineChoice';
import i18next from '@/i18n/config';
import { useGridNavigation } from '@/components/grid/useGridNavigation';
import { missingHoursPerUnit } from '@/services/calculation/hourLine';
import { getGridCellNumber, summarizeCellSelection } from '@/services/grid/cellValue';
import { getGridCellDisplayValue } from '@/services/clipboard/excelClipboard';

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

/** Een cel van de regel: tekst, uitleg en of het linkicoon (Prijs = uurloon) er staat. */
async function cellOf(key: string, id = line): Promise<{ text: string; title: string; rateLink: boolean }> {
  const cellNode = document.createElement('div'); document.body.append(cellNode);
  const cellRoot = createRoot(cellNode);
  const column = columns()[colOf(key)];
  await act(async () => cellRoot.render(
    <GridCell item={item(id)} column={column} colWidth={70} rowIndex={0} isActive={false} hideTotal={false} />,
  ));
  const cell = cellNode.querySelector('[title]') ?? cellNode.firstElementChild!;
  const out = {
    text: cellNode.textContent ?? '',
    title: cell.getAttribute('title') ?? '',
    rateLink: !!cellNode.querySelector('.grid-rate-link-icon'),
  };
  await act(async () => cellRoot.unmount()); cellNode.remove();
  return out;
}
const priceCell = () => cellOf('normUnitPrice');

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
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); });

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
    // Het kettinkje: dit bedrag komt uit Uurloon.
    expect(cell.rateLink).toBe(true);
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
    expect(cell.rateLink).toBe(false);
    expect(cell.title).toContain('is added on top of this price');
    await act(async () => commit(item(line), colOf('normUnitPrice'), '6'));
    expect(item(line).normUnitPrice).toBe(6);
    expect(item(line).tariefGroep).toBe('A');
  });
});

describe('UI-2 labour with a wage but no Per unit (#173)', () => {
  /** Een regel van 10 eenheden met prijs 5 en zonder Per eenheid. */
  function lineWith(unit: string, resourceType: string | null, group: 'A' | null = null): string {
    const id = s().addRegel(item(line).parentId!)!;
    if (resourceType) s().updateItem(id, 'resourceType', resourceType);
    s().updateItem(id, 'quantity', 10);
    // Eerst de prijs: uur + arbeid zonder prijs krijgt anders vanzelf groep A en norm 1.
    s().updateItem(id, 'normUnitPrice', 5);
    s().updateItem(id, 'unit', unit);
    if (group) s().updateItem(id, 'tariefGroep', group);
    useAppStore.setState({ undoStack: [], redoStack: [] });
    return id;
  }

  it('materiaal in hours with group A stays as it was: the wage does not count', async () => {
    const id = lineWith('uur', 'materiaal');
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => commit(item(id), colOf('tarief'), 'A'));
    expect(ask).not.toHaveBeenCalled();
    expect(item(id).tariefGroep).toBe('A');
    expect(item(id).normQuantity ?? null).toBeNull();
    expect(regelParts(item(id)).total).toBe(50);
  });

  it('Type to Arbeid asks first; yes makes it 1 hour per hour with the wage as the price', async () => {
    const id = lineWith('uur', 'materiaal', 'A');
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => commit(item(id), colOf('resourceType'), 'arbeid'));
    expect(ask).toHaveBeenCalledOnce();
    expect(ask.mock.calls[0][0]).toContain('Per unit');
    const it = item(id);
    expect(it.resourceType).toBe('arbeid');
    expect(it.normQuantity).toBe(1);
    expect(it.normUnitPrice ?? null).toBeNull();
    expect(regelParts(it).total).toBeCloseTo(10 * groupA());
    expect(priceIsHourlyRate(it)).toBe(true);
    expect(s().undoStack).toHaveLength(1);
  });

  it('no keeps the line as it was, without an undo step', async () => {
    const id = lineWith('uur', 'materiaal', 'A');
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await act(async () => commit(item(id), colOf('resourceType'), 'arbeid'));
    expect(item(id).resourceType).toBe('materiaal');
    expect(item(id).normUnitPrice).toBe(5);
    expect(s().undoStack).toHaveLength(0);
  });

  it('the other order: a wage on a labour line in hours with a price also asks first', async () => {
    const id = lineWith('uur', 'arbeid');
    // Uur + arbeid met een prijs krijgt geen groep vanzelf.
    expect(item(id).tariefGroep ?? null).toBeNull();
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => commit(item(id), colOf('tarief'), '50'));
    expect(ask).toHaveBeenCalledOnce();
    expect(item(id).labourRate).toBe(50);
    expect(item(id).normQuantity).toBe(1);
    expect(regelParts(item(id)).total).toBe(500);
  });

  it('unit to uur on a labour line with a wage asks too', async () => {
    const id = lineWith('m2', 'arbeid', 'A');
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => commit(item(id), colOf('unit'), 'uur'));
    expect(ask).toHaveBeenCalledOnce();
    expect(item(id).normQuantity).toBe(1);
    expect(regelParts(item(id)).total).toBeCloseTo(10 * groupA());
  });

  it('in m² the hours cannot be guessed: Per unit stays empty, its tooltip says what is missing, the amount stays', async () => {
    const id = lineWith('m2', 'arbeid', 'A');
    expect(regelParts(item(id)).total).toBe(50);
    const cell = await cellOf('productienorm', id);
    expect(cell.text).toBe('');
    expect(cell.title).toContain('Fill in how many hours per');
  });
});

describe('UI-2 hour line: the paths Fable found (#173)', () => {
  /** Regel van 10 eenheden; eerst prijs/loon, dan eenheid, zoals in lineWith. */
  function mk(fields: Partial<Omit<CostItem, 'unit'>> & { unit?: string }): string {
    const id = s().addRegel(item(line).parentId!)!;
    const { unit, tariefGroep, labourRate, ...rest } = fields;
    s().updateItem(id, 'quantity', 10);
    for (const [k, v] of Object.entries(rest)) s().updateItem(id, k, v as never);
    if (unit) s().updateItem(id, 'unit', unit);
    if (labourRate != null) s().updateItem(id, 'labourRate', labourRate);
    if (tariefGroep) s().updateItem(id, 'tariefGroep', tariefGroep);
    useAppStore.setState({ undoStack: [], redoStack: [] });
    return id;
  }

  it('declining on the wage path changes nothing', async () => {
    const id = mk({ resourceType: 'arbeid', normUnitPrice: 5, unit: 'uur' });
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await act(async () => commit(item(id), colOf('tarief'), '50'));
    expect(item(id).labourRate ?? null).toBeNull();
    expect(item(id).normUnitPrice).toBe(5);
    expect(s().undoStack).toHaveLength(0);
  });

  it('declining on the unit path keeps the unit', async () => {
    const id = mk({ resourceType: 'arbeid', normUnitPrice: 5, unit: 'm2', tariefGroep: 'A' });
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await act(async () => commit(item(id), colOf('unit'), 'uur'));
    expect(item(id).unit).toBe('m2');
    expect(item(id).normUnitPrice).toBe(5);
  });

  it('undo brings the price back in one step', async () => {
    // In act(): anders werkt de grid-hook nog met de regels van vóór deze regel (undo-snapshot).
    let id = '';
    await act(async () => { id = mk({ resourceType: 'materiaal', normUnitPrice: 5, unit: 'uur', tariefGroep: 'A' }); });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => commit(item(id), colOf('resourceType'), 'arbeid'));
    expect(item(id).normQuantity).toBe(1);
    const back = s().undo();
    if (back) s().setItems(back);
    expect(item(id).normUnitPrice).toBe(5);
    expect(item(id).resourceType).toBe('materiaal');
    expect(item(id).normQuantity ?? null).toBeNull();
  });

  it('a line with only a labour amount asks too, and loses it only after yes', async () => {
    const id = mk({ resourceType: 'materiaal', laborPrice: 7, unit: 'uur', tariefGroep: 'A' });
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => commit(item(id), colOf('resourceType'), 'arbeid'));
    expect(ask).toHaveBeenCalledOnce();
    expect(item(id).laborPrice).toBe(groupA());
    expect(item(id).normQuantity).toBe(1);
  });

  it('the double-click path (askHourLine + convertToHourLine) asks and converts the same way', () => {
    const id = mk({ resourceType: 'materiaal', normUnitPrice: 5, unit: 'uur', tariefGroep: 'A' });
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const choice = askHourLine(item(id), withHourLineEdit(item(id), 'resource-select', 'arbeid'), s().schedule);
    expect(choice).toBe('convert');
    expect(ask).toHaveBeenCalledOnce();
    s().updateItem(id, 'resourceType', 'arbeid');
    convertToHourLine(id);
    expect(item(id).normQuantity).toBe(1);
    expect(item(id).normUnitPrice ?? null).toBeNull();
    expect(regelParts(item(id)).total).toBeCloseTo(10 * groupA());
  });

  it('outside the grid (panel, assistant, MCP) a wage never drops a price silently', () => {
    const id = mk({ resourceType: 'arbeid', normUnitPrice: 5, unit: 'uur' });
    s().updateItem(id, 'labourRate', 50);
    expect(item(id).normUnitPrice).toBe(5);
    expect(item(id).normQuantity ?? null).toBeNull();
  });

  it('without a price the store still makes it an hour line by itself', () => {
    const id = mk({ resourceType: 'arbeid', unit: 'm2' });
    s().updateItem(id, 'labourRate', 50);
    s().updateItem(id, 'unit', 'uur');
    expect(item(id).normQuantity).toBe(1);
    // Een eigen uurloon krijgt er geen groep A bij.
    expect(item(id).tariefGroep ?? null).toBeNull();
    expect(regelParts(item(id)).total).toBe(500);
  });

  it('an imported hour unit ("uren") works like uur', () => {
    const id = mk({ resourceType: 'arbeid', unit: 'uren' });
    expect(item(id).tariefGroep).toBe('A');
    expect(item(id).normQuantity).toBe(1);
  });
});

describe('UI-2 copy and selection sum take the wage the Price cell shows (#173)', () => {
  const rates = () => effectiveTarieven(s().schedule);

  it('copying gives the wage; without the UI-2 rates it stays the stored price', () => {
    expect(getGridCellNumber(item(line), 'normUnitPrice', undefined, undefined, rates())).toBe(groupA());
    expect(getGridCellNumber(item(line), 'normUnitPrice')).toBeNull();
    expect(getGridCellDisplayValue(item(line), 'normUnitPrice', undefined, rates())).toContain(String(groupA()));
    expect(getGridCellDisplayValue(item(line), 'normUnitPrice')).not.toContain(String(groupA()));
  });

  it('the selection sum counts the wage once', () => {
    const col = colOf('normUnitPrice');
    const sum = summarizeCellSelection([item(line)], columns(), { row: 0, col }, { row: 0, col }, undefined, undefined, rates());
    expect(sum.count).toBe(1);
    expect(sum.sum).toBe(groupA());
    expect(sum.currency).toBe(true);
  });

  it('an own wage is copied as the own wage', () => {
    s().updateItem(line, 'labourRate', 71.5);
    expect(getGridCellNumber(item(line), 'normUnitPrice', undefined, undefined, rates())).toBe(71.5);
  });

  it('a line with a price and a wage keeps its price', () => {
    s().updateItem(line, 'normUnitPrice', 5);
    expect(getGridCellNumber(item(line), 'normUnitPrice', undefined, undefined, rates())).toBe(5);
  });
});

describe('UI-2: the second review (#173)', () => {
  /** Regel van 10 eenheden; eerst prijs/norm, dan eenheid, dan uurloon. */
  function fresh(fields: Partial<Omit<CostItem, 'unit'>> & { unit?: string }): string {
    const id = s().addRegel(item(line).parentId!)!;
    const { unit, tariefGroep, labourRate, ...rest } = fields;
    s().updateItem(id, 'quantity', 10);
    for (const [k, v] of Object.entries(rest)) s().updateItem(id, k, v as never);
    if (unit) s().updateItem(id, 'unit', unit);
    if (labourRate != null) s().updateItem(id, 'labourRate', labourRate);
    if (tariefGroep) s().updateItem(id, 'tariefGroep', tariefGroep);
    useAppStore.setState({ undoStack: [], redoStack: [] });
    return id;
  }
  let navKeyDown: (e: React.KeyboardEvent) => void = () => {};
  function NavHarness() {
    const rows = s().getGridRows();
    navKeyDown = useGridNavigation(rows.length, rows).handleKeyDown;
    return null;
  }
  const del = { key: 'Delete', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, preventDefault() {} } as React.KeyboardEvent;

  it('a wage on a line without a Type but with a price: yes makes it labour and an hour line', async () => {
    const id = fresh({ normUnitPrice: 45, unit: 'uur' });
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => root.render(<EditHarness />));
    await act(async () => commit(item(id), colOf('tarief'), 'A'));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(item(id).resourceType).toBe('arbeid');
    expect(item(id).normQuantity).toBe(1);
    expect(item(id).normUnitPrice ?? null).toBeNull();
    expect(regelParts(item(id)).total).toBe(10 * groupA());
    expect(s().undoStack).toHaveLength(1);
  });

  it('a negative price (a credit) is not dropped without asking', async () => {
    const id = fresh({ resourceType: 'arbeid', normUnitPrice: -10, unit: 'm2', tariefGroep: 'A' });
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await act(async () => root.render(<EditHarness />));
    await act(async () => commit(item(id), colOf('unit'), 'uur'));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(item(id).unit).toBe('m2');
    expect(item(id).normUnitPrice).toBe(-10);
  });

  it('without a unit the Per unit tooltip does not ask for hours per nothing', () => {
    const base = { rowType: 'regel', resourceType: 'arbeid', tariefGroep: 'A', labourRate: null, normQuantity: null } as const;
    expect(missingHoursPerUnit({ ...base, unit: '' as CostItem['unit'] })).toBe(false);
    expect(missingHoursPerUnit({ ...base, unit: 'm²' as CostItem['unit'] })).toBe(true);
  });

  it('retyping the shown amount of a group rate with more decimals keeps the group', async () => {
    useAppStore.setState({ schedule: { ...s().schedule, tarieven: { A: 45.555, B: 43, C: 82 } } });
    await act(async () => root.render(<EditHarness />));
    await act(async () => commit(item(line), colOf('normUnitPrice'), '45.56'));
    expect(item(line).tariefGroep).toBe('A');
    expect(item(line).labourRate ?? null).toBeNull();
    expect(s().undoStack).toHaveLength(0);
  });

  it('the #173 example: 10 m² × 0.5 h/m² × wage; typing in Price sets the wage', async () => {
    const id = fresh({ resourceType: 'arbeid', normQuantity: 0.5, unit: 'm2', tariefGroep: 'A' });
    expect(priceIsHourlyRate(item(id))).toBe(true);
    expect((await cellOf('normUnitPrice', id)).text).toContain(String(groupA()));
    expect(regelParts(item(id)).total).toBeCloseTo(10 * 0.5 * groupA());
    await act(async () => root.render(<EditHarness />));
    await act(async () => commit(item(id), colOf('normUnitPrice'), '50'));
    expect(item(id).labourRate).toBe(50);
    expect(item(id).normUnitPrice ?? null).toBeNull();
    expect(regelParts(item(id)).total).toBeCloseTo(250);
  });

  it('a price plus a wage: the labour (hours × wage) comes on top of the price, as the tooltip says', () => {
    const id = fresh({ resourceType: 'arbeid', normQuantity: 0.5, normUnitPrice: 5, unit: 'm2', tariefGroep: 'A' });
    expect(priceAddsToRate(item(id))).toBe(true);
    expect(regelParts(item(id)).total).toBeCloseTo(10 * (5 + 0.5 * groupA()));
  });

  it('Delete on Price removes the own wage first, then the group, in one undo step', async () => {
    const id = fresh({ resourceType: 'arbeid', normQuantity: 0.5, unit: 'm2', labourRate: 50 });
    s().setActiveCell(s().getGridRows().findIndex((r) => r.id === id), colOf('normUnitPrice'), id);
    await act(async () => root.render(<NavHarness />));
    await act(async () => navKeyDown(del));
    expect(item(id).labourRate ?? null).toBeNull();
    expect(item(id).normUnitPrice ?? null).toBeNull();
    expect(s().undoStack).toHaveLength(1);
  });
});

describe('UI-1 is unchanged', () => {
  it('Price is the resource price there, also on a line with a wage', async () => {
    s().setGridView('st');
    expect((await priceCell()).rateLink).toBe(false);
    await act(async () => root.render(<EditHarness />));
    await act(async () => commit(item(line), colOf('normUnitPrice'), '7'));
    expect(item(line).normUnitPrice).toBe(7);
    expect(item(line).tariefGroep).toBe('A');
    expect(item(line).labourRate ?? null).toBeNull();
  });

  it('Type to Arbeid on a priced line with a wage asks nothing and changes nothing else', async () => {
    s().setGridView('st');
    await act(async () => root.render(<EditHarness />));
    const id = s().addRegel(item(line).parentId!)!;
    s().updateItem(id, 'resourceType', 'materiaal');
    s().updateItem(id, 'unit', 'uur');
    s().updateItem(id, 'normUnitPrice', 5);
    s().updateItem(id, 'tariefGroep', 'A');
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await act(async () => commit(item(id), colOf('resourceType'), 'arbeid'));
    expect(ask).not.toHaveBeenCalled();
    expect(item(id).normUnitPrice).toBe(5);
    expect(item(id).normQuantity ?? null).toBeNull();
  });
});
