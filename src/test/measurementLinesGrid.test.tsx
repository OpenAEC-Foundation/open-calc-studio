// Issue #96: in UI-1 staan de meetregels als tabelletje direct onder de post.
// Een vak bewerken zet de hoeveelheid van de post; inklappen verbergt ze;
// zelf een hoeveelheid typen vraagt eerst of de regels weg mogen.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CostGrid } from '@/components/grid/CostGrid';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { useAppStore } from '@/state/appStore';
import { freshEstimate } from './commandsHelper';
import { newMeasurementLine } from '@/services/measurement/measurementLines';
import type { CostItem } from '@/types/costModel';
import i18next from '@/i18n/config';
import { useGridEditing } from '@/components/grid/useGridEditing';

function mkItem(partial: Partial<CostItem> & { id: string }): CostItem {
  return {
    parentId: null, sortOrder: 0, code: '', description: '', unit: 'st', quantity: null,
    materialPrice: null, laborPrice: null, unitPrice: 0, total: 0, isCollapsed: false, depth: 0,
    notes: '', ifcGuid: '', rowType: 'regel', staartPercentage: null, nr: '',
    normQuantity: null, normFactor: null, normDivisor: null, normUnitPrice: null,
    resourceType: null, resourceLibraryId: null, verrekenbaar: null, tariefGroep: null,
    ...partial,
  } as CostItem;
}

let node: HTMLDivElement, root: Root;
const s = () => useAppStore.getState();
const post = () => s().items.find((i) => i.id === 'p')!;

/** Typ in een invoervak zoals een gebruiker: focus, waarde, blur. */
async function type(el: HTMLInputElement, value: string) {
  await act(async () => { el.focus(); });
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { el.blur(); });
}

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await i18next.changeLanguage('en');
  freshEstimate();
  useAppStore.setState({
    gridView: 'st',
    viewportHeight: 800,
    scrollTop: 0,
    showHoeveelheid: true,
    hiddenColumns: {},
    isEditing: false,
    schedule: { ...s().schedule, branchesEnabled: false },
    items: [
      mkItem({ id: 'h1', rowType: 'chapter', description: 'Fachadas', sortOrder: 0 }),
      mkItem({
        id: 'p', parentId: 'h1', depth: 1, rowType: 'begrotingspost', description: 'Fábrica', unit: 'm²', quantity: 30, sortOrder: 0,
        measurementLines: [newMeasurementLine({ id: 'l1', description: 'Fachada norte', count: 1, length: 10, height: 3 })],
      }),
    ],
  } as never);
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(<CostGrid />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const block = () => node.querySelector<HTMLElement>('[data-measurement-for="p"]');
const cell = (line: string, field: string) => node.querySelector<HTMLInputElement>(`[data-ml="p:${line}:${field}"]`)!;

describe('meetregels in het grid', () => {
  it('staan als tabelletje onder de post, met de som', () => {
    expect(block()).not.toBeNull();
    expect(cell('l1', 'description').value).toBe('Fachada norte');
    expect(block()!.querySelector('.measurement-sum')!.textContent).toBe('30.00');
  });

  it('Parcial per regel, Subtotal alleen op een tussentotaalregel; aantal zonder decimalen', async () => {
    await act(async () => {
      s().setMeasurementLines('p', [
        newMeasurementLine({ id: 'l1', description: 'Norte', count: 1, length: 10, height: 3 }),
        newMeasurementLine({ id: 'l2', description: 'Sur', count: 1, length: 10, height: 3 }),
        newMeasurementLine({ id: 'st', description: 'Fachadas', subtotal: 'partial' }),
        newMeasurementLine({ id: 'l3', description: 'Puerta', count: -1, length: 0.9, height: 2.1 }),
      ]);
    });
    const values = (id: string) => [...cell(id, 'description').closest('.measurement-row')!.querySelectorAll('.measurement-value')].map((e) => e.textContent);
    expect(values('l1')).toEqual(['30.00', '']);
    expect(values('st')).toEqual(['', '60.00']);
    expect(values('l3')).toEqual(['-1.89', '']);
    expect(cell('l1', 'count').value).toBe('1');
    expect(block()!.querySelector('.measurement-sum')!.textContent).toBe('58.11');
  });

  it('Ctrl+Z in een vak legt het vak vast en draait het dan terug', async () => {
    const el = cell('l1', 'count');
    await act(async () => { el.focus(); });
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(el, '3'); el.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })); });
    expect(post().measurementLines![0].count).toBe(1);
    expect(post().quantity).toBe(30);
  });

  it('toetsen met Ctrl uit een meetregel bereiken de grid niet (Ctrl+Delete wiste de hoeveelheid)', async () => {
    const qtyCol = getColumnsForView('st', false).findIndex((c) => c.key === 'quantity');
    await act(async () => { s().setActiveCell(1, qtyCol, 'p'); });
    const copy = vi.spyOn(s(), 'copyItems');
    const el = cell('l1', 'description');
    await act(async () => { el.focus(); });
    for (const key of ['Delete', 'c', 'ArrowRight', 'Home']) {
      await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true })); });
    }
    expect(post().quantity).toBe(30);
    expect(post().measurementLines).toHaveLength(1);
    expect(s().activeCol).toBe(qtyCol);
    expect(s().isEditing).toBe(false);
    expect(copy).not.toHaveBeenCalled();
  });

  it('Ctrl+Shift+Z in een vak doet opnieuw', async () => {
    await type(cell('l1', 'count'), '2');
    expect(post().quantity).toBe(60);
    await act(async () => { s().setItems(s().undo()!); });
    expect(post().quantity).toBe(30);
    const el = cell('l1', 'count');
    await act(async () => { el.focus(); });
    await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Z', ctrlKey: true, shiftKey: true, bubbles: true })); });
    expect(post().quantity).toBe(60);
  });

  it('Delete op de hoeveelheid van een post met meetregels vraagt eerst', async () => {
    const qtyCol = getColumnsForView('st', false).findIndex((c) => c.key === 'quantity');
    await act(async () => { s().setActiveCell(1, qtyCol, 'p'); });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const grid = node.querySelector<HTMLElement>('.cost-grid')!;
    await act(async () => { grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); });
    expect(confirm).toHaveBeenCalledOnce();
    expect(post().quantity).toBe(30);
    expect(post().measurementLines).toHaveLength(1);
  });

  it('een vak wijzigen zet de hoeveelheid van de post', async () => {
    await type(cell('l1', 'count'), '2');
    expect(post().quantity).toBe(60);
    expect(post().measurementLines![0].count).toBe(2);
  });

  it('een formule wordt bewaard naast de uitkomst', async () => {
    await type(cell('l1', 'length'), '=4*2,5');
    expect(post().measurementLines![0]).toMatchObject({ length: 10, formulas: { length: '=4*2,5' } });
  });

  it('+ Line voegt een regel toe; Esc zet een vak terug', async () => {
    const add = block()!.querySelector<HTMLButtonElement>('.measurement-add')!;
    await act(async () => { add.click(); });
    expect(post().measurementLines).toHaveLength(2);
    // The new line gets focus one frame later. Wait for it, otherwise that focus
    // can land between typing and Esc on a slow machine and save the typed value.
    await act(async () => { await new Promise((r) => requestAnimationFrame(() => r(undefined))); });
    const added = post().measurementLines![1].id;
    expect(document.activeElement).toBe(cell(added, 'description'));

    const el = cell('l1', 'count');
    await act(async () => { el.focus(); });
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(el, '9'); el.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(post().measurementLines![0].count).toBe(1);
  });

  it('inklappen van de post verbergt de regels', async () => {
    await act(async () => { s().toggleCollapse('p'); });
    expect(block()).toBeNull();
  });

  it('staan ook in UI-2 en Eenvoudig onder de post', async () => {
    for (const view of ['wpcalc', 'simple']) {
      await act(async () => { useAppStore.setState({ gridView: view } as never); });
      expect(block(), view).not.toBeNull();
      expect(cell('l1', 'description').value).toBe('Fachada norte');
    }
  });

  it('Σ staat één keer op de post, bij het aantal; niet ook onder Hoeveelheid of Uren', async () => {
    const sigmas = () => node.querySelectorAll('.grid-measurement-origin').length;
    for (const view of ['st', 'wpcalc', 'simple', 'inschrijfstaat']) {
      await act(async () => { useAppStore.setState({ gridView: view } as never); });
      expect(sigmas(), view).toBe(1);
    }
  });

  it('hoeveelheid ≠ som: waarschuwing, en één klik neemt de som over', async () => {
    expect(block()!.querySelector('.measurement-mismatch')).toBeNull();
    await act(async () => {
      useAppStore.setState({ items: s().items.map((i) => (i.id === 'p' ? { ...i, quantity: 31 } : i)) } as never);
    });
    const warn = block()!.querySelector<HTMLButtonElement>('.measurement-mismatch')!;
    expect(warn.textContent).toContain('31.00 ≠ 30.00');
    expect(warn.title).toContain('31.00');
    expect(warn.title).toContain('30.00');
    await act(async () => { warn.click(); });
    expect(post().quantity).toBe(30);
    expect(post().measurementLines).toHaveLength(1);
    expect(block()!.querySelector('.measurement-mismatch')).toBeNull();
  });

  it('eigen chevron klapt alleen de meetregels in; de middelen blijven staan', async () => {
    await act(async () => {
      useAppStore.setState({
        items: [...s().items, mkItem({ id: 'r', parentId: 'p', depth: 2, description: 'Ladrillo', quantity: 30, sortOrder: 0 })],
      } as never);
    });
    const toggle = () => block()!.querySelector<HTMLButtonElement>('.measurement-toggle')!;
    expect(toggle().getAttribute('aria-expanded')).toBe('true');

    await act(async () => { toggle().click(); });
    expect(post().measurementLinesCollapsed).toBe(true);
    expect(post().isCollapsed).toBe(false);
    expect(node.querySelector('[data-ml="p:l1:description"]')).toBeNull();
    expect(block()!.querySelector('.measurement-summary')!.textContent).toContain('Measurement lines: 1');
    expect(block()!.querySelector('.measurement-sum')!.textContent).toBe('30.00');
    expect(node.textContent).toContain('Ladrillo');

    await act(async () => { toggle().click(); });
    expect(post().measurementLinesCollapsed).toBe(false);
    expect(cell('l1', 'description').value).toBe('Fachada norte');
  });
});

/** commitEdit uit de echte hook, via een klein component. */
async function gridEditing() {
  const ref: { commitEdit?: ReturnType<typeof useGridEditing>['commitEdit'] } = {};
  const Probe = () => { ref.commitEdit = useGridEditing().commitEdit; return null; };
  const host = document.createElement('div');
  await act(async () => createRoot(host).render(<Probe />));
  return ref;
}

describe('zelf een hoeveelheid typen', () => {
  const qtyCol = getColumnsForView('st', false).findIndex((c) => c.key === 'quantity');

  it('vraagt eerst; nee laat alles staan, ja haalt de regels weg', async () => {
    const ed = await gridEditing();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await act(async () => { ed.commitEdit!(post(), qtyCol, '50'); });
    expect(confirm).toHaveBeenCalledOnce();
    expect(post().quantity).toBe(30);
    expect(post().measurementLines).toHaveLength(1);

    confirm.mockReturnValue(true);
    await act(async () => { ed.commitEdit!(post(), qtyCol, '50'); });
    expect(post().quantity).toBe(50);
    expect(post().measurementLines).toBeUndefined();
  });

  it('dezelfde hoeveelheid typen vraagt niets', async () => {
    const ed = await gridEditing();
    const confirm = vi.spyOn(window, 'confirm');
    await act(async () => { ed.commitEdit!(post(), qtyCol, '30'); });
    expect(confirm).not.toHaveBeenCalled();
    expect(post().measurementLines).toHaveLength(1);
  });
});

/** Plak tekst in een vak zoals vanuit Excel: een paste-event met clipboardData. */
async function paste(el: HTMLInputElement, text: string): Promise<Event> {
  await act(async () => { el.focus(); });
  const Ctor = typeof ClipboardEvent === 'function' ? ClipboardEvent : Event;
  const ev = new Ctor('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', { value: { getData: (type: string) => (type === 'text/plain' ? text : '') } });
  await act(async () => { el.dispatchEvent(ev); });
  return ev;
}

const rows = () => post().measurementLines!.map((l) => [l.description, l.count, l.length, l.width, l.height]);

describe('meetregels plakken uit Excel', () => {
  beforeEach(async () => { await act(async () => { await i18next.changeLanguage('nl'); }); });

  it('een blok van 3×5 vanaf Omschrijving wordt drie regels; de hoeveelheid volgt de som', async () => {
    const ev = await paste(cell('l1', 'description'), 'Noord\t2\t10\t\t3\r\nZuid\t1\t8,5\t\t3\r\nSparing\t-1\t2\t\t1,2\r\n');
    expect(ev.defaultPrevented).toBe(true);
    expect(rows()).toEqual([
      ['Noord', 2, 10, null, 3],
      ['Zuid', 1, 8.5, null, 3],
      ['Sparing', -1, 2, null, 1.2],
    ]);
    expect(post().measurementLines![0].id).toBe('l1');
    expect(post().quantity).toBe(83.1);
  });

  it('vanaf Aantal begint het blok bij Aantal; andere vakken van de regel blijven staan', async () => {
    const el = cell('l1', 'count');
    // Half getypt in het vak: het plakken wint, het vak schrijft bij verlaten niets terug.
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { el.focus(); setter.call(el, '99'); el.dispatchEvent(new Event('input', { bubbles: true })); });
    const undoBefore = s().undoStack.length;
    await paste(el, '4\t5\n6\t7');
    // Precies één undo-stap, het plakken: het vak heeft zijn "99" niet eerst vastgelegd.
    expect(s().undoStack.length).toBe(undoBefore + 1);
    expect(s().undoStack[s().undoStack.length - 1].description).toBe(i18next.t('grid:measurement.pasteUndo'));
    // Daarna staat de focus weer in het startvak, met de geplakte waarde.
    await act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });
    expect(document.activeElement).toBe(cell('l1', 'count'));
    expect(cell('l1', 'count').value).toBe('4');
    await act(async () => { cell('l1', 'count').blur(); });
    expect(s().undoStack.length).toBe(undoBefore + 1);
    expect(rows()).toEqual([
      ['Fachada norte', 4, 5, null, 3],
      ['', 6, 7, null, null],
    ]);
    expect(post().quantity).toBe(102);
  });

  it('overschrijft regels vanaf de cursor en vult aan', async () => {
    await act(async () => {
      s().setMeasurementLines('p', [
        newMeasurementLine({ id: 'l1', description: 'A', count: 1 }),
        newMeasurementLine({ id: 'l2', description: 'B', count: 1 }),
      ]);
    });
    await paste(cell('l2', 'description'), 'B2\t2\nC\t3\nD\t4');
    expect(rows()).toEqual([
      ['A', 1, null, null, null],
      ['B2', 2, null, null, null],
      ['C', 3, null, null, null],
      ['D', 4, null, null, null],
    ]);
    expect(post().measurementLines!.slice(0, 2).map((l) => l.id)).toEqual(['l1', 'l2']);
    expect(post().quantity).toBe(10);
  });

  it('leest komma-decimalen en duizendtallen; een formule blijft formule', async () => {
    await paste(cell('l1', 'count'), '1\t1.234,5\t2,5\t=2*1,5');
    expect(rows()[0]).toEqual(['Fachada norte', 1, 1234.5, 2.5, 3]);
    expect(post().measurementLines![0].formulas).toEqual({ height: '=2*1,5' });
  });

  it('een ongeldige cel blijft leeg, de rest wordt geplakt; een melding in het tabelletje noemt de regels', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    await paste(cell('l1', 'description'), 'A\tveel\t2\nB\t3\t4 m\nC\t1\t€ 5\t\t\t9');
    expect(rows()).toEqual([
      ['A', null, 2, null, 3],
      ['B', 3, 4, null, null],
      ['C', 1, null, null, null],
    ]);
    expect(alert).not.toHaveBeenCalled();
    const notice = () => block()!.querySelector<HTMLElement>('.measurement-notice');
    expect(notice()!.textContent).toContain('regels 1, 3');
    expect(notice()!.textContent).toContain('Eenheid weggelaten: regels 2');
    expect(notice()!.textContent).toContain('Kolommen na Hoogte');
    await act(async () => { notice()!.querySelector<HTMLButtonElement>('button')!.click(); });
    expect(notice()).toBeNull();
  });

  it('Ctrl+Z na plakken haalt ook de melding weg', async () => {
    await paste(cell('l1', 'count'), 'veel\t2\n3\t4');
    expect(block()!.querySelector('.measurement-notice')).not.toBeNull();
    await act(async () => { s().setItems(s().undo()!); });
    expect(rows()).toEqual([['Fachada norte', 1, 10, null, 3]]);
    expect(block()!.querySelector('.measurement-notice')).toBeNull();
  });

  it('plakken op een tussentotaal begint op de regel erna, en daar staat dan de focus', async () => {
    await act(async () => {
      s().setMeasurementLines('p', [
        newMeasurementLine({ id: 's', subtotal: 'partial' }),
        newMeasurementLine({ id: 'l2', description: 'B', count: 1 }),
      ]);
    });
    await paste(cell('s', 'description'), 'X\t2\nY\t3');
    expect(post().measurementLines!.map((l) => [l.id === 's' ? 's' : l.description, l.count])).toEqual([['s', null], ['X', 2], ['Y', 3]]);
    await act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });
    expect(document.activeElement).toBe(cell('l2', 'description'));
  });

  it('de melding verdwijnt bij de volgende wijziging; de undo-stap heet plakken', async () => {
    await paste(cell('l1', 'count'), 'veel\t2\n3\t4');
    expect(s().undoStack[s().undoStack.length - 1]?.description).toBe(i18next.t('grid:measurement.pasteUndo'));
    expect(block()!.querySelector('.measurement-notice')).not.toBeNull();
    await type(cell('l1', 'count'), '5');
    expect(block()!.querySelector('.measurement-notice')).toBeNull();
  });

  it('decimalen volgen het blok: "1,250" naast "2,5" is 1,25, ook met de app in het Engels', async () => {
    await act(async () => { await i18next.changeLanguage('en'); });
    await paste(cell('l1', 'count'), '1\t1,250\t2,5');
    expect(rows()[0]).toEqual(['Fachada norte', 1, 1.25, 2.5, 3]);
    expect(block()!.querySelector('.measurement-notice')).toBeNull();
  });

  it('het hele plakken is één undo-stap', async () => {
    await paste(cell('l1', 'description'), 'A\t2\nB\t3\nC\t4');
    expect(post().measurementLines).toHaveLength(3);
    await act(async () => { s().setItems(s().undo()!); });
    expect(rows()).toEqual([['Fachada norte', 1, 10, null, 3]]);
    expect(post().quantity).toBe(30);
  });

  it('één waarde plakt de browser gewoon in het vak (ook met het regeleinde van één Excel-cel)', async () => {
    for (const text of ['7', '7\r\n']) {
      const ev = await paste(cell('l1', 'count'), text);
      expect(ev.defaultPrevented).toBe(false);
    }
    expect(rows()).toEqual([['Fachada norte', 1, 10, null, 3]]);
  });

  it('plakken bereikt de grid niet', async () => {
    const seen = vi.fn();
    document.addEventListener('paste', seen);
    try {
      await paste(cell('l1', 'count'), '7');
      await paste(cell('l1', 'count'), '7\t8');
    } finally {
      document.removeEventListener('paste', seen);
    }
    expect(seen).not.toHaveBeenCalled();
  });

  it('een gekoppelde hoeveelheid vraagt eerst; nee laat alles staan', async () => {
    useAppStore.setState({
      items: s().items.map((i) => (i.id === 'p' ? { ...i, excelLink: { filePath: 'x.xlsx', sheet: 'Blad1', cell: 'A1' } as never } : i)),
    } as never);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await paste(cell('l1', 'description'), 'A\t2\nB\t3');
    expect(confirm).toHaveBeenCalledOnce();
    expect(rows()).toEqual([['Fachada norte', 1, 10, null, 3]]);
    // Annuleren: terug in het vak.
    await act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });
    expect(document.activeElement).toBe(cell('l1', 'description'));
    expect(post().excelLink).toBeTruthy();
    confirm.mockReturnValue(true);
    await paste(cell('l1', 'description'), 'A\t2\nB\t3');
    expect(rows()).toEqual([['A', 2, 10, null, 3], ['B', 3, null, null, null]]);
    expect(post().excelLink).toBeFalsy();
  });
});

describe('regelformule (#45)', () => {
  const chip = (line: string) => node.querySelector<HTMLElement>(`[data-ml="p:${line}:expression"]`);
  const exprs = () => post().measurementLines!.map((l) => l.expression);
  const setLines = async (lines: Parameters<typeof newMeasurementLine>[0][]) => {
    await act(async () => { s().setMeasurementLines('p', lines.map((l) => newMeasurementLine(l))); });
  };

  it('=a*b*d/2 in de omschrijving wordt een regelformule; Parcial en hoeveelheid volgen', async () => {
    await type(cell('l1', 'description'), '=a*b*d/2');
    expect(post().measurementLines![0]).toMatchObject({ description: '', expression: 'a*b*d/2', count: 1, length: 10, height: 3 });
    expect(post().quantity).toBe(15);
    expect(chip('l1')!.textContent).toBe('ƒ a*b*d/2');
    expect(block()!.querySelector('.measurement-sum')!.textContent).toBe('15.00');
  });

  it('tekst met = die geen formule is blijft omschrijving', async () => {
    await type(cell('l1', 'description'), '=== kop ===');
    expect(post().measurementLines![0]).toMatchObject({ description: '=== kop ===' });
    expect(post().measurementLines![0].expression).toBeUndefined();
  });

  it('wijzigen geldt voor deze regel en de regels eronder met dezelfde formule; leegmaken haalt hem daar weg', async () => {
    await setLines([
      { id: 'l1', count: 1, length: 10, expression: 'a*b' },
      { id: 'l2', count: 2, length: 3, expression: 'a*b' },
      { id: 's', subtotal: 'partial' },
      { id: 'l4', count: 1, length: 1, expression: 'a*b' },
      { id: 'l5', count: 4, expression: 'a' },
    ]);
    // Op de vervolgregel staat alleen ƒ.
    expect(chip('l2')!.textContent).toBe('ƒ');
    expect(chip('l5')!.textContent).toBe('ƒ a');

    await act(async () => { chip('l1')!.click(); });
    expect(chip('l1')!.tagName).toBe('INPUT');
    expect(document.activeElement).toBe(chip('l1'));
    await type(chip('l1') as HTMLInputElement, 'a*b*2');
    expect(exprs()).toEqual(['a*b*2', 'a*b*2', undefined, 'a*b*2', 'a']);
    expect(post().quantity).toBe(20 + 12 + 2 + 4);

    await act(async () => { chip('l2')!.click(); });
    await type(chip('l2') as HTMLInputElement, '');
    expect(exprs()).toEqual(['a*b*2', undefined, undefined, undefined, 'a']);
    // Zonder formule weer het product.
    expect(post().quantity).toBe(20 + 6 + 1 + 4);
  });

  it('een ongeldige formule kleurt rood en wordt niet vastgelegd; Esc zet terug', async () => {
    await setLines([{ id: 'l1', count: 1, length: 10, expression: 'a*b' }]);
    await act(async () => { chip('l1')!.click(); });
    const input = chip('l1') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(input, 'a*x'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(input.getAttribute('aria-invalid')).toBe('true');
    await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(chip('l1')!.tagName).toBe('INPUT');
    await act(async () => { input.blur(); });
    expect(exprs()).toEqual(['a*b']);
    expect(chip('l1')!.tagName).toBe('BUTTON');

    await act(async () => { chip('l1')!.click(); });
    const again = chip('l1') as HTMLInputElement;
    await act(async () => { setter.call(again, 'a'); again.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { again.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(exprs()).toEqual(['a*b']);
    // Esc sluit het invoervak echt (anders slaagde de test ook als Esc niets deed).
    expect(chip('l1')!.tagName).toBe('BUTTON');
  });

  it('Enter op de laatste regel: de nieuwe regel neemt de formule over', async () => {
    await setLines([{ id: 'l1', count: 1, length: 10, expression: 'a*b/2' }]);
    const el = cell('l1', 'length');
    await act(async () => { el.focus(); });
    await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(exprs()).toEqual(['a*b/2', 'a*b/2']);
  });
});

describe('standaardvormen (#132)', () => {
  const shapeButton = (line: string) => node.querySelector<HTMLButtonElement>(`[data-ml="p:${line}:shape"]`)!;
  const option = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('.measurement-shape-option')]
    .find((b) => b.querySelector('.measurement-shape-option-name')!.textContent === name)!;
  const lines = (...ls: Parameters<typeof newMeasurementLine>[0][]) => act(async () => {
    s().setMeasurementLines('p', ls.map((l) => newMeasurementLine(l)));
  });
  const unit = (u: CostItem['unit']) => act(async () => {
    useAppStore.setState({ items: s().items.map((i) => (i.id === 'p' ? { ...i, unit: u } : i)) });
  });

  it('toont de grondslag met eenheid en accepteert toeslagen met en zonder procentteken', async () => {
    await lines({ id: 'l1', length: 46 }, { id: 'l2', count: -2 }, { id: 'l3', description: 'Zaagverlies' });
    await act(async () => { shapeButton('l3').click(); });
    await act(async () => { option('Surcharge %').click(); });
    const input = cell('l3', 'count');
    expect(shapeButton('l3').textContent).toBe('%');
    expect(shapeButton('l3').title).toBe('Surcharge · % of the lines above');
    expect(shapeButton('l3').getAttribute('aria-label')).toBe('Line type: Surcharge %');
    expect(cell('l3', 'description').value).toBe('Zaagverlies');
    expect(input.value).toBe('10');
    expect(input.parentElement!.textContent).toBe('%');
    expect(block()!.querySelector('.measurement-surcharge-base')!.textContent).toContain('of 44.00 m²');
    expect(post().quantity).toBeCloseTo(48.4);
    await type(input, '20%');
    expect(post().quantity).toBeCloseTo(52.8);
    await type(input, '12.5 %');
    expect(post().quantity).toBeCloseTo(49.5);
    await type(input, '5');
    expect(post().quantity).toBeCloseTo(46.2);
    await type(cell('l1', 'length'), '2');
    expect(block()!.querySelector('.measurement-surcharge-base')!.textContent).toBe('Lines above total 0');
    expect(post().quantity).toBe(0);
  });

  it('een vorm kiezen zet de formule op die regel; een leeg aantal wordt 1', async () => {
    await unit('m³');
    await lines(
      { id: 'l1', description: 'Kolom', length: 0.4, height: 3 },
      { id: 'l2', count: 2, length: 0.4, height: 3 },
    );
    await act(async () => { shapeButton('l1').click(); });
    expect(shapeButton('l1').getAttribute('aria-expanded')).toBe('true');
    await act(async () => { option('Cylinder').click(); });
    const [l1, l2] = post().measurementLines!;
    expect(l1).toMatchObject({ expression: 'a*p*b*b/4*d', count: 1 });
    // Had de regel geen formule, dan blijft de regel eronder zoals hij was (zoals bij een regelformule).
    expect(l2.expression).toBeUndefined();
    expect(post().quantity).toBeCloseTo(0.377 + 2.4, 3);
    expect(shapeButton('l1').title).toContain('Cylinder');
    // Breedte telt niet mee voor een cilinder; de lengte is de diameter.
    expect(cell('l1', 'width').classList.contains('measurement-unused')).toBe(true);
    expect(cell('l1', 'length').placeholder).toBe('ø');
  });

  it('een andere vorm kiezen geldt ook voor de regels eronder met dezelfde vorm', async () => {
    await lines(
      { id: 'l1', count: 1, length: 2, width: 3, expression: 'a*b*c/2' },
      { id: 'l2', count: 2, length: 2, width: 3, expression: 'a*b*c/2' },
      { id: 'l3', count: 1, length: 2, width: 1, expression: 'a*b^2' },
    );
    for (const id of ['l1', 'l2']) {
      expect(shapeButton(id).textContent).toBe('');
      expect(shapeButton(id).querySelector('svg')).not.toBeNull();
      expect(shapeButton(id).getAttribute('aria-label')).toContain('Triangle');
    }
    await act(async () => { shapeButton('l1').click(); });
    await act(async () => { option('Circle').click(); });
    expect(post().measurementLines!.map((l) => l.expression)).toEqual(['a*p*b*b/4', 'a*p*b*b/4', 'a*b^2']);
  });

  it('een vorm met een andere eenheid zet de eenheid van een lege post mee, in één undo-stap', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    await unit('st');
    await lines({ id: 'l1', count: 10, length: 0.3 });
    await act(async () => { shapeButton('l1').click(); });
    await act(async () => { option('Sphere').click(); });
    expect(confirm).not.toHaveBeenCalled();
    expect(post().unit).toBe('m³');
    expect(post().measurementLines![0].expression).toBe('a*p*b*b*b/6');
    expect(block()!.querySelector('.measurement-notice-text')!.textContent).toContain('st → m³');
    const restored = s().undo();
    await act(async () => { if (restored) s().setItems(restored); });
    expect(post().unit).toBe('st');
    expect(post().measurementLines![0].expression).toBeUndefined();
  });

  it('heeft de post al andere meetregels, dan eerst vragen; nee laat alles staan', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await lines({ id: 'l1', count: 1, length: 2, width: 3 }, { id: 'l2', count: 1, length: 4, width: 3 });
    await act(async () => { shapeButton('l1').click(); });
    await act(async () => { option('Cylinder').click(); });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(post().unit).toBe('m²');
    expect(post().measurementLines![0].expression).toBeUndefined();
    confirm.mockReturnValue(true);
    await act(async () => { shapeButton('l1').click(); });
    await act(async () => { option('Cylinder').click(); });
    expect(post().unit).toBe('m³');
    expect(post().measurementLines![0].expression).toBe('a*p*b*b/4*d');
  });

  it('heeft de post al een prijs, dan ook eerst vragen', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await lines({ id: 'l1', count: 1, length: 2, width: 3 });
    await act(async () => {
      useAppStore.setState({ items: s().items.map((i) => (i.id === 'p' ? { ...i, unitPrice: 50 } : i)) });
    });
    await act(async () => { shapeButton('l1').click(); });
    await act(async () => { option('Sphere').click(); });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(post().unit).toBe('m²');
  });

  it('openen met het toetsenbord zet de focus in de lijst; pijltjes en Enter kiezen', async () => {
    await lines({ id: 'l1', count: 1, length: 2, width: 3 });
    const btn = shapeButton('l1');
    expect(btn.title).toBe('Choose a line type');
    await act(async () => { btn.focus(); btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    const focused = () => document.activeElement as HTMLElement;
    expect(focused().classList.contains('measurement-shape-option')).toBe(true);
    expect(focused()).toBe(option('Standard'));
    expect(document.querySelector('.measurement-shape-option')).toBe(option('Surcharge %'));
    await act(async () => { focused().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); });
    expect(focused()).toBe(option('Surcharge %'));
    await act(async () => { focused().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    expect(focused()).toBe(option('Standard'));
    await act(async () => { focused().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    expect(focused().textContent).toContain('Triangle');
    await act(async () => { focused().click(); });
    expect(post().measurementLines![0].expression).toBe('a*b*c/2');
  });

  it('een nieuwe regel onder een vorm neemt de vorm over, met aantal 1', async () => {
    await lines({ id: 'l1', count: 3, length: 4, width: 3, expression: 'a*b*c/2' });
    await act(async () => { block()!.querySelector<HTMLButtonElement>('.measurement-add')!.click(); });
    const added = post().measurementLines![1];
    expect(added).toMatchObject({ expression: 'a*b*c/2', count: 1 });
  });

  it('een vorm die niet bij de eenheid past (bestand van buiten) krijgt een waarschuwing, niets verandert vanzelf', async () => {
    await lines({ id: 'l1', count: 1, length: 0.4, height: 3, expression: 'a*p*b*b/4*d' });
    expect(post().unit).toBe('m²');
    expect(shapeButton('l1').classList.contains('measurement-shape-warn')).toBe(true);
    expect(shapeButton('l1').title).toContain('Gives m³; this item is in m²');
  });

  it('een gewone regel met 3 maten in een post in m² krijgt een waarschuwing; 2 maten niet', async () => {
    await lines({ id: 'l1', count: 1, length: 4, width: 0.2, height: 3 }, { id: 'l2', count: 1, length: 4, height: 3 });
    expect(shapeButton('l1').classList.contains('measurement-shape-warn')).toBe(true);
    expect(shapeButton('l1').title).toContain('3 measurements give m³; this item is in m²');
    expect(shapeButton('l2').classList.contains('measurement-shape-warn')).toBe(false);
    expect(post().unit).toBe('m²');
  });

  it('het menu legt de vorm uit met de kolomnamen, zonder a, b, c en d', async () => {
    await lines({ id: 'l1', count: 1, length: 2 });
    await unit('m³');
    await act(async () => { shapeButton('l1').click(); });
    const formula = option('Cylinder').querySelector('.measurement-shape-option-formula')!.textContent;
    expect(formula).toBe('π × ø² ÷ 4 × Height');
    expect(option('Standard').querySelector('.measurement-shape-option-formula')!.textContent).toBe('Length × Width × Height');
  });

  it('een eigen formule houdt het formuleknopje; een getypte vormformule wordt de vorm', async () => {
    await lines({ id: 'l1', count: 1, length: 2, width: 1, expression: 'a*b^2' }, { id: 'l2', count: 1, length: 2, width: 3, expression: 'a*b*c/2' });
    expect(node.querySelector('[data-ml="p:l1:shape"]')).toBeNull();
    expect(node.querySelector('[data-ml="p:l1:expression"]')).not.toBeNull();
    expect(shapeButton('l2').getAttribute('aria-label')).toContain('Triangle');
    expect(node.querySelector('[data-ml="p:l2:expression"]')).toBeNull();
  });

  it('Standaard haalt de vorm weg; Esc sluit de lijst zonder te kiezen', async () => {
    await lines({ id: 'l1', count: 1, length: 2, width: 3, expression: 'a*b*c/2' });
    await act(async () => { shapeButton('l1').click(); });
    const menu = document.querySelector<HTMLElement>('.measurement-shape-menu')!;
    await act(async () => { menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(document.querySelector('.measurement-shape-menu')).toBeNull();
    expect(post().measurementLines![0].expression).toBe('a*b*c/2');
    await act(async () => { shapeButton('l1').click(); });
    await act(async () => { option('Standard').click(); });
    expect(post().measurementLines![0].expression).toBeUndefined();
    expect(post().quantity).toBe(6);
  });
});

describe('verwijzingen (#45)', () => {
  /** Een tweede post (stucwerk, 20 m²) en twee meetregels onder p. */
  async function setup() {
    await act(async () => {
      useAppStore.setState({
        items: [
          ...s().items.map((i) => (i.id === 'p' ? { ...i, nr: '01.01' } : i)),
          mkItem({ id: 'q', parentId: 'h1', depth: 1, rowType: 'begrotingspost', description: 'Stucwerk', unit: 'm²', quantity: 20, nr: '01.02', sortOrder: 1 }),
        ],
      } as never);
      s().setMeasurementLines('p', [
        newMeasurementLine({ id: 'l1', description: 'Norte', count: 1, length: 10, height: 3 }),
        newMeasurementLine({ id: 'l2', description: 'Sur', count: 1, height: 3 }),
      ]);
    });
  }

  it('een getypte verwijzing naar een vak rekent mee, ook als de bron daarna verandert', async () => {
    await setup();
    await type(cell('l2', 'length'), '=[R1.L]*2');
    expect(post().measurementLines![1].formulas).toEqual({ length: '={r:l1:length}*2' });
    expect(post().measurementLines![1].length).toBe(20);
    expect(post().quantity).toBe(30 + 60);
    await type(cell('l1', 'length'), '5');
    expect(post().measurementLines![1].length).toBe(10);
    expect(post().quantity).toBe(15 + 30);
    // Tijdens bewerken staat de verwijzing er weer zoals getypt; in de tooltip in woorden.
    expect(cell('l2', 'length').title).toContain('[R1.L]: line 1, Length (Norte)');
    expect(cell('l2', 'length').classList.contains('measurement-ref')).toBe(true);
  });

  it('een verwijzing naar een andere post volgt zijn hoeveelheid', async () => {
    await setup();
    await type(cell('l2', 'count'), '=[01.02]');
    expect(post().measurementLines![1].count).toBe(20);
    await act(async () => { s().updateItem('q', 'quantity', 25); });
    expect(post().measurementLines![1].count).toBe(25);
  });

  it('een onbekende verwijzing of een kring verandert niets en zegt waarom', async () => {
    await setup();
    await type(cell('l2', 'length'), '=[R7.L]');
    expect(post().measurementLines![1].formulas).toBeUndefined();
    expect(block()!.querySelector('.measurement-notice')!.textContent).toContain('[R7.L]');
    await type(cell('l1', 'width'), '=[R1.L]');
    await type(cell('l1', 'length'), '=[R1.W]');
    expect(post().measurementLines![0].formulas).toEqual({ width: '={r:l1:length}' });
    expect(block()!.querySelector('.measurement-notice')!.textContent).toMatch(/circular/i);
  });

  it('klikken op een vak tijdens een formule zet de verwijzing erin; na een getal is het een gewone klik', async () => {
    await setup();
    const el = cell('l2', 'length');
    await act(async () => { el.focus(); });
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(el, '='); el.setSelectionRange(1, 1); el.dispatchEvent(new Event('input', { bubbles: true })); });
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    await act(async () => { cell('l1', 'length').dispatchEvent(down); });
    expect(down.defaultPrevented).toBe(true);
    expect(el.value).toBe('=[R1.L]');
    // De cursor staat na de verwijzing (een frame later), en het vak houdt de focus.
    await act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });
    expect(el.selectionStart).toBe(7);
    expect(document.activeElement).toBe(el);
    // De aangewezen cel is omlijnd.
    expect(cell('l1', 'length').classList.contains('measurement-pointed')).toBe(true);
    // Een rij van een andere post in het grid: zijn hoeveelheid.
    await act(async () => { setter.call(el, '=[R1.L]*'); el.setSelectionRange(8, 8); el.dispatchEvent(new Event('input', { bubbles: true })); });
    // Op een cel van die rij, met de klik erna: het grid ziet hem niet (geen actieve cel, geen bewerken).
    const activeBefore = s().activeItemId;
    const rowCell = node.querySelector<HTMLElement>('[data-grid-item-id="q"] > div[style*="cursor: default"]')!;
    await act(async () => {
      rowCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      rowCell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
      rowCell.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(el.value).toBe('=[R1.L]*[01.02]');
    expect(s().activeItemId).toBe(activeBefore);
    expect(s().isEditing).toBe(false);
    await act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });
    // Na getypte tekst zonder rekenteken aan het eind: een gewone klik.
    await act(async () => { setter.call(el, '=[R1.L]*[01.02]+1'); el.setSelectionRange(17, 17); el.dispatchEvent(new Event('input', { bubbles: true })); });
    const plain = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
    await act(async () => { cell('l1', 'height').dispatchEvent(plain); });
    expect(plain.defaultPrevented).toBe(false);
    await act(async () => { el.blur(); });
    expect(post().measurementLines![1].length).toBe(201);
  });

  it('meteen nog een vak aanklikken vervangt de verwijzing (lengte bedoeld als breedte), zoals in Excel', async () => {
    await setup();
    const el = cell('l2', 'length');
    await act(async () => { el.focus(); });
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(el, '='); el.setSelectionRange(1, 1); el.dispatchEvent(new Event('input', { bubbles: true })); });
    const click = async (target: HTMLElement) => {
      await act(async () => { target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })); });
      await act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });
    };
    await click(cell('l1', 'length'));
    expect(el.value).toBe('=[R1.L]');
    await click(cell('l1', 'height'));
    expect(el.value).toBe('=[R1.H]');
    expect(el.selectionStart).toBe(7);
    // Na typen is het weer gewoon: na een rekenteken komt er een bij, anders vastleggen.
    await act(async () => { setter.call(el, '=[R1.H]*'); el.setSelectionRange(8, 8); el.dispatchEvent(new Event('input', { bubbles: true })); });
    await click(cell('l1', 'length'));
    expect(el.value).toBe('=[R1.H]*[R1.L]');
    await act(async () => { el.blur(); });
    expect(post().measurementLines![1].length).toBe(30);
  });

  it('bron weg: het vak houdt zijn waarde en wordt oranje', async () => {
    await setup();
    await type(cell('l2', 'count'), '=[01.02]');
    await act(async () => { s().deleteItem('q'); });
    expect(post().measurementLines![1].count).toBe(20);
    expect(cell('l2', 'count').classList.contains('measurement-ref-problem')).toBe(true);
  });
  /** Een vak bewerken met een tekst en de cursor aan het eind, zonder vast te leggen. */
  async function draft(el: HTMLInputElement, text: string) {
    await act(async () => { el.focus(); });
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(el, text); el.setSelectionRange(text.length, text.length); el.dispatchEvent(new Event('input', { bubbles: true })); });
  }
  const mouse = (type: string) => new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });

  it('een dubbelklik op een andere post tijdens een formule laat het grid niet bewerken', async () => {
    await setup();
    const el = cell('l2', 'length');
    await draft(el, '=');
    const rowCell = node.querySelector<HTMLElement>('[data-grid-item-id="q"] > div[style*="cursor: default"]')!;
    await act(async () => {
      for (const type of ['mousedown', 'mouseup', 'click', 'mousedown', 'mouseup', 'click', 'dblclick']) rowCell.dispatchEvent(mouse(type));
    });
    expect(el.value).toBe('=[01.02]');
    expect(s().isEditing).toBe(false);
    expect(document.activeElement).toBe(el);
  });

  it('Enter op een foute verwijzing: in het vak blijven met de tekst, melding blijft, geen nieuwe regel', async () => {
    await setup();
    const el = cell('l2', 'length');
    await draft(el, '=[R9.L]');
    await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });
    expect(post().measurementLines).toHaveLength(2);
    expect(block()!.querySelector('.measurement-notice')!.textContent).toContain('[R9.L]');
    expect(document.activeElement).toBe(cell('l2', 'length'));
    expect(cell('l2', 'length').value).toBe('=[R9.L]');
  });

  it('een formule die niet te lezen is (open haak) geeft een melding', async () => {
    await setup();
    await type(cell('l2', 'length'), '=[R1.L');
    expect(post().measurementLines![1].formulas).toBeUndefined();
    expect(block()!.querySelector('.measurement-notice')).not.toBeNull();
  });

  it('Ctrl+Z na een aangeklikte verwijzing haalt alleen die verwijzing weg, niet een eerdere wijziging', async () => {
    await setup();
    const undo = vi.spyOn(s(), 'undo');
    const el = cell('l2', 'length');
    await draft(el, '=2*');
    await act(async () => { cell('l1', 'length').dispatchEvent(mouse('mousedown')); });
    expect(el.value).toBe('=2*[R1.L]');
    await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); });
    expect(el.value).toBe('=2*');
    expect(undo).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(el);
  });

  it('een post met een dubbel nummer is niet aan te klikken (de formule kan hem niet terugvinden)', async () => {
    await setup();
    await act(async () => {
      useAppStore.setState({
        items: [...s().items, mkItem({ id: 'q2', parentId: 'h1', depth: 1, rowType: 'begrotingspost', description: 'Kopie', unit: 'm²', quantity: 5, nr: '01.02', sortOrder: 2 })],
      } as never);
    });
    const el = cell('l2', 'length');
    await draft(el, '=');
    const down = mouse('mousedown');
    const rowCell = node.querySelector<HTMLElement>('[data-grid-item-id="q"] > div[style*="cursor: default"]')!;
    await act(async () => { rowCell.dispatchEvent(down); });
    expect(down.defaultPrevented).toBe(false);
  });
});
